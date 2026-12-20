"""Builds the Kwiz bistro in Blender and renders it as separate layers.

blender -b --factory-startup -P scene.py -- --layout land --states soir,jour
    --layers back,people,bar,fore --width 2560 --samples 256 --out renders

Axes: x right, y away from the camera, z up, in metres. The camera looks straight
along +y (no tilt), so anything facing it stays a true rectangle on screen and
HTML text can sit exactly on the chalkboards. Their positions go to <layout>.json.

The extra layer "faces" writes one sheet per state with the customers' other
expressions: a column per customer, a row per entry of EXPRESSIONS.
"""
import argparse
import json
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ap = argparse.ArgumentParser()
ap.add_argument("--layout", default="land", choices=["land", "port"])
ap.add_argument("--states", default="soir")
ap.add_argument("--layers", default="all")
ap.add_argument("--width", type=int, default=960)
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--out", required=True)
ap.add_argument("--blend", action="store_true", help="also save the .blend file")
A = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
PORT = A.layout == "port"
random.seed(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
LAYERS = {k: [] for k in ("back", "people", "bar", "fore")}
current = "back"


def use(layer):
    global current
    current = layer


# ---------------------------------------------------------------- materials
def rgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)


class Mat:
    """Small helper around a Principled material's node tree."""

    def __init__(self, name, color="#888888", rough=.5, metal=0, **inputs):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.n, self.l = self.m.node_tree.nodes, self.m.node_tree.links
        self.b = self.n["Principled BSDF"]
        self.set("Base Color", rgb(color))
        self.set("Roughness", rough)
        self.set("Metallic", metal)
        for k, v in inputs.items():
            self.set(k.replace("_", " "), v)

    def set(self, k, v):
        self.b.inputs[k].default_value = v

    def coords(self, scale):
        t, p = self.n.new("ShaderNodeTexCoord"), self.n.new("ShaderNodeMapping")
        p.inputs["Scale"].default_value = scale
        self.l.new(t.outputs["Object"], p.inputs["Vector"])
        return p.outputs["Vector"]

    def noise(self, scale=(1, 1, 1), size=5, detail=8, rough=.6, distort=0):
        t = self.n.new("ShaderNodeTexNoise")
        self.l.new(self.coords(scale), t.inputs["Vector"])
        for k, v in (("Scale", size), ("Detail", detail), ("Roughness", rough), ("Distortion", distort)):
            t.inputs[k].default_value = v
        return t.outputs["Fac"]

    def ramp(self, fac, stops):
        r = self.n.new("ShaderNodeValToRGB")
        e = r.color_ramp.elements
        while len(e) < len(stops):
            e.new(.5)
        for el, (pos, col) in zip(e, stops):
            el.position, el.color = pos, rgb(col) if isinstance(col, str) else (col, col, col, 1)
        self.l.new(fac, r.inputs["Fac"])
        return r.outputs["Color"]

    def link(self, out, name):
        self.l.new(out, self.b.inputs[name])
        return self

    def bump(self, fac, strength=.2, dist=.01):
        b = self.n.new("ShaderNodeBump")
        b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = strength, dist
        self.l.new(fac, b.inputs["Height"])
        old = self.b.inputs["Normal"].links
        if old:
            self.l.new(old[0].from_socket, b.inputs["Normal"])
        self.l.new(b.outputs["Normal"], self.b.inputs["Normal"])
        return self


def wood(name, dark, mid, light, axis="x", rough=.38, coat=.35):
    m = Mat(name, mid, rough, Coat_Weight=coat, Coat_Roughness=.22)
    s = {"x": (1, 14, 14), "z": (14, 14, 1), "y": (14, 1, 14)}[axis]
    g = m.noise(s, 1.7, 10, .62, .9)
    m.link(m.ramp(g, [(.28, dark), (.5, mid), (.74, light)]), "Base Color")
    m.bump(g, .18, .006)
    wear = m.noise((1, 1, 1), 3, 6)
    return m.link(m.ramp(wear, [(.3, rough - .12), (.75, rough + .2)]), "Roughness")


def glass(name, tint="#ffffff", rough=.02):
    return Mat(name, tint, rough, Transmission_Weight=1.0, IOR=1.46)


def cloth(name, color, knit=70):
    m = Mat(name, color, .92, Sheen_Weight=.45, Sheen_Roughness=.5)
    w = m.n.new("ShaderNodeTexWave")
    w.bands_direction = "X"
    w.inputs["Scale"].default_value, w.inputs["Distortion"].default_value = knit / 6, 1.5
    w.inputs["Detail"].default_value = 2
    m.l.new(m.coords((1, 1, 1)), w.inputs["Vector"])
    m.bump(w.outputs["Fac"], .5, .008)
    return m.bump(m.noise((1, 1, 1), 160, 3), .3, .004)


def skin(name, color, blush):
    m = Mat(name, color, .47, Subsurface_Weight=.22, Subsurface_Scale=.04)
    m.set("Subsurface Radius", (1, .35, .18))
    return m


