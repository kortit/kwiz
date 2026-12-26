import bpy, bmesh, math, random, sys, json
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene; C=S.collection; random.seed(4)
pi=math.pi
def rgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in c)+(1,)
_m={}
def mat(color,rough=.45,coat=0,sss=0,bump=0,bscale=20,emit=0,sheen=0,metal=0,var=0,trans=0):
    k=(color,rough,coat,sss,bump,bscale,emit,sheen,metal,var,trans)
    if k in _m: return _m[k]
    m=bpy.data.materials.new('m'); m.use_nodes=True; n,l=m.node_tree.nodes,m.node_tree.links
    b=next(x for x in n if x.type=='BSDF_PRINCIPLED')
    def s(a,v):
        if a in b.inputs: b.inputs[a].default_value=v
    s('Base Color',rgb(color)); s('Roughness',rough); s('Coat Weight',coat); s('Coat Roughness',.08); s('Metallic',metal)
    s('Subsurface Weight',sss); s('Subsurface Scale',.12); s('Sheen Weight',sheen); s('Transmission Weight',trans)
    if emit: s('Emission Color',rgb(color)); s('Emission Strength',emit)
    if bump or var:
        t=n.new('ShaderNodeTexCoord'); z=n.new('ShaderNodeTexNoise'); z.inputs['Scale'].default_value=bscale; z.inputs['Detail'].default_value=5
        l.new(t.outputs['Object'],z.inputs['Vector']); f=z.outputs[0]
        if bump:
            q=n.new('ShaderNodeBump'); q.inputs['Strength'].default_value=bump; q.inputs['Distance'].default_value=.02
            l.new(f,q.inputs['Height']); l.new(q.outputs[0],b.inputs['Normal'])
        if var:
            h=n.new('ShaderNodeHueSaturation'); h.inputs['Color'].default_value=rgb(color); r=n.new('ShaderNodeMapRange')
            r.inputs['From Min'].default_value=.3; r.inputs['From Max'].default_value=.7; r.inputs['To Min'].default_value=1-var; r.inputs['To Max'].default_value=1+var
            l.new(f,r.inputs['Value']); l.new(r.outputs[0],h.inputs['Value']); l.new(h.outputs[0],b.inputs['Base Color'])
    _m[k]=m; return m
def put(me,m,loc=(0,0,0),rot=(0,0,0),scale=(1,1,1),smooth=True,parent=None):
    o=bpy.data.objects.new('o',me); C.objects.link(o); o.location=loc; o.rotation_euler=rot; o.scale=scale
    if m and hasattr(me,'materials'): me.materials.append(m)
    if smooth and hasattr(me,'polygons'): me.polygons.foreach_set('use_smooth',[True]*len(me.polygons))
    if parent: o.parent=parent
    return o
def bm(f):
    b=bmesh.new(); f(b); me=bpy.data.meshes.new('m'); b.to_mesh(me); b.free(); return me
def sph(loc,r,m,rot=(0,0,0),seg=40):
    r=(r,)*3 if isinstance(r,(int,float)) else r
    return put(bm(lambda b:bmesh.ops.create_uvsphere(b,u_segments=seg,v_segments=seg//2,radius=1)),m,loc,rot,r)
def bevel(o,w,seg=4):
    if w: x=o.modifiers.new('b','BEVEL'); x.width=w; x.segments=seg; x.limit_method='ANGLE'
    return o
def box(loc,size,m,bev=.03,rot=(0,0,0)):
    def f(b):
        bmesh.ops.create_cube(b,size=1); bmesh.ops.scale(b,vec=size,verts=b.verts)
    o=bevel(put(bm(f),m,loc,rot),bev); return o
def cyl(loc,r,h,m,bev=.02,rot=(0,0,0),r2=None,seg=48):
    return bevel(put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=seg,radius1=r,radius2=r if r2 is None else r2,depth=h)),m,loc,rot),bev)
