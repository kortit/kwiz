"""Lampo's room in separate transparent pieces, which the page puts together for 1 to 12 players.

    python art/tournee/pieces.py PIECE OUT.png WIDTH SAMPLES

Pieces: wall, counter, lamp-on, lamp-off, and glass0 to glass3, each also with -empty.
art/tournee/build.sh renders them all and writes the pictures of the site.
"""
from materials import *
import materials
name = mode; full = not name.endswith('-empty'); name = name.replace('-empty', '')
BR = mat('#c0934a', .2, metal=1)
RATIO = {'wall': 5/8, 'counter': 900/2560, 'lamp-on': .8, 'lamp-off': .8}.get(name, 1.25)
S.render.resolution_x = 1600; S.render.resolution_y = round(1600 * RATIO)
world('#2a3a3a', .12)
if name != 'wall': S.render.film_transparent = True

def close(z, width):
    """A camera straight in front of a small object, `width` metres across."""
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); C.objects.link(o); S.camera = o
    o.location = (0, -11.5, z); o.rotation_euler = (pi/2, 0, 0); c.sensor_fit = 'HORIZONTAL'; c.lens = 36 * 11.5 / width

if name == 'wall':
    close(2.35, 9.86)
    box((0, 2.2, 2), (30, .1, 20), mat('#17484a', .9, 0, var=.06, bscale=3, bump=.25), 0)
    light((0, -8, 7), (0, 2, 2.4), 420, 7, '#ffe0b4'); light((-7, -5, 1), (-3, 2, 1), 60, 5, '#9fc4c4')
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
