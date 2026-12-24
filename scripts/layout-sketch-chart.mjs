import {readFileSync} from "node:fs";
import {layoutSketchChart} from "../shared/sketch-chart.ts";
try {
 const input=JSON.parse(readFileSync(process.argv[2]&&process.argv[2]!=="-"?process.argv[2]:0,"utf8"));
 console.log(JSON.stringify(layoutSketchChart(input)));
}catch(error){console.error("图表排版失败："+(error instanceof Error?error.message:String(error)));process.exitCode=1;}
