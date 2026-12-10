"""Build the default VRM from the original miner's character-only Blender file.

blender -b 矿芽-原创积木角色.blend --python-exit-code 1 --python build_miner.py
The humanoid skeleton is generated here; no other avatar is needed.
"""
import json
from math import dist
from pathlib import Path
import struct

import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
nodes, bones = [], {}
def bone(name, parent=None):
    index = len(nodes)
    bones[name] = index
    nodes.append({'name':name,'translation':[0,0,0]})
    if parent is not None:
        nodes[bones[parent]].setdefault('children',[]).append(index)

chain = ['hips','spine','chest','upperChest','neck','head']
for i,name in enumerate(chain):
    bone(name,chain[i-1] if i else None)
for side in ('left','right'):
    for keys, parent in [
        (('Shoulder','UpperArm','LowerArm','Hand'),'upperChest'),
        (('UpperLeg','LowerLeg','Foot'),'hips')
    ]:
        for key in keys:
            bone(side+key,parent)
            parent = side+key
skin = {'joints':list(range(len(nodes))),'skeleton':bones['hips']}
meta = {'name':'矿芽 · Brick Miner','version':'1.1.0','authors':['Director Desk'],
        'licenseUrl':'https://vrm.dev/licenses/1.0/','avatarPermission':'everyone',
        'commercialUsage':'corporation','creditNotation':'unnecessary',
        'allowRedistribution':True,'modification':'allowModificationRedistribution'}
ext = {'specVersion':'1.0','meta':meta,
       'humanoid':{'humanBones':{k:{'node':v} for k,v in bones.items()}}}
# The same scale applies to the head, torso, and every part of each limb.
S = .77
TORSO = .89
SHOULDER = ( .397, TORSO+.185, 0)
# Source pose's relaxed two-bone geometry; turn the arm chains into a T pose without stretching them.
RELAXED_HAND = (.465, TORSO-.2025, .215)
ELBOW = tuple((a+b)/2+c for a,b,c in zip(SHOULDER,RELAXED_HAND,(.09,-.033,-.095)))
LU, LF = dist(SHOULDER,ELBOW), dist(ELBOW,RELAXED_HAND)
parents = {ch: i for i, n in enumerate(nodes) for ch in n.get('children', [])}
rest = {
    'hips':(0,TORSO-.21,0),'spine':(0,.82,0),'chest':(0,TORSO,0),
    'upperChest':(0,1.01,0),'neck':(0,1.25,0),'head':(0,TORSO+.70,0)
}
for side, sign in [('left', 1), ('right', -1)]:
    rest.update({side+'Shoulder':(.29*sign,SHOULDER[1],0),
                 side+'UpperArm':(SHOULDER[0]*sign,SHOULDER[1],0),
                 side+'LowerArm':((SHOULDER[0]+LU)*sign,SHOULDER[1],0),
                 side+'Hand':((SHOULDER[0]+LU+LF)*sign,SHOULDER[1],0),
                 side+'UpperLeg':(.19*sign,TORSO-.21,0),
                 side+'LowerLeg':(.198*sign,(TORSO-.21+.155)/2,.081),
                 side+'Foot':(.192*sign,.155,.012)})
absolute = {bones[name]:tuple(S*x for x in pos) for name,pos in rest.items()}
for j,c in absolute.items():
    ancestor = absolute.get(parents.get(j), (0,0,0))
    nodes[j]['translation'] = [a-b for a,b in zip(c,ancestor)]

def center(j):
    return absolute[j]

groups = {}
materials = []
basis = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
deps = bpy.context.evaluated_depsgraph_get()

def emit(obj, joint, affine, shift, transform):
    q = obj.evaluated_get(deps)
    mesh = q.to_mesh()
    try:
        mesh.calc_loop_triangles()
        material = obj.data.materials[0]
        name = material.name
        if name not in groups:
            shader = material.node_tree.nodes.get('Principled BSDF')
            pbr = {'baseColorFactor': list(shader.inputs['Base Color'].default_value),
                   'roughnessFactor': shader.inputs['Roughness'].default_value,
                   'metallicFactor': shader.inputs['Metallic'].default_value}
            entry = {'name': name, 'pbrMetallicRoughness': pbr}
            if shader.inputs['Emission Strength'].default_value:
                entry['emissiveFactor'] = list(shader.inputs['Emission Color'].default_value[:3])
            materials.append(entry)
            groups[name] = ([], [], [], [], {})
        p, normals, joints, indices, cache = groups[name]
        linear = affine @ transform.to_3x3()
        normal = linear.inverted().transposed()
        for tri in mesh.loop_triangles:
            loops = tri.loops if linear.determinant() > 0 else tuple(reversed(tri.loops))
            for l in loops:
                raw = mesh.vertices[mesh.loops[l].vertex_index].co
                pos = tuple(a+b for a, b in zip(affine @ (transform @ raw), shift))
                norm = tuple((normal @ mesh.corner_normals[l].vector).normalized())
                key = pos, norm, joint
                if key not in cache:
                    cache[key] = len(p)
                    p.append(pos); normals.append(norm); joints.append((joint, 0, 0, 0))
                indices.append((cache[key],))
    finally:
        q.to_mesh_clear()