M = {}
M["plaster"] = Mat("plaster", "#c98b2c", .82)
_f = M["plaster"].noise((1, 1, 1), 1.6, 9, .62, .4)
M["plaster"].link(M["plaster"].ramp(_f, [(.25, "#a3671b"), (.5, "#c98a2b"), (.78, "#dca444")]), "Base Color")
M["plaster"].bump(M["plaster"].noise((1, 1, 1), 22, 8), .22, .012)
M["wine"] = wood("wine", "#2c060d", "#560f1d", "#6f1a2a", "z", .34, .5)
M["walnut"] = wood("walnut", "#1f0d06", "#4a2413", "#78431f", "x")
M["walnutv"] = wood("walnutv", "#1f0d06", "#4a2413", "#78431f", "z")
M["oak"] = wood("oak", "#54301a", "#8a5428", "#b57a40", "x", .48, .15)
M["oakv"] = wood("oakv", "#54301a", "#8a5428", "#b57a40", "z", .48, .15)
M["brass"] = Mat("brass", "#c8963a", .24, 1)
M["brass"].link(M["brass"].ramp(M["brass"].noise((1, 1, 1), 14, 6), [(.3, .16), (.8, .42)]), "Roughness")
M["zinc"] = Mat("zinc", "#aeb6b8", .3, 1)
M["zinc"].link(M["zinc"].ramp(M["zinc"].noise((1, 1, 1), 5, 10, .7, 1.2), [(.3, .17), (.7, .48)]), "Roughness")
M["zinc"].bump(M["zinc"].noise((2, 90, 2), 4, 4), .08, .002)
M["mirror"] = Mat("mirror", "#c9a877", .13, 1)
M["mirror"].link(M["mirror"].ramp(M["mirror"].noise((1, 1, 1), 2.2, 12, .75, .6), [(.35, .07), (.8, .4)]), "Roughness")
M["enamel"] = Mat("enamel", "#0f4034", .16, 0, Coat_Weight=1.0, Coat_Roughness=.05)
M["enamelin"] = Mat("enamelin", "#fff3dc", .4)
M["black"] = Mat("black", "#0c0a09", .5)
M["eye"] = Mat("eye", "#0a0706", .06, 0, Coat_Weight=1.0)
M["white"] = Mat("white", "#f3eee4", .22, 0, Coat_Weight=.6, Coat_Roughness=.06)
M["marble"] = Mat("marble", "#e9e4da", .12)
M["marble"].link(M["marble"].ramp(M["marble"].noise((1, 1, 1), 5, 12, .6, 2.5), [(.42, "#8d8a86"), (.5, "#d9d3c8"), (.62, "#efeae1")]), "Base Color")
M["slate"] = Mat("slate", "#1c2825", .74)
_f = M["slate"].noise((1, 1, 2.4), 2.2, 11, .68, 1.6)
M["slate"].link(M["slate"].ramp(_f, [(.3, "#141d1b"), (.55, "#22302c"), (.82, "#35423d")]), "Base Color")
M["glass"] = glass("glass")
M["foam"] = Mat("foam", "#fff3d9", .7, Subsurface_Weight=.3, Subsurface_Scale=.02)
M["beer"] = Mat("beer", "#f0a01c", .08, Transmission_Weight=.35, IOR=1.34)
M["beer"].set("Emission Color", rgb("#e88a10"))
M["beer"].set("Emission Strength", .22)
M["redwine"] = Mat("redwine", "#8a0c26", .04, Transmission_Weight=.7, IOR=1.34)
# A little glow of their own: light barely reaches liquids through the glass walls.
for _k, _c, _e in (("foam", "#fff0d0", .5), ("redwine", "#8a0c26", .12)):
    M[_k].set("Emission Color", rgb(_c))
    M[_k].set("Emission Strength", _e)
M["coffee"] = Mat("coffee", "#241007", .12)
M["paper"] = Mat("paper", "#eadcbb", .75)
M["wax"] = Mat("wax", "#f4e3bd", .45, Subsurface_Weight=.6, Subsurface_Scale=.05)
M["tongue"] = Mat("smile", "#4b1410", .5)
M["lips"] = Mat("lips", "#c4473f", .45)
M["lemon"] = Mat("lemon", "#eeb000", .42)
M["leaf"] = Mat("leaf", "#2f5d2c", .5)
M["terracotta"] = Mat("terracotta", "#a8502c", .8)
BOTTLES = [glass("g_green", "#2f7a3d"), glass("g_olive", "#7d8a24"), glass("g_amber", "#c2631a"),
           glass("g_blue", "#3f86a8"), glass("g_clear", "#f3f3ea"), glass("g_red", "#a51f2b")]


def glow(name, color):
    m = Mat(name, color, .5)
    m.set("Emission Color", rgb(color))
    return m


M["bulb"] = glow("bulb", "#ffc37a")
M["flame"] = glow("flame", "#ffb04a")
M["pane"] = glow("pane", "#ffdca8")


# ---------------------------------------------------------------- geometry
def add(ob, mat=None, smooth=True):
    scene.collection.objects.link(ob)
    if mat:
        ob.data.materials.append(M[mat].m if isinstance(mat, str) else mat.m)
    if smooth and ob.type == "MESH":
        for p in ob.data.polygons:
            p.use_smooth = True
    LAYERS[current].append(ob)
    return ob


def subsurf(ob, n=2):
    s = ob.modifiers.new("s", "SUBSURF")
    s.levels = s.render_levels = n
    return ob


def box(c, size, mat, bevel=.01, rot=(0, 0, 0)):
    me = bpy.data.meshes.new("box")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(me)
    ob = add(bpy.data.objects.new("box", me), mat)
    ob.location, ob.rotation_euler = c, rot
    if bevel:
        b = ob.modifiers.new("b", "BEVEL")
        b.width, b.segments, b.harden_normals = min(bevel, min(size) * .45), 3, True
    else:
        for p in me.polygons:
            p.use_smooth = False
    return ob


def lathe(c, prof, mat, scale=(1, 1, 1), seg=56, rot=(0, 0, 0), smooth_levels=0):
    """Revolve a list of (radius, height) points around z."""
    v, f = [], []
    for r, z in prof:
        for i in range(seg):
            a = math.tau * i / seg
            v.append((r * math.cos(a), r * math.sin(a), z))
    for j in range(len(prof) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            f.append((j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i))
    me = bpy.data.meshes.new("lathe")
    me.from_pydata(v, [], f)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    ob = add(bpy.data.objects.new("lathe", me), mat)
    ob.location, ob.scale, ob.rotation_euler = c, scale, rot
    me.set_sharp_from_angle(angle=math.radians(42))
    return subsurf(ob, smooth_levels) if smooth_levels else ob


def ball(c, r, mat, scale=(1, 1, 1), rot=(0, 0, 0), seg=40):
    me = bpy.data.meshes.new("ball")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    bm.to_mesh(me)
    ob = add(bpy.data.objects.new("ball", me), mat)
    ob.location, ob.scale, ob.rotation_euler = c, scale, rot
    return ob


def tube(points, r, mat, radii=None, closed=False):
    cu = bpy.data.curves.new("tube", "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = "3D", r, 6, 16
    cu.use_fill_caps = True
    s = cu.splines.new("BEZIER")
    s.bezier_points.add(len(points) - 1)
    for i, (b, p) in enumerate(zip(s.bezier_points, points)):
        b.co, b.handle_left_type, b.handle_right_type = p, "AUTO", "AUTO"
        b.radius = radii[i] if radii else 1
    s.use_cyclic_u = closed
    return add(bpy.data.objects.new("tube", cu), mat)


def torus(c, r, t, mat, rot=(0, 0, 0)):
    pts = [(r * math.cos(a), r * math.sin(a), 0) for a in [math.tau * i / 12 for i in range(12)]]
    ob = tube(pts, t, mat, closed=True)
    ob.location, ob.rotation_euler = c, rot
    return ob


def shell(c, scale, keep, mat, thick=.02):
    """A sphere with the parts where keep(x, y, z) is false cut away: hair and hats."""
    me = bpy.data.meshes.new("shell")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=144, v_segments=88, radius=1)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(*v.co)], context="VERTS")
    rim = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in bm.verts if v.is_boundary}
    for _ in range(14):  # the cut follows the sphere's grid: iron out its steps
        new = {v: (v.co * 2 + n[0].co + n[1].co) / 4 for v, n in rim.items() if len(n) == 2}
        for v, q in new.items():
            v.co = q.normalized()
    for v in bm.verts:
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    bm.to_mesh(me)
    ob = add(bpy.data.objects.new("shell", me), mat)
    ob.location = c
    s = ob.modifiers.new("t", "SOLIDIFY")
    s.thickness, s.offset = thick, 0
    return subsurf(ob, 1)


