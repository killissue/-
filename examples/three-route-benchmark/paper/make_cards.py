from pathlib import Path
import json,random,math
P=Path(__file__).parent; C=P/'cards';C.mkdir(exist_ok=True)
specs=[]
def card(id,w,h,body,anchors=None,feet=None):
    (C/(id+'.svg')).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>')
    specs.append(dict(id=id,width=w,height=h,feetY=feet,anchors=anchors or {}))
def path(d,fill,stroke=None,sw=1):return f'<path d="{d}" fill="{fill}"'+(f' stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round" stroke-linecap="round"' if stroke else '')+'/>'
def circ(x,y,r,fill):return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>'
def ellipse(x,y,rx,ry,fill):return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{fill}"/>'
# Landscapes: three independently baked terrain cards with irregular cut edges.
card('distant-hills',1280,365,path('M0 122 Q130 83 235 121 T440 106 Q579 32 720 110 T1000 103 Q1110 50 1280 118 L1280 365 L0 365Z','#253b57')+path('M0 183 Q140 142 265 199 Q400 235 570 157 T870 183 Q1100 228 1280 147 L1280 365 H0Z','#31485a'))
card('meadow',1280,345,path('M0 32 Q96 8 187 31 Q279 54 377 30 Q515 8 672 34 Q847 71 987 24 Q1120 8 1280 44 V345 H0Z','#385c59')+path('M0 162 Q154 121 285 145 T580 137 Q742 111 870 145 Q1052 170 1280 124 L1280 345 H0Z','#294c4a'))
card('trail',1000,338,path('M955 7 C840 34 810 76 725 99 C650 123 539 140 460 170 C372 202 332 217 260 255 L170 337 H19 C120 257 190 221 290 179 C424 120 549 103 673 79 C788 49 867 20 955 7Z','#9a805c'))
card('moon',146,146,circ(73,73,59,'#e9d5a3')+ellipse(53,58,9,5,'#d4be8d')+ellipse(85,102,14,7,'#dbc698')+ellipse(96,42,6,8,'#d6c092'))
r=random.Random(15)
# botanical silhouettes with leaves as individual cuts on tuft card
def tuft(kind,base,leaf,bloom):
 s=''
 for i in range(9):
  x=10+i*13; h=r.randint(32,106); bend=r.randint(-22,22); endx=x+bend
  s+=path(f'M{x} 130 Q{x+bend/2} {130-h/2} {endx} {130-h} Q{endx+5} {130-h+8} {x+4} 130Z',base)
  if i%2:
   s+=path(f'M{x+2} {130-h*.53} Q{x-21} {130-h*.75} {x-25} {130-h*.7} Q{x-12} {130-h*.45} {x+2} {130-h*.53}Z',leaf)
   s+=path(f'M{x+2} {130-h*.42} Q{x+27} {130-h*.65} {x+24} {130-h*.39} Q{x+12} {130-h*.3} {x+2} {130-h*.42}Z',leaf)
  if i in (1,4,7):s+=circ(endx,130-h,5,bloom)+circ(endx+2,128-h,2,'#e4cc99')
 return s
