"""Rebuild the overhead product plate with Blender 4.3 in background mode.
Coordinates are in centimetres. The orange pointer and LED segments are live layers.
"""
import bpy as b
from math import sin, cos, pi
from pathlib import Path
from mathutils import Vector

b.ops.wm.read_factory_settings(use_empty=True)
scene = b.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 3000, 1750
scene.render.resolution_percentage = 100
scene.render.filepath = str(Path(__file__).resolve().parents[1] / 'assets/body.png')
scene.world = b.data.worlds.new('Studio')
scene.world.color = (.18, .19, .22)
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

def finish(name, rgb, rough=.42, metal=0, grain=0):
    m = b.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    surface = nodes.get('Principled BSDF')
    surface.inputs['Base Color'].default_value = (*rgb, 1)
    surface.inputs['Roughness'].default_value = rough
    surface.inputs['Metallic'].default_value = metal
    if grain:
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = grain
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = .18
        bump.inputs['Distance'].default_value = .006
        m.node_tree.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        m.node_tree.links.new(bump.outputs['Normal'], surface.inputs['Normal'])
    return m

case = finish('Warm ABS', (.64,.61,.54), grain=580)
face = finish('Porcelain', (.83,.81,.74), grain=440)
alu = finish('Spun aluminium', (.57,.56,.52), .32, .85, 360)
key = finish('Signal', (1,.066,.002), .36, grain=195)
ink = finish('Pad print', (.013,.014,.014))
gap = finish('Joint', (.003,.003,.003), .8)
glass = finish('Smoked glass', (.009,.011,.010), .22)
ring = finish('Gasket', (.05,.044,.034))
def bevel(obj, mat, radius):
    obj.data.materials.append(mat)
    if radius:
        mod = obj.modifiers.new('Fillet','BEVEL')
        mod.width, mod.segments = radius, 10
        obj.modifiers.new('Normals','WEIGHTED_NORMAL')
    return obj

def block(x,y,z,w,h,d,r,mat):
    b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z))
    obj = b.context.object
    obj.dimensions = (w,h,d)
    b.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return bevel(obj,mat,r)

def disk(x,y,z,r,h,mat,edge=0):
    b.ops.mesh.primitive_cylinder_add(vertices=192,radius=r,depth=h,location=(x,y,z))
    return bevel(b.context.object,mat,edge)

def print_on(s,x,y,size,z=.507,mono=False):
    b.ops.object.text_add(location=(x,y,z))
    f = b.context.object.data
    f.font = b.data.fonts.load('/usr/share/fonts/truetype/liberation/Liberation'+('Mono' if mono else 'Sans')+'-Bold.ttf',check_existing=True)
    f.align_x, f.align_y = 'CENTER','CENTER'
    f.body, f.size = s,size
    if not mono: f.space_character = .92
    f.materials.append(ink)

block(0,0,-.14,9.97,5.17,.92,.35,ring)
block(0,0,0,10,5.2,1,.36,case)
# Flush instrument window, with a thin gasket and a raised lip.
block(-2.28,.35,.36,4.35,1.98,.37,.16,ring)
block(-2.28,.35,.39,4.28,1.91,.36,.15,glass)
print_on('Tempo',-3.68,1.78,.59)
print_on('T – 01',-.65,1.78,.225,mono=True)
for i in range(10):
    for j in range(4):
        x,y = -4.25+i*.213,-1.23-j*.208
        disk(x,y,.5,.064,.013,alu,.005)
        disk(x,y,.508,.049,.004,gap)
block(-1.025,-1.535,.42,1.78,1.18,.32,.15,gap)
block(-1.025,-1.535,.565,1.68,1.08,.38,.14,key)
for i in range(2):
    block(-1.085+i*.12,-1.535,.758,.051,.23,.01,.004,ink)
# The dial is indexed in minutes, clockwise from twelve.
cx = 2.32
disk(cx,0,.49,1.775,.052,ring,.022)
disk(cx,0,.517,1.735,.02,gap)
disk(cx,0,.704,1.64,.41,alu,.079)
for i in range(120):
    a = 2*pi*i/120
    block(cx+1.618*sin(a),1.618*cos(a),.711,.045,.086,.34,.018,alu).rotation_euler.z = -a
disk(cx,0,.89,1.583,.165,face,.075)
for i in range(60):
    a = 2*pi*i/60
    major = i%5==0
    dist = 1.905 if major else 1.86
    block(cx+dist*sin(a),dist*cos(a),.505,.038 if major else .018,.215 if major else .115,.009,0,ink).rotation_euler.z = -a
    if major:
        print_on(str(i or 60),cx+2.163*sin(a),2.163*cos(a),.218,mono=True)
for pos,energy,size in [((-6,6,7),1600,5),((6,1,6),235,6)]:
    b.ops.object.light_add(type='AREA',location=pos)
    lamp = b.context.object
    lamp.data.energy, lamp.data.size = energy,size
    lamp.rotation_euler = (-Vector(pos)).to_track_quat('-Z','Y').to_euler()
b.ops.object.camera_add(location=(0,0,20))
scene.camera = b.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 12
b.ops.render.render(write_still=True)
