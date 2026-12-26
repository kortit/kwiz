# one sheet of layers per animal: 6 coats, 2 patterns x 2 colours, 5 accessories, mud
import sys; k=sys.argv[5]; exec(open('troupe.py').read()); D=os.environ['OUTD']
if __name__=='__main__':
    e,K,c,fx,o,_=animal(k,(0,0,0),.5); accs={w:acc(k,w) for w in('chapeau','lunettes','foulard','cloche','bottes')}
    for v in accs.values():
        for z in v: z.parent=e
    ca=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',ca); C.objects.link(co); S.camera=co; ca.type='ORTHO'; ca.ortho_scale=2.9; co.location=(-.02,-12,2.25); co.rotation_euler=(Vector((-.02,0,1.12))-co.location).to_track_quat('-Z','Y').to_euler()
    world('#d9e4e6',.75); sun((math.radians(56),0,math.radians(-52)),3.4,.05,'#ffe2b4'); light((6,-12,8),(0,0,1),260,6,'#cfe0ee')
    r=S.render; r.engine='CYCLES'; r.film_transparent=True; r.image_settings.color_mode='RGBA'; r.resolution_x=r.resolution_y=W; S.cycles.use_denoising=True; S.view_settings.view_transform='AgX'
    try: S.view_settings.look='AgX - Medium High Contrast'
    except Exception: pass
    hold=bpy.data.materials.new('h'); hold.use_nodes=True; n=hold.node_tree; h=n.nodes.new('ShaderNodeHoldout'); n.links.new(h.outputs[0],next(x for x in n.nodes if x.type=='OUTPUT_MATERIAL').inputs[0])
    slots=[(z,z.data.materials[0]) for z in o]
    def setm(f):
        for z,m in slots: z.data.materials[0]=f(m)
    def vis(w):
        for q,v in accs.items():
            for z in v: z.hide_render=q!=w
    def shot(nm,spp): S.cycles.samples=spp; r.filepath=f'{D}/{k}-{nm}.png'; bpy.ops.render.render(write_still=True)
    vis(None); mats={}
    for nm,h_ in COATS.items(): q=K.coat(h_); setm(lambda m:q if m is c else m); shot(nm,SPP)
    q=K.coat(MUD,ro=.3); setm(lambda m:q); shot('boue',SPP)
    S.view_settings.view_transform='Standard'
    try: S.view_settings.look='None'
    except Exception: pass
    blk=K.coat('#000000',flat_='x'); 
    em=bpy.data.materials.new('k'); em.use_nodes=True; N_=em.node_tree; E_=N_.nodes.new('ShaderNodeEmission'); E_.inputs[0].default_value=(0,0,0,1); N_.links.new(E_.outputs[0],next(x for x in N_.nodes if x.type=='OUTPUT_MATERIAL').inputs[0])
    for p in('taches','bande'): q=K.coat('#000000',flat_=p); setm(lambda m:q if m is c else em); shot('m_'+p,6)
    q=K.coat('#000000',flat_='mud'); setm(lambda m:q); shot('m_boue',6)
    S.view_settings.view_transform='AgX'
    try: S.view_settings.look='AgX - Medium High Contrast'
    except Exception: pass
    setm(lambda m:hold)
    for w in accs: vis(w); shot(w,SPP)
