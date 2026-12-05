import bpy, sys, os
A='/home/user/rb/Assets/'; OUT='/home/user/work/out/'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=A+'Avatars/Professions/Pilot_Male_03/Export/Pilot_Male_03.fbx')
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
mesh.data.materials[0]=material('rb_body','pm_home.jpg','pm_body_normal.jpg',0.8)
mesh.data.materials[1]=material('rb_head','pm_head_color.jpg','pm_head_normal.jpg',0.55)
mesh.name='rb_player'

HW=float(os.environ.get('HW','0.232')); HT=float(os.environ.get('HT','0.022')); HB=float(os.environ.get('HB','0.022')); HDEC=float(os.environ.get('HDEC','0.12'))

import bmesh, math
from mathutils import Vector, Matrix
Mw=mesh.matrix_world
# ---- remove the pilot cap: separate head-material shells above the brow (the eyes stay) ----
bm=bmesh.new(); bm.from_mesh(mesh.data); seen=set(); kill=[]
for f in bm.faces:
    if f.index in seen: continue
    st=[f]; comp=[]; seen.add(f.index)
    while st:
        g=st.pop(); comp.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); st.append(h)
    vs={v for g in comp for v in g.verts}; cz=sum((Mw@v.co).z for v in vs)/len(vs)
    if len(comp)<2000 and all(g.material_index==1 for g in comp) and cz>1.70: kill+=comp
bmesh.ops.delete(bm,geom=kill,context='FACES'); bm.to_mesh(mesh.data); bm.free()
print('cap faces removed',len(kill))
# ---- batting helmet from the CC-BY "Baseball Helmet" by Microsoft (Sketchfab), STL ----
bpy.ops.wm.stl_import(filepath='/home/user/work/helmet.stl')
helm=bpy.context.selected_objects[0]; helm.name='rb_helmet'
helm.rotation_euler=(math.radians(50),0,0); bpy.context.view_layer.objects.active=helm
bpy.ops.object.transform_apply(location=False,rotation=True,scale=False)
dec=helm.modifiers.new('d','DECIMATE'); dec.ratio=HDEC; bpy.ops.object.modifier_apply(modifier='d')
co=[v.co.copy() for v in helm.data.vertices]
mn=Vector((min(c.x for c in co),min(c.y for c in co),min(c.z for c in co))); mx=Vector((max(c.x for c in co),max(c.y for c in co),max(c.z for c in co)))
sc=HW/(mx.x-mn.x)
headtop=max((Mw@v.co).z for v in mesh.data.vertices if abs((Mw@v.co).x)<0.03 and (Mw@v.co).z>1.6)
backy=max((Mw@v.co).y for v in mesh.data.vertices if (Mw@v.co).z>1.65)
for v in helm.data.vertices:
    c=(v.co-mn)*sc
    v.co=Vector((c.x-(mx.x-mn.x)*sc/2, c.y+(backy+HB)-(mx.y-mn.y)*sc, c.z+(headtop+HT)-(mx.z-mn.z)*sc))
for p in helm.data.polygons: p.use_smooth=True
helm.data.shade_auto_smooth if False else None
hm=bpy.data.materials.new('rb_helmet'); hm.use_nodes=True; bs=hm.node_tree.nodes['Principled BSDF']
bs.inputs['Base Color'].default_value=(0.02,0.035,0.11,1); bs.inputs['Roughness'].default_value=0.18
helm.data.materials.append(hm)
mw=helm.matrix_world.copy(); helm.parent=arm; helm.parent_type='BONE'; helm.parent_bone='Bip01 Head'; helm.matrix_world=mw
print('helmet tris',sum(len(p.vertices)-2 for p in helm.data.polygons),'headtop',round(headtop,3),'backy',round(backy,3),'scale',sc)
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
bpy.ops.export_scene.gltf(filepath=OUT+'rb_pilot.glb',export_format='GLB',export_animations=True,export_animation_mode='NLA_TRACKS',export_image_format='JPEG',export_jpeg_quality=88,export_def_bones=True if False else False,export_yup=True)
print('size',os.path.getsize(OUT+'rb_pilot.glb'))
