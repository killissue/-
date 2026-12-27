import {test,expect} from "bun:test";
import {tracks,overlaps,rms} from "../shared/film-tracks";
test("缺失计划不补写，声音密度按秒计算",()=>{
 expect(tracks({},0)).toEqual(["","","","","",""]);
 expect(tracks({intent:"紧张",layers:[{}],sound:"渐强",motion:"拉远"},2)).toEqual(["紧张","1 层","渐强","1.0 字/s","拉远","2.0 s"]);
});
test("跨片共同描述保留场次，单片无提示",()=>{
 const scenes=[{style:"版画版画",intent:"对比",material:"svg",camera:"拉远"}];
 expect(overlaps(scenes,[])).toEqual([]);
 const all=overlaps(scenes,[{id:2,name:"参考",scenes:[{},...scenes]}]);
 expect(all.map(x=>x.tag)).toEqual(["版画","对比","SVG","拉远"]);
 expect(all[0]?.there).toEqual([2]);
});
test("配乐均方根",()=>expect(rms(new Float32Array([-.5,.5]))).toBe(.5));

test("blank camera is missing",()=>expect(tracks({camera:"   "},1)[4]).toBe(""));
