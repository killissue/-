"""Build the original Director Desk block character as a self-contained VRM 1.0."""
import json, pathlib, struct, zlib

nodes, world, mapping = [], [], {}
def bone(name, pos, parent=None):
    idx=len(nodes); mapping[name]={'node':idx}
    nodes.append({'name':name,'translation':pos})
    origin=(0,0,0) if parent is None else world[parent]
    world.append(tuple(a+b for a,b in zip(origin,pos)))
    if parent is not None: nodes[parent].setdefault('children',[]).append(idx)
    return idx
hip=bone('hips',(0,.908,.004)); spine=bone('spine',(0,.107,0),hip)
chest=bone('chest',(0,.102,0),spine); upper=bone('upperChest',(0,.064,0),chest)
neck=bone('neck',(0,.131,-.027),upper); head=bone('head',(0,.074,0),neck)
limbs={}
for side, sign in [('left',1),('right',-1)]:
    shoulder=bone(side+'Shoulder',(.025*sign,.105,-.029),upper)
    arm=bone(side+'UpperArm',(.084*sign,-.012,0),shoulder)
    elbow=bone(side+'LowerArm',(.21985*sign,0,0),arm)
    hand=bone(side+'Hand',(.21469*sign,0,0),elbow)
    thigh=bone(side+'UpperLeg',(.077*sign,-.010,-.004),hip)
    knee=bone(side+'LowerLeg',(0,-.382,0),thigh)
    foot=bone(side+'Foot',(0,-.415,-.025),knee)
    limbs[side]=(sign,arm,elbow,hand,thigh,knee,foot)

data=bytearray(); views=[]; accessors=[]; images=[]; materials=[]
def view(b,target=None):
    data.extend(b'\0'*(-len(data)%4)); i=len(views)
    views.append({'buffer':0,'byteOffset':len(data),'byteLength':len(b)})
    if target: views[-1]['target']=target
    data.extend(b);return i
def acc(rows,fmt,typ,component,limits=False,target=None):
    i=len(accessors);v=view(b''.join(struct.pack('<'+fmt,*r) for r in rows),target)
    x={'bufferView':v,'componentType':component,'count':len(rows),'type':typ}
    if limits:x.update(min=[min(c) for c in zip(*rows)],max=[max(c) for c in zip(*rows)])
    accessors.append(x);return i
def png(rgb,accent,paint=()):
    cells=[list(rgb) for _ in range(256)]
    for y in range(16):
        for x in range(16):
            if (x*13+y*19+x*y*3)%19<4:
                t=.17+((x*3+y*7)%5)*.05
                cells[y*16+x]=[round(a*(1-t)+b*t) for a,b in zip(rgb,accent)]
    for color,x,y,w,h in paint:
        for j in range(y,y+h):
            for i in range(x,x+w):cells[j*16+i]=bytes.fromhex(color)
    def chunk(name,body):return struct.pack('>I',len(body))+name+body+struct.pack('>I',zlib.crc32(name+body))
    raw=b''.join(b'\0'+bytes(v for c in cells[y*16:(y+1)*16] for v in c) for y in range(16))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',16,16,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')
def texture(name,base,accent,paint=()):
    i=len(images);images.append({'name':name,'bufferView':view(png(bytes.fromhex(base),bytes.fromhex(accent),paint)),'mimeType':'image/png'})
    materials.append({'name':name,'pbrMetallicRoughness':{'baseColorTexture':{'index':i},'metallicFactor':0,'roughnessFactor':.93}})
    return i
skin=texture('Skin','d49668','f1c497')
hair=texture('Copper hair','944622','67311c',[('b7622f',3,1,2,11),('744020',14,3,2,12)])
face=texture('Pixel face','dc9d71','f1c497',[('a7562d',0,0,16,3),('b46030',1,2,4,2),('a7562d',0,2,2,8),('a7562d',14,2,2,7),('b46030',11,2,4,3),('bb734c',3,5,3,1),('bb734c',10,5,3,1),('eee7cd',3,7,3,2),('eee7cd',10,7,3,2),('244b44',5,7,1,2),('244b44',10,7,1,2),('a46346',7,11,2,1),('ba7254',2,9,2,1),('ba7254',12,9,2,1)])
shirt=texture('Shirt','4f8671','285d55',[('73a18b',0,0,16,1),('346555',0,14,16,2)])
apron=texture('Pocket and collar','457967','264f44',[('163b35',5,0,6,2),('c18a57',6,0,4,1),('719484',9,6,4,4),('254e43',9,10,4,1),('346555',0,15,16,1)])
pants=texture('Trousers','534352','332c3b',[('635365',1,2,2,11)])
boots=texture('Boots','33292b','19272b',[('735249',0,13,16,2)])

