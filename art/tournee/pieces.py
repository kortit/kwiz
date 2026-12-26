"""Lampo's room in separate transparent pieces, which the page puts together for 1 to 12 players.

    python art/tournee/pieces.py PIECE OUT.png WIDTH SAMPLES

Pieces: wall, bottles (the shelves in front of the wall), tap, cup, candle, counter, lamp-on, lamp-off, and glass0 to glass3, each also with -empty.
art/tournee/build.sh renders them all and writes the pictures of the site.
"""
from materials import *
import materials
name = mode; full = not name.endswith('-empty'); name = name.replace('-empty', '')
BR = mat('#c0934a', .2, metal=1)
RATIO = {'wall': 5/8, 'bottles': 5/8, 'counter': 900/2560, 'tap': 1.3, 'cup': .7, 'candle': 1.5, 'lamp-on': .8, 'lamp-off': .8}.get(name, 1.25)
S.render.resolution_x = 1600; S.render.resolution_y = round(1600 * RATIO)
world('#2a3a3a', .12)
if name != 'wall': S.render.film_transparent = True

def close(z, width):
    """A camera straight in front of a small object, `width` metres across."""
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); C.objects.link(o); S.camera = o
    o.location = (0, -11.5, z); o.rotation_euler = (pi/2, 0, 0); c.sensor_fit = 'HORIZONTAL'; c.lens = 36 * 11.5 / width

SHELVES = (1.21, 2.78, 4.36)  # keep the lowest one just above the players' glasses
POSTS = [i * 2.9 - 5.8 for i in range(5)]
def strip(z, x, w, power, y, tilt):
    l = bpy.data.lights.new('g', 'AREA'); l.shape = 'RECTANGLE'; l.size = w; l.size_y = .08; l.energy = power; l.color = rgb('#ffb070')[:3]
    o = bpy.data.objects.new('g', l); C.objects.link(o); o.location = (x, y, z); o.rotation_euler = (tilt, 0, 0)

if name == 'wall':
    close(2.35, 9.86); S.camera.data.dof.use_dof = True; S.camera.data.dof.focus_distance = 11.5; S.camera.data.dof.aperture_fstop = .5
    box((0, 2.5, 2), (30, .1, 20), mat('#1f5a50', .9, 0, var=.06, bscale=3, bump=.15), 0)
    for i in range(4):  # one framed panel in each bay
        for k, z in enumerate(SHELVES):
            x = POSTS[i] + 1.45; w, h = 2.3, 1.15; zc = z + .72
            for s_ in (-1, 1): box((x + s_*w/2, 2.43, zc), (.03, .05, h), BR, .006); box((x, 2.43, zc + s_*h/2), (w, .05, .03), BR, .006)
    for z in SHELVES:
        for x in POSTS[:-1]: strip(z + .05, x + 1.45, 2.5, 16, 2.36, pi * .95)
    light((0, -8, 7), (0, 2, 2.4), 260, 7, '#ffe0b4')
