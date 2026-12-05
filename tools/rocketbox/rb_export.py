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
def interp(tab,x):
    for (x0,y0),(x1,y1) in zip(tab,tab[1:]):
        if x0<=x<=x1: return y0+(y1-y0)*(x-x0)/(x1-x0)
    return tab[0][1] if x<tab[0][0] else tab[-1][1]
PROF=[(0.10,0.062),(0.13,0.064),(0.17,0.071),(0.30,0.073),(0.45,0.079),(0.56,0.084),(0.70,0.090),(0.86,0.100)]
# ---- tighten soccer-short flare into baseball pants; blouse the fabric over knee/calf ----
Mw=mesh.matrix_world; Mi=Mw.inverted()
for side in 'LR':
    hip,knee,ank=B(f'Bip01 {side} Thigh'),B(f'Bip01 {side} Calf'),B(f'Bip01 {side} Foot')
    sgn=1 if hip.x>0 else -1
    for v in mesh.data.vertices:
        w=Mw@v.co
        if w.x*sgn<0.015 or w.z<0.115 or w.z>0.88: continue
        if w.z>knee.z: c=hip.lerp(knee,(hip.z-w.z)/(hip.z-knee.z))
        else: c=knee.lerp(ank,(knee.z-w.z)/(knee.z-ank.z))
        d=Vector((w.x-c.x,w.y-c.y,0)); r=d.length
        if r<1e-4 or r>0.2: continue
        rprof=interp(PROF,w.z)
        if r>rprof: nr=rprof+(r-rprof)*0.22
        else: nr=r+(rprof-r)*0.85*min(1,max(0,(0.80-w.z)/0.10))   # straight, loose leg down to the ankle
        phi=math.atan2(d.x*sgn,-d.y)            # 0 = front of the leg
        if w.z<0.80: nr*=1+0.05*math.exp(-(phi/0.16)**2)*min(1,max(0,(w.z-0.14)/0.06))   # pressed front crease
        w2=Vector((c.x,c.y,w.z))+d*(nr/r)
        v.co=Mi@w2
bm=bmesh.new(); bm.from_mesh(mesh.data)
band=[v for v in bm.verts if abs((Mw@v.co).x)>0.02 and 0.47<(Mw@v.co).z<0.68]
for _ in range(8): bmesh.ops.smooth_vert(bm,verts=band,factor=0.5,use_axis_x=True,use_axis_y=True,use_axis_z=True)
bm.to_mesh(mesh.data); bm.free()
# ---- batting helmet (modelled on a pro single-flap shell: short moulded brim, vents,
#      flap over the left ear down to the jaw with an ear hole, low flared back, rubber edge trim) ----
cx,cy,cz=0.0,-0.015,1.690; rx,ry,rz=0.104,0.122,0.126
def interp(tab,x):
    for (x0,y0),(x1,y1) in zip(tab,tab[1:]):
        if x0<=x<=x1: return y0+(y1-y0)*(x-x0)/(x1-x0)
    return tab[-1][1]
# degrees from the face (-y); + = left side (+x, the flap side facing the pitcher for a right-handed batter)
FLAP=[(0,1.726),(40,1.721),(52,1.706),(58,1.692),(66,1.662),(74,1.622),(81,1.590),(90,1.570),(100,1.563),(112,1.568),(124,1.588),(136,1.612),(150,1.612),(165,1.598),(180,1.592)]
OPEN=[(0,1.726),(40,1.721),(60,1.700),(74,1.676),(90,1.668),(108,1.664),(124,1.636),(148,1.602),(165,1.592),(180,1.588)]
def cut(th):
    d=math.degrees(th); return interp(FLAP,abs(d))
EAR=(math.radians(96),1.650)   # ear hole centre (angle, height)
def ellip(th,z):
    al=math.acos(max(-0.97,min(1,(z-cz)/rz))); sh=math.sin(al)
    if z<cz-0.01: sh=max(sh,0.95)
    if abs(th)>math.radians(120) and z<1.635: sh*=1+0.07*min(1,(1.635-z)/0.04)   # rear flare
    a=abs(math.degrees(th))
    if a>45:
        zr=interp([(45,1.722),(70,1.712),(110,1.690),(150,1.660),(180,1.650)],a)
        sh*=1+0.045*min(1,max(0,(zr-z)/0.006))
    return Vector((cx+rx*sh*math.sin(th), cy-ry*sh*math.cos(th), z))
NU,NV=112,34; bm=bmesh.new(); rows=[]
for j in range(1,NV+1):
    row=[]
    for i in range(NU):
        th=2*math.pi*i/NU-math.pi; zc=cut(th)
        amax=math.acos(max(-0.97,(zc-cz)/rz)); al=amax*j/NV
        row.append(bm.verts.new(ellip(th,cz+rz*math.cos(al))))
    rows.append(row)
