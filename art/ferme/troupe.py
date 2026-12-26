import os,sys
os.environ.setdefault('SC','none')
src=open('ferme.py').read(); exec(src[:src.index("if SC.startswith('solo'):")])
COATS={'creme':'#f1ebdd','miel':'#d3a35a','roux':'#8a452a','brun':'#5a3c2a','ardoise':'#66737a','noir':'#2a2522'}
MUD='#4a3120'
class Kit:
    """materials of one animal, all read in the animal's own space so patterns run across every part"""
    def __init__(s,e): s.e=e; s.m={}
    def coat(s,col,pat=None,pc=None,mud=0,flat_=None,ro=.95):
        m=bpy.data.materials.new('coat'); m.use_nodes=True; n,l=m.node_tree.nodes,m.node_tree.links; b=next(x for x in n if x.type=='BSDF_PRINCIPLED'); t=n.new('ShaderNodeTexCoord'); t.object=s.e; sep=n.new('ShaderNodeSeparateXYZ'); l.new(t.outputs['Object'],sep.inputs[0])
        def M(op,a,c,d=None):
            q=n.new('ShaderNodeMath'); q.operation=op
            for i,v in enumerate((a,c,d)):
                if v is None: continue
                if isinstance(v,(int,float)): q.inputs[i].default_value=v
                else: l.new(v,q.inputs[i])
            return q.outputs[0]
        def noise(sc,off=0):
            z=n.new('ShaderNodeTexNoise'); z.inputs['Scale'].default_value=sc; z.inputs['Detail'].default_value=1.5; mp=n.new('ShaderNodeMapping'); mp.inputs['Location'].default_value=(off,off*.7,off*.3); l.new(t.outputs['Object'],mp.inputs[0]); l.new(mp.outputs[0],z.inputs[0]); return z.outputs[0]
        def step(v,c,w=.012): return M('MULTIPLY_ADD',M('SUBTRACT',v,c),1/w,.5)
        def mix(f,a,c):
            q=n.new('ShaderNodeMix'); q.data_type='RGBA'; q.clamp_factor=True; l.new(f,q.inputs[0]); 
            for i,v in((6,a),(7,c)):
                if isinstance(v,tuple): q.inputs[i].default_value=v
                else: l.new(v,q.inputs[i])
            return q.outputs[2]
        mk={'taches':lambda:step(noise(1.75,3.1),.535),'bande':lambda:step(M('ADD',M('MULTIPLY',M('ABSOLUTE',M('SUBTRACT',sep.outputs[0],.06),0),-1),M('MULTIPLY',noise(3),.08)),-.19)}
        mudf=lambda:step(M('ADD',M('MULTIPLY',sep.outputs[2],-1),M('MULTIPLY',noise(3.2,7),.9)),-.32,.03)
        c=rgb(col)
        if flat_:
            f=mk[flat_]() if flat_ in mk else mudf() ; em=n.new('ShaderNodeEmission'); l.new(mix(f,(0,0,0,1),(1,1,1,1)),em.inputs[0]); o=next(x for x in n if x.type=='OUTPUT_MATERIAL'); l.new(em.outputs[0],o.inputs[0]); return m
        if pat: c=mix(mk[pat](),c,rgb(pc))
        if mud: f=mudf(); c=mix(f,c,rgb(MUD)); q=n.new('ShaderNodeMapRange'); l.new(f,q.inputs['Value']); q.inputs['To Min'].default_value=ro; q.inputs['To Max'].default_value=.28; l.new(q.outputs[0],b.inputs['Roughness'])
        else: b.inputs['Roughness'].default_value=ro
        if isinstance(c,tuple): b.inputs['Base Color'].default_value=c
        else: l.new(c,b.inputs['Base Color'])
        b.inputs['Sheen Weight'].default_value=.3; return m
def puffs(cs,m,sd=1):
    me=bm(lambda b:bmesh.ops.create_icosphere(b,subdivisions=3,radius=1)); me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.materials.append(m); o=[]
    for x,y,z,r in cs: q=bpy.data.objects.new('w',me); C.objects.link(q); q.location=(x,y,z); q.scale=(r,)*3; o.append(q)
    return o
