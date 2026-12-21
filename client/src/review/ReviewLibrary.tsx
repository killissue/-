import { mediaHref, type Asset, type Batch } from "./model";

export function ReviewLibrary({ tools, assets, batches, selected, onSelect, runId, hidden, query, onQuery }: {
  tools?:import("react").ReactNode; assets: Asset[]; batches: Batch[]; selected: Asset | null; onSelect: (asset: Asset) => void; runId: number; hidden?: boolean; query: string; onQuery: (query: string) => void;
}) {
  const needle = query.trim().toLocaleLowerCase();
  const groups = [...batches].map((batch, index) => ({ ...batch, index })).reverse();
  const finalAssets = assets.filter(asset => asset.batchId === "final");
  return <aside id={`review-library-${runId}`} className="review-library" hidden={hidden} aria-label={`执行单${runId}批次与素材`}>
    <header><span className="studio-panel-icon" aria-hidden="true">▱</span><h4>批次与素材</h4><span>{batches.length}</span></header>
    <search><input type="search" aria-label={`执行单${runId}搜索素材`} value={query} onChange={event => onQuery(event.target.value)} placeholder="搜索素材或批次" /></search>
    <div className="review-library-scroll">
      {groups.map(batch => {
        const media = assets.filter(asset => asset.batchId === batch.id && (!needle || `${asset.label} ${asset.ref} 第${batch.index + 1}批`.toLocaleLowerCase().includes(needle)));
        const files = batch.outputs.filter(output => !assets.some(asset => asset.batchId === batch.id && asset.ref === output.ref) && (!needle || `${output.label} ${output.ref}`.toLocaleLowerCase().includes(needle)));
        if (!media.length && !files.length) return null;
        const poster = batch.outputs.find(output => /poster\.(png|webp|jpg)$/i.test(output.ref)) ?? batch.outputs.find(output => /\.(png|webp|jpg)$/i.test(output.ref));
        const posterHref = poster ? mediaHref(poster.ref, location.origin) : null;
        return <details className="review-library-batch" key={batch.id} open={!!needle || batch.id === selected?.batchId}>
          <summary><b>V{String(batch.index + 1).padStart(2, "0")}</b><span>第 {batch.index + 1} 批</span>{batch.index === batches.length - 1 ? <em>最新</em> : null}<small>{media.length}</small></summary>
          <ul>{media.map(asset => {
            const href = asset.type === "image" ? mediaHref(asset.ref, location.origin) : posterHref;
            return <li key={asset.key}><button type="button" aria-pressed={asset.key === selected?.key} onClick={() => onSelect(asset)}>
              <span className="review-library-thumb">{href ? <img src={href} alt="" width={56} height={34} loading="lazy" /> : <span aria-hidden="true">{asset.type === "video" ? "▷" : "▧"}</span>}</span>
              <span className="review-library-file"><strong>{asset.label}</strong><small>{asset.type === "video" ? "VIDEO" : "IMAGE"}</small></span>
            </button></li>;
          })}</ul>
          {files.length ? <details className="review-library-files"><summary>交付文件 · {files.length}</summary><ul>{files.map((output, i) => {
            const href = mediaHref(output.ref, location.origin);
            return href ? <li key={i}><a href={href} target="_blank" rel="noreferrer">{output.label} ↗</a></li> : null;
          })}</ul></details> : null}
        </details>;
      })}
      {finalAssets.length ? <section className="review-library-final"><h5>最终交付</h5>{finalAssets.map(asset => <button type="button" key={asset.key} aria-pressed={asset.key === selected?.key} onClick={() => onSelect(asset)}>{asset.label}</button>)}</section> : null}
      {!assets.length ? <p className="review-muted">交付后，图片和视频会出现在这里。</p> : null}
      {needle && !assets.some(asset => `${asset.label} ${asset.ref}`.toLocaleLowerCase().includes(needle)) ? <p className="review-muted">未找到匹配媒体。</p> : null}
    </div>
    <footer className="review-tool-shelf" aria-label="审片快捷工具">{tools}</footer>
  </aside>;
}
