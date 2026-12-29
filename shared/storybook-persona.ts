// The "paper neighborhood" visual family. Profiles only describe geometry
// and colour, never animation, joint topology, contact anchors or timing.
export const storybookPersonaIds=["moss","amber","slate","coral"] as const;
export type StorybookPersonaId=typeof storybookPersonaIds[number];
type Vec3=readonly [number,number,number];
export type StorybookPersona={id:StorybookPersonaId;name:string;label:string;shirt:string;skin:string;cheek:string;hair:string;pants:string;shoe:string;accent:string;head:Vec3;torso:Vec3;limb:number;face:{mouthY:number;mouthWidth:number;noseY:number};hairStyle:"part"|"cap"|"elder"|"bob";accessory:"scarf"|"pocket"|"glasses"|"suspenders"};
export const storybookPersonas:Readonly<Record<StorybookPersonaId,StorybookPersona>>={
 moss:{id:"moss",name:"苔青",label:"书店青年",shirt:"#728d83",skin:"#e0b68d",cheek:"#bc8370",hair:"#503d36",pants:"#514e4a",shoe:"#453b35",accent:"#d6ad65",head:[1.44,1.63,1.29],torso:[.405,.29,.26],limb:.91,face:{mouthY:-.060,mouthWidth:.95,noseY:-.006},hairStyle:"part",accessory:"scarf"},
 amber:{id:"amber",name:"麦穗",label:"园丁",shirt:"#bd9656",skin:"#c99671",cheek:"#ad6d58",hair:"#594238",pants:"#657975",shoe:"#544238",accent:"#d9d0ab",head:[1.58,1.52,1.42],torso:[.545,.29,.34],limb:1.18,face:{mouthY:-.063,mouthWidth:1.02,noseY:-.005},hairStyle:"cap",accessory:"pocket"},
 slate:{id:"slate",name:"钟伯",label:"钟表匠",shirt:"#777480",skin:"#e4bd9a",cheek:"#c28f7e",hair:"#b9afa2",pants:"#544a45",shoe:"#4c4038",accent:"#c5ae87",head:[1.52,1.59,1.35],torso:[.47,.27,.29],limb:1.01,face:{mouthY:-.064,mouthWidth:.94,noseY:-.005},hairStyle:"elder",accessory:"glasses"},
 coral:{id:"coral",name:"小枣",label:"旅行者",shirt:"#b86f60",skin:"#e5bb99",cheek:"#c68073",hair:"#523c34",pants:"#626d83",shoe:"#51443a",accent:"#ecd8ac",head:[1.58,1.49,1.37],torso:[.43,.28,.28],limb:.96,face:{mouthY:-.058,mouthWidth:.94,noseY:-.006},hairStyle:"bob",accessory:"suspenders"},
};
