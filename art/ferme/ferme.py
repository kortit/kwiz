import os
from slib import *
import lib
SC=os.environ['SC']
def fuse(parts,m,vox=.026,it=14):
    """parts: chains of (x,y,z,r) joined into one smooth sculpted body"""
    b=bmesh.new()
    for ch in parts:
        P=[(Vector(p[:3]),p[3]) for p in ch]
        if len(P)==1: P=P*2
        for (a,ra),(c,rc) in zip(P,P[1:]):
            n=max(1,int((c-a).length/(min(ra,rc)*.14)))
            for i in range(n+1):
                t=i/n; q=a.lerp(c,t); r=ra+(rc-ra)*t
                bmesh.ops.create_icosphere(b,subdivisions=2 if r<.2 else 3,radius=r,matrix=Matrix.Translation(q))
    me=bpy.data.meshes.new('f'); b.to_mesh(me); b.free(); o=put(me,m)
    x=o.modifiers.new('r','REMESH'); x.mode='VOXEL'; x.voxel_size=vox; x.use_smooth_shade=True
    y=o.modifiers.new('s','SMOOTH'); y.factor=.5; y.iterations=it; return o
def pair(f): return [f(1),f(-1)]
def legs(xs,y,z,r0,r1,h=.05,knee=.0): return [[(x,s*y,z,r0),(x+knee,s*y,z*.5,r1*1.05),(x,s*y,h+r1,r1)] for x in xs for s in(1,-1)]
def cow(M,A=None):
    A=A or M; o=[fuse([[(-.72,0,1.22,.40),(0,0,1.2,.45),(.72,0,1.25,.41)],[(-.7,0,1.35,.34),(-1.12,0,1.62,.23)],[(-1.12,0,1.68,.22),(-1.35,0,1.52,.18),(-1.56,0,1.36,.16)],[(.42,0,.86,.19)],*legs((-.68,.7),.22,.95,.17,.09)],M)]
    o+=[fuse([[(1.08,0,1.5,.05),(1.2,0,1.3,.035),(1.22,0,.85,.035)],[(1.22,0,.78,.07),(1.22,0,.62,.05)]],M,.018,3)]
    o+=pair(lambda s:sph((-1.08,s*.34,1.72),(.09,.2,.07),A,(s*.35,0,0))); o+=pair(lambda s:tube([(-1.12,s*.13,1.86),(-1.12,s*.3,1.94),(-1.16,s*.33,2.1)],.045,A,radii=[1,.8,.25])); return o
def pig(M,A=None):
    o=[fuse([[(-.5,0,.82,.40),(0,0,.82,.45),(.52,0,.86,.41)],[(-.75,0,.95,.34),(-1.0,0,.92,.28),(-1.22,0,.84,.17)],*legs((-.5,.52),.22,.55,.16,.095)],M)]
    o+=[cyl((-1.38,0,.82),.15,.12,M,.03,(0,pi/2-.1,0))]; o+=pair(lambda s:put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=24,radius1=.17,radius2=.02,depth=.34)),M,(-.98,s*.2,1.27),(s*-.35,-.5,0),(1,.45,1)))
    o+=[tube([(.9+.03*k+.0,.09*math.cos(k*1.3),1.0+.09*math.sin(k*1.3)+.015*k) for k in range(11)],.032,M)]; return o