I = Matrix.Identity(4)
def diag(x, y, z):
    return Matrix(((x, 0, 0), (0, y, 0), (0, 0, z)))

head = bpy.data.objects['Head']
torso = bpy.data.objects['Torso']
assert head.parent == torso, 'Expected the original 矿芽 character source'
for o in sorted(bpy.data.objects, key=lambda o: o.name):
    if o.type != 'MESH':
        continue
    if o.parent == head or (o.parent and o.parent.parent == head):
        emit(o, bones['head'], S*basis, center(bones['head']),
             head.matrix_world.inverted() @ o.matrix_world)
    elif o.parent == torso:
        emit(o, bones['chest'], S*basis, center(bones['chest']),
             torso.matrix_world.inverted() @ o.matrix_world)

for side, s, suffix in [('left', 1, '.001'), ('right', -1, '')]:
    def part(name, bone, axes, offset=(0,0,0), include_scale=False):
        o = bpy.data.objects[name + suffix]
        j = bones[side + bone]
        emit(o, j, axes, tuple(a+b for a,b in zip(center(j),offset)),
             Matrix.Diagonal((*o.scale, 1)) if include_scale else I)
    def segment(name, first, second, rotate, inset=0):
        a = Vector(center(bones[side+first]))
        b = Vector(center(bones[side+second]))
        delta = b-a
        offset = delta/2 - delta.normalized()*inset
        transform = rotate @ diag(S,S,delta.length+.046*S)
        part(name, first, transform, offset)
    arm = Matrix(((0, 0, s), (1, 0, 0), (0, -1, 0)))
    segment('Arm upper','UpperArm','LowerArm',arm)
    segment('Arm sleeve','LowerArm','Hand',arm,.045*S)
    part('Elbow pin','LowerArm',S*Matrix.Identity(3),include_scale=True)
    part('Mitten','Hand',S*Matrix.Identity(3))
    for name, first, second in [('Trouser upper','UpperLeg','LowerLeg'),('Trouser lower','LowerLeg','Foot')]:
        delta = Vector(center(bones[side+second])) - Vector(center(bones[side+first]))
        segment(name,first,second,delta.to_track_quat('Z','X').to_matrix())
    part('Knee hinge','LowerLeg',S*Matrix.Identity(3),include_scale=True)
    pivot = bpy.data.objects['Boot pivot' + suffix]
    j = bones[side+'Foot']
    x,y,z = center(j)
    for o in sorted(pivot.children, key=lambda o:o.name):
        emit(o, j, S*basis, (x,0,z-.012*S),
             pivot.matrix_world.inverted() @ o.matrix_world)

data = bytearray()
views, accessors = [], []
def accessor(rows, fmt, typ, component, *, bounds=False, target=None):
    data.extend(b'\0' * (-len(data) % 4))
    buf = b''.join(struct.pack('<'+fmt,*row) for row in rows)
    v = {'buffer':0, 'byteOffset':len(data), 'byteLength':len(buf)}
    if target:
        v['target'] = target
    a = {'bufferView':len(views),'componentType':component,'count':len(rows),'type':typ}
    if bounds:
        a.update(min=[min(c) for c in zip(*rows)], max=[max(c) for c in zip(*rows)])
    views.append(v); data.extend(buf); accessors.append(a)
    return len(accessors)-1

prims = []
for m, (p, n, j, idx, _) in enumerate(groups.values()):
    weight = accessor([(255,0,0,0)]*len(p), 'BBBB','VEC4',5121,target=34962)
    accessors[weight]['normalized'] = True
    prims.append({'attributes':{
        'POSITION':accessor(p,'fff','VEC3',5126,bounds=True,target=34962),
        'NORMAL':accessor(n,'fff','VEC3',5126,target=34962),
        'JOINTS_0':accessor(j,'BBBB','VEC4',5121,target=34962),'WEIGHTS_0':weight},
        'indices':accessor(idx,'H','SCALAR',5123,target=34963),'material':m})
bind = [(1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1) for x,y,z in map(center, skin['joints'])]
skin['inverseBindMatrices'] = accessor(bind,'16f','MAT4',5126)
mesh_node = len(nodes)
nodes.append({'name':'Kuangya Brick Miner','mesh':0,'skin':0})
doc = {'scene':0,'scenes':[{'nodes':[0,mesh_node]}],'nodes':nodes,'skins':[skin],
       'extensionsUsed':['VRMC_vrm'],'extensions':{'VRMC_vrm':ext}}
data.extend(b'\0'*(-len(data)%4))
doc.update(extras={'directorRigProfile':'kuangya'}, asset={'version':'2.0','generator':'Director Desk original miner'}, materials=materials,
           meshes=[{'name':'Original brick miner','primitives':prims}],
           bufferViews=views, accessors=accessors, buffers=[{'byteLength':len(data)}])
j = json.dumps(doc, separators=(',',':')).encode()
j += b' '*(-len(j)%4)
out = HERE/'kuangya-miner.vrm'
out.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(j)+len(data)) +
                struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(data),b'BIN\0')+data)
print(f'{out.name}: {len(out.read_bytes()):,} bytes; {sum(a["count"] for a in accessors if a["type"] == "SCALAR")//3:,} triangles')