def lathe(prof,m,loc=(0,0,0),rot=(0,0,0),scale=(1,1,1),seg=64,lobes=0,depth=0,sub=2):
    """prof: (radius,z) from bottom to top"""
    v,f=[],[]
    for r,z in prof:
        for i in range(seg):
            a=2*pi*i/seg; k=1-depth*(abs(math.cos(a*lobes/2+.4))**6) if lobes else 1
            v.append((r*k*math.cos(a),r*k*math.sin(a),z))
    for j in range(len(prof)-1):
        for i in range(seg): f.append((j*seg+i,j*seg+(i+1)%seg,(j+1)*seg+(i+1)%seg,(j+1)*seg+i))
    f.append(tuple(range(seg-1,-1,-1))); f.append(tuple((len(prof)-1)*seg+i for i in range(seg)))
    me=bpy.data.meshes.new('l'); me.from_pydata(v,[],f); o=put(me,m,loc,rot,scale)
    if sub: x=o.modifiers.new('s','SUBSURF'); x.levels=x.render_levels=sub
    return o
def tube(pts,r,m,cyclic=False,radii=None):
    cu=bpy.data.curves.new('t','CURVE'); cu.dimensions='3D'; cu.bevel_depth=r; cu.bevel_resolution=6; cu.use_fill_caps=True; cu.resolution_u=10
    s=cu.splines.new('NURBS'); s.points.add(len(pts)-1)
    for i,p in enumerate(pts): s.points[i].co=(*p,1); s.points[i].radius=radii[i] if radii else 1
    s.use_endpoint_u=True; s.order_u=min(4,len(pts)); s.use_cyclic_u=cyclic
    return put(cu,m)
def flat(poly,depth,m,loc=(0,0,0),roll=0,bev=.004,holes=()):
    """a cut-out facing the camera: poly is a list of (x,z)"""
    cu=bpy.data.curves.new('f','CURVE'); cu.dimensions='2D'; cu.fill_mode='BOTH'; cu.extrude=depth/2; cu.bevel_depth=bev; cu.bevel_resolution=1
    for pl in (poly,*holes):
        s=cu.splines.new('POLY'); s.points.add(len(pl)-1); s.use_cyclic_u=True
        for i,p in enumerate(pl): s.points[i].co=(p[0],p[1],0,1)
    return put(cu,m,loc,Matrix.Rotation(-roll,3,'Y').to_4x4().to_3x3().__matmul__(Matrix.Rotation(pi/2,3,'X')).to_euler())
def ell(rx,rz,cx=0,cz=0,a0=0,a1=2*pi,n=56): return [(cx+rx*math.cos(a0+(a1-a0)*i/n),cz+rz*math.sin(a0+(a1-a0)*i/n)) for i in range(n if abs(a1-a0-2*pi)<1e-6 else n+1)]
def smooth(p,it=3):
    for _ in range(it): p=[q for i in range(len(p)) for a,b in [(p[i],p[(i+1)%len(p)])] for q in ((a[0]*.75+b[0]*.25,a[1]*.75+b[1]*.25),(a[0]*.25+b[0]*.75,a[1]*.25+b[1]*.75))]
    return p
def rrect(w,h,r,n=8):
    return [(sx*(w/2-r)+r*math.cos(a),sz*(h/2-r)+r*math.sin(a)) for k,(sx,sz) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))) for i in range(n+1) for a in [k*pi/2+i*pi/2/n]]