def light(kind, c, energy, color, size=.1, size_y=None, rot=(0, 0, 0), name="light"):
    li = bpy.data.lights.new(name, kind)
    li.color = rgb(color)[:3]
    if kind == "AREA":
        li.size = size
        if size_y:
            li.shape, li.size_y = "RECTANGLE", size_y
    else:
        li.shadow_soft_size = size
    ob = bpy.data.objects.new(name, li)
    scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = c, rot
    ob.visible_camera = False
    STATE_LIGHTS.append((li, energy))
    return ob


STATE_LIGHTS = []  # (light, {"soir": watts, "jour": watts})
MARK = {}  # name -> (centre, width, height, degrees)

# ---------------------------------------------------------------- the room
WALL = 2.4
CX = 0 if PORT else 1.45  # centre of the cabinet and the customers
GAP = .84 if PORT else 1.1
use("back")
box((0, WALL + .1, 2.6), (11, .2, 6.4), "plaster", 0)
if not PORT:
    for z, h, d in ((3.66, .05, .09), (3.6, .07, .05)):
        box((0, WALL - d / 2, z), (11, d, h), "walnut", .015)
# wainscot
box((0, WALL - .02, .45), (11, .05, 1.2), "wine", 0)
box((0, WALL - .05, 1.08), (11, .1, .07), "wine", .02)

# the back bar: carved frame, aged mirror, shelves
W, Z0, Z1 = (2.9 if PORT else 3.9), .85, (2.72 if PORT else 3.42)
box((CX, WALL - .03, (Z0 + Z1) / 2), (W - .1, .02, Z1 - Z0 - .1), "mirror", 0)
for s in (-1, 1):
    x = CX + s * (W / 2 - .07)
    box((x, WALL - .17, (Z0 + Z1) / 2), (.14, .32, Z1 - Z0), "walnutv", .015)
    box((x, WALL - .345, (Z0 + Z1) / 2), (.07, .03, Z1 - Z0 - .3), "walnutv", .012)
    for z in (Z0 + .12, Z1 - .1):
        box((x, WALL - .18, z), (.19, .37, .09), "walnut", .02)
for dz, o, h in ((0, .02, .08), (.07, .06, .06), (.125, .1, .05)):
    box((CX, WALL - .18 - o / 2, Z1 + dz), (W + o * 2, .36 + o, h), "walnut", .018)
SHELVES = [1.62, 2.3] if PORT else [1.66, 2.4, 2.95]
for z in SHELVES:
    box((CX, WALL - .18, z), (W - .2, .3, .035), "walnut", .01)
    tube([(CX - W / 2 + .14, WALL - .345, z + .07), (CX + W / 2 - .14, WALL - .345, z + .07)], .006, "brass")


def bottle(x, y, z, kind, m, h=1.0):
    P = [[(0, .0), (.042, 0), (.045, .01), (.045, .2), (.04, .235), (.016, .275), (.014, .36), (.018, .362), (.018, .378), (.013, .38)],
         [(0, 0), (.05, 0), (.054, .012), (.054, .15), (.046, .2), (.018, .262), (.014, .35), (.019, .352), (.019, .37), (.013, .372)],
         [(0, 0), (.058, 0), (.062, .015), (.06, .13), (.05, .165), (.02, .185), (.017, .25), (.024, .252), (.024, .27), (.015, .272)],
         [(0, 0), (.034, 0), (.037, .01), (.04, .24), (.032, .28), (.015, .31), (.013, .39), (.017, .392), (.017, .405), (.012, .407)]][kind]
    P = [(r, zz * h) for r, zz in P]
    lathe((x, y, z), P, m)
    body, top = max(r for r, _ in P), P[-1][1]
    lathe((x, y, z), [(body + .0015, .055 * h), (body + .0015, .145 * h)],
          random.choice([M["paper"], LABEL_RED, LABEL_INK, M["paper"]]))
    lathe((x, y, z), [(body + .0025, .075 * h), (body + .0025, .084 * h)], random.choice([LABEL_RED, M["brass"], LABEL_INK]))
    lathe((x, y, z + top - .035 * h), [(.0, .045), (.0175, .044), (.0185, .04), (.0185, 0)], random.choice([LABEL_RED, M["brass"], M["black"]]))


LABEL_RED, LABEL_INK = Mat("label_red", "#8e1b24", .6), Mat("label_ink", "#14303a", .6)


def stem_glass(x, y, z, s=1.0, wine=None, upside=False):
    P = [(0, 0), (.036, .001), (.036, .004), (.006, .012), (.0045, .085), (.012, .095), (.034, .12), (.042, .155), (.036, .205),
         (.0345, .205), (.040, .155), (.032, .122), (.010, .099), (0, .097)]
    lathe((x, y, z + (.205 * s if upside else 0)), [(r * s, h * s) for r, h in P], "glass", rot=(math.pi if upside else 0, 0, 0))
    if wine:
        lathe((x, y, z), [(r * s, h * s) for r, h in [(0, .0985), (.0095, .1005), (.0315, .1235), (.0392, .15), (0, .15)]], wine)


def tumbler(x, y, z, s=1.0, drink="beer", foam=True):
    P = [(0, 0), (.032, 0), (.034, .006), (.042, .15), (.0405, .15), (.033, .012), (0, .012)]
    lathe((x, y, z), [(r * s, h * s) for r, h in P], "glass")
    if drink:
        lathe((x, y, z), [(r * s, h * s) for r, h in [(0, .0125), (.0322, .0125), (.0376, .116), (0, .116)]], drink)
        if foam:
            lathe((x, y, z), [(r * s, h * s) for r, h in [(0, .116), (.0372, .116), (.0388, .146), (.0372, .16), (.018, .168), (0, .169)]], "foam")


