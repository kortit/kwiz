"""Tournée générale: the night bar, one script for every room of the game.

    pip install bpy==5.3.1
    python art/tournee/scene.py MODE OUT.png WIDTH SAMPLES

Modes: accueil, cave, douze (12 players), palmares, mobile (portrait home), mrep (portrait answers).
Add -vide to accueil, cave or mobile for the same picture with empty bottles: the page lays the full
picture over the empty one and cuts it at the level each theme has reached.
"RECT name [left, top, right, bottom]" lines give the screen position (0 to 1) of what the page draws on.
"""
from materials import *
full=not mode.endswith('-vide'); M=mode.replace('-vide',''); PORT=M in('mobile','mrep')
random.seed(3)
if PORT: S.render.resolution_x=780; S.render.resolution_y=1688
world('#2a3a3a',.12); camera((0,-11.5,2.35),(0,0,2.35),42)
import bpy_extras; bpy.context.view_layer.update()
GR=mat('#17484a',.9,0,var=.05,bscale=3); GD=mat('#12383a',.6,.2); BR=mat('#b8893f',.22,metal=1)
WN=grain('walnut',['#1c0e08','#3a1f12','#5a3420'],(1,9,9),.3,.6,.15); WV=grain('walnutv',['#1c0e08','#341b10','#4e2c1a'],(9,9,1),.32,.6,.15)
AMB=mat('#d58a2a',.05,.6,trans=.45,emit=.12)
box((0,2.2,2),(30,.1,20),GR,0)
def panel(x,z,w,h):
    for q,t in((0,.05),(.12,.022)):
        hh=h-2*q; ww=w-2*q
        for s_ in(-1,1): box((x+s_*ww/2,2.12,z),(t,.06,hh),BR if q else GD,.008); box((x,2.12,z+s_*hh/2),(ww,.06,t),BR if q else GD,.008)
def bar(dz=0):
    box((0,0,.35+dz),(30,1.1,1.75),WV,.02); box((0,-.05,1.3+dz),(30,1.5,.13),grain('marble',['#2a2e2c','#343937','#6a706c','#2d3130'],(1,1,1),.1,1,0,1.2,3),.04)
    box((0,-.62,1.1+dz),(30,.05,.05),BR,.01); box((0,-.62,-.5+dz),(30,.05,.05),BR,.01)
    light((0,-6,-1.5+dz),(0,0,.4+dz),330,16,'#ffd9b0')
def lamp(x,z,p,s=1,wall=1):
    k=lambda P:[(r*s,q*s) for r,q in P]
    tube([(x,-.1,z+.4*s),(x,-.1,12)],.014*s,mat('#0a0a0a',.5)); cyl((x,-.1,z+.36*s),.06*s,.16*s,BR,.01)
    ring(k([(.46,0),(.455,.03),(.36,.18),(.12,.31),(.07,.34),(.07,.32),(.12,.29),(.34,.16),(.44,.02)]),mat('#1b5144',.18,1),(x,-.1,z)); ring(k([(.462,-.005),(.47,.015),(.462,.035)]),BR,(x,-.1,z))
    sph((x,-.1,z+.06*s),.11*s,mat('#ffd9a0',.3,emit=14*p) if p else mat('#3d3a34',.15,1))
    if p: spot((x,-.1,z-.09*s),(x,-.1,0),900*p,1.75,'#ffc885',.9); 
    if p and wall: spot((x,-.3,z-.09*s),(x,2.2,z-1.9),300*p*wall,1.5,'#ffc27a',1,.15)
GL=glassm('#e4efe8',.02)
def flask(i,x,y,z,h,sh):
    # five silhouettes, all with a straight body so that the level reads clearly
    r=h*[.17,.19,.155,.2,.175][sh%5]; b=[.60,.52,.64,.5,.56][sh%5]; n=h*.05
    lathe([(r*.9,0),(r,.02),(r,h*b),(r*.8,h*(b+.07)),(n*1.1,h*(b+.16)),(n,h*.93),(n*1.35,h*.94),(n*1.35,h*.98)],GL,(x,y,z),seg=48,sub=1)
    cyl((x,y,z+h*1.0),n*1.1,h*.1,mat('#8b6a45',.8),.006,seg=24)
    if full: cyl((x,y,z+.035+h*b*.5-.02),r*.9,h*b-.03,AMB,.015,seg=48)
    where('b%d'%i,x-r,z+.02,x+r,z+h*b,y-r)
