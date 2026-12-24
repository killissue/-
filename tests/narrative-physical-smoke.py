import sys,os,importlib.util,json,math
from pathlib import Path
import bpy
from mathutils import Vector
root=Path(os.getcwd()); dest=Path(sys.argv[sys.argv.index('--')+1]);dest.mkdir(parents=True,exist_ok=False)
spec=importlib.util.spec_from_file_location('look',root/'library/guides/design-assets/code-animation-v5/physical-look.py')
look=importlib.util.module_from_spec(spec);spec.loader.exec_module(look)
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene;s.frame_set(1);s.frame_end=75;s.render.fps=24
s.render.engine='CYCLES';s.cycles.samples=24;s.cycles.use_denoising=False
s.render.resolution_x=432;s.render.resolution_y=768;s.render.resolution_percentage=100
s.world=bpy.data.worlds.new('Dusk');s.world.use_nodes=True;s.world.node_tree.nodes['Background'].inputs[0].default_value=(.16,.21,.32,1);s.world.node_tree.nodes['Background'].inputs[1].default_value=.26
def cube(name,loc,scale,material):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=scale;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 o.data.materials.append(material)
 return o
floor=cube('earth',(0,0,-.18),(5,5,.36),look.principled('soil',(.22,.12,.08),.8));look.body(floor,False,shape='BOX')
box=cube('brass',(-.52,0,1.45),(.65,.65,.65),look.principled('metal',(.8,.43,.14),.26,.8));look.body(box,shape='BOX')
bevel=box.modifiers.new('rounded edge','BEVEL');bevel.width=.045;bevel.segments=4
bpy.ops.mesh.primitive_uv_sphere_add(segments=40,ring_count=24,radius=.36,location=(.58,0,.36));orb=bpy.context.object;orb.data.materials.append(look.principled('ceramic',(.15,.42,.57),.32));bpy.ops.object.shade_smooth()
for f in range(1,73):s.frame_set(f)
# Blender solver updates evaluated object, not authored source transform.
eval_box=box.evaluated_get(bpy.context.evaluated_depsgraph_get());z=eval_box.matrix_world.translation.z
assert .28<z<.42, f'body did not settle: {z}'
bpy.ops.object.camera_add(location=(3,-6,3.25));cam=bpy.context.object;cam.rotation_euler=(Vector((0,0,.45))-cam.location).to_track_quat('-Z','Y').to_euler();s.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=5.5
def point_at(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.light_add(type='AREA',location=(-2,-3,4));key=bpy.context.object;key.data.energy=420;key.data.shape='DISK';key.data.size=3;key.data.color=(1,.73,.49);point_at(key,(0,0,.4))
bpy.ops.object.light_add(type='SPOT',location=(1.8,1.6,3.8));spot=bpy.context.object;spot.data.energy=1100;spot.data.spot_size=math.radians(34);spot.data.spot_blend=.35;spot.data.color=(.47,.75,1);point_at(spot,(.25,-.6,.15))
v=look.atmosphere('air volume',(0,0,1.7),(4.5,4.5,3.6),.10,.25)
# Restore settled frame after the scene edits.
s.frame_set(72)
s.render.filepath=str(dest/'volume-on.png');bpy.ops.render.render(write_still=True)
v.hide_render=True;s.render.filepath=str(dest/'volume-off.png');bpy.ops.render.render(write_still=True)
(dest/'evidence.json').write_text(json.dumps({'frame':72,'body_center_z':z,'volume_node':'ShaderNodeVolumePrincipled','engine':s.render.engine,'samples':s.cycles.samples},indent=2))
print('PASS settled rigid body and actual volume render',z,flush=True)