# bottles, packed unevenly and leaving room for the clock
inner = W / 2 - .24
for si, z in enumerate(SHELVES):
    x = CX - inner
    while x < CX + inner:
        step = random.uniform(.108, .15)
        if not PORT and si == 1 and abs(x - (CX + .56)) < .2:
            x += .06
            continue
        if si == len(SHELVES) - 1 and not PORT:
            stem_glass(x, WALL - .2 + random.uniform(-.03, .03), z + .018, 1.2)
            x += .118
        else:
            bottle(x, WALL - .2 + random.uniform(-.04, .03), z + .018, random.randrange(4),
                   random.choice(BOTTLES), random.uniform(1.0, 1.16))
            x += step

if not PORT:  # mantel clock
    cx, cz, cy = CX + .56, SHELVES[1] + .018, WALL - .22
    box((cx, cy, cz + .02), (.27, .16, .04), "walnut", .01)
    box((cx, cy, cz + .15), (.21, .12, .24), "brass", .03)
    lathe((cx, cy, cz + .27), [(.11, 0), (.1, .04), (.06, .09), (.015, .115), (.02, .135), (0, .15)], "brass", (1, .6, 1))
    lathe((cx, cy - .063, cz + .16), [(0, 0), (.08, 0), (.08, .012), (0, .012)], "white", rot=(math.pi / 2, 0, 0))
    torus((cx, cy - .075, cz + .16), .081, .008, "brass", (math.pi / 2, 0, 0))
    box((cx, cy - .079, cz + .185), (.007, .003, .055), "black", .001)
    box((cx + .018, cy - .079, cz + .15), (.045, .003, .008), "black", .001, (0, math.radians(28), 0))


def board(name, c, w, h, deg=0, frame=.085, deep=.05, mats=("oak", "oakv")):
    """A framed chalkboard facing the camera, recorded so HTML can write on it."""
    r = math.radians(deg)

    def at(dx, dz, dy=0):
        return (c[0] + dx * math.cos(r) + dz * math.sin(r), c[1] + dy, c[2] - dx * math.sin(r) + dz * math.cos(r))
    box(at(0, 0, .006), (w, .012, h), "slate", 0, (0, r, 0))
    for s in (-1, 1):
        box(at(0, s * (h / 2 + frame / 2)), (w + frame * 2, deep, frame), mats[0], frame * .16, (0, r, 0))
        box(at(s * (w / 2 + frame / 2), 0, .002), (frame, deep, h), mats[1], frame * .16, (0, r, 0))
    MARK[name] = (c, w, h, deg)
    return at


# the menu board, with a brass picture light above and a chalk ledge below
BW, BH = (2.02, 1.72) if PORT else (2.3, 1.82)
BC = (0, WALL - .5, 3.84) if PORT else (-1.98, WALL - .08, 2.25)
at = board("menu", BC, BW, BH, 0, .1, .08)
box(at(0, -BH / 2 - .1, -.07), (BW * .55, .1, .022), "oak", .006)
for i, cmat in enumerate((M["white"], Mat("chalk_y", "#efc75a", .9), M["white"])):
    lathe(at(-.2 + i * .14, -BH / 2 - .078, -.08), [(0, 0), (.011, 0), (.011, .075), (0, .075)], cmat, rot=(0, math.pi / 2, .15 * i))
top = BH / 2 + .1
tube([at(0, top, 0), at(0, top + .1, -.05), at(0, top + .13, -.2)], .011, "brass")
lathe(at(-.34, top + .12, -.22), [(0, 0), (.03, 0), (.034, .01), (.034, .67), (.03, .68), (0, .68)], "brass", rot=(0, math.pi / 2, 0))
light("AREA", at(0, top + .07, -.23), {"soir": 11, "jour": 3}, "#ffc98a", .64, .04, (math.radians(-28), 0, 0), "picture")

if not PORT:  # small frames in the gap between board and cabinet, plus a coat hook
    for z, w, h, m in ((2.78, .24, .32, "#274f5b"), (2.32, .24, .24, "#7c1c29"), (1.9, .24, .3, "#caa24a")):
        x = -.66
        box((x, WALL - .02, z), (w, .03, h), "walnutv", .008)
        box((x, WALL - .037, z), (w - .05, .006, h - .05), "paper", 0)
        pic = Mat("pic" + m, m, .7)
        box((x, WALL - .041, z - .012), (w - .1, .004, h - .12), pic, 0)
        ball((x + .02, WALL - .043, z + .01), .03, "paper", (1, .05, 1))

# ---------------------------------------------------------------- lamps
use("people")
LAMPS = [(-1.2, 1.5, 2.72), (1.2, 1.5, 2.72)] if PORT else [(-.12, 1.0, 2.9), (1.45, 1.0, 2.98), (3.02, 1.0, 2.9)]
for i, (x, y, z) in enumerate(LAMPS):
    lathe((x, y, z), [(.265, 0), (.262, .012), (.235, .085), (.17, .155), (.085, .195), (.045, .205), (.045, .235)], "enamel", seg=80)
    lathe((x, y, z), [(.258, .003), (.229, .082), (.165, .149), (.08, .189), (0, .192)], "enamelin", seg=80)
    torus((x, y, z), .263, .006, "brass")
    lathe((x, y, z + .225), [(.05, 0), (.052, .012), (.036, .03), (.03, .085), (.018, .1), (0, .1)], "brass")
    tube([(x, y, z + .3), (x, y, 5.8)], .008, "black")
    ball((x, y, z + .065), .048, "bulb", (1, 1, 1.15))
    light("POINT", (x, y, z + .0), {"soir": 30, "jour": 5}, "#ffc78c", .05, name="lamp")
    MARK[f"lamp{i}"] = ((x, y, z), .5, .1, 0)