def rooster(M,A=None):
    A=A or M; o=[fuse([[(.32,0,.98,.27),(-.1,0,.9,.35),(-.28,0,.98,.3)],[(-.28,0,1.1,.27),(-.45,0,1.45,.17),(-.5,0,1.68,.15)],*[[(-.02,s*.14,.7,.14),(-.02,s*.14,.45,.055)] for s in(1,-1)]],M)]
    for k in range(7):
        a=1.25-k*.24; L=1.0-.05*abs(k-2); p=[(.38,0,1.05),(.38+.45*L*math.cos(a),(k%3-1)*.05,1.05+.62*L*math.sin(a)),(.45+.95*L*math.cos(a-.25),(k%3-1)*.09,1.05+.8*L*math.sin(a-.12)),(.5+1.12*L*math.cos(a-.65),(k%3-1)*.1,1.0+.85*L*math.sin(a-.55))]
        q=tube(p,.1,M,radii=[.8,1.15,.9,.15]); q.scale=(1,.55,1); o.append(q)
    o+=[fuse([[(-.56+i*.085,0,1.83+[.03,.09,.08,.02][i],.062)] for i in range(4)]+[[(-.56,0,1.8,.05),(-.32,0,1.76,.05)]],A,.015,2),fuse([[(-.6,0,1.56,.05),(-.6,0,1.45,.06)]],A,.015,2)]
    o+=[put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=20,radius1=.065,radius2=.005,depth=.2)),A,(-.72,0,1.66),(0,-pi/2-.15,0))]
    o+=[sph((.06,s*.31,.95),(.33,.07,.2),M,(0,.25,0)) for s in(1,-1)]
    for s in(1,-1):
        o.append(tube([(-.02,s*.14,.5),(-.02,s*.14,.05)],.03,A)); o+=[tube([(-.02,s*.14,.05),(-.02-.2*math.cos(t),s*.14+.2*math.sin(t),.025)],.024,A) for t in(-.5,0,.5,pi)]
    return o
def horse(M,A=None):
    A=A or M; o=[fuse([[(-.62,0,1.45,.36),(0,0,1.42,.36),(.62,0,1.48,.38)],[(-.68,0,1.6,.32),(-1.0,0,2.05,.2),(-1.1,0,2.25,.17)],[(-1.1,0,2.28,.17),(-1.32,0,2.08,.13),(-1.5,0,1.88,.105)],*legs((-.6,.66),.19,1.2,.18,.075)],M)]
    o+=[fuse([[(-.62,0,1.98,.09),(-.82,0,2.22,.09),(-1.0,0,2.44,.07),(-1.16,0,2.44,.05)],[(-.7,0,1.8,.08),(-.62,0,1.98,.09)]],A,.018,3),fuse([[(.94,0,1.72,.07),(1.12,0,1.5,.1),(1.16,0,1.1,.09),(1.13,0,.75,.03)]],A,.018,3)]
    o+=pair(lambda s:put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=20,radius1=.06,radius2=.01,depth=.22)),M,(-1.05,s*.09,2.5),(0,.15,0))); return o
def sheep(M,A=None,seed=1,n=190,wool=None):
    A=A or M; rg=random.Random(seed); o=[]; me=bm(lambda b:bmesh.ops.create_icosphere(b,subdivisions=3,radius=1))
    for p in me.polygons: p.use_smooth=True
    me.materials.append(M); G=pi*(3-math.sqrt(5))
    o.append(sph((0,0,.92),(.66,.44,.43),M))
    for i in range(n):
        z=1-2*(i+.5)/n; r=math.sqrt(1-z*z); a=i*G; q=bpy.data.objects.new('w',me); C.objects.link(q); q.location=(.68*r*math.cos(a),.46*r*math.sin(a),.92+.45*z); s=rg.uniform(.085,.15); q.scale=(s,)*3; q.location+=Vector((rg.uniform(-.045,.045),rg.uniform(-.045,.045),rg.uniform(-.045,.045))); o.append(q)
    for i in range(16):
        q=bpy.data.objects.new('w',me); C.objects.link(q); a=i*G; q.location=(-.66+.1*math.cos(a),.13*math.sin(a),1.36+.04*(i%3)); q.scale=(.075,)*3; o.append(q)
    o+=[fuse([[(-.66,0,1.2,.17),(-.82,0,1.08,.14),(-.95,0,.96,.105)],*legs((-.36,.36),.2,.6,.075,.058)],A,.02,4)]
    o+=pair(lambda s:sph((-.66,s*.24,1.2),(.055,.13,.045),A,(s*-.3,0,0))); return o
def duck(M,A=None):
    A=A or M; o=[fuse([[(.45,0,.62,.14),(.2,0,.48,.29),(-.15,0,.45,.33),(-.35,0,.52,.25)],[(-.36,0,.6,.2),(-.44,0,.95,.12),(-.46,0,1.1,.17)]],M,.02,5)]
    o+=[sph((-.68,0,1.06),(.15,.09,.04),A,(0,-.1,0))]; o+=[sph((.1,s*.29,.55),(.3,.06,.15),M,(0,-.2,0)) for s in(1,-1)]
    for s in(1,-1): o+=[cyl((-.02,s*.13,.09),.03,.16,A,0),sph((-.1,s*.13,.02),(.14,.09,.02),A)]
    return o
