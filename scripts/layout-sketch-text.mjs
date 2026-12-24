import {readFileSync} from "node:fs";
import {layoutSketchText} from "../shared/sketch-typography.ts";
const path=process.argv[2]??"-";
try{
 const input=JSON.parse(readFileSync(path==="-"?0:path,"utf8"));
 console.log(JSON.stringify(layoutSketchText(input)));
}catch(error){
 console.error("文字排版失败："+(error instanceof Error?error.message:String(error)));
 process.exitCode=1;
}