def leg4(xs,y,z,r,F,hz=.13): return [[(x,s*y,z,r*1.15),(x,s*y,hz+r*.4,r)] for x in xs for s in(1,-1)],[cyl((x,s*y,hz/2),r*1.02,hz,F,.02,r2=r*.95) for x in xs for s in(1,-1)]
def ear(x,y,z,s,m,l=.2,w=.1,droop=.3,fwd=0): return sph((x,s*y,z),(w*.55,l,w),m,(-s*droop,0,s*fwd))
def A_sheep(c,F):
    rg=random.Random(4); o=[sph((0,0,.95),(.68,.5,.47),c)]; G=pi*(3-math.sqrt(5)); n=210; P=[]
    for i in range(n):
        z=1-2*(i+.5)/n; r=math.sqrt(1-z*z); a=i*G; j=lambda:rg.uniform(-.045,.045); P.append((.7*r*math.cos(a)+j(),.52*r*math.sin(a)+j(),.95+.49*z+j(),rg.uniform(.095,.16)))
    P+=[(-.72+.11*math.cos(i*G),.15*math.sin(i*G),1.47+.05*(i%3),.09) for i in range(16)]
    o+=puffs(P,c); H=F('#2b2624'); o+=[fuse([[(-.7,0,1.27,.2),(-.88,0,1.16,.185),(-1.04,0,1.02,.15)],*leg4((-.36,.36),.22,.6,.085,H)[0]],H,.02,6)]+[ear(-.72,.29,1.27,s,H) for s in(1,-1)]; return o
def A_cow(c,F):
    H=F('#33291f'); L,hv=leg4((-.42,.46),.25,.7,.135,H); N=F('#d9a993')
    o=[fuse([[(-.32,0,.98,.5),(.36,0,.99,.52)],[(-.55,0,1.2,.36),(-.86,0,1.42,.31),(-1.02,0,1.3,.27)],*L],c)]+hv+[sph((-1.19,0,1.17),(.17,.25,.18),N),sph((.3,0,.55),(.2,.18,.13),N)]
    o+=[ear(-.84,.42,1.52,s,c,.2,.11,.1) for s in(1,-1)]+[tube([(-.84,s*.17,1.68),(-.84,s*.31,1.76),(-.88,s*.35,1.93)],.062,F('#e6d8b8'),radii=[1,.85,.35]) for s in(1,-1)]
    o+=puffs([(-.98+.07*(i%2),(i-2)*.075,1.67+.03*(i%2),.085) for i in range(5)],c)+[tube([(.84,0,1.2),(1.02,0,1.1),(1.06,0,.72)],.035,c)]+puffs([(1.06,0,.66,.085),(1.05,.04,.58,.07),(1.07,-.03,.6,.07)],H); return o
def A_pig(c,F):
    H=F('#4a352c'); L,hv=leg4((-.36,.42),.25,.5,.125,H,.1); N=F('#c98f7c')
    o=[fuse([[(-.24,0,.8,.52),(.32,0,.82,.54)],[(-.6,0,.98,.42),(-.86,0,.96,.33)],*L],c)]+hv+[cyl((-1.2,0,.9),.185,.16,N,.05,(0,pi/2-.08,0)),fuse([[(-1.0,0,.92,.24),(-1.12,0,.9,.18)]],c)]
    o+=[sph((-1.285,s*.07,.915),(.02,.035,.05),H) for s in(1,-1)]
    o+=[put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=24,radius1=.2,radius2=.03,depth=.34)),c,(-.86,s*.24,1.32),(s*-.45,-.75,0),(1,.42,1)) for s in(1,-1)]
    o+=[tube([(.84+.025*k,.085*math.cos(k*1.2),1.02+.085*math.sin(k*1.2)+.012*k) for k in range(12)],.036,c)]; return o
def A_hen(c,F):
    Y=F('#d99a3a'); R_=F('#b23a2b')
    o=[fuse([[(-.2,0,.8,.46),(.16,0,.84,.44),(.4,0,.98,.28)],[(-.28,0,1.05,.35),(-.42,0,1.38,.255),(-.44,0,1.5,.24)]],c)]
    o+=puffs([(.56+.13*i,(j-1)*.11,1.1+.17*i-.05*abs(j-1)+k*.13,.16-.012*i) for i in range(3) for j in range(3) for k in range(2)],c)
    for s in(1,-1): o+=[sph((.06,s*.42,.86),(.32,.1,.22),c,(0,.2,0))]+puffs([(.28,s*.44,.8,.1),(.36,s*.42,.93,.09),(.2,s*.46,.7,.1)],c)
    o+=puffs([(-.6,0,1.72,.075),(-.5,0,1.8,.1),(-.37,0,1.8,.095),(-.26,0,1.73,.075)],R_)+puffs([(-.62,.03,1.26,.07),(-.62,-.03,1.2,.075)],R_)+[put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=24,radius1=.095,radius2=.015,depth=.24)),Y,(-.76,0,1.45),(0,-pi/2-.15,0))]
    for s in(1,-1): o+=[cyl((-.02,s*.19,.24),.045,.44,Y,.01)]+[tube([(-.02,s*.19,.04),(-.02-.17*math.cos(t),s*.19+.17*math.sin(t),.035)],.035,Y) for t in(-.55,0,.55,pi)]
    return o
