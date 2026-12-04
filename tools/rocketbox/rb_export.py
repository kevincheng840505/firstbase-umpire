import bpy, sys, os
A='/home/user/rb/Assets/'; OUT='/home/user/work/out/'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=A+'Avatars/Professions/Sports_Male_02/Export/Sports_Male_02.fbx')
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]; mesh=[o for o in bpy.data.objects if o.type=='MESH'][0]
for o in list(bpy.data.objects):
    if o.type=='EMPTY': bpy.data.objects.remove(o)
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
arm.animation_data_clear()
def material(name,col,nrm,rough):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(OUT+col); nt.links.new(t.outputs[0],b.inputs['Base Color'])
    n=nt.nodes.new('ShaderNodeTexImage'); n.image=bpy.data.images.load(OUT+nrm); n.image.colorspace_settings.name='Non-Color'
    nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n.outputs[0],nm.inputs['Color']); nt.links.new(nm.outputs[0],b.inputs['Normal'])
    b.inputs['Roughness'].default_value=rough; return m
mesh.data.materials[0]=material('rb_body','body_home.jpg','body_normal.jpg',0.8)
mesh.data.materials[1]=material('rb_head','head_color.jpg','head_normal.jpg',0.55)
mesh.name='rb_player'
clips=sys.argv[sys.argv.index('--')+1:]
arm.animation_data_create(); clips_done=set()
for c in clips:
    path=[A+'Animations/'+d+'/'+c+'.max.fbx' for d in os.listdir(A+'Animations') if os.path.exists(A+'Animations/'+d+'/'+c+'.max.fbx')][0]
    before=set(bpy.data.objects); acts=set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=path)
    src=[o for o in set(bpy.data.objects)-before if o.type=='ARMATURE'][0]
    sact=src.animation_data.action; f0,f1=[int(x) for x in sact.frame_range]
    # retarget: copy world-space transforms bone by bone (rest poses differ between files)
    bpy.context.view_layer.objects.active=arm; arm.select_set(True)
    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm.pose.bones:
        if pb.name in src.pose.bones:
            k=pb.constraints.new('COPY_ROTATION'); k.target=src; k.subtarget=pb.name
            if pb.name=='Bip01 Pelvis':
                c2=pb.constraints.new('COPY_LOCATION'); c2.target=src; c2.subtarget=pb.name
    act=bpy.data.actions.new(c); arm.animation_data.action=act
    bpy.ops.nla.bake(frame_start=f0,frame_end=f1,only_selected=False,visual_keying=True,clear_constraints=True,use_current_action=True,bake_types={'POSE'})
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.animation_data.action=None
    for o in set(bpy.data.objects)-before: bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        if a is not act and a.name not in clips_done: bpy.data.actions.remove(a)
    clips_done.add(c)
    tr=arm.animation_data.nla_tracks.new(); tr.name=c; st=tr.strips.new(c,int(act.frame_range[0]),act); 
    print('clip',c,act.frame_range[:])
bpy.ops.export_scene.gltf(filepath=OUT+'rb_player.glb',export_format='GLB',export_animations=True,export_animation_mode='NLA_TRACKS',export_image_format='JPEG',export_jpeg_quality=88,export_def_bones=True if False else False,export_yup=True)
print('size',os.path.getsize(OUT+'rb_player.glb'))
