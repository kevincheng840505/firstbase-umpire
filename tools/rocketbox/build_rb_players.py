"""Build assets/models/players_rb.glb: Rocketbox (MIT) athletes for the game.
Upper body (jersey, arms, head) from Sports_Male_02/03, legs (long trousers) from Pilot_Male_03,
all bound to one Bip01 skeleton; CC-BY batting helmet ("Baseball Helmet" by Microsoft, Sketchfab)."""
import bpy, bmesh, math, os, sys
from mathutils import Vector
# RB = Microsoft-Rocketbox clone; HELMET_STL = the Sketchfab download; textures/ = recoloured kits (home/away/ump)
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
A=os.environ.get('RB','../rb')+'/Assets/Avatars/Professions/'; W=HERE; TX=HERE+'textures/'
OUT=sys.argv[sys.argv.index('--')+1]
ZC=0.965
bpy.ops.wm.read_factory_settings(use_empty=True)
def imp(name):
    before=set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=A+name+'/Export/'+name+'.fbx')
    new=set(bpy.data.objects)-before
    arm=[o for o in new if o.type=='ARMATURE'][0]; mesh=[o for o in new if o.type=='MESH'][0]
    for o in new:
        if o.type=='EMPTY': bpy.data.objects.remove(o)
    return arm,mesh
arm,lower=imp('Pilot_Male_03')
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
arm.animation_data_clear(); arm.name='rb_rig'
def keep_faces(mesh,pred):
    Mw=mesh.matrix_world; bm=bmesh.new(); bm.from_mesh(mesh.data)
    dead=[f for f in bm.faces if not pred(f,Mw@f.calc_center_median())]
    bmesh.ops.delete(bm,geom=dead,context='FACES'); bm.to_mesh(mesh.data); bm.free()
keep_faces(lower,lambda f,c: c.z<ZC and f.material_index==0)
uppers=[]
for name,tag in (('Sports_Male_02','A'),('Sports_Male_03','B')):
    a2,m2=imp(name)
    keep_faces(m2,lambda f,c: c.z>=ZC and f.material_index in (0,1))
    mw=m2.matrix_world.copy(); m2.parent=arm; m2.matrix_world=mw
    for md in m2.modifiers:
        if md.type=='ARMATURE': md.object=arm
    bpy.data.objects.remove(a2); m2.name='rb_upper'+tag; uppers.append((m2,tag))
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
lower.name='rb_lower'
def material(name,col,nrm,rough):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(col); nt.links.new(t.outputs[0],b.inputs['Base Color'])
    if nrm:
        n=nt.nodes.new('ShaderNodeTexImage'); n.image=bpy.data.images.load(nrm); n.image.colorspace_settings.name='Non-Color'
        nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(n.outputs[0],nm.inputs['Color']); nt.links.new(nm.outputs[0],b.inputs['Normal'])
    b.inputs['Roughness'].default_value=rough; return m
from PIL import Image
def jpg(src,dst,size=1024):
    if not os.path.exists(dst): Image.open(src).convert('RGB').resize((size,size),Image.LANCZOS).save(dst,quality=88)
    return dst
jpg(A+'Sports_Male_02/Textures/m301_head_color.tga',TX+'headA.jpg'); jpg(A+'Sports_Male_03/Textures/m300_head_color.tga',TX+'headB.jpg')
jpg(A+'Sports_Male_02/Textures/m301_head_normal.tga',TX+'headA_n.jpg',512); jpg(A+'Sports_Male_03/Textures/m300_head_normal.tga',TX+'headB_n.jpg',512)
jpg(A+'Sports_Male_02/Textures/m301_body_normal.tga',TX+'upperA_n.jpg',512); jpg(A+'Sports_Male_03/Textures/m300_body_normal.tga',TX+'upperB_n.jpg',512)
jpg(W+'out/pm_body_normal.jpg',TX+'lower_n.jpg',512)
for m2,tag in uppers:
    m2.data.materials[0]=material('rb_upper'+tag,TX+'upper%s_home.jpg'%tag,TX+'upper%s_n.jpg'%tag,0.85)
    m2.data.materials[1]=material('rb_head'+tag,TX+'head%s.jpg'%tag,TX+'head%s_n.jpg'%tag,0.55)
lower.data.materials[0]=material('rb_lower',TX+'lower_home.jpg',TX+'lower_n.jpg',0.85)
while len(lower.data.materials)>1: lower.data.materials.pop()
# alternate team textures ride on tiny carrier quads (picked up by material name in the game)
for i,(img) in enumerate(['upperA_away','upperA_ump','upperB_away','upperB_ump','lower_away','lower_ump']):
    me=bpy.data.meshes.new('tex_'+img); me.from_pydata([(0,0,-5-i*0.01),(0.001,0,-5),(0,0.001,-5)],[],[(0,1,2)])
    o=bpy.data.objects.new('tex_'+img,me); bpy.context.collection.objects.link(o)
    me.materials.append(material('tex_'+img,TX+img+'.jpg',None,0.85))
# helmet
bpy.ops.wm.stl_import(filepath=os.environ.get('HELMET_STL',W+'helmet.stl'))
helm=bpy.context.selected_objects[0]; helm.name='rb_helmet'
helm.rotation_euler=(math.radians(50),0,0); bpy.context.view_layer.objects.active=helm
bpy.ops.object.transform_apply(location=False,rotation=True,scale=False)
d=helm.modifiers.new('d','DECIMATE'); d.ratio=0.12; bpy.ops.object.modifier_apply(modifier='d')
um=uppers[0][0]; Mw=um.matrix_world
co=[v.co.copy() for v in helm.data.vertices]
mn=Vector([min(c[i] for c in co) for i in range(3)]); mx=Vector([max(c[i] for c in co) for i in range(3)])
sc=0.224/(mx.x-mn.x)
headtop=max((Mw@v.co).z for v in um.data.vertices if abs((Mw@v.co).x)<0.03 and (Mw@v.co).z>1.6)
backy=max((Mw@v.co).y for v in um.data.vertices if (Mw@v.co).z>1.65)
for v in helm.data.vertices:
    c=(v.co-mn)*sc; v.co=Vector((c.x-(mx.x-mn.x)*sc/2, c.y+(backy+0.018)-(mx.y-mn.y)*sc, c.z+(headtop+0.040)-(mx.z-mn.z)*sc))
for p in helm.data.polygons: p.use_smooth=True
hm=bpy.data.materials.new('rb_helmet'); hm.use_nodes=True; bs=hm.node_tree.nodes['Principled BSDF']
bs.inputs['Base Color'].default_value=(0.02,0.035,0.11,1); bs.inputs['Roughness'].default_value=0.18; helm.data.materials.append(hm)
mw=helm.matrix_world.copy(); helm.parent=arm; helm.parent_type='BONE'; helm.parent_bone='Bip01 Head'; helm.matrix_world=mw
print('tris', {o.name: sum(len(p.vertices)-2 for p in o.data.polygons) for o in bpy.data.objects if o.type=='MESH' and not o.name.startswith('tex_')})
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',export_animations=False,export_image_format='JPEG',export_jpeg_quality=86,export_yup=True)
print('size',os.path.getsize(OUT))
