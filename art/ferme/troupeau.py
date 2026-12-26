exec(open('troupe.py').read())
MODE=sys.argv[1]
if True:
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
    PUD=(1.32,-1.75,1.36,1.0) if sys.argv[1]=='reveal' else None
    for _ in range(15000):
        y=-7.5+17*rg.random()**1.7; x=rg.uniform(-1,1)*(5.2+(y+8)*.62); 
        if PUD and ((x-PUD[0])/PUD[2])**2+((y-PUD[1])/PUD[3])**2<1: continue
        q=bpy.data.objects.new('g',rg.choice(ms)); C.objects.link(q); q.location=(x,y,hz(x,y)-.01); q.rotation_euler=(0,0,rg.uniform(0,6)); s=rg.uniform(.7,1.3); q.scale=(s,s,s)

    sk=('creme','miel','roux','brun','ardoise','noir'); HD='chapeau lunettes foulard cloche bottes'.split()
    def one(k,x,y,rz,s=1,c='creme',p=None,ac=(),mud=0): return animal(k,(x,y,hz(x,y)-.02),rz,s,c,p,ac,mud)
    if MODE=='reveal':
        camera((0,-13.5,2.6),(0,0,2.35),42); X=lambda i:(i-1.5)*2.55
        one('vache',X(0)+.3,-1.2,.42,1.0,'creme','taches',('foulard',)); one('poule',X(1)+.06,-1.2,.45,1.06,'roux',None,('chapeau',)); one('cochon',X(2)+.06,-1.45,.42,1.05,'creme',None,('lunettes',),1); one('cheval',X(3)-.05,-1.2,.42,1.02,'brun','bande',('cloche',))
        P=[]; F_=[]; rr=random.Random(3); ph=[rr.uniform(0,6) for _ in range(4)]
        for a in range(64):
            t=a*2*pi/64; q=1+.07*math.sin(3*t+ph[0])+.05*math.sin(5*t+ph[1])+.03*math.sin(9*t+ph[2])
            for u in range(1,9): x=PUD[0]+PUD[2]*q*u/8*math.cos(t)*1.02; y=PUD[1]+PUD[3]*q*u/8*math.sin(t)*1.02; P.append((x,y,hz(x,y)+.045-.05*(u/8)**6))
        P.append((PUD[0],PUD[1],hz(PUD[0],PUD[1])+.045))
        for a in range(64):
            b=(a+1)%64
            for u in range(7): F_.append((a*8+u,a*8+u+1,b*8+u+1,b*8+u))
            F_.append((512,a*8,b*8))
        me=bpy.data.meshes.new('p'); me.from_pydata(P,[],F_); put(me,mat('#3b2718',.34,.35,bump=.3,bscale=5))
        for k in range(26): t=rr.uniform(0,6.28); q=rr.uniform(.95,1.22); x,y=PUD[0]+PUD[2]*q*math.cos(t),PUD[1]+PUD[3]*q*math.sin(t); sph((x,y,hz(x,y)+.03),(rr.uniform(.02,.06),)*3,mat(MUD,.25,.6))
        B=[('mouton',-6.3,7,'creme',None),('cheval',-4.2,8.6,'noir',None),('mouton',-2.2,7.8,'ardoise',None),('vache',.2,9.2,'roux',None),('canard',2.0,7.6,'creme',None),('mouton',4.1,9,'creme',None),('cochon',6.4,7.6,'miel','taches'),('poule',-.9,7.4,'creme',None)]
        for i,(k,x,y,c,p) in enumerate(B): one(k,x,y,rg.uniform(-.4,.8)+(pi if i%3==0 else 0),1.05,c,p)
        S.camera.data.dof.use_dof=True; S.camera.data.dof.focus_distance=12.3; S.camera.data.dof.aperture_fstop=1.2
    else:
        camera((0,-13.5,2.5),(0,0,2.75),42)
        if MODE in('home','troupeau'):
            L=[('mouton',-5.3,-.9,'creme',None,()),('poule',-3.55,-2.3,'roux',None,('chapeau',)),('vache',-2.1,-.5,'creme','taches',('foulard',)),('canard',-.55,-3.0,'creme',None,('bottes',)),('cochon',1.45,-1.6,'creme',None,('lunettes',)),('cheval',3.5,-.2,'brun',None,('cloche',)),('mouton',4.2,-2.4,'noir',None,('chapeau',)),('vache',6.6,.6,'roux','bande',()),('cochon',-4.3,2.4,'ardoise','bande',()),('cheval',-6.6,3.2,'creme','taches',()),('mouton',.1,2.0,'miel',None,()),('poule',1.75,2.2,'creme',None,()),('vache',-1.4,4.3,'noir','bande',()),('mouton',3.4,4.0,'creme',None,()),('cochon',5.6,4.2,'roux','taches',()),('canard',-2.75,2.2,'ardoise',None,()),('mouton',-3.6,6.4,'ardoise',None,()),('cheval',1.2,6.6,'roux',None,()),('mouton',6.8,7.2,'creme',None,()),('vache',4.4,7.8,'miel','taches',()),('mouton',-.6,8.8,'creme',None,())]
            for i,(k,x,y,c,p,a) in enumerate(L): one(k,x,y,rg.uniform(.05,.75)+(pi if i in(7,10,13,17,19) else 0),{'canard':.8,'poule':.86}.get(k,1.02),c,p,a)
    # The game stacks three pictures to get depth: the sky with its hills, the meadow, and the meadow with its herd.
    away=[o for o in C.objects if o.type=='MESH' and o.location.y>40]
    if MODE=='ciel':
        for o in C.objects: o.hide_render=o.type=='MESH' and o not in away
    if MODE in('pre','troupeau'):
        for o in away: o.hide_render=True
        S.render.film_transparent=True
    sun((math.radians(63),0,math.radians(-62)),3.6,.03,'#ffdca6'); light((6,-12,8),(0,0,1),300,6,'#cfe0ee')
out()