if name == 'bottles':
    random.seed(11)
    close(2.35, 9.86); S.camera.data.dof.use_dof = True; S.camera.data.dof.focus_distance = 11.5; S.camera.data.dof.aperture_fstop = .7
    S.cycles.film_transparent_glass = True; S.cycles.film_transparent_roughness = .1
    WN = grain('walnut', ['#1c0e08', '#3a1f12', '#5a3420'], (1, 9, 9), .3, .6, .15); WV = grain('walnutv', ['#1c0e08', '#341b10', '#4e2c1a'], (9, 9, 1), .32, .6, .15)
    for x in POSTS: box((x, 1.9, 2.4), (.16, .5, 9), WV, .02); box((x, 1.64, 2.4), (.03, .03, 9), BR, .008)
    KINDS = [('#a8641c', .55), ('#143a2a', .35), ('#2b1a10', .25), ('#8a4a18', .55), ('#1d4a3c', .4), ('#3a2413', .3)]
    PAPER, CORK, FOIL = mat('#cdbf9f', .85), mat('#8b6a45', .8), mat('#1a1712', .35, .5)
    def bottle(x, z, h, kind, sh):
        r = h * (.13, .165, .12, .185)[sh]; b = (.58, .46, .68, .36)[sh]; n = h * .042; c, t = KINDS[kind]
        lathe([(r*.9, 0), (r, .02), (r, h*b), (r*.78, h*(b+.08)), (n*1.15, h*(b+.2)), (n, h*.93), (n*1.4, h*.94), (n*1.4, h*.98), (.004, h*.98)], mat(c, .07, .8, trans=t), (x, 1.85, z), seg=40, sub=1)
        cyl((x, 1.85, z + h*.98), n*1.25, h*(.09 if sh != 2 else .2), FOIL if sh != 1 else CORK, .006, seg=24)
        ring([(r*1.012, h*b*.25), (r*1.012, h*b*.74)], PAPER if kind != 3 else mat('#23302a', .8), (x, 1.85, z), seg=40)
        if sh % 2 == 0: ring([(r*1.02, h*b*.5), (r*1.02, h*b*.56)], BR, (x, 1.85, z), seg=40)
    for j, z in enumerate(SHELVES):
        box((0, 1.85, z - .04), (13, .62, .08), WN, .01); box((0, 1.53, z - .045), (13, .02, .04), BR, .004)
        for x in POSTS[:-1]:
            strip(z + 1.42, x + 1.45, 2.5, 13, 1.7, 0); strip(z + .02, x + 1.45, 2.5, 5, 2.1, pi)
            n = random.choice((5, 6, 6)); last = None
            for i in range(n):
                if random.random() < .1: continue
                kind = random.choice([k for k in range(6) if k != last]); last = kind
                bottle(x + .42 + i * 2.06 / (n - 1) + random.uniform(-.03, .03), z, random.uniform(.86, 1.12), kind, random.randrange(4))
    light((0, -8, 5), (0, 2, 2.4), 260, 5, '#ffe0b4')
if name in ('tap', 'cup', 'candle'):
    S.cycles.film_transparent_glass = True
    light((0, .4, 4), (0, 0, .5), 230, .6, '#ffd9a0'); light((-3, -4, 2), (0, 0, .4), 150, 1.2, '#ffe6c4'); light((3, -3, 1), (0, 0, .4), 40, 1, '#9fc4c4'); light((2.5, 2, 1.5), (0, 0, .5), 90, 1, '#ffd9a0')
if name == 'tap':
    close(.62, 1.1); S.camera.location.z = 1.3; S.camera.rotation_euler = (pi/2 - math.atan(.68/11.5), 0, 0)
    BK = mat('#100d0a', .15, 1)
    lathe([(.0, 0), (.2, 0), (.2, .03), (.15, .05), (.085, .09), (.07, .16), (.07, .78), (.1, .82), (.1, .9), (.05, .97), (.03, 1.0), (.05, 1.04), (.03, 1.08), (.0, 1.09)], BR, seg=96)
    tube([(-.44, 0, .84), (-.2, 0, .84), (.2, 0, .84), (.44, 0, .84)], .062, BR)
    for x in (-.4, .4): sph((x*1.12, 0, .84), .072, BR)
    for x in (-.33, 0, .33):
        cyl((x, -.09, .84), .034, .14, BR, .006, rot=(pi/2, 0, 0)); tube([(x, -.13, .85), (x, -.19, .84), (x, -.2, .76), (x, -.2, .66)], .022, BR)
        lathe([(.0, 0), (.02, 0), (.02, .05), (.034, .12), (.046, .24), (.036, .3), (.0, .315)], BK, (x, -.15, .885), seg=48); cyl((x, -.15, .89), .028, .03, BR, .004)
    lathe([(.0, 0), (.34, 0), (.34, .025), (.31, .03), (.0, .03)], BR, (0, -.02, -.0), scale=(1.35, .8, 1), seg=96)
if name == 'cup':
    close(.2, 1.1); S.camera.location.z = 1.15; S.camera.rotation_euler = (pi/2 - math.atan(.95/11.5), 0, 0); espresso(0, 0, 0, .55)