# ---------------------------------------------------------------- customers
def hair_mat(name, dark, light_):
    m = Mat(name, dark, .4, Coat_Weight=.2, Coat_Roughness=.3)
    g = m.n.new("ShaderNodeTexGradient")
    g.gradient_type = "RADIAL"
    m.l.new(m.coords((1, 1, 1)), g.inputs["Vector"])
    t = m.n.new("ShaderNodeTexNoise")
    t.noise_dimensions = "1D"
    k = m.n.new("ShaderNodeMath")
    k.operation = "MULTIPLY"
    k.inputs[1].default_value = 1
    m.l.new(g.outputs["Fac"], k.inputs[0])
    m.l.new(k.outputs[0], t.inputs["W"])
    for a, v in (("Scale", 60), ("Detail", 4), ("Roughness", .55)):
        t.inputs[a].default_value = v
    s = t.outputs["Fac"]
    m.link(m.ramp(s, [(.3, dark), (.72, light_)]), "Base Color")
    return m.bump(s, .55, .012)


EXPRESSIONS = ("blink", "happy", "sad", "write")
FACE = {k: [] for k in ("neutral",) + EXPRESSIONS}


class Head:
    """Skull and cheeks blended into one surface, with helpers to draw on its front."""

    def __init__(self, c, mat):
        self.c = Vector(c)
        me = bpy.data.meshes.new("head")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=128, v_segments=80, radius=1)
        for v in bm.verts:
            v.co = v.co.normalized() * self.reach(v.co.normalized())
        bm.normal_update()
        self.tree = BVHTree.FromBMesh(bm)
        bm.to_mesh(me)
        add(bpy.data.objects.new("head", me), mat).location = c

    @staticmethod
    def reach(d):
        out = []
        for rad, o in (((.232, .2204, .2459), (0, 0, 0)), ((.1957, .1862, .1634), (0, -.02, -.085))):
            a = sum((d[i] / rad[i]) ** 2 for i in range(3))
            b = sum(-d[i] * o[i] / rad[i] ** 2 for i in range(3))
            k = sum((o[i] / rad[i]) ** 2 for i in range(3)) - 1
            out.append((-b + math.sqrt(b * b - a * k)) / a)
        h = max(0, .05 - abs(out[0] - out[1])) / .05
        return max(out) + h * h * .05 / 4

    def at(self, dx, dz, lift=0.0):
        p = self.tree.ray_cast(Vector((dx, -1, dz)), Vector((0, 1, 0)))
        return self.c + p[0] + p[1] * lift

    def line(self, pts, r, mat, radii=None):
        return tube([self.at(a, b, r * .35) for a, b in pts], r, mat, radii)

    def patch(self, pts, mat, lift):
        """A flat shape laid on the skin."""
        cx, cz = (sum(q[i] for q in pts) / len(pts) for i in (0, 1))
        n, v, f = len(pts), [], []
        for t in (1, .75, .5, .25):
            v += [self.at(cx + (a - cx) * t, cz + (b - cz) * t, lift) for a, b in pts]
        v.append(self.at(cx, cz, lift))
        for j in range(3):
            f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
        f += [(3 * n + i, 3 * n + (i + 1) % n, 4 * n) for i in range(n)]
        me = bpy.data.meshes.new("patch")
        me.from_pydata(v, [], f)
        return add(bpy.data.objects.new("patch", me), mat)


def features(H, brow, w):
    """Eyes, brows and mouth for every expression; only one set is rendered at a time."""
    def eyes(dz=0):
        out = []
        for s in (-1, 1):
            p = H.at(s * .083, .012 + dz, .004)
            out += [ball(p, .0235, "eye", (.92, .5, 1.28)), ball(p + Vector((.007, -.0125, .013)), .0052, "white")]
        return out

    def lids(bend, dz=0):
        return [H.line([(s * .083 + a * .027, .006 + dz + bend * (1 - a * a)) for a in (-1, -.5, 0, .5, 1)], .006, "black", [.5, 1, 1.1, 1, .5])
                for s in (-1, 1)]

    def brows(inner, mid, outer):
        return [H.line([(s * .05, inner), (s * .09, mid), (s * .126, outer)], .0085, brow, [.8, 1.15, .5]) for s in (-1, 1)]

    def mouth(w, bend, dz=-.102):
        return [H.line([(a * w, dz - bend * (1 - a * a)) for a in (-1, -.5, 0, .5, 1)], .006, "tongue", [.5, 1, 1.1, 1, .5])]

    def laugh():
        W_, D = w * 1.05, .052
        top = [(W_ * (1 - i / 6), -.1 - .006 * (1 - (1 - i / 6) ** 2)) for i in range(13)]
        low = [(-W_ * math.cos(math.pi * i / 16), -.1 - D * math.sin(math.pi * i / 16) ** .8) for i in range(1, 16)]
        teeth = [(a * .86, b - .001) for a, b in top] + [(-W_ * .8 + i * W_ * .4, -.117) for i in range(5)]
        lick = [(W_ * .5 * math.cos(math.tau * i / 20), -.139 + .0095 * math.sin(math.tau * i / 20)) for i in range(20)]
        return [H.patch(top + low, "tongue", .0015), H.patch(teeth, "white", .003), H.patch(lick, "lips", .003)]

    FACE["neutral"] += eyes() + brows(.082, .094, .08) + mouth(w, .026)
    FACE["blink"] += lids(-.011) + brows(.079, .09, .076) + mouth(w, .026)
    FACE["happy"] += lids(.02) + brows(.094, .11, .094) + laugh()
    FACE["sad"] += eyes(-.004) + brows(.104, .096, .07) + mouth(w * .72, -.02, -.128)
    FACE["write"] += eyes(-.016) + brows(.074, .086, .078) + mouth(w * .42, .003, -.116)


def express(k):
    for n, obs in FACE.items():
        for o in obs:
            o.hide_render = n != k