def grp(obs,loc,rz=0,s=1,rot=None):
    e=bpy.data.objects.new('e',None); C.objects.link(e)
    for q in obs: q.parent=e
    e.location=loc; e.rotation_euler=rot or(0,0,rz); e.scale=(s,)*3; return e
Z={'cow':cow,'pig':pig,'rooster':rooster,'horse':horse,'sheep':sheep,'duck':duck}
def spots(c0,c1,ro,coat=0):
    G_=bpy.data.materials.new('spots'); G_.use_nodes=True; n,l=G_.node_tree.nodes,G_.node_tree.links; b=next(x for x in n if x.type=='BSDF_PRINCIPLED'); t=n.new('ShaderNodeTexCoord'); z=n.new('ShaderNodeTexNoise'); z.inputs['Scale'].default_value=1.7; z.inputs['Detail'].default_value=1; r=n.new('ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.50; e[1].position=.515; e[0].color=c0; e[1].color=c1; l.new(t.outputs['Object'],z.inputs[0]); l.new(z.outputs[0],r.inputs[0])
    w=n.new('ShaderNodeTexNoise'); w.inputs['Scale'].default_value=1.6; w.inputs['Detail'].default_value=8; mp=n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(.7,5,5); l.new(t.outputs['Object'],mp.inputs[0]); l.new(mp.outputs[0],w.inputs[0]); h=n.new('ShaderNodeHueSaturation'); q=n.new('ShaderNodeMapRange'); q.inputs['To Min'].default_value=.7 if coat else 1; q.inputs['To Max'].default_value=1.25 if coat else 1; l.new(w.outputs[0],q.inputs['Value']); l.new(q.outputs[0],h.inputs['Value']); l.new(r.outputs[0],h.inputs['Color']); l.new(h.outputs[0],b.inputs[0]); b.inputs['Roughness'].default_value=ro; b.inputs['Coat Weight'].default_value=coat; return G_
if SC.startswith('solo'):
    k=SC[5:]; G_=mat('#d8d8d8',.7); H=mat('#7a7a7a',.7)
    if k=='cow': G_=spots((.85,.85,.85,1),(.05,.05,.05,1),.8)
    grp(Z[k](G_,H),(0,0,0),float(os.environ.get('RZ','.35'))); world('#ffffff',.35)
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); C.objects.link(o); S.camera=o; c.type='ORTHO'; c.ortho_scale=4.4; o.location=(0,-12,1.3); o.rotation_euler=(pi/2,0,0)
    sun((math.radians(50),0,math.radians(-40)),3.4,.1,'#ffffff'); S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'