if name == 'candle':  # stands close to the camera, so it is out of focus
    close(.42, 1.0); S.camera.data.dof.use_dof = True; S.camera.data.dof.focus_distance = 13; S.camera.data.dof.aperture_fstop = 1.1
    tumbler(0, 0, 0, .24, .62); cyl((0, 0, .2), .17, .24, mat('#a8662c', .5, sss=.3, emit=.12), .02); lathe([(.0, 0), (.03, .03), (.038, .07), (.02, .14), (.0, .2)], mat('#ffd48a', .5, emit=16), (0, 0, .35), seg=32)
    light((0, 0, .5), (0, 0, 0), 3, .1, '#ffa24a')
if name == 'counter':
    close(.55, 9.86)
    WV = grain('walnut', ['#1c0e08', '#341b10', '#4e2c1a'], (9, 9, 1), .32, .6, .15)
    S.camera.location.z = 2.35; S.camera.data.shift_y = -(2.35 + .305) / 9.86
    box((0, 0, -1.6), (30, 1.1, 5.65), WV, .02)
    box((0, -.05, 1.3), (30, 1.5, .13), grain('marble', ['#2a2e2c', '#343937', '#6a706c', '#2d3130'], (1, 1, 1), .1, 1, 0, 1.2, 3), .04)
    box((0, -.62, 1.1), (30, .05, .05), BR, .01)
    for i in range(6): spot(((i-2.5)*1.75, -.3, 4.4), ((i-2.5)*1.75, -.1, 0), 520, 1.75, '#ffc885', .9)
    light((0, -9, 5), (0, 0, 1.2), 260, 6, '#a9c0c4'); light((0, -6, -1.5), (0, 0, .4), 330, 16, '#ffd9b0')
if name.startswith('lamp'):
    on = name == 'lamp-on'; close(.12, 1.1)
    cyl((0, 0, .38), .03, .5, mat('#0b0b0a', .5), .005); cyl((0, 0, .36), .06, .16, BR, .01)
    dome = [(.46 * math.sin(a) ** .8 + .0, .3 * math.cos(a) ** 1.15) for a in [pi/2 - i * (pi/2 - .12) / 24 for i in range(25)]]
    ring(dome + [(r * .97, z - .012) for r, z in dome[::-1]], mat('#23655a', .2, 1), seg=128)
    ring([(.462, -.005), (.47, .015), (.462, .035)], BR, seg=128)
    sph((0, 0, .03), .115, mat('#ffe2b0', .3, emit=9) if on else mat('#8d8778', .15, 1))
    if on: light((0, 0, .02), (0, 0, 1), 26, .2, '#ffc27a')
    light((-2.5, -5, 3), (0, 0, .1), 230 if on else 130, 2, '#ffe6c4'); light((3, -4, .5), (0, 0, .1), 26, 2, '#9fc4c4')
    S.camera.location.z = -.35; S.camera.rotation_euler = (pi/2 + math.atan(.47/11.5), 0, 0)
if name.startswith('glass'):
    close(.42, .8); k = int(name[5])
    S.camera.location.z = 1.35; S.camera.rotation_euler = (pi/2 - math.atan(.93/11.5), 0, 0)
    cyl((0, 0, -.015), .27, .03, mat('#e8dfc9', .9), .006, seg=96)
    AMB, RED, GOLD, RUBY = '#c98a2c', '#5a1020', '#dcb45c', '#9a4520'
    [lambda: tumbler(0, 0, 0, .23, .58, AMB if full else None, .75), lambda: wine(0, 0, 0, .56, RED if full else None),
     lambda: tumbler(0, 0, 0, .19, .78, RUBY if full else None, .8), lambda: wine(0, 0, 0, .5, GOLD if full else None)][k]()
    S.cycles.film_transparent_glass = True; S.cycles.film_transparent_roughness = .1
    light((0, .2, 4), (0, 0, .3), 210, .5, '#ffd9a0'); light((-3, -4, 2), (0, 0, .3), 120, 1.5, '#ffe6c4'); light((2.5, 2, 1.2), (0, 0, .3), 60, 1, '#ffd9a0'); light((3, -3, 1), (0, 0, .3), 22, 1, '#9fc4c4')
S.render.image_settings.color_mode = 'RGBA' if name != 'wall' else 'RGB'
out(RATIO)