def A_horse(c,F):
    H=F('#33291f'); L,hv=leg4((-.42,.44),.22,.95,.12,H); MN=F('#33251c')
    o=[fuse([[(-.32,0,1.2,.44),(.34,0,1.22,.46)],[(-.5,0,1.42,.35),(-.72,0,1.78,.27),(-.8,0,1.95,.25)],[(-.8,0,1.95,.25),(-1.02,0,1.76,.2),(-1.15,0,1.62,.175)],*L],c)]+hv
    o+=[sph((-1.19,0,1.58),(.15,.175,.165),F('#7a6455'))]+[put(bm(lambda b:bmesh.ops.create_cone(b,cap_ends=True,segments=20,radius1=.085,radius2=.015,depth=.27)),c,(-.74,s*.13,2.27),(s*-.18,.1,0)) for s in(1,-1)]
    P=[(-.9,0,2.2,.1),(-.78,0,2.24,.11)]+[(-.62+.075*i,(-1)**i*.045,2.16-.115*i,.125) for i in range(6)]+[(-.97,.03,2.1,.08)]
    T=[(.82,0,1.42,.1),(.93,0,1.33,.13),(1.0,0,1.18,.145),(1.02,0,1.02,.14),(1.0,0,.87,.115),(.98,0,.75,.085)]; o+=puffs(P+T,MN); return o
def A_duck(c,F):
    Y=F('#d98a2e'); o=[fuse([[(-.16,0,.62,.44),(.24,0,.62,.42),(.6,0,.82,.2),(.76,0,.98,.1)],[(-.3,0,.85,.3),(-.42,0,1.2,.22),(-.44,0,1.36,.27)]],c),sph((-.76,0,1.3),(.2,.155,.055),Y,(0,-.12,0)),sph((-.72,0,1.25),(.15,.12,.04),Y,(0,.1,0))]
    for s in(1,-1): o+=[sph((.12,s*.4,.68),(.36,.1,.22),c,(0,-.2,0))]+puffs([(.42,s*.38,.74,.1),(.36,s*.4,.62,.1),(.5,s*.34,.84,.08)],c)+[cyl((-.02,s*.18,.13),.045,.22,Y,.01),sph((-.1,s*.18,.03),(.17,.12,.035),Y)]
    return o+puffs([(-.36,0,1.62,.075),(-.28,.02,1.64,.065),(-.42,-.02,1.65,.06)],c)
KIND={'mouton':(A_sheep,1.0),'vache':(A_cow,.98),'cochon':(A_pig,1.0),'poule':(A_hen,.98),'cheval':(A_horse,.86),'canard':(A_duck,1.0)}
#        hat (x,z,size,tilt)        glasses (x,y,z,r)      neck (x,z,R,nx,nz)     feet (xs,y,r)
FIT={'mouton':((-.76,1.55,.95,-.2),(-.97,.135,1.17,.105),(-.84,1.06,.3,-1,.3),((-.36,.36),.22,.115)),
 'vache':((-.92,1.70,1.0,-.18),(-1.17,.15,1.42,.115),(-.68,1.27,.385,-.8,.42),((-.42,.46),.25,.165)),
 'cochon':((-.78,1.32,1.0,-.28),(-1.1,.15,1.1,.11),(-.66,.96,.425,-1,.05),((-.36,.42),.25,.155)),
 'poule':((-.44,1.70,.82,-.1),(-.65,.115,1.54,.095),(-.36,1.2,.33,-.35,1),((-.05,),.19,.15)),
 'cheval':((-.84,2.17,.92,-.25),(-1.03,.125,1.93,.105),(-.62,1.6,.345,-.55,.9),((-.42,.44),.22,.15)),
 'canard':((-.44,1.60,.86,-.1),(-.67,.12,1.42,.095),(-.4,1.13,.27,-.2,1),((-.09,),.18,.165))}