if SC=='bois':
    world('#e9e2d6',.55); W1=grain('noyer',['#38200f','#5a361d','#6f4627'],(.7,4,4),.42,.25,.06,1.6,.8); W2=grain('hetre',['#c08a55','#d6a673','#e3bb8c'],(.7,4,4),.42,.25,.06,1.6,.8); W3=grain('cerisier',['#6d2f17','#9c5230','#c07a50'],(.7,6,6),.42,.25,.06,1.6,.8); W4=grain('erable',['#c9a878','#e8d2ac','#f3e6cc'],(.7,6,6),.42,.25,.06,1.6,.8); EB=grain('ebene',['#17110d','#2a1f18','#33261d'],(.7,4,4),.4,.3,.05,1.6,.8)
    CO=spots(rgb('#ecd9b6'),rgb('#3a2114'),.42,.25)
    # seamless paper backdrop
    v=[];f=[]; pr=[(-14,0),(4,0)]+[(4+3*math.sin(a),3-3*math.cos(a)) for a in[k*pi/16 for k in range(1,9)]]+[(7,16)]
    for y,z in pr: v+=[(-24,y,z),(24,y,z)]
    for k in range(len(pr)-1): f.append((2*k,2*k+1,2*k+3,2*k+2))
    me=bpy.data.meshes.new('bk'); me.from_pydata(v,[],f); put(me,mat('#d8cfbd',.95))
    def blk(x,y,h,r=.95,m=None): cyl((x,y,h/2),r,h,m or W4,.05); return h
    if WIN:
        camera((0,-15,3.1),(0,0,2.35),42)
        for i,(k,m,a) in enumerate((('cow',CO,EB),('rooster',W3,EB),('pig',W4,W4),('horse',W1,EB))):
            x=(i-1.5)*2.75; s=[.88,1.0,1.02,.78][i]; h=blk(x,0,1.02,1.18,W4); where('p%d'%i,x-1.05,.08,x+1.05,.98,-1.15)
            if i==2: grp(Z[k](m,a),(x+.05,.55,h+.36),0,s,(-pi/2+.06,0,.28))
            else: grp(Z[k](m,a),(x+(.05 if i!=1 else -.05),0,h),.34,s)
    else:
        camera((0,-15,3.0),(0,0,2.7),42)
        # barn block
        R_=mat('#7f2c21',.6,.1,bump=.05,bscale=30); bx=4.3; box((bx,1.6,1.25),(2.7,2,2.5),R_,.04); flat([(-1.35,0),(1.35,0),(1.02,.75),(0,1.25),(-1.02,.75)],2,R_,(bx,1.6,2.5),bev=.02)
        for a,b in(((-1.5,-.1),(-1.08,.82)),((-1.08,.82),(0,1.36)),((0,1.36),(1.08,.82)),((1.08,.82),(1.5,-.1))): 
            c=((a[0]+b[0])/2,(a[1]+b[1])/2); L=math.hypot(b[0]-a[0],b[1]-a[1])+.06; box((bx+c[0],1.6,2.5+c[1]),(L,2.3,.12),W1,.02,(0,-math.atan2(b[1]-a[1],b[0]-a[0]),0))
        box((bx,.59,.75),(1.3,.06,1.5),W4,.02); 
        for q in(-1,1): box((bx,.55,.75),(1.85,.05,.1),R_,.01,(0,q*.86,0))
        box((bx,.59,2.75),(.6,.06,.6),W4,.02)
        for k,m,a,x,y,s,rz in(('horse',W1,EB,1.75,-.3,.92,.3),('cow',CO,EB,-.95,-.5,.92,.25),('pig',W4,W4,-3.0,-1.1,.86,.45),('rooster',W3,EB,.55,-2.1,.72,.3),('duck',W4,W3,-1.55,-2.5,.75,.2),('duck',W2,W3,-.75,-2.7,.5,.15)): grp(Z[k](m,a),(x,y,0),rz,s)
        grp(sheep(W4,EB,3),(3.7,-1.5,0),.5,.85)
    sun((math.radians(56),0,math.radians(-52)),3.0,.03,'#ffe9cb'); light((7,-10,8),(0,0,1),420,6,'#dfe8f2')
