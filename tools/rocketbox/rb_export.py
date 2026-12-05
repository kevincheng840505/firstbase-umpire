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

import bmesh, math
from mathutils import Vector, Matrix
def B(n): return Vector(arm.matrix_world@arm.data.bones[n].head_local)
# ---- tighten soccer-short flare into baseball pants; blouse the fabric over knee/calf ----
Mw=mesh.matrix_world; Mi=Mw.inverted()
for side in 'LR':
    hip,knee,ank=B(f'Bip01 {side} Thigh'),B(f'Bip01 {side} Calf'),B(f'Bip01 {side} Foot')
    sgn=1 if hip.x>0 else -1
    for v in mesh.data.vertices:
        w=Mw@v.co
        if w.x*sgn<0.015 or w.z<0.30 or w.z>0.88: continue
        if w.z>knee.z: c=hip.lerp(knee,(hip.z-w.z)/(hip.z-knee.z))
        else: c=knee.lerp(ank,(knee.z-w.z)/(knee.z-ank.z))
        d=Vector((w.x-c.x,w.y-c.y,0)); r=d.length
        if r<1e-4 or r>0.2: continue
        t=min(max((w.z-0.50)/(0.86-0.50),0),1)
        rref=0.066+0.034*t
        if r>rref: nr=rref+(r-rref)*0.30
        else: nr=r
        # loose fabric from just above the sock line up to the hem
        k=min(max((w.z-0.36)/0.08,0),1)*min(max((0.60-w.z)/0.06,0),1)
        nr*=1+0.13*k
        w2=Vector((c.x,c.y,w.z))+d*(nr/r)
        v.co=Mi@w2
# ---- batting helmet, parented to the head bone ----
cx,cy,cz=0.0,-0.018,1.690; rx,ry,rz=0.104,0.118,0.126
def cut(th):  # th: 0 = face (+y), +-pi/2 = sides
    c=math.cos(th); f=max(c,0)**2; bk=max(-c,0)**2; sd=math.sin(th)**2
    base=1.728*f+1.662*sd+1.600*bk
    flap=math.exp(-((th-math.pi/2+0.05)/0.50)**4)   # ear flap on +x side
    return base-0.088*flap
NU,NV=128,30; bm=bmesh.new(); rows=[]
for j in range(NV+1):
    row=[]
    for i in range(NU):
        th=2*math.pi*i/NU; zc=min(cut(th),cz+rz*0.999)
        amax=math.acos(max(-0.97,(zc-cz)/rz)); al=amax*j/NV
        z=cz+rz*math.cos(al); sh=math.sin(al)
        if z<cz-0.01: sh=max(sh,0.93)   # keep the flap close to the face below the equator
        row.append(bm.verts.new((cx+rx*sh*math.sin(th), cy-ry*sh*math.cos(th), z)))
    rows.append(row)
for j in range(NV):
    for i in range(NU):
        a_,b_,c_,d_=rows[j][i],rows[j][(i+1)%NU],rows[j+1][(i+1)%NU],rows[j+1][i]
        if j==0: 
            if a_ is not b_: pass
        bm.faces.new([a_,b_,c_,d_]) if j>0 else None
top=bm.verts.new((cx,cy,cz+rz))
for i in range(NU): bm.faces.new([top,rows[1][(i+1)%NU],rows[1][i]])
for v in rows[0]: bm.verts.remove(v)
bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
hm=bpy.data.meshes.new('rb_helmet'); bm.to_mesh(hm)
helm=bpy.data.objects.new('rb_helmet',hm); bpy.context.collection.objects.link(helm)
s=helm.modifiers.new('s','SOLIDIFY'); s.thickness=0.011; s.offset=1; s.use_rim=True
# ear-flap jaw extension: push flap verts slightly outward/forward for a flared rim
bpy.context.view_layer.objects.active=helm
bpy.ops.object.modifier_apply(modifier='s')
# brim
bm=bmesh.new(); N=24
for i in range(N+1):
    a=-0.85+1.7*i/N
    for rr,zz in ((0.97,0.0),(1.40,-0.022)):
        bm.verts.new((cx+math.sin(a)*rx*(1+(rr-1)*0.35), cy-math.cos(a)*ry*rr, 1.730+zz-0.010*a*a))
bm.verts.ensure_lookup_table()
for i in range(N):
    bm.faces.new([bm.verts[2*i],bm.verts[2*i+2],bm.verts[2*i+3],bm.verts[2*i+1]])
bmm=bpy.data.meshes.new('brim'); bm.to_mesh(bmm); br=bpy.data.objects.new('brim',bmm); bpy.context.collection.objects.link(br)
s=br.modifiers.new("s","SOLIDIFY"); s.thickness=0.005
bpy.context.view_layer.objects.active=br; bpy.ops.object.modifier_apply(modifier='s')
bpy.ops.object.select_all(action='DESELECT'); helm.select_set(True); br.select_set(True); bpy.context.view_layer.objects.active=helm; bpy.ops.object.join()
for p in helm.data.polygons: p.use_smooth=True
hmat=bpy.data.materials.new('rb_helmet'); hmat.use_nodes=True; bs=hmat.node_tree.nodes['Principled BSDF']
bs.inputs['Base Color'].default_value=(0.03,0.05,0.16,1); bs.inputs['Roughness'].default_value=0.28
helm.data.materials.append(hmat)
mw=helm.matrix_world.copy(); helm.parent=arm; helm.parent_type='BONE'; helm.parent_bone='Bip01 Head'; helm.matrix_world=mw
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