def person(name, x, sk, top_mat, slate_deg, brow, lean=0.0, collar=None, grin=.05):
    """Shared figure: torso, head, face, arms, and hands on the slate's frame."""
    y, hz = 1.3, 2.0
    S = skin("skin_" + name, *sk)
    B = Mat("blush_" + name, sk[1], .6, Subsurface_Weight=.2, Subsurface_Scale=.03)
    lathe((x, y, .85), [(0, 0), (.3, 0), (.315, .2), (.325, .5), (.318, .66), (.27, .76), (.17, .82), (.1, .85), (.085, .87)],
          top_mat, (1, .68, 1), smooth_levels=1)
    lathe((x, y - .005, 1.66), [(.088, 0), (.078, .06), (.078, .2)], S)
    if collar:
        lathe((x, y - .005, 1.685), [(.098, -.03), (.112, .0), (.112, .055), (.1, .078), (.088, .06)], collar, smooth_levels=1)
    hx = x + lean
    H = Head((hx, y, hz), S)
    features(H, brow, grin)
    MARK["face_" + name] = ((hx, y - .2, hz - .02), .37, .33, 0)
    for s in (-1, 1):
        ball((hx + s * .23, y + .01, hz - .03), .047, S, (.55, .8, 1.1))
        ball((hx + s * .132, y - .178, hz - .068), .036, B, (1.1, .32, .78), (0, 0, s * .6))
    ball((hx, y - .235, hz - .035), .032, S, (1.02, .95, .9))
    # slate, held behind the edge of the bar
    sw, sh, sc = .46, .29, (x, .93, 1.325)
    at_ = board("slate_" + name, sc, sw, sh, slate_deg, .032, .03)
    for s in (-1, 1):
        h = Vector(at_(s * (sw / 2 + .032), -.02, .015))
        sh_ = Vector((x + s * .215, y, 1.575))
        el = Vector((x + s * .395, y - .13, 1.27))
        tube([sh_, (sh_ + el) / 2 + Vector((s * .035, 0, .03)), el, h + Vector((s * .035, .06, 0))], .074, top_mat, [1.3, 1.14, .98, .72])
        ball(h + Vector((s * .022, .02, 0)), .05, S, (.82, .8, 1.05))
        for k in range(4):
            p = h + Vector((0, 0, .042 - k * .027))
            tube([p + Vector((s * .03, .0, 0)), p + Vector((s * .008, -.037, 0)), p + Vector((-s * .03, -.034, -.002))],
                 .0125, S, [1, 1.05, .9])
    return hx, y, hz, H


# Lea: auburn bob, striped jersey
stripes = cloth("stripes", "#efe6d2", 90)
w = stripes.n.new("ShaderNodeTexWave")
w.bands_direction, w.wave_profile = "Z", "SIN"
w.inputs["Scale"].default_value = 4.4
stripes.l.new(stripes.coords((1, 1, 1)), w.inputs["Vector"])
r = stripes.ramp(w.outputs["Fac"], [(.6, "#efe6d2"), (.64, "#1b2f4a")])
stripes.link(r, "Base Color")
auburn = hair_mat("auburn", "#5a1f0b", "#b4521d")
x, y, z, H = person("lea", CX - GAP, ("#e2a27c", "#d5705a"), stripes, -5, auburn, .01)
shell((x, y + .012, z + .015), (.274, .268, .282), lambda a, b, c: c > -.72 and not (b < -.12 and c < .33 and abs(a) < .86), auburn, .04)
for s in (-1, 1):
    tube([(x + s * .225, y - .06, z + .13), (x + s * .262, y - .075, z - .04), (x + s * .232, y - .1, z - .2)], .05, auburn, [.7, 1.05, .55])

# Tom: beret, round brass glasses, short beard, roll-neck
cream = cloth("cream", "#d9c7a0", 60)
black_hair = hair_mat("blackhair", "#0b0705", "#2c1c14")
x, y, z, H = person("tom", CX, ("#94583a", "#a84f38"), cream, 3, black_hair, 0, cream, .056)
shell((x, y + .012, z), (.247, .237, .262), lambda a, b, c: (c > .1 and b > -.45) or (b > .05 and c > -.5), black_hair, .022)
random.seed(3)
for i in range(2600):  # beard and sideburns: tight curls, evenly spread on a spiral
    zz = 1 - 2 * (i + .5) / 2600
    a, q = (i * 2.399963) % math.tau - math.pi, math.sqrt(1 - zz * zz)
    d = Vector((q * math.sin(a), -q * math.cos(a), zz))
    p, a = d * Head.reach(d), abs(a)
    t = min(1, max(0, (a - .3) / .85))
    if a < 1.75 and p.z < -.172 + .2 * t * t * (3 - 2 * t) + random.uniform(-.004, .004):
        ball(H.c + p * 1.012, random.uniform(.0115, .015), black_hair, seg=10)
felt = Mat("felt", "#8a1a2e", .95, Sheen_Weight=.6, Sheen_Roughness=.4)
felt.bump(felt.noise((1, 1, 1), 120, 5), .35, .004)
lathe((x + .015, y + .02, z + .145), [(.2, 0), (.222, .018), (.215, .035), (.29, .07), (.315, .105), (.28, .145), (.16, .172), (.03, .18), (0, .18)],
      felt, rot=(math.radians(-7), math.radians(9), 0), smooth_levels=1)
tube([(x + .045, y + .02, z + .315), (x + .05, y + .02, z + .355)], .009, felt)
for s in (-1, 1):
    torus((x + s * .086, y - .236, z + .012), .064, .0065, "brass", (math.pi / 2, 0, 0))
    tube([(x + s * .15, y - .232, z + .02), (x + s * .228, y - .12, z + .025), (x + s * .238, y + .0, z + .01)], .0055, "brass")
tube([(x - .024, y - .238, z + .018), (x, y - .246, z + .028), (x + .024, y - .238, z + .018)], .0055, "brass")

# Ines: black hair in a bun, rust cardigan, gold earrings
rust = cloth("rust", "#a8401a", 60)
ink = hair_mat("ink", "#0d0908", "#2a1a16")
x, y, z, H = person("ines", CX + GAP, ("#c4835a", "#b9553f"), rust, -3, ink, -.01, cloth("teal", "#1d5a5c", 90), .053)
shell((x, y + .016, z + .01), (.255, .25, .268), lambda a, b, c: (b > -.1 and c > -.62) or c > .46 + .5 * abs(a - .25) * (a < .25) + .12 * (a > .25), ink, .03)
ball((x + .01, y + .05, z + .325), .105, ink, (1.1, 1, .92), seg=48)
torus((x + .01, y + .045, z + .258), .07, .017, felt)
for s in (-1, 1):
    torus((x + s * .238, y - .02, z - .115), .03, .0055, "brass", (math.pi / 2, 0, .3))

# ---------------------------------------------------------------- the bar
use("bar")
TOP = 1.1
box((0, .52, TOP - .03), (9, .66, .06), "zinc", .022)
box((0, .235, TOP - .075), (9, .09, .05), "zinc", .02)
box((0, .56, .35), (9, .5, 1.4), "wine", 0)
for i in range(-5, 6):
    x = i * .94 + (0 if PORT else .28)
    for dx in (-.39, .39):
        box((x + dx, .3, .42), (.035, .03, .92), "wine", .012)
    for zz in (-.02, .87):
        box((x, .3, zz), (.8, .03, .035), "wine", .012)
    box((x, .305, .42), (.6, .02, .74), "wine", .01)
    box((x + .47, .285, .42), (.08, .06, 1.1), "wine", .015)
    lathe((x + .47, .245, .9), [(0, 0), (.03, 0), (.026, .012), (0, .02)], "brass", rot=(math.pi / 2, 0, 0))
