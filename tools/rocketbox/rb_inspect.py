import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=sys.argv[-1])
for o in bpy.data.objects:
    if o.type=='MESH':
        me=o.data; print('MESH',o.name,len(me.vertices),sum(len(p.vertices)-2 for p in me.polygons),[m.name for m in me.materials], [m.name for m in o.modifiers], o.parent and o.parent.name, len(o.vertex_groups))
    elif o.type=='ARMATURE':
        print('ARM',o.name,len(o.data.bones)); print([b.name for b in o.data.bones][:80])
    else: print(o.type,o.name)
for m in bpy.data.materials:
    print('MAT',m.name,[n.image.filepath for n in m.node_tree.nodes if n.type=='TEX_IMAGE'] if m.node_tree else None)
print('dims',[ (o.name,tuple(round(x,2) for x in o.dimensions)) for o in bpy.data.objects if o.type=='MESH'])
print('actions',[a.name for a in bpy.data.actions])