groups={}
axes=[((1,0,0),(0,0,-1),(0,1,0)),((-1,0,0),(0,0,1),(0,1,0)),((0,1,0),(1,0,0),(0,0,-1)),((0,-1,0),(1,0,0),(0,0,1)),((0,0,1),(1,0,0),(0,1,0)),((0,0,-1),(-1,0,0),(0,1,0))]
def box(joint,center,shape,mat):
    c=[a+b for a,b in zip(world[joint],center)]
    mats=[mat]*6 if isinstance(mat,int) else mat
    for (normal,u,v),m in zip(axes,mats):
        xyz,norm,uv,joints,index=groups.setdefault(m,([],[],[],[],[]))
        i=len(xyz)
        for right,up in [(-1,-1),(1,-1),(1,1),(-1,1)]:
            xyz.append(tuple(c[k]+shape[k]*(normal[k]+right*u[k]+up*v[k])/2 for k in range(3)))
            norm.append(normal);uv.append(((right+1)/2,(1-up)/2));joints.append((joint,0,0,0))
        index.extend((j,) for j in [i,i+1,i+2,i,i+2,i+3])
box(head,(0,.071,.014),(.272,.268,.253),[skin,skin,hair,skin,face,hair])
box(head,(0,.198,.011),(.276,.064,.263),hair)
box(head,(0,.041,-.111),(.239,.225,.047),hair)
box(head,(-.115,-.009,-.10),(.059,.119,.045),hair)
box(neck,(0,.020,0),(.102,.110,.100),skin)
box(hip,(0,.023,0),(.238,.105,.164),shirt)
box(chest,(0,.012,0),(.237,.309,.168),[shirt,shirt,shirt,shirt,apron,shirt])
for sign,arm,elbow,hand,thigh,knee,foot in limbs.values():
    box(arm,(sign*.107,0,0),(.231,.091,.105),shirt)
    box(elbow,(sign*.105,0,0),(.227,.083,.093),skin)
    box(hand,(sign*.032,0,0),(.083,.069,.060),skin)
    box(thigh,(0,-.188,0),(.098,.393,.112),pants)
    box(knee,(0,-.203,-.012),(.095,.421,.105),pants)
    box(foot,(0,-.05,.035),(.105,.102,.166),boots)
prims=[]
for m,(p,n,uv,joints,ix) in sorted(groups.items()):
    prims.append({'attributes':{
        'POSITION':acc(p,'fff','VEC3',5126,True,34962),'NORMAL':acc(n,'fff','VEC3',5126,False,34962),
        'TEXCOORD_0':acc(uv,'ff','VEC2',5126,False,34962),'JOINTS_0':acc(joints,'BBBB','VEC4',5121,False,34962),
        'WEIGHTS_0':acc([(255,0,0,0)]*len(p),'BBBB','VEC4',5121,False,34962)
    },'indices':acc(ix,'H','SCALAR',5123,False,34963),'material':m})
    accessors[prims[-1]['attributes']['WEIGHTS_0']]['normalized']=True
bind=[(1,0,0,0,0,1,0,0,0,0,1,0,-x,-y,-z,1) for x,y,z in world]
ib=acc(bind,'16f','MAT4',5126)
nr=len(nodes);nodes.append({'name':'Rainlight Pixel Block','mesh':0,'skin':0})
meta={'name':'Rainlight Pixel Block','version':'1.0.0','authors':['Director Desk'],'licenseUrl':'https://vrm.dev/licenses/1.0/','avatarPermission':'everyone',
      'commercialUsage':'corporation','creditNotation':'unnecessary','allowRedistribution':True,'modification':'allowModificationRedistribution'}
doc={'asset':{'version':'2.0','generator':'Director Desk original block model'},'scene':0,'scenes':[{'nodes':[0,nr]}],
     'nodes':nodes,'skins':[{'joints':list(range(nr)),'skeleton':0,'inverseBindMatrices':ib}],
     'meshes':[{'name':'Block character','primitives':prims}],'accessors':accessors,'bufferViews':views,'buffers':[{'byteLength':len(data)}],
     'materials':materials,'images':images,'samplers':[{'magFilter':9728,'minFilter':9984,'wrapS':33071,'wrapT':33071}],
     'textures':[{'sampler':0,'source':i} for i in range(len(images))],
     'extensionsUsed':['VRMC_vrm'],'extensions':{'VRMC_vrm':{'specVersion':'1.0','meta':meta,'humanoid':{'humanBones':mapping}}}}
j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*(-len(j)%4)
data.extend(b'\0'*(-len(data)%4))
out=struct.pack('<4sII',b'glTF',2,28+len(j)+len(data))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(data),b'BIN\0')+data
pathlib.Path(__file__).with_name('rainlight-block.vrm').write_bytes(out)