tube([(-4.4, .12, .2), (4.4, .12, .2)], .028, "brass")
box((0, 1.0, -.36), (12, 14, .02), Mat("floor", "#2a1710", .4), 0)


def cup(x, y):
    lathe((x, y, TOP), [(0, .004), (.045, .004), (.075, .014), (.078, .018), (.045, .012), (0, .011)], "white")
    lathe((x, y, TOP + .012), [(0, 0), (.024, 0), (.026, .006), (.04, .035), (.043, .062), (.0405, .062), (.037, .035), (0, .012)], "white")
    lathe((x, y, TOP + .06), [(0, 0), (.0405, 0)], "coffee")
    torus((x + .052, y, TOP + .046), .016, .0045, "white", (math.pi / 2, 0, 0))
    tube([(x - .06, y - .055, TOP + .022), (x + .03, y - .06, TOP + .02)], .004, "brass")


def candle(x, y, z, h=.1):
    MARK["flame_" + current] = ((x, y, z + h + .065), .1, .1, 0)
    lathe((x, y, z), [(0, 0), (.05, 0), (.052, .008), (.03, .014), (.026, .035), (.032, .04), (.02, .041)], "brass")
    lathe((x, y, z + .035), [(0, 0), (.019, 0), (.019, h), (.015, h + .004), (0, h - .002)], "wax")
    tube([(x, y, z + h + .03), (x + .001, y, z + h + .046)], .0015, "black")
    lathe((x, y, z + h + .042), [(0, 0), (.006, .008), (.0075, .018), (.004, .035), (0, .052)], "flame")
    light("POINT", (x, y - .02, z + h + .09), {"soir": 1.5, "jour": .6}, "#ff9d42", .015, name="candle")


def steam_at(name, x, y, zz):
    MARK[name] = ((x, y, zz), .1, .1, 0)


if PORT:
    tumbler(-.42, .45, TOP, 1.15)
    tumbler(.43, .5, TOP, 1.15, "redwine", False)
    cup(.2, .36)
    steam_at("steam0", .2, .36, TOP + .08)
    candle(-.95, .42, TOP)
else:
    mid = GAP / 2
    tumbler(CX - mid - .04, .5, TOP, 1.35)
    stem_glass(CX - mid + .09, .42, TOP, 1.15, "redwine")
    tumbler(CX + mid + .05, .5, TOP, 1.35)
    cup(CX + mid - .1, .38)
    steam_at("steam0", CX + mid - .1, .38, TOP + .08)
    # beer tap
    tx = -.5
    lathe((tx, .55, TOP), [(0, 0), (.085, 0), (.088, .015), (.05, .035), (.04, .06), (.038, .3), (.05, .32), (.05, .35), (.03, .37), (.03, .4), (.045, .43), (.03, .465), (0, .475)], "brass")
    tube([(tx, .52, TOP + .29), (tx, .43, TOP + .3), (tx, .39, TOP + .27), (tx, .385, TOP + .22)], .014, "brass")
    tube([(tx, .5, TOP + .33), (tx, .46, TOP + .4)], .008, "brass")
    lathe((tx, .465, TOP + .385), [(0, 0), (.012, 0), (.02, .05), (.017, .1), (0, .112)], "black", rot=(math.radians(25), 0, 0))
    tumbler(tx - .22, .42, TOP, 1.25, None)
    cup(-1.05, .42)
    steam_at("steam1", -1.05, .42, TOP + .08)
    candle(-1.55, .5, TOP, .08)
    # lemons in a bowl
    bx = -2.25
    lathe((bx, .52, TOP), [(0, .006), (.05, 0), (.055, .012), (.1, .05), (.14, .095), (.134, .097), (.095, .058), (.04, .022), (0, .02)], "white")
    for dx, dy, dz, a in ((-.05, 0, .085, .3), (.045, -.035, .087, -.4), (.02, .06, .09, 1.2), (0, -.005, .137, .7)):
        lathe((bx + dx, .52 + dy, TOP + dz), [(0, -.056), (.007, -.052), (.02, -.04), (.035, -.015), (.036, .01), (.024, .036), (.009, .05), (0, .055)],
              "lemon", rot=(math.pi / 2, 0, a), smooth_levels=1)
    for i in range(5):  # coasters
        lathe((-2.72 + random.uniform(-.008, .008), .45, TOP + i * .006), [(0, 0), (.055, 0), (.055, .005), (0, .005)], "paper" if i % 2 else LABEL_RED)

# ---------------------------------------------------------------- out-of-focus foreground
use("fore")
if PORT:
    table = (0, -3.9, .12)
else:
    table = (0, -4.7, 1.13)
    lathe(table, [(0, -.03), (1.9, -.03), (1.92, -.015), (1.9, 0), (0, 0)], "marble", (1, .5, 1), seg=96)
    stem_glass(1.02, -4.42, table[2], 1.5, "redwine")
    candle(-1.12, -4.42, table[2], .1)

# ---------------------------------------------------------------- behind the camera, for reflections
use("back")
hidden = []
for xx in (-3.4, 0, 3.4):
    p = box((xx, -10.5, 2.4), (1.9, .05, 2.8), "pane", 0)
    hidden.append(p)
    for k in (-.32, .32):
        hidden.append(box((xx + k, -10.4, 2.4), (.06, .05, 2.8), "black", 0))
    hidden.append(box((xx, -10.4, 2.9), (1.9, .05, .06), "black", 0))
hidden.append(box((0, -10.7, 2), (14, .1, 7), "walnut", 0))
for o in hidden:
    LAYERS["back"].remove(o)
    o.visible_camera = False

# ---------------------------------------------------------------- lights
for z in SHELVES[:-1] + [Z1 - .06]:  # warm strips hidden under each shelf
    light("AREA", (CX, WALL - .28, z - .03), {"soir": 5, "jour": 1.6}, "#ffcb8f", W - .4, .03, (math.radians(22), 0, 0), "strip")
