import bpy, sys, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[-2])
o=[o for o in bpy.data.objects if o.type=='MESH'][0]; me=o.data
me.calc_loop_triangles()
uvl=me.uv_layers.active.data
gname={g.index:g.name for g in o.vertex_groups}
def dom(v):
    best=max(v.groups,key=lambda g:g.weight,default=None); return gname[best.group] if best else ''
names=sorted(set(gname.values())); idx={n:i for i,n in enumerate(names)}
vb=np.array([idx.get(dom(v),-1) for v in me.vertices])
M=o.matrix_world
co=np.array([tuple(M@v.co) for v in me.vertices])
T=[];U=[];P=[];B=[];MAT=[]
for t in me.loop_triangles:
    U.append([tuple(uvl[l].uv) for l in t.loops]); P.append([co[v] for v in t.vertices]); B.append([vb[v] for v in t.vertices]); MAT.append(t.material_index)
np.savez(sys.argv[-1],uv=np.array(U),pos=np.array(P),bone=np.array(B),mat=np.array(MAT),names=np.array(names))
print('z range',co[:,2].min(),co[:,2].max(), 'y',co[:,1].min(),co[:,1].max(),'x',co[:,0].min(),co[:,0].max())
for n in ['Bip01 L Calf','Bip01 L Thigh','Bip01 L Foot','Bip01 Pelvis']:
    a=o.parent.data.bones[n]; print(n, tuple(o.parent.matrix_world@a.head_local))
