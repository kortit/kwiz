from lib import *
S.render.resolution_x=1600; S.render.resolution_y=1000
def grain(name,cols,scale,rough=.4,coat=.3,bump=.15,size=1.6,dist=1.0,metal=0,detail=10):
    m=bpy.data.materials.new(name); m.use_nodes=True; n,l=m.node_tree.nodes,m.node_tree.links; b=next(x for x in n if x.type=='BSDF_PRINCIPLED')
    t=n.new('ShaderNodeTexCoord'); p=n.new('ShaderNodeMapping'); p.inputs['Scale'].default_value=scale; z=n.new('ShaderNodeTexNoise'); r=n.new('ShaderNodeValToRGB'); u=n.new('ShaderNodeBump')
    for k,v in(('Scale',size),('Detail',detail),('Roughness',.6),('Distortion',dist)): z.inputs[k].default_value=v
    e=r.color_ramp.elements
    while len(e)<len(cols): e.new(.5)
    for i,c in enumerate(cols): e[i].position=.28+.46*i/(len(cols)-1); e[i].color=rgb(c)
    u.inputs['Strength'].default_value=bump; u.inputs['Distance'].default_value=.01
    l.new(t.outputs['Object'],p.inputs[0]); l.new(p.outputs[0],z.inputs[0]); l.new(z.outputs[0],r.inputs[0]); l.new(r.outputs[0],b.inputs['Base Color']); l.new(z.outputs[0],u.inputs['Height']); l.new(u.outputs[0],b.inputs['Normal'])
    b.inputs['Roughness'].default_value=rough; b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.2; b.inputs['Metallic'].default_value=metal; return m
def ring(prof,m,loc=(0,0,0),seg=96):
    v=[(r*math.cos(2*pi*i/seg),r*math.sin(2*pi*i/seg),z) for r,z in prof for i in range(seg)]
    f=[(j*seg+i,j*seg+(i+1)%seg,(j+1)*seg+(i+1)%seg,(j+1)*seg+i) for j in range(len(prof)-1) for i in range(seg)]
    me=bpy.data.meshes.new('r'); me.from_pydata(v,[],f); o=put(me,m); o.location=loc
    for p in me.polygons: p.use_smooth=True
    return o
def glassm(c='#ffffff',rough=0,ior=1.45):
    m=mat(c,rough,trans=1); next(x for x in m.node_tree.nodes if x.type=='BSDF_PRINCIPLED').inputs['IOR'].default_value=ior; return m
def tumbler(x,y,z,r,h,c=None,fill=.6):
    w=.03; lathe([(r*.82,0),(r*.86,.02),(r,h),(r-w,h),(r*.86-w,.08),(.01,.08)],glassm(),(x,y,z),seg=72,sub=1)
    if c: 
        q=r*.86-w-.004; R=q+(r-w-q)*fill; lathe([(q,.085),(R,h*fill),(.01,h*fill)],mat(c,.05,.6,trans=.35),(x,y,z),seg=72,sub=0)
def wine(x,y,z,s,c=None,fill=.5):
    g=glassm(); lathe([(.36,0),(.35,.012),(.05,.05),(.025,.12),(.025,.6),(.06,.68),(.26,.82),(.36,1.05),(.34,1.4),(.29,1.62),(.275,1.62),(.325,1.4),(.345,1.05),(.25,.84),(.01,.72)],g,(x,y,z),scale=(s,)*3,seg=72,sub=1)
    if c: lathe([(.02,.73),(.24,.845),(.335,1.04),(.337,1.1),(.01,1.1)],mat(c,.04,.8,trans=.25),(x,y,z),scale=(s,)*3,seg=72,sub=1)
def espresso(x,y,z,s=1,c='#f4f1ea',full=True,rot=.6):
    M=mat(c,.12,1); lathe([(.35,0),(.4,.02),(.72,.09),(.74,.11),(.7,.115),(.4,.05),(.01,.05)],M,(x,y,z),scale=(s,)*3,seg=72,sub=1); lathe([(.2,.05),(.24,.07),(.38,.3),(.42,.52),(.395,.52),(.35,.3),(.2,.11),(.01,.1)],M,(x,y,z),scale=(s,)*3,seg=72,sub=1)
    if full: cyl((x,y,z+.42*s),.39*s,.02*s,grain('crema',['#5a2c12','#9a5a26','#c98d4a'],(1,1,1),.25,.6,0,1.6,.5),.004)
    else: cyl((x,y,z+.13*s),.24*s,.02*s,mat('#3a1c0c',.4),.004)
    a=rot; tube([(x+q*s*math.cos(a)-k*s*math.sin(a),y+q*s*math.sin(a)+k*s*math.cos(a),z+w*s) for q,k,w in((.4,-.05,.34),(.52,-.13,.36),(.62,-.0,.34),(.52,.12,.3),(.38,.05,.24))],.04*s,M)
    b=a+2.2; tube([(x+q*s*math.cos(b),y+q*s*math.sin(b),z+w*s) for q,w in((.5,.13),(.75,.16),(1.05,.17))],.02*s,mat('#d8d8d6',.18,metal=1)); sph((x+.52*s*math.cos(b),y+.52*s*math.sin(b),z+.14*s),(.13*s,.085*s,.02*s),mat('#d8d8d6',.18,metal=1),(0,0,b))
def paper(x,y,w,h,z=.012,rot=0,c='#f3ead7',curl=0,torn=False,rough=.9):
    nx,ny=24,80; v=[];f=[]; rg=random.Random(int(x*100+w*10))
    for j in range(ny+1):
        for i in range(nx+1):
            a,b=(i/nx-.5)*w,(j/ny-.5)*h; e=max(0,abs(j/ny-.5)*2-.86)/.14
            zz=z+curl*e*e+.05*w/3*(abs(a)/w*2)**4*(1 if curl else .4)+.004*math.sin(a*3+b*2)
            if torn and j in(0,ny): b+=.045*(1 if i%2 else -1)
            v.append((x+a*math.cos(rot)-b*math.sin(rot),y+a*math.sin(rot)+b*math.cos(rot),zz))
    for j in range(ny):
        for i in range(nx): k=j*(nx+1)+i; f.append((k,k+1,k+nx+2,k+nx+1))
    me=bpy.data.meshes.new('p'); me.from_pydata(v,[],f); return put(me,mat(c,rough,bump=.12,bscale=30,var=.02))
def top(): 
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); C.objects.link(o); S.camera=o; o.location=(0,0,11.5); c.lens=42
    S.render.resolution_x=1600; S.render.resolution_y=1000
def spot(loc,to,power,angle,color,blend=.6,r=.08):
    l=bpy.data.lights.new('s','SPOT'); l.energy=power; l.spot_size=angle; l.spot_blend=blend; l.shadow_soft_size=r; l.color=rgb(color)[:3]; o=bpy.data.objects.new('l',l); C.objects.link(o); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
def out(contrast=None):
    r=S.render; r.engine='CYCLES'; c=S.cycles; c.samples=SPP; c.use_adaptive_sampling=True; c.adaptive_threshold=.02; c.use_denoising=True; c.max_bounces=10; c.transmission_bounces=8; c.caustics_refractive=False; c.sample_clamp_indirect=4
    r.resolution_x=W; r.resolution_y=round(W*5/8); r.image_settings.file_format='PNG'; r.filepath=OUT; S.view_settings.view_transform='AgX'
    try: S.view_settings.look='AgX - Medium High Contrast'
    except Exception as e: print(e)
    bpy.ops.render.render(write_still=True)