light("AREA", (-1.5, -6.5, 4.2), {"soir": 210, "jour": 190}, "#ffeeda", 4, 2.5, (math.radians(66), 0, math.radians(-10)), "fill")
light("AREA", (-5.2, -2.6, 3.6), {"soir": 60, "jour": 620}, "#ffcf94", 1.6, 2.2, (math.radians(68), 0, math.radians(-58)), "window")
light("AREA", (4.6, .2, 3.4), {"soir": 70, "jour": 50}, "#ffae7a", 1.2, 1.2, (math.radians(62), 0, math.radians(78)), "rim")
world = bpy.data.worlds.new("w")
world.use_nodes = True
scene.world = world


def set_state(s):
    for li, e in STATE_LIGHTS:
        li.energy = e[s]
    M["bulb"].set("Emission Strength", {"soir": 22, "jour": 6}[s])
    M["flame"].set("Emission Strength", {"soir": 30, "jour": 18}[s])
    M["pane"].set("Emission Strength", {"soir": .7, "jour": 5}[s])
    M["pane"].set("Emission Color", rgb({"soir": "#5c7fb0", "jour": "#ffe2b4"}[s]))
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = rgb({"soir": "#3a2a3a", "jour": "#c9b295"}[s])
    bg.inputs["Strength"].default_value = {"soir": .12, "jour": .3}[s]


# ---------------------------------------------------------------- camera and render
cam = bpy.data.cameras.new("cam")
co = bpy.data.objects.new("cam", cam)
scene.collection.objects.link(co)
scene.camera = co
co.rotation_euler = (math.pi / 2, 0, 0)
cam.sensor_fit = "HORIZONTAL"
cam.dof.use_dof = True
cam.dof.focus_distance = 9.2
cam.dof.aperture_fstop = 1.3
if PORT:
    co.location = (0, -8, 2.2)
    cam.lens = 36 * 10.4 / 2.78
    cam.dof.aperture_fstop = 4
    cam.shift_y = .03
    ratio = 844 / 390
else:
    co.location = (0, -8, 1.78)
    cam.lens = 50.5
    cam.shift_y = .042
    ratio = 1700 / 2560  # taller than 16:9, so 16:10 screens keep the full width

r = scene.render
r.engine = "CYCLES"
r.resolution_x, r.resolution_y, r.resolution_percentage = A.width, round(A.width * ratio / 2) * 2, 100
r.film_transparent = True
r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = "PNG", "RGBA", "8"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            break
    except TypeError:
        continue
print("KWIZ device", scene.cycles.device, prefs.compute_device_type)
c = scene.cycles
c.samples, c.use_adaptive_sampling, c.adaptive_threshold = A.samples, True, .015
c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
c.max_bounces, c.transmission_bounces, c.transparent_max_bounces = 12, 10, 8
c.sample_clamp_indirect = 6
c.caustics_reflective = c.caustics_refractive = False
r.use_persistent_data = True
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = .75

os.makedirs(A.out, exist_ok=True)
bpy.context.view_layer.update()
marks = {}
for k, (p, w_, h_, deg) in MARK.items():
    a = world_to_camera_view(scene, co, Vector(p))
    b = world_to_camera_view(scene, co, Vector(p) + Vector((w_, 0, 0)))
    d = world_to_camera_view(scene, co, Vector(p) + Vector((0, 0, h_)))
    marks[k] = dict(x=round(a.x * 100, 3), y=round((1 - a.y) * 100, 3), w=round((b.x - a.x) * 100, 3), h=round((d.y - a.y) * 100, 3), deg=deg)
# Face crops snap to whole pixels, so the sheets line up with the full picture.
RX, RY, crops = r.resolution_x, r.resolution_y, {}
fw, fh = (round(marks["face_tom"][k] / 100 * n / 2) * 2 for k, n in (("w", RX), ("h", RY)))
for n in ("lea", "tom", "ines"):
    m = marks["face_" + n]
    px, py = round(m["x"] / 100 * RX - fw / 2), round(m["y"] / 100 * RY - fh / 2)
    crops[n] = (px, py)
    marks["face_" + n] = dict(x=round((px + fw / 2) / RX * 100, 3), y=round((py + fh / 2) / RY * 100, 3), w=round(fw / RX * 100, 3), h=round(fh / RY * 100, 3), deg=0)
json.dump(marks, open(os.path.join(A.out, A.layout + ".json"), "w"), indent=1)
if A.blend:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(A.out, A.layout + ".blend")))



def faces(s):
    """Render each expression around the heads only, then cut them into one sheet."""
    xs, y0 = [c_[0] for c_ in crops.values()], crops["tom"][1]
    x0, x1 = max(0, min(xs)), min(RX, max(xs) + fw)
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = (x0 + .01) / RX, (x1 + .01) / RX
    r.border_min_y, r.border_max_y = 1 - (y0 + fh - .01) / RY, 1 - (y0 - .01) / RY
    sheet = np.zeros((fh * len(EXPRESSIONS), fw * 3, 4), np.float32)  # rows from the top
    for row, e in enumerate(EXPRESSIONS):
        express(e)
        r.filepath = os.path.abspath(os.path.join(A.out, "strip.tmp.png"))
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(r.filepath)
        iw, ih = img.size
        assert (iw, ih) == (x1 - x0, fh), f"crop is {iw}x{ih}, expected {x1 - x0}x{fh}"
        px = np.empty(iw * ih * 4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(ih, iw, 4)[::-1]
        bpy.data.images.remove(img)
        for col, (cx_, _) in enumerate(crops.values()):
            sheet[row * fh:(row + 1) * fh, col * fw:(col + 1) * fw] = px[:, cx_ - x0:cx_ - x0 + fw]
    os.remove(r.filepath)
    out = bpy.data.images.new("sheet", fw * 3, fh * len(EXPRESSIONS), alpha=True)
    out.pixels.foreach_set(sheet[::-1].ravel())
    out.filepath_raw, out.file_format = os.path.abspath(os.path.join(A.out, f"{A.layout}-{s}-faces.png")), "PNG"
    out.save()
    r.use_border = r.use_crop_to_border = False
    express("neutral")


express("neutral")
for s in A.states.split(","):
    set_state(s)
    for layer in A.layers.split(","):
        # Hidden layers still cast shadows and reflections, so the layers fit together.
        for k, obs in LAYERS.items():
            for o in obs:
                o.visible_camera = layer in ("all", k) or (layer, k) == ("faces", "people")
        if layer == "faces":
            faces(s)
            continue
        r.filepath = os.path.abspath(os.path.join(A.out, f"{A.layout}-{s}-{layer}.png"))
        bpy.ops.render.render(write_still=True)
        print("KWIZ rendered", r.filepath)