def acc(k,w):
    H,GL,N,FT=FIT[k]; o=[]
    if w=='chapeau':
        x,z,s,t=H; S_=mat('#d9b25f',.85,bump=.5,bscale=60); r=(0,t,0); o=[lathe([(.0,.0),(.5,-.03),(.53,.01),(.5,.03),(.29,.045),(.275,.2),(.2,.29),(.02,.31)],S_,(x,0,z),r,(s,s,s),sub=1),lathe([(.297,.05),(.29,.12),(.27,.12),(.27,.05)],mat('#7f2c21',.8),(x,0,z),r,(s,s,s),sub=0)]
    if w=='lunettes':
        x,y,z,r=GL; B=mat('#17130f',.12,1); 
        for s in(1,-1):
            d=Vector((-1,s*.42,.18)).normalized(); q=d.to_track_quat('Z','Y').to_euler(); o+=[cyl((x,s*y,z),r,.035,B,.012,q)]; u=[Vector((x,s*y,z))+Matrix.Rotation(a,3,d)@(d.orthogonal().normalized()*r) for a in[i*pi/12 for i in range(24)]]; o+=[tube(u,.02,mat('#c79a45',.25,metal=1),True),tube([(x+.02,s*(y+r*.9),z+.02),(x+.18,s*(y+r*1.35),z+.04),(x+.36,s*(y+r*1.4),z+.05)],.016,mat('#c79a45',.25,metal=1))]
        o+=[tube([(x-.01,-y+r*.8,z+.03),(x-.045,0,z+.055),(x-.01,y-r*.8,z+.03)],.018,mat('#c79a45',.25,metal=1))]
    if w in('foulard','cloche'):
        x,z,R,nx,nz=N; n=Vector((nx,0,nz)).normalized(); v=Vector((0,1,0)); u=n.cross(v).normalized(); u=u if u.z+u.x<0 else -u; c=Vector((x,0,z)); P=[c+u*R*math.cos(a)+v*R*math.sin(a) for a in[i*pi/16 for i in range(32)]]; M_=mat('#a33a28',.85,sheen=.4) if w=='foulard' else mat('#5a3420',.55); f=c+u*R
        o=[tube(P,.075 if w=='foulard' else .045,M_,True)]
        if w=='foulard':
            a,b_,t=f+v*R*.72-u*R*.3,f-v*R*.72-u*R*.3,f+Vector((-.1,0,-.42)); g=f+Vector((-.085,0,-.05)); me=bpy.data.meshes.new('b'); me.from_pydata([a,b_,t,g],[],[(0,3,2),(3,1,2),(0,1,3)]); q=put(me,M_); y=q.modifiers.new('s','SUBSURF'); y.levels=y.render_levels=3; y.subdivision_type='SIMPLE'; h=q.modifiers.new('h','SMOOTH'); h.iterations=4; s=q.modifiers.new('t','SOLIDIFY'); s.thickness=.04; o.append(q)
        else:
            G_=mat('#d3a23c',.22,metal=1); L=f+Vector((-.03,0,-.27)); o+=[lathe([(.02,.0),(.15,.0),(.14,.06),(.11,.17),(.06,.23),(.02,.24)],G_,L,sub=2),sph(L+Vector((0,0,-.01)),.045,G_)]
    if w=='bottes':
        G_=mat('#2f5140',.3,.6)
        for x in FT[0]:
            for s in(1,-1): q=(x,s*FT[1]); r=FT[2]; o+=[lathe([(r*1.0,.0),(r*1.05,.03),(r*1.0,.1),(r*.98,.3),(r*1.1,.32),(r*1.1,.36),(r*.8,.36)],G_,(*q,0),sub=1,seg=32),sph((x-r*.75,q[1],.075),(r*1.05,r*.95,.085),G_)]
    return o
def animal(k,loc,rz=.4,s=1,coat='creme',pat=None,ac=(),mud=0):
    e=bpy.data.objects.new('e',None); C.objects.link(e); K=Kit(e); dark=coat in('creme','miel'); c=K.coat(COATS[coat],pat,COATS['brun'] if dark else COATS['creme'],mud); fx={}
    F=lambda h:fx.setdefault(h,K.coat(h,mud=mud,ro=.6)); f,q=KIND[k]; o=f(c,F); a=[z for w in ac for z in acc(k,w)]
    for z in o+a: z.parent=e
    e.location=loc; e.rotation_euler=(0,0,rz); e.scale=(s*q,)*3; return e,K,c,fx,o,a
