import bpy, numpy as np, sys, math
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def obj(name, V, F, C, rough=.8):
    me = bpy.data.meshes.new(name); me.from_pydata([(v[0], -v[2], v[1]) for v in V], [], [tuple(map(int, f)) for f in F])
    a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.c_[C, np.ones(len(C))].ravel().astype(np.float32))
    me.polygons.foreach_set('use_smooth', [True]*len(me.polygons))
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough
    n = m.node_tree.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'Col'; m.node_tree.links.new(n.outputs[0], b.inputs[0])
    me.materials.append(m); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
def shots(V, views, path, w=640, h=480):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 10; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2
    sc.render.resolution_x, sc.render.resolution_y = w, h
    wd = bpy.data.worlds.new('w'); wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.75, .8, .9, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = .7; sc.world = wd
    l = bpy.data.lights.new('s', 'SUN'); l.energy = 3.5; l.angle = .1; lo = bpy.data.objects.new('s', l); lo.rotation_euler = (.75, .25, .5); bpy.context.collection.objects.link(lo)
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 85
    from mathutils import Vector
    lo_, hi_ = V.min(0), V.max(0)
    for i, (az, el, zoom, foc) in enumerate(views):
        c = (lo_+hi_)/2 if foc is None else np.array(foc); R = np.linalg.norm(hi_-lo_)*1.35/zoom*(85/50)
        a, e = math.radians(az), math.radians(el)
        p = c+R*np.array([math.sin(a)*math.cos(e), math.sin(e), math.cos(a)*math.cos(e)])
        P, Q = Vector((p[0], -p[2], p[1])), Vector((c[0], -c[2], c[1])); cam.location = P; cam.rotation_euler = (Q-P).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{path}_{i}.png'; bpy.ops.render.render(write_still=True)