card('tuft1',150,134,tuft(1,'#416c62','#588879','#aaae82'))
card('tuft2',150,134,tuft(2,'#213c42','#365c58','#7c9d85'))
card('tuft3',150,134,tuft(3,'#577b69','#75977a','#d0b47c'))
# shrub, stones
card('reed',118,210,path('M48 206 Q48 130 38 74 Q70 138 57 206M53 207 Q83 124 82 41 Q98 116 64 207M48 207 Q26 144 11 117 Q40 142 54 207','#345b54')+path('M80 64 Q70 38 78 14 Q91 6 92 30 Q92 53 80 64Z','#b7a175'))
card('stone',90,36,path('M4 28 Q8 17 22 8 Q48 0 64 8 Q78 12 85 28 Q59 38 7 33Z','#779082')+path('M14 22 Q27 10 52 11 Q41 19 14 22Z','#8da498'))
# Character: head/torso unified to preserve designed silhouette. Face poses vary only brow/mouth.
for pose in ('wonder','sad','smile'):
 mouth={'wonder':'M83 92 Q90 99 96 91','sad':'M82 96 Q91 87 97 96','smile':'M80 91 Q89 104 98 91'}[pose]
 brow={'wonder':'M79 68 L87 65','sad':'M79 65 L88 69','smile':'M79 68 Q84 64 88 67'}[pose]
 s=path('M25 145 Q21 126 35 111 Q43 106 55 105 L94 106 Q112 111 116 139 L121 205 Q97 216 77 215 L30 212Z','#c58047')+path('M31 162 Q47 177 66 174 L64 213 H31Z','#a65a39')+path('M75 112 L78 212','#ad693d','#925231',2)
 s+=path('M43 98 L42 115 Q60 128 76 115 L76 97Z','#c98d6a')+path('M31 35 Q39 16 67 14 Q96 16 106 36 Q115 49 108 78 L115 83 Q117 90 104 93 Q95 110 72 109 Q42 110 34 89 Q20 78 23 55Z','#e7b18a')
 s+=path('M29 84 Q7 44 24 25 Q41 2 82 12 Q114 17 115 43 Q101 35 84 38 Q74 55 51 56 L40 68 Q37 90 29 84Z','#453b44')
 s+=path('M29 42 Q49 23 78 24 Q63 33 51 48 Q38 49 29 42Z','#665052')+ellipse(37,76,8,10,'#daa27c')+ellipse(95,84,9,5,'#d89078')+path(brow,'none','#694d4a',2.5)+ellipse(88,76,3.4,5,'#392d38')+path(mouth,'none','#854c45',2.5)
 s+=path('M27 112 Q42 104 56 119 Q72 133 91 116 Q98 111 112 116 L101 135 Q76 153 50 138 L32 135Z','#6f9d98')+path('M37 130 Q23 140 14 164 Q28 159 45 145 L54 133Z','#6f9d98')+circ(79,161,3.7,'#e6b778')+circ(80,183,3.7,'#e6b778')
 card('child-'+pose,138,224,s,{'shoulder':[91,133],'other':[41,137],'hip1':[52,209],'hip2':[96,209],'eyes':[88,76]})
card('arm',34,100,path('M7 6 Q17 0 28 6 L29 68 Q29 76 28 80 L30 90 Q29 99 17 98 Q5 96 5 88 L8 77 L3 70Z','#c58047')+path('M6 73 Q17 78 28 72 L29 87 Q33 92 24 97 L13 98 Q5 97 4 88Z','#e7b18a')+path('M14 85 Q15 93 20 95','#e7b18a','#b97660',1.5),{'start':[17,6],'grip':[17,89]})
card('leg',47,97,path('M9 1 L34 1 Q37 40 30 71 L39 76 Q47 80 45 91 Q25 97 5 91 L4 79 Q8 58 7 29Z','#384957')+path('M5 77 Q17 81 29 75 L40 76 Q48 81 45 91 Q26 96 5 91Z','#4a3b3c')+path('M5 91 Q28 97 45 91','#4a3b3c','#c19678',2),{'start':[20,3],'feet':[20,87]})
# Transparent jar body with distinct paper-cut rim, lid separate
card('jar',86,118,path('M20 14 L66 14 L66 24 Q81 30 81 50 L80 98 Q79 111 66 113 H19 Q6 111 5 98 L5 51 Q5 31 20 24Z','#c1d8c2') .replace('fill="#c1d8c2"','fill="#c1d8c2" fill-opacity=".22" stroke="#aecfbd" stroke-width="4"')+path('M17 44 L17 85','none','#d3e6ca',3)+path('M20 20 L67 20','none','#bbd7ba',5)+path('M16 99 Q42 107 70 99','none','#c0d8bd',3),{'grip':[22,91],'center':[43,59],'mouth':[43,19]})
card('lid',56,20,path('M2 7 Q3 3 9 3 H47 Q54 3 54 7 L53 16 H3Z','#aa956c')+path('M11 8 V15 M20 8 V15 M29 8 V15 M38 8 V15 M47 8 V15','none','#766c58',1.6),{'center':[28,9]})
card('firefly',34,27,ellipse(13,11,8,4,'#e3cda2')+ellipse(17,18,8,4,'#cdd2ac')+ellipse(21,13,9,6,'#efb747')+circ(25,13,5,'#ffe597')+circ(12,13,4,'#a47d47'),{'center':[21,13]})
(P/'specs.json').write_text(json.dumps(specs,indent=2))
# Preserve native baker source exactly except path and spec declarations for original cards.
root=P.parents[2]; orig=root/'integrations/paper-bake/bake.mjs';src=orig.read_text()
a=src.index('const specs=');b=src.index('const browser=',a)
src=src[:a]+'const specs=JSON.parse(await readFile(join(here,"specs.json"),"utf8"));\n'+src[b:]
src=src.replace('join(here,"legacy/print-fx.js")','join(here,"../../../integrations/paper-bake/legacy/print-fx.js")').replace('join(here,"legacy/print-fx-default.json")','join(here,"../../../integrations/paper-bake/legacy/print-fx-default.json")')
(P/'bake-story.mjs').write_text(src)
print(len(specs), 'cards')