def shelf(x,z,w): box((x,1.85,z-.04),(w,.6,.08),WN,.01); box((x,1.54,z-.045),(w,.02,.03),BR,.004)
def glow(x,z,w,p):  # hidden strip behind the bottles
    l=bpy.data.lights.new('g','AREA'); l.shape='RECTANGLE'; l.size=w; l.size_y=.08; l.energy=p; l.color=rgb('#ffb070')[:3]; o=bpy.data.objects.new('g',l); C.objects.link(o); o.location=(x,2.08,z+.06); o.rotation_euler=(pi*.94,0,0)
if M=='accueil':
    for x,w in((0,4.0),(-4.0,3.2),(4.0,3.2)): panel(x,2.98,w,2.85)
    where('left',-5.6,1.55,-2.4,4.4,2.1); where('mid',-2,1.55,2,4.4,2.1); where('right',2.4,1.55,5.6,4.4,2.1)
    shelf(-4.0,2.12,2.86); glow(-4.0,2.12,2.6,8)
    for i in range(4): flask(i,-5.05+i*.7,1.85,2.12,1.12,i)
    bar(); 
    for x in(-3.32,0,3.32): lamp(x,4.5,1)
    wine(-1.8,-.35,1.37,.52,'#4a0a16'); tumbler(1.8,-.35,1.37,.2,.5,'#c98a2c',.7)
    light((0,-9,5),(0,0,1.2),260,6,'#a9c0c4')
if M=='cave':
    for j,(z,n) in enumerate(((3.62,8),(1.95,9))):
        shelf(0,z,11.6); glow(-2.8,z,5.4,20); glow(2.8,z,5.4,20)
        for i in range(n): flask(j*8+i,(i-(n-1)/2)*(1.3 if n==8 else 1.2),1.85,z,1.2,i*2+j)
    box((0,1.7,-.1),(30,.8,2.4),WV,.01); box((0,1.6,1.12),(30,1.1,.09),WN,.02); box((0,1.04,1.12),(30,.02,.03),BR,.004)
    light((0,-8,6),(0,0,3),420,5,'#ffdcae'); light((0,-7,-1),(0,1,.2),230,16,'#ffd9b0')
if M=='palmares':
    panel(0,2.35,10.6,4.7); where('board',-5.3,0,5.3,4.7,2.1)
    for x in(-3.4,0,3.4): spot((x,-1.2,6.6),(x*.9,2.2,2.6),900,1.35,'#ffc27a',1,.2)
    light((0,-9,3),(0,0,2.3),260,6,'#a9c0c4')
if M=='douze':
    panel(0,2.95,10.9,2.75); where('board',-5.45,1.58,5.45,4.32,2.1); bar()
    for i in range(12):
        x=(i-5.5)*.765; ok=i in(0,2,3,6,7,9,11); lamp(x,4.62,.62 if ok else 0,.58,.8); cyl((x,-.35,1.385),.15,.03,mat('#e8dfc9',.9),.006)
        tumbler(x,-.35,1.4,.125,.36,'#c98a2c' if ok else None,.75); where('p%d'%i,x-.38,0,x+.38,1,-.62)
    light((0,-9,5),(0,0,1.2),260,6,'#a9c0c4')
if PORT:
    if M=='mobile':
        panel(0,4.6,4.75,2.95); shelf(0,.42,4.9); glow(0,.42,4.5,12)
        for i in range(4): flask(i,(i-1.5)*1.22,1.85,.42,1.35,i)
        bar(-1.42); where('panel',-2.37,3.12,2.37,6.07,2.1); where('bar',-2,-1.9,2,-.3,-.62)
        lamp(0,6.3,1.3); spot((0,-3,6),(0,2.2,1),500,1.1,'#ffc27a',1,.3)
    else:
        lamp(0,6.1,1.3); spot((0,-3,6),(0,2.2,2),260,1.4,'#ffc27a',1,.3)
    light((0,-9,5),(0,0,1.2),200,6,'#a9c0c4')
out(844/390 if PORT else 5/8)
