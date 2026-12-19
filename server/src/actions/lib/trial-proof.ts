import {sha256Hex} from "./hash";
// Prove that both drafts came from the normal model path for this exact comparison.
// Never retain the prompts or text here. Restarting clears unsubmitted receipts.
const ledger=new Map<string,{digest:string;at:number}>();
const digest=(key:string,side:string,text:string)=>sha256Hex(JSON.stringify([key,side,text.trim()]));
export function issueDraftProof(key:string,side:string,text:string){
  while(ledger.size>=256)ledger.delete(ledger.keys().next().value!);
  const receipt=crypto.randomUUID();
  ledger.set(receipt,{digest:digest(key,side,text),at:Date.now()});
  return receipt;
}
export function verifiesDraft(receipt:string,key:string,side:string,text:string){
  const hit=ledger.get(receipt);
  return hit?.digest===digest(key,side,text)&&Date.now()-hit.at<3600000;
}
