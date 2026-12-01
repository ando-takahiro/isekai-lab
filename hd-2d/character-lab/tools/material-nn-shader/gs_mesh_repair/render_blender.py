#!/usr/bin/env python3
"""Blender/Eevee render of actual triangle meshes at frozen diagnostic cameras."""
from __future__ import annotations
import argparse, json, math, sys
from pathlib import Path
import bpy
from mathutils import Matrix, Vector

VIEWS = [
 ("front",0,0,1.5,(0,0,0)), ("right",90,-20,1.5,(0,0,0)),
 ("back",180,-15,1.0,(0,.12,0)), ("left",270,-20,1.5,(0,0,0)),
 ("oblique315",315,-45,1.5,(0,0,0)),
 ("left-underarm",270,-25,.62,(-.17,.18,0)),
 ("right-underarm",90,-25,.62,(.17,.18,0)),
 ("neck",315,-30,.55,(0,.265,0)), ("front-upper",0,0,1.0,(0,.18,0)),
]

def parse():
    argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    p=argparse.ArgumentParser();p.add_argument('--mesh',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    p.add_argument('--mode',choices=('clay','color'),default='clay');p.add_argument('--only',nargs='*');return p.parse_args(argv)

def camera_pose(obj,yaw,pitch,radius,target):
    y,p=math.radians(yaw),math.radians(pitch);t=Vector(target)
    pos=t+Vector((radius*math.sin(y)*math.cos(p),radius*math.sin(p),radius*math.cos(y)*math.cos(p)))
    forward=(t-pos).normalized();right=forward.cross(Vector((0,1,0))).normalized();up=right.cross(forward).normalized()
    obj.matrix_world=Matrix(((right.x,up.x,-forward.x,pos.x),(right.y,up.y,-forward.y,pos.y),(right.z,up.z,-forward.z,pos.z),(0,0,0,1)))

def main():
    a=parse();a.output.mkdir(parents=True,exist_ok=False)
    bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
    bpy.ops.wm.ply_import(filepath=str(a.mesh.resolve()));obj=bpy.context.selected_objects[0]
    mat=bpy.data.materials.new('mesh-material');mat.use_nodes=True;bs=mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Roughness'].default_value=.78;bs.inputs['Metallic'].default_value=0
    if a.mode=='color' and obj.data.color_attributes:
        vc=mat.node_tree.nodes.new('ShaderNodeVertexColor');vc.layer_name=obj.data.color_attributes[0].name
        mat.node_tree.links.new(vc.outputs['Color'],bs.inputs['Base Color'])
    else: bs.inputs['Base Color'].default_value=(.68,.70,.73,1)
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth_by_angle()
    cam_data=bpy.data.cameras.new('Camera');cam=bpy.data.objects.new('Camera',cam_data);bpy.context.collection.objects.link(cam);bpy.context.scene.camera=cam
    cam_data.type='PERSP';cam_data.sensor_fit='VERTICAL';cam_data.angle_y=math.radians(49.1);cam_data.clip_start=.01;cam_data.clip_end=10
    world=bpy.context.scene.world or bpy.data.worlds.new('World');bpy.context.scene.world=world;world.color=(.08,.08,.08)
    world.use_nodes=True;world.node_tree.nodes['Background'].inputs['Color'].default_value=(.18,.18,.18,1);world.node_tree.nodes['Background'].inputs['Strength'].default_value=.8
    for name,loc,energy,size in [('key',(2,3,4),650,4),('fill',(-3,1,2),350,3)]:
        ld=bpy.data.lights.new(name,'AREA');ld.energy=energy;ld.shape='DISK';ld.size=size;lo=bpy.data.objects.new(name,ld);lo.location=loc;bpy.context.collection.objects.link(lo)
    scene=bpy.context.scene;scene.render.engine='BLENDER_EEVEE';scene.render.resolution_x=512;scene.render.resolution_y=512;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False;scene.render.image_settings.color_mode='RGB'
    scene.view_settings.look='AgX - Medium High Contrast';receipt=[]
    for label,yaw,pitch,radius,target in VIEWS:
        if a.only and label not in a.only: continue
        camera_pose(cam,yaw,pitch,radius,target);path=a.output/f'{a.mode}-{label}.png';scene.render.filepath=str(path);bpy.ops.render.render(write_still=True)
        receipt.append({'label':label,'yaw':yaw,'pitch':pitch,'radius':radius,'target':target,'path':path.name})
    (a.output/'render-receipt.json').write_text(json.dumps({'mesh':str(a.mesh.resolve()),'mode':a.mode,'engine':'BLENDER_EEVEE','size':512,'fovy':49.1,'views':receipt},indent=2)+'\n')
if __name__=='__main__':main()