def trans(p,dx=0,dz=0,s=1,a=0,fx=1): return [(dx+s*(fx*x*math.cos(a)-z*math.sin(a)),dz+s*(fx*x*math.sin(a)+z*math.cos(a))) for x,z in p]
class Skin:
    """What a face is painted on: finds the front surface of an object at (x,z)."""
    def __init__(s,o):
        bpy.context.view_layer.update(); d=bpy.context.evaluated_depsgraph_get(); e=o.evaluated_get(d); me=e.to_mesh(); me.calc_loop_triangles()
        s.v=[e.matrix_world@v.co for v in me.vertices]; s.t=[tuple(t.vertices) for t in me.loop_triangles]; s.b=BVHTree.FromPolygons(s.v,s.t)
    def at(s,x,z):
        p,n,_,_=s.b.ray_cast(Vector((x,-60,z)),Vector((0,1,0)))
        if p is None: p,n,_,_=s.b.find_nearest(Vector((x,-1,z)))
        return p,(n if n.y<0 else -n)
    def patch(s,poly,m,off=.012,rings=7):
        cx=sum(p[0] for p in poly)/len(poly); cz=sum(p[1] for p in poly)/len(poly); v=[];f=[];n=len(poly)
        for k in range(rings+1):
            for x,z in poly:
                q=k/rings; p,nn=s.at(cx+(x-cx)*q,cz+(z-cz)*q); v.append(p+nn*off*(1 if k<rings else .2))
        for k in range(rings):
            for i in range(n): f.append((k*n+i,k*n+(i+1)%n,(k+1)*n+(i+1)%n,(k+1)*n+i))
        me=bpy.data.meshes.new('p'); me.from_pydata(v,[],f); me.validate(); return put(me,m)
    def line(s,pts,r,m): return tube([s.at(*p)[0]+s.at(*p)[1]*r*.4 for p in pts],r,m)
    def ball(s,x,z,r,m,flat_=.5,rot=0):
        p,n=s.at(x,z); q=n.to_track_quat('-Y','Z').to_matrix()@Matrix.Rotation(rot,3,'Y'); r=(r,r) if isinstance(r,(int,float)) else r
        return sph(p,(r[0],r[0]*flat_,r[1]),m,q.to_euler())
def arc(cx,cz,w,h,n=9): return [(cx+w*(2*i/n-1),cz+h*(1-(2*i/n-1)**2)) for i in range(n+1)]
INK='#2a1626'
def face(k,cx,cz,s,mood='smile',gap=.3,cheek='#ff7f8a',look=(0,0),ink=INK,eye=.115,lash=False,drop=0):
    """Simple shiny-button eyes far apart, a small mouth, round cheeks."""
    I=mat(ink,.12,1); W=mat('#ffffff',.3,emit=.6)
    for d in (-1,1):
        x=cx+d*gap*s
        if mood in('joy','laugh'): k.line([(a,b) for a,b in arc(x,cz-.03*s,.12*s,.13*s)],.032*s,I)
        else:
            e=eye*s*(1.22 if mood=='wow' else 1)
            k.ball(x,cz,(e,e*1.25),I,.45); p,n=k.at(x,cz)
            a=p+Vector((-.32*e+look[0]*e,-.47*e,.5*e+look[1]*e)); sph(a,(e*.33,e*.15,e*.36),W,seg=16); sph(a+Vector((.62*e,-.0*e,-.85*e)),(e*.15,e*.08,e*.15),W,seg=12)
        if mood in('sad','oops'): k.line([(x-d*.12*s,cz+.29*s),(x,cz+.25*s),(x+d*.12*s,cz+.17*s)],.02*s,I)
        if mood=='wow': k.line(arc(x,cz+.27*s,.09*s,.05*s),.018*s,I)
        if mood=='smirk' and d==1: k.line(arc(x,cz+.24*s,.1*s,.05*s),.02*s,I)
        k.patch(ell(.105*s,.07*s,cx+d*(gap+.2)*s,cz-.17*s,n=28),mat(cheek,.6),.006,4)
    mz=cz-(.2+drop)*s
    if mood in('joy','laugh','grin'):
        w=.2*s; h=.24*s; p=[(cx-w,mz),(cx+w,mz)]+[(cx+w*math.cos(-pi*i/20),mz+h*math.sin(-pi*i/20)) for i in range(1,20)]; p=smooth(p,1)
        k.patch(p,mat('#6d1230',.5),.01); k.patch(ell(.11*s,.075*s,cx,mz-.155*s,n=28),mat('#ff6f7d',.35),.02,4)
    elif mood=='wow': k.patch(ell(.07*s,.095*s,cx,mz-.08*s,n=28),mat('#6d1230',.5),.01,4)
    elif mood in('sad','oops'): k.line([(cx-.13*s,mz-.1*s),(cx-.06*s,mz-.04*s),(cx+.02*s,mz-.07*s),(cx+.12*s,mz-.1*s)],.024*s,I)
    elif mood=='smirk': k.line([(cx-.1*s,mz-.05*s),(cx,mz-.09*s),(cx+.14*s,mz+.01*s)],.024*s,I)
    else: k.line(arc(cx,mz,.12*s,-.09*s),.024*s,I)
    if mood=='sad':
        p,n=k.at(cx-(gap+.1)*s,cz-.14*s); sph(p,(.05*s,.03*s,.075*s),mat('#7fd4ff',.05,1),seg=20)
