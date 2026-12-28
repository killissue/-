import { useState } from "react";
import { api } from "../api";
import { CollectionForm } from "../CollectionForm";
import { mediaCollectionFormat } from "../../../shared/collection";
import type { Asset } from "./model";

export function CollectReviewAsset({runId,asset,offset,pause}: {runId:number;asset:Asset;offset:number;pause:()=>void}) {
  const [captured,setCaptured]=useState<number|null>(null);
  if(!mediaCollectionFormat(asset.ref)||/^https?:/i.test(asset.ref)) return null;
  const label = asset.type==="video" ? "收藏当前视频" : "收藏当前静帧";
  return <details className="review-corner-collect" onToggle={event=>{
    if(event.currentTarget.open){pause();setCaptured(offset);}else setCaptured(null);
  }}>
    <summary className="review-corner" aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" /></svg>
    </summary>
    {captured!==null ? <div className="review-corner-collect-panel">
      <CollectionForm initial={{title:asset.label.slice(0,120),tags:[],note:""}}
        save={fields=>api.collectReviewMedia({...fields,run_id:runId,batch_id:asset.batchId,ref:asset.ref,offset:captured})}>
        <p className="collection-source">{asset.label}{asset.type==="video" ? ` · 参考 ${captured.toFixed(2)} 秒` : ""}</p>
      </CollectionForm>
      <a className="app-button" href="?module=capabilities&resource=design&collection=mine" target="_blank" rel="noreferrer">打开收藏 ↗</a>
    </div>:null}
  </details>;
}
