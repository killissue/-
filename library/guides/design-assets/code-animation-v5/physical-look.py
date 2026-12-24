"""Opt-in Blender tools attached to the existing V5 3D render resource.
Only imports bpy inside Blender. Does not change render engine or scene duration.
"""
import bpy
import math

def principled(name, color, roughness=.5, metallic=0.0, transmission=0.0, ior=1.45):
    if any(not (0 <= x <= 1) for x in (roughness, metallic, transmission)) or not 1 <= ior <= 3:
        raise ValueError("invalid material")
    m=bpy.data.materials.new(name);m.use_nodes=True
    n=m.node_tree.nodes.get("Principled BSDF")
    n.inputs["Base Color"].default_value=(*color,1)
    n.inputs["Roughness"].default_value=roughness
    n.inputs["Metallic"].default_value=metallic
    n.inputs["Transmission Weight"].default_value=transmission
    n.inputs["IOR"].default_value=ior
    return m

def atmosphere(name, center, dimensions, density=.06, anisotropy=.25, color=(.8,.88,1.0)):
    """A bounded actual participating medium. Not screen-space fog."""
    if not 0<=density<=1 or not -.9<=anisotropy<=.9 or min(dimensions)<=0:
        raise ValueError("invalid volume")
    bpy.ops.mesh.primitive_cube_add(size=1,location=center)
    box=bpy.context.object;box.name=name;box.dimensions=dimensions
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    m=bpy.data.materials.new(name+" medium");m.use_nodes=True
    nodes=m.node_tree.nodes;nodes.clear()
    volume=nodes.new("ShaderNodeVolumePrincipled");out=nodes.new("ShaderNodeOutputMaterial")
    volume.inputs["Density"].default_value=density
    volume.inputs["Anisotropy"].default_value=anisotropy
    volume.inputs["Color"].default_value=(*color,1)
    m.node_tree.links.new(volume.outputs["Volume"],out.inputs["Volume"])
    box.data.materials.append(m)
    return box

def body(obj, active=True, mass=1.0, friction=.6, restitution=.1, shape="CONVEX_HULL"):
    """Use Blender's existing rigid-body solver, not a new physics engine."""
    if mass<=0 or not 0<=friction<=1 or not 0<=restitution<=1: raise ValueError("invalid body")
    bpy.ops.object.select_all(action="DESELECT");obj.select_set(True);bpy.context.view_layer.objects.active=obj
    if obj.rigid_body is None:bpy.ops.rigidbody.object_add()
    b=obj.rigid_body;b.type="ACTIVE" if active else "PASSIVE";b.mass=mass;b.friction=friction;b.restitution=restitution;b.collision_shape=shape
    return b