top=bm.verts.new((cx,cy,cz+rz))
def inhole(v):
    p=v.co; th=math.atan2(p.x-cx,-(p.y-cy))
    return ((th-EAR[0])/math.radians(10))**2+((p.z-EAR[1])/0.019)**2<1
for i in range(NU): bm.faces.new([top,rows[0][(i+1)%NU],rows[0][i]])
for j in range(NV-1):
    for i in range(NU):
        q=[rows[j][i],rows[j][(i+1)%NU],rows[j+1][(i+1)%NU],rows[j+1][i]]
        bm.faces.new(q)
bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
hm=bpy.data.meshes.new('rb_helmet'); bm.to_mesh(hm)
helm=bpy.data.objects.new('rb_helmet',hm); bpy.context.collection.objects.link(helm)
def mk(name,col,rough):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=col; b.inputs['Roughness'].default_value=rough; return m
hmat=mk('rb_helmet',(0.025,0.04,0.13,1),0.22); trim=mk('rb_helmet_trim',(0.012,0.012,0.012,1),0.7)
helm.data.materials.append(hmat); helm.data.materials.append(trim)
sm=helm.modifiers.new('s','SOLIDIFY'); sm.thickness=0.010; sm.offset=1; sm.use_rim=True; sm.material_offset=1; sm.material_offset_rim=1
bpy.context.view_layer.objects.active=helm; bpy.ops.object.modifier_apply(modifier='s')
parts=[helm]
def surf(th,al):
    z=cz+rz*math.cos(al); p=ellip(th,z)
    n=Vector(((p.x-cx)/rx**2,(p.y-cy)/ry**2,(p.z-cz)/rz**2)).normalized(); return p,n
# brim: short, moulded, slightly drooped, wraps temple to temple
bm=bmesh.new(); N=30; W=math.radians(58)
for i in range(N+1):
    th=-W+2*W*i/N; e=math.cos(math.pi/2*abs(th)/W)**0.55
    z0=1.724
    p,_=surf(th,math.acos((z0-cz)/rz)); out=Vector((math.sin(th),-math.cos(th),0))
    bm.verts.new(p+out*0.004)
    bm.verts.new(p+out*(0.004+0.070*e)+Vector((0,0,-0.005*e)))
bm.verts.ensure_lookup_table()
for i in range(N): bm.faces.new([bm.verts[2*i],bm.verts[2*i+1],bm.verts[2*i+3],bm.verts[2*i+2]])
bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
me=bpy.data.meshes.new('brim'); bm.to_mesh(me); br=bpy.data.objects.new('brim',me); bpy.context.collection.objects.link(br)
br.data.materials.append(hmat); br.data.materials.append(trim)
sm=br.modifiers.new('s','SOLIDIFY'); sm.thickness=0.007; sm.offset=0; sm.use_rim=True
bpy.context.view_layer.objects.active=br; bpy.ops.object.modifier_apply(modifier='s'); parts.append(br)
# vents: dark slots in the shell (two front, two crown, two rear) + perforations on the ear hole ring
SPEC=[(0.16,0.42,0.008,0.022,0,0),(-0.16,0.42,0.008,0.022,0,0),(0.0,0.62,0.006,0.030,0,0)]
for sg in (1,-1):
    ea=math.acos((EAR[1]-cz)/rz)
    SPEC+= [(sg*EAR[0],ea,0.036,0.015,sg*0.75,0),(sg*math.radians(80),ea+0.33,0.006,0.006,0,1),(sg*math.radians(106),ea+0.40,0.006,0.006,0,1),
            (sg*math.radians(66),0.98,0.016,0.004,sg*0.5,0)]
grey=mk('rb_screw',(0.35,0.35,0.36,1),0.3); helm.data.materials.append(grey)
for th,al,L,Wd,rot,isScrew in SPEC:
    p,n=surf(th,al); t=Vector((-math.sin(th)*math.cos(al)*0,0,0))
    # meridian tangent (front-back) and its side vector
    p2,_=surf(th,al+0.01); tm=(p2-p).normalized(); ts=n.cross(tm).normalized(); tm,ts=tm*math.cos(rot)+ts*math.sin(rot),ts*math.cos(rot)-tm*math.sin(rot)
    bm=bmesh.new(); vs=[]
    for k in range(16):
        a=2*math.pi*k/16; vs.append(bm.verts.new(p+n*(0.0103 if L<0.03 else 0.0135)+tm*math.cos(a)*L/2+ts*math.sin(a)*Wd/2))
    bm.faces.new(vs)
    me=bpy.data.meshes.new('vent'); bm.to_mesh(me); vo=bpy.data.objects.new('vent',me); bpy.context.collection.objects.link(vo)
    vo.data.materials.append(grey if isScrew else trim); parts.append(vo)
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active=helm; bpy.ops.object.join()
for p in helm.data.polygons: p.use_smooth=True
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
