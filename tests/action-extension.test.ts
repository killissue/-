import {expect,test} from "bun:test";
import {defineAction,z} from "../runtime/actions";
import {readActionCatalog} from "../runtime/action-catalog";
import {assembleActions} from "../server/src/actions/assemble";
import {Actions,actionGroups} from "../server/src/actions/index";
import published from "../server/src/actions/published-order.json";

const example=defineAction({
  description:"隔离示例，返回输入标题",
  request:z.strictObject({title:z.string().min(1)}),
  response:z.string(),
  handler:(_,args)=>args.title,
});
const demo={layer:"design",actions:{exampleTitle:example}};

test("a new module and an extension keep all existing action offsets across relocation and rollback",()=>{
  const current=Object.keys(Actions);
  const old=Object.fromEntries(Object.entries(actionGroups).reverse().map(([key,actions])=>[key,{layer:"existing",actions}]));
  const projects=old["projects"]!;
  const extended={demo,...old,projects:{...projects,actions:{exampleProject:example,...projects.actions}}};
  const {implementations,actionGroups:groups,actionLayers}=assembleActions(extended,current);
  expect(Object.keys(implementations)).toEqual([...current,"exampleTitle","exampleProject"]);
  expect(actionLayers["demo"]).toBe("design");
  const page=readActionCatalog(implementations,groups,new URLSearchParams("offset="+current.length+"&limit=1"));
  expect(page).toMatchObject({nextOffset:current.length+1,actions:[{name:"exampleTitle"}]});
  const detail=readActionCatalog(implementations,groups,new URLSearchParams("group=demo&schema=1"));
  expect(detail).toMatchObject({total:1,actions:[{name:"exampleTitle",request:{required:["title"]}}]});
  expect(Object.keys(assembleActions(old,current).implementations)).toEqual(current);
  expect(Object.hasOwn(Actions,"exampleTitle")).toBe(false);
});

test("ambiguous registrations and inconsistent published order fail visibly",()=>{
  expect(()=>assembleActions({demo,other:demo},[])).toThrow("动作重名");
  expect(()=>assembleActions({empty:{...demo,actions:{}}},[])).toThrow("动作组为空");
  expect(()=>assembleActions({demo},["exampleTitle","exampleTitle"])).toThrow("重复动作");
  expect(Object.keys(Actions).slice(0,published.length)).toEqual(published);
});
