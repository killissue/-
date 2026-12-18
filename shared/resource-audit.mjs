// Probe only local catalogue paths. Shared files are read once and never deleted.
export async function auditResources(entries,probe) {
  const owners=new Map(),archives=new Map();
  for(const item of entries) {
    const refs=[item.poster,item.archive,item.preview,item.guide,...(item.files??[]).map(f=>f.ref)];
    for(const ref of refs) {
      if(typeof ref!=="string" || !ref.startsWith("/guides/") || ref.includes("\\")) continue;
      const path=new URL(ref,"http://localhost").pathname;
      if(!path.startsWith("/guides/")) continue;
      if(!owners.has(path)) owners.set(path,new Set());
      owners.get(path).add(item.id);
    }
    if(item.archive && /^[a-f0-9]{64}$/.test(item.archiveSha256)) {
      if(!archives.has(item.archiveSha256)) archives.set(item.archiveSha256,new Set());
      archives.get(item.archiveSha256).add(item.id);
    }
  }
  const queue=[...owners.keys()].values(),issues=[];
  await Promise.all(Array.from({length:6},async()=>{
    for(const path of queue) {
      let status;
      try {status=await probe(path)} catch {status="unavailable"}
      if(status!=="ok") issues.push({path,status,ids:[...owners.get(path)]});
    }
  }));
  const duplicates=[...archives.values()].filter(group=>group.size>1).map(group=>[...group]);
  return {entries:entries.length,paths:owners.size,issues:issues.sort((a,b)=>a.path.localeCompare(b.path)),
    same_archive_hash:duplicates};
}
