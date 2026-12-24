import {box,cylinder,prism} from "./drafting.mjs";
export const lamp={title:"MODULAR DESK LAMP",sheet:"A-01",parts:[
  box("base","BASE PLATE",[-65,-45,0],[130,90,13],[0,0,-18]),
  cylinder("shaft","SUPPORT COLUMN",[0,12],12,13,113,[0,0,23],24),
  box("arm","UPPER ARM",[-12,-43,113],[24,72,15],[0,0,48]),
  prism("shade","LIGHT HOUSING",[[-42,-70],[42,-70],[35,-20],[-35,-20]],99,113,[0,-48,52]),
],measurement:{part_id:"base",points:[[-65,-45,0],[65,-45,0]],unit:"mm"}};
export const filter={title:"MODULAR WATER FILTER",sheet:"B-02",parts:[
  cylinder("foot","BOTTOM CAP",[0,0],45,0,15,[0,0,-20],32),
  cylinder("body","OUTER SHELL",[0,0],38,15,115,[-80,0,15],32),
  cylinder("core","FILTER CORE",[0,0],23,22,108,[40,0,48],24),
  cylinder("lid","TOP CAP",[0,0],45,115,132,[0,0,80],32),
  cylinder("valve","OUTLET",[0,0],14,132,151,[0,0,110],20)
],measurement:{part_id:"foot",points:[[-45,0,0],[45,0,0]],unit:"mm"}};
