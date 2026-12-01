export const demos={
  free:{durationMs:8000,fps:24,tempos:[{id:"free",fromMs:0,bpm:120,division:2}],markers:[
    {id:"camera",kind:"cut",ms:2000},{id:"impact",kind:"action",ms:2730},{id:"key",kind:"action",ms:4810}],
    cues:[{id:"transition",ms:1962,snapTo:["beat"]},{id:"impact",ms:2730,type:"sync",anchorId:"marker:impact"},{id:"text",ms:4017,snapTo:["downbeat"]},{id:"ambient",ms:6380,locked:true}]},
  live:{durationMs:8000,fps:30,music:[{id:"music",beats:[0,610,1185,1730,2238,2740,3260,3810,4390,4970,5560,6150,6782,7470],
    downbeats:[0,2238,4390,6782],onsets:[360,965,2510,3635,4315,5280,7110]}],
    markers:[{id:"camera",kind:"cut",ms:4390},{id:"impact",kind:"action",ms:2870}],
    cues:[{id:"intro",ms:615,snapTo:["beat"]},{id:"impact",ms:2870,type:"sync"},{id:"transition",ms:4320,snapTo:["downbeat","onset"]},{id:"spark",ms:5289,snapTo:["onset"]}]},
  marks:{durationMs:8000,fps:24,markers:[{id:"closeup",kind:"cut",ms:1400},{id:"turn",kind:"action",ms:2440},
    {id:"drop",kind:"action",ms:3916,status:"candidate"},{id:"pause",kind:"manual",ms:5110}],
    cues:[{id:"transition",ms:1440,snapTo:["cut"]},{id:"movement",ms:2451,snapTo:["action"]},{id:"uncertain",ms:3912,snapTo:["action"]},{id:"title",ms:5180,snapTo:["manual"]}]}
};