def limb(a,b,c,r,m,hand=None,hm=None):
    tube([a,b,c],r,m); sph(c,hand or r*1.7,hm or m,seg=24)
def light(loc,to,power,size,color='#ffffff'):
    l=bpy.data.lights.new('a','AREA'); l.energy=power; l.size=size; l.color=rgb(color)[:3]; o=bpy.data.objects.new('l',l); C.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); return o
def sun(rot,power,angle=.05,color='#fff1d6'):
    l=bpy.data.lights.new('s','SUN'); l.energy=power; l.angle=angle; l.color=rgb(color)[:3]; o=bpy.data.objects.new('l',l); C.objects.link(o); o.rotation_euler=rot
def world(color,power=1):
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; b=next(x for x in w.node_tree.nodes if x.type=='BACKGROUND'); b.inputs[0].default_value=rgb(color); b.inputs[1].default_value=power
def camera(loc,to,lens=45,focus=None,fstop=4):
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); C.objects.link(o); S.camera=o; o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); c.lens=lens; c.clip_end=500
    if focus: c.dof.use_dof=True; c.dof.focus_distance=focus; c.dof.aperture_fstop=fstop
def where(name,x0,z0,x1,z1,y):
    bpy.context.view_layer.update(); a=[world_to_camera_view(S,S.camera,Vector(p)) for p in((x0,y,z1),(x1,y,z0))]
    print('RECT',name,[round(v,4) for v in(a[0].x,1-a[0].y,a[1].x,1-a[1].y)],flush=True)
def render(out,w,h,spp):
    r=S.render; r.engine='CYCLES'; c=S.cycles; c.samples=spp; c.use_adaptive_sampling=True; c.adaptive_threshold=.02; c.use_denoising=True
    try: c.denoiser='OPENIMAGEDENOISE'
    except Exception as e: print(e)
    c.max_bounces=6; r.resolution_x=w; r.resolution_y=h; r.resolution_percentage=100; r.image_settings.file_format='PNG'; r.filepath=out
    S.view_settings.view_transform='Standard'
    try: S.view_settings.view_transform='Khronos PBR Neutral'
    except Exception as e: print(e)
    bpy.ops.render.render(write_still=True)
mode=sys.argv[1]; OUT=sys.argv[2]; W=int(sys.argv[3]); SPP=int(sys.argv[4]); WIN=mode=='reveal'
def shift(x,y):
    if WIN: S.camera.data.shift_x=x; S.camera.data.shift_y=y
def at(n,x,z,y=0):
    bpy.context.view_layer.update(); p=world_to_camera_view(S,S.camera,Vector((x,y,z))); print('POS',n,round(p.x,3),round(1-p.y,3),flush=True)
def go(): render(OUT,W,round(W*5/8),SPP)
