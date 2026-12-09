/* Original presenter models for Hardlight. Coordinates are local to each presenter. */
((scope)=>{
 const V=(id,d,color,grain=.25,extra={})=>({id,type:'shape',d,color,grain,...extra});
 const L=(id,d,color,extra={})=>({id,type:'light',d,color,blend:'screen',...extra});
 const G=(id,layers,extra={})=>({id,type:'group',layers,...extra});
 const K=(...rows)=>rows;
 const blink=(id,pivot,layers,t)=>G(id,layers,{pivot,transform:id==='b-eyes'?{sx:1.05,sy:1,y:3}:undefined,tracks:{sy:K([0,id==='b-eyes'?.82:1],[t-.075,id==='b-eyes'?.82:1],[t,.09],[t+.105,id==='b-eyes'?.82:1],[8,id==='b-eyes'?.82:1])}});
 const mouth=(id,pivot,d,color,t,off)=>V(id,d,color,.08,{pivot,tracks:{sy:K([0,.30],[t,.30],[t+.10,1],[t+.23,.44],[t+.37,.95],[t+.48,.45],[t+.64,.80],[t+.78,.32],[t+.96,.68],[off,.30],[8,.30])}});
 const skinA='M-94 155L-84 118Q-71 98-48 92L18 85L68 103Q80 109 84 126L91 178L76 218Q73 228 61 235L33 253Q27 258 20 259L5 259Q-2 259-10 255L-48 237L-76 212L-90 182Z';
 const hairA='M-93 204L-113 182L-122 138L-103 97L-73 78L-32 67L12 65L51 74L84 87Q102 96 104 117L108 150L88 192L79 145L55 136L25 113L-12 139L-51 153L-86 171Z';
 const skinB='M-90 133L-67 105L-36 96L45 102L82 122L89 163L84 207L69 235Q64 247 54 250L28 260L-36 257Q-52 256-59 245L-77 222L-86 191Z';
 const hairB='M-88 174L-101 131L-94 97L-70 78L-55 55L-17 65L27 46L55 60L76 80L94 100L96 132L81 178L72 136L44 126L24 108L-13 126L-62 131Z';
 const anchorsA={
  id:'anchor-linlan', name:'林岚', role:'日间快讯', notes:'墨绿短波波头、象牙白西装、珊瑚色方形耳钉。视线稍向镜头内侧，用抬眉和纸页动作打拍。'
 };
 const anchorsB={
  id:'anchor-zhouheng',name:'周衡',role:'深度解读',notes:'推剪短发、斜眉、岩蓝西装与琥珀色领巾。低幅点头、指向小卡解释，不与林岚共享人物轮廓。'
 };
 const a=G(anchorsA.id,[
  V('a-torso','M-138 399L-130 322Q-116 290-68 278L-31 260L26 261L70 278Q126 289 144 327L154 409L83 438L-109 436Z','#e2d3b1'),
  V('a-torso-shadow','M-135 346L-97 316L-57 359L-26 414L-13 438L-109 436L-138 399Z','#8d928a'),
  V('a-torso-planes','M56 279L114 306L141 333L149 391L111 416L87 379L63 342Z','#b5b6a1'),
  V('a-sleeve-plane','M-124 363L-88 350L-54 374L-82 419L-123 420L-138 397Z','#bdbfa9'),
  V('a-collar-opening','M-50 268L-10 289L45 269L26 400L3 427L-34 379Z','#224e50'),
  V('a-neck','M-37 236L39 228L41 277L12 312L-30 290Z','#a96e56'),
  V('a-neck-cut','M-30 257Q13 255 39 241L41 276L12 305L-2 282Z','#754b49'),
  V('a-revers-left','M-66 278L-33 264L-5 304L-23 330L-1 414L-63 350L-53 332L-82 311Z','#f2e2c0'),
  V('a-revers-right','M36 266L73 280L91 306L55 328L68 349L17 412L24 354Z','#fff0d4'),
  V('a-left-lapel-shadow','M-66 292L-53 313L-23 330L-38 345L-1 414L-59 348L-53 332L-82 311Z','#d5bc9b'),
  V('a-lavalier','M27 320H37L42 329L37 339H27L22 334V326Z','#303543',.10),
  V('a-lav-pin','M27 325H35V328H27Z','#9bacac',.06),
  G('a-head',[
   V('a-hair-neck','M-112 145L-125 181L-116 235L-101 259L-72 238L-77 190Z','#18383b'),
   V('a-left-ear','M-96 177Q-116 169-114 193Q-112 214-90 215Z','#c2906e'),
   V('a-face',skinA,'#e7ad83'),
   V('a-face-tone','M-97 113L90 99L95 154L-103 206Z','#aa7867',.28,{mask:skinA}),
   V('a-face-shadow','M-103 162L-68 152L-71 203L-41 249L-46 266L-101 248Z','#c1886d',.29,{mask:skinA}),
   V('a-cheek-facet','M-91 155L-59 150L-61 200L-33 229L6 255L-55 234L-87 208Z','#c88d70',.26,{mask:skinA}),
   V('a-face-coral','M-68 192Q-49 185-32 199Q-28 204-33 212Q-50 217-67 209Z M47 193Q66 184 81 194Q85 205 72 210Q59 212 47 204Z','#d7876f',.19,{mask:skinA}),
   V('a-face-key','M-12 183Q-2 174 7 179L18 191Q19 202 9 208Q-5 212-15 202Z','#efc49b',.22),
   V('a-nose-tip','M-8 200Q3 203 14 196Q12 208 0 207Z','#c78a68',.16),
   V('a-nose-glint','M-1 188L5 185L11 189L8 192Z','#fff0c9',.12),
   V('a-hair',hairA,'#20474b'),
   V('a-hair-teal','M-121 137L-100 97L-61 74L18 64L-11 90L-55 105L-86 146L-121 161Z','#366660',.30,{mask:hairA}),
   V('a-hair-dark','M-113 176Q-82 139-66 118Q-57 103-42 93L-49 133L-12 125L22 104L63 123L88 150L95 193L76 177L69 147L24 121L-18 153L-81 179Z','#17383e',.22,{mask:hairA}),
   V('a-hair-rim','M-104 121L-88 98L-56 81L-18 75L-58 93L-91 116L-105 131Z M20 70L54 76L85 91L95 110L65 93L42 84Z','#5a8576',.22,{mask:hairA}),
   V('a-hair-strands','M-94 122Q-64 91-27 85L-56 104L-79 117Z M-48 125L-10 103L-22 118L-57 134Z M31 96Q60 99 71 118L49 108Z','#4c766c',.30,{mask:hairA}),
   V('a-brows','M-66 161Q-54 148-33 148L-25 153L-28 158Q-48 154-63 165Z M21 149Q41 138 59 143L67 151L64 155Q42 147 24 156Z','#2e393d',.14),
   blink('a-eyes',[-1,175],[
    V('a-liner','M-72 177Q-72 153-51 148Q-29 145-21 169Q-35 154-51 156Q-64 158-67 181Z M18 170Q21 146 42 143Q64 142 72 162L66 171Q58 150 43 151Q26 153 23 174Z','#2a313b',.14),
    V('a-eyewhite','M-68 177Q-67 155-50 153Q-31 151-23 170Q-24 191-46 194Q-66 194-68 177Z M22 172Q24 149 42 148Q62 146 69 166Q66 188 47 190Q26 192 22 172Z','#fff2d6',.05),
    V('a-iris','M-46 155Q-33 154-30 174Q-31 188-44 191Q-57 189-58 176Q-59 161-46 155Z M48 150Q62 149 64 167Q63 183 52 187Q36 187 34 170Q35 155 48 150Z','#477d6e',.09),
    V('a-pupils','M-42 159A10 14 0 1 0-42 187 A10 14 0 1 0-42 159Z M50 153 A10 14 0 1 0 50 181 A10 14 0 1 0 50 153Z','#233e40',.06),
    V('a-eye-pin','M-46 162 A4 6 0 1 0-46 174 A4 6 0 1 0-46 162Z M46 156 A4 6 0 1 0 46 168 A4 6 0 1 0 46 156Z M-37 178 A2 2 0 1 0-37 182 A2 2 0 1 0-37 178Z M55 173 A2 2 0 1 0 55 177 A2 2 0 1 0 55 173Z','#fff7e1',0),
   ],1.56),
   V('a-mouth-corner','M-25 221Q-1 226 23 214Q18 226 4 229Q-13 232-25 221Z','#a85752',.18),
   mouth('a-mouth',[-1,223],'M-23 222Q1 226 24 215Q17 241 0 242Q-17 241-23 222Z','#763c47',.64,2.9),
   V('a-ear-stud','M-109 197L-97 194L-95 205L-107 209Z','#e47468',.12),
   V('a-ear-stud-glint','M-109 196L-97 193L-97 197L-108 200Z','#ffb28f',.06),
   L('a-softbox','M-140 181L105 115L119 160L-140 226Z','#83bfad',{mask:skinA,tracks:{opacity:K([0,.13],[.8,.26],[2.1,.47],[3.4,.25],[5,.16],[8,.13]),x:K([0,-32],[2.9,20],[6,-31],[8,-32])}}),
  ],{pivot:[0,242],transform:{sx:1.12,sy:1.14},tracks:{rotation:K([0,-3],[1,-5],[2.5,1],[3.1,-.5],[5.7,-4],[8,-3]),y:K([0,0],[1.1,-3],[2.9,1],[5.8,3],[8,0])}}),
  G('a-news-sheet',[
   V('a-sheet','M-14 351L92 337L110 397L4 415Z','#dde5c7',.26),
   V('a-sheet-rim','M-14 351L92 337L95 341L-13 357Z','#fff2d5',.08),
   V('a-sheet-rules','M9 366L78 357L79 361L10 371Z M12 378L82 369L83 372L13 381Z M14 389L59 383L61 387L15 393Z','#67938b',.10),
   V('a-hand','M-32 391L-8 377L11 380L21 392L16 413L-10 425L-27 416Z','#d29576',.25),
   V('a-fingers','M-17 397L5 383L12 388L-8 401Z M-16 410L14 393L17 399L-10 416Z','#f1bd8a',.20),
  ],{pivot:[-23,408],tracks:{y:K([0,7],[.42,7],[.88,-8,'out'],[2,-4],[3.1,7],[8,7]),rotation:K([0,-4],[.85,3],[1.6,-1],[3,-4],[8,-4])}}),
 ],{transform:{x:258,y:0},pivot:[0,400]});
 const b=G(anchorsB.id,[
  V('b-torso','M-148 408L-135 327Q-126 302-87 286L-36 266L43 266L90 282Q136 302 145 333L156 411L104 441L-86 441Z','#415872'),
  V('b-jacket-dark','M-131 336L-95 321L-47 411L-31 441L-86 441L-148 408Z','#2c3d56'),
  V('b-jacket-cut','M84 281L134 304L145 334L154 405L116 426L89 387L78 350Z','#637287'),
  V('b-shirt','M-54 274L-12 294L56 270L38 387L-6 425L-49 363Z','#b4bec2'),
  V('b-neck','M-39 237L39 236L42 278L0 305L-38 283Z','#b77b61'),
  V('b-neck-cut','M-30 251L42 236L40 270L14 292L-21 283Z','#85574f'),
  V('b-lapel-left','M-71 276L-40 264L-10 301L-31 330L-8 411L-67 355L-57 336L-91 313Z','#526886'),
  V('b-lapel-right','M41 265L84 283L104 311L69 330L83 347L15 419L25 368Z','#78879a'),
  V('b-kerchief','M-27 285L-7 288L26 278L38 291L18 321L-4 326L-29 306Z','#cc924c'),
  V('b-kerchief-fold','M-25 298L-4 294L24 287L34 291L18 311L-1 309L-8 302L-15 311Z','#ebbc72'),
  V('b-pocket','M68 376L111 369L108 382L66 387Z','#53647d'),
  V('b-pocket-kerchief','M71 372L80 353L90 366L102 354L105 371Z','#d9b183'),
  G('b-head',[
   V('b-ears','M-81 169Q-103 163-101 190Q-97 208-81 212Z M78 171Q106 160 101 187Q97 205 78 211Z','#b97b61'),
   V('b-face',skinB,'#ca9473'),
   V('b-face-high','M-72 129L80 119L88 207L55 235L4 253L-42 237L-65 202Z','#daa484',.25,{mask:skinB}),
   V('b-face-temple','M-92 119L-45 121L-63 171L-63 222L-36 265L-83 249Z','#ac755f',.25,{mask:skinB}),
   V('b-brow-shadow','M-83 115L91 119L87 168L46 157L19 165L-21 153L-60 175L-85 180Z','#946a59',.21,{mask:skinB}),
   V('b-hair',hairB,'#343742'),
   V('b-hair-key','M-101 110L-72 83L-55 55L-17 65L27 46L55 60L46 79L-24 104L-93 120Z','#545157',.29,{mask:hairB}),
   V('b-hair-front','M-94 104L-60 89L-21 89L29 75L66 87L86 110L82 129L62 116L33 109L17 109L-7 125L-37 136L-70 141Z','#343a47',.38,{mask:hairB}),
   V('b-temple-texture','M-81 140L-70 135L-77 164L-86 174Z M75 131L83 136L84 160L80 170Z','#756763',.28,{mask:hairB}),
   V('b-brows','M-66 160L-53 150L-23 154L-20 161L-42 158L-62 166Z M20 155L38 148L60 150L68 156L65 164L43 158L22 162Z','#493936',.20),
   blink('b-eyes',[0,176],[
    V('b-eye-lid','M-66 178Q-65 158-49 154Q-31 151-20 172L-26 180Q-35 160-49 162Q-58 162-61 182Z M17 173Q22 153 40 151Q60 149 67 169L61 176Q54 157 42 158Q28 158 22 181Z','#3e3536',.17),
    V('b-sclera','M-61 177Q-56 159-45 159Q-29 158-23 175Q-29 191-45 192Q-57 191-61 177Z M22 173Q29 155 43 156Q59 154 63 172Q57 188 42 189Q28 190 22 173Z','#f4ddc4',.06),
    V('b-irises','M-41 162A10 13 0 1 0-41 188A10 13 0 1 0-41 162Z M45 159A10 13 0 1 0 45 185A10 13 0 1 0 45 159Z','#62534c',.12),
    V('b-eye-lights','M-43 165A4 5 0 1 0-43 175A4 5 0 1 0-43 165Z M43 162A4 5 0 1 0 43 172A4 5 0 1 0 43 162Z M-36 179A2 2 0 1 0-36 183A2 2 0 1 0-36 179Z M49 176A2 2 0 1 0 49 180A2 2 0 1 0 49 176Z','#fff0d5',0),
   ],4.38),
   V('b-jaw-plane','M45 207L88 184L83 212L63 241L38 255L21 257Z','#ab725e',.24,{mask:skinB}),
   V('b-nose','M-7 186Q3 179 10 186L15 198Q16 204 7 208Q-5 210-13 203Z','#c4896e',.22),
   V('b-nose-key','M-6 185L1 177L7 189L4 196L-5 195Z','#e8b18f',.20),
   V('b-lower-plane','M-35 239L11 245L54 232L45 245L22 255L-31 254Z','#b98169',.19),
   V('b-cheeks','M-71 199L-52 194L-44 201L-55 208L-68 207Z M48 194L65 188L75 191L71 203L56 208L46 205Z','#cf856e',.11),
   V('b-mouth-base','M-25 221Q0 235 25 220Q20 234 4 237Q-13 239-25 221Z','#8b5654',.12),
   mouth('b-mouth',[0,228],'M-22 226Q1 232 23 223Q16 243 1 244Q-16 240-22 226Z','#754548',4.65,6.9),
   V('b-chin','M-20 251L10 252L21 247L18 255L-7 260Z','#e1aa85',.16),
   L('b-fill','M-102 204L98 185L100 231L-102 245Z','#d18a63',{mask:skinB,tracks:{opacity:K([0,.12],[3,.14],[4.4,.57],[6.5,.39],[8,.12])}}),
  ],{pivot:[0,252],transform:{sx:1.17,sy:1.10},tracks:{rotation:K([0,4],[2,4],[3.8,-2],[4.9,-4],[6.2,-1],[8,4]),y:K([0,0],[3.8,1],[4.9,4],[6.2,-3],[8,0])}}),
  G('b-gesture',[
   V('b-gesture-sleeve','M82 354L126 354L144 382L140 419L106 424L82 398Z','#63758c',.24),
   V('b-gesture-cuff','M88 365L108 369L122 400L113 409L94 406L83 383Z','#c0c5bd',.20),
   V('b-gesture-hand','M84 375L64 374L40 362L17 365Q12 358 22 353L49 346L51 338L31 327Q28 319 38 321L67 331L88 346L99 363Z','#c18a6b',.30),
   V('b-gesture-plane','M28 353L55 343L53 338L34 324L38 321L64 330L82 346L78 352L57 352L25 361Z','#e0ab84',.27),
  ],{pivot:[108,396],tracks:{rotation:K([0,9],[3.4,9],[4.05,-13,'out'],[5,-7],[6.55,9],[8,9]),x:K([0,12],[3.4,12],[4.12,-11],[6.55,12],[8,12])}}),
 ],{transform:{x:687,y:-4},pivot:[0,400]});
 const background=[
  V('hall-back','M0 0H960V540H0Z','#162333',0),
  V('hall-left','M0 0H496L345 487H0Z','#203c44',.18),
  V('hall-right','M502 0H960V455L693 519L355 487Z','#272f44',.17),
  V('window-left','M16 62L305 43L254 232L0 293V100Z','#34565b',.12),
  V('window-edges','M26 72L309 52L306 55L25 75Z M33 85L33 261L29 262L29 87Z M89 86L87 255L83 257L85 86Z M148 76L145 234L141 235L144 76Z M210 70L208 213L204 215L206 70Z','#447375',.1),
  V('clock-rings','M786 69 A75 75 0 1 0 786 219 A75 75 0 1 0 786 69Z M786 72 A72 72 0 1 1 786 216 A72 72 0 1 1 786 72Z','#424e65',0),
  V('clock-inner','M786 84 A60 60 0 1 0 786 204 A60 60 0 1 0 786 84Z M786 86 A58 58 0 1 1 786 202 A58 58 0 1 1 786 86Z','#4d5970',0),
  V('clock-grid','M786 74V217L783 217V74Z M712 146H860V149H712Z','#4c5870',0),
  V('forecast-strip','M470 361L912 273L910 278L469 366Z M474 381L908 296L907 300L473 386Z','#565268',.10),
  V('studio-pilot','M923 53H935V62H923Z','#d1846f',.06),
 ];
 const desk=[
  V('desk-top','M91 433L770 415L925 452L874 473L178 496L56 479Z','#486a72',.24),
  V('desk-rim','M56 479L178 495L874 472L925 452L919 462L868 485L177 507L53 489Z','#b9b49b',.20),
  V('desk-face','M53 489L177 507L868 485L919 462L900 525L819 540H103L64 538Z','#253d52',.26),
  V('desk-band','M147 527L839 500L833 506L146 534Z','#597c7a',.13),
  V('desk-reflection','M141 461L371 451L354 457L126 470Z M586 447L809 435L823 440L600 452Z','#5e8990',.20),
 ];
 function sceneFor(which='both'){
  if(!['both','linlan','zhouheng'].includes(which))throw RangeError('Unknown presenter');
  const solo=which!=='both', cast=which==='linlan'?[a]:which==='zhouheng'?[b]:[a,b];
  const studioX=which==='linlan'?222:which==='zhouheng'?-207:0;
  const camera=G('camera',cast,{transform:{x:studioX,y:solo?13:23,sx:solo?1.13:1,sy:solo?1.13:1},pivot:[480,240]});
  return {schema:'hardlight/1',width:960,height:540,fps:30,frames:240,background:'#172333',seed:17273,layers:[...background,camera,...desk]};
 }
 function foreground(who='linlan'){
  if(!['linlan','zhouheng'].includes(who))throw RangeError('Foreground requires one presenter');
  const scene=structuredClone(sceneFor(who));const cam=scene.layers.find(l=>l.id==='camera');
  cam.pivot=[0,0];cam.transform={x:who==='linlan'?-71:-393,y:8,sx:.75,sy:.80};
  scene.layers=[cam];scene.width=246;scene.height=380;return scene;
 }
 scope.HardlightCast={characters:[anchorsA,anchorsB],sceneFor,foreground};
 scope.HardlightScene=sceneFor();
})(globalThis);