if SC=='moutons':
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; n,l=w.node_tree.nodes,w.node_tree.links; bg=next(x for x in n if x.type=='BACKGROUND'); tc=n.new('ShaderNodeTexCoord'); sx=n.new('ShaderNodeSeparateXYZ'); r=n.new('ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.0; e[0].color=rgb('#f8e8c9'); e[1].position=.42; e[1].color=rgb('#8fb7c4'); l.new(tc.outputs['Generated'],sx.inputs[0]); l.new(sx.outputs[2],r.inputs[0]); l.new(r.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=1.0
    rg=random.Random(8); hz=lambda x,y:.9*math.exp(-((x-1.5)/7)**2-((y-9)/6)**2)*2.2+.12*math.sin(x*.7+y*.4)-max(0,y-11)**2*.05
    nx,ny=120,120; v=[(-22+44*i/nx,-8+34*j/ny,0) for j in range(ny+1) for i in range(nx+1)]; v=[(x,y,hz(x,y)) for x,y,_ in v]; me=bpy.data.meshes.new('h'); me.from_pydata(v,[],[(j*(nx+1)+i,j*(nx+1)+i+1,(j+1)*(nx+1)+i+1,(j+1)*(nx+1)+i) for j in range(ny) for i in range(nx)]); put(me,mat('#33492a',1,bump=.4,bscale=4,var=.12))
    for (cx,cy,rr,rz_,c) in((-16,44,20,6.0,'#7d9484'),(14,52,26,8,'#93a69a'),(0,70,50,10.5,'#adbab0')): sph((cx,cy,-1.5),(rr,8,rz_),mat(c,1),seg=80)
    ms=[]
    for t in range(6):
        vv=[];ff=[]
        for b in range(16):
            a=rg.uniform(0,2*pi); d=rg.uniform(0,.16); x,y=d*math.cos(a),d*math.sin(a); h=rg.uniform(.1,.26); q=rg.uniform(0,pi); u,vv_=.011*math.cos(q),.011*math.sin(q); lx,ly=rg.uniform(-.09,.09),rg.uniform(-.09,.09); k=len(vv)
            vv+=[(x-u,y-vv_,0),(x+u,y+vv_,0),(x+lx*.4+u*.7,y+ly*.4+vv_*.7,h*.6),(x+lx*.4-u*.7,y+ly*.4-vv_*.7,h*.6),(x+lx,y+ly,h)]; ff+=[(k,k+1,k+2,k+3),(k+3,k+2,k+4)]
        me=bpy.data.meshes.new('g'); me.from_pydata(vv,[],ff); me.materials.append(mat(['#4c6b35','#5b7a3c','#6d8745','#3f5c30','#7f9150','#567238'][t],.7)); ms.append(me)
    for _ in range(15000):
        y=-7.5+17*rg.random()**1.7; x=rg.uniform(-1,1)*(5.2+(y+8)*.62); q=bpy.data.objects.new('g',rg.choice(ms)); C.objects.link(q); q.location=(x,y,hz(x,y)-.01); q.rotation_euler=(0,0,rg.uniform(0,6)); s=rg.uniform(.7,1.3); q.scale=(s,s,s)
    WO=mat('#f1ebdd',.95,sheen=.4); BK=mat('#2a2522',.95,sheen=.35); HD=mat('#2b2624',.6)
    def one(x,y,rz,s=1,b=False,sd=1,n=190): grp(sheep(BK if b else WO,HD if not b else mat('#1b1715',.6),sd,n),(x,y,hz(x,y)),rz,s)
    if WIN:
        camera((0,-13.5,2.6),(0,0,2.35),42)
        for i in range(4): x=(i-1.5)*2.55; one(x+.1,-1.2,.42 if i!=2 else .42+pi*.0,1.18,i==2,i+2,260); at('s%d'%i,x,hz(x,-1.2)-.25,-1.6)
        for k,(x,y) in enumerate(((-6.5,7),(-4.4,8.5),(-2.2,7.6),(.2,9.2),(2.2,7.8),(4.1,9),(6.6,7.5),(-1,11),(3.2,11.3))): one(x,y,rg.uniform(-.7,.9)+(pi if k%3==0 else 0),1,False,k+9,90)
        S.camera.data.dof.use_dof=True; S.camera.data.dof.focus_distance=12.3; S.camera.data.dof.aperture_fstop=1.2
    else:
        camera((0,-13.5,2.5),(0,0,2.75),42)
        L=[(-5.6,.2),(-3.7,-1.3),(-1.9,.5),(-.3,-1.9),(1.3,-.2),(3.1,-1.6),(4.9,.3),(6.4,-1.5),(-4.6,3),(-2.6,3.3),(-.5,2.7),(2.6,2.6),(4.2,3.6),(6.8,3.2),(-6.8,4.5),(-3.4,6),(-1.0,6),(1.4,5.6),(3.6,6.6),(6,6.4),(-.1,9),(2.4,9.3),(4.4,9),(-2.4,8.6)]
        for k,(x,y) in enumerate(L): one(x+rg.uniform(-.2,.2),y,rg.uniform(-.6,.9)+(pi if k in(4,7,9,12,15,18,21) else 0),1.05,k==5,k+2,210 if y<1 else 110)
    sun((math.radians(63),0,math.radians(-62)),3.6,.03,'#ffdca6'); light((6,-12,8),(0,0,1),300,6,'#cfe0ee')
if __name__=='__main__': out()
