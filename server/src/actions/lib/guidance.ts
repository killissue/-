import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "../../../../runtime/actions";
import { findGuide } from "../../guides";
import { availableDesignResources, installedStyleGuides } from "../design-library";

export const guidanceSchema=z.object({
  path:z.string(), source:z.literal("current_library"), excerpt:z.string(), truncated:z.boolean(),
  unavailable:z.boolean().optional(),
});
export async function focusGuidance(library:string, guides:unknown, assets:{id:string}[]) {
  const paths=new Set<string>();
  const catalog = assets.some(a => a.id.startsWith("code-animation-")) ? availableDesignResources(library) : null;
  const styles = assets.length ? installedStyleGuides(library) : null;
  for (const {id} of assets) {
    if (/^[a-z0-9][a-z0-9-]*$/.test(id) && styles?.has(id))
      paths.add("guides/design-assets/"+id+"/methods.md");
    else if (/^code-animation-[a-z0-9_-]+$/.test(id) && catalog?.has(id))
      paths.add("guides/design-assets/"+id+"/prompt.md");
  }
  for (const entry of Array.isArray(guides)?guides:[]) {
    if (typeof entry?.id==="string" && findGuide(entry.id)) paths.add("guides/"+entry.id+".md");
  }
  const items:z.infer<typeof guidanceSchema>[]=await Promise.all([...paths].slice(0,4).map(async path=>{
    const ref={path:"library/"+path,source:"current_library" as const};
    try {
      const base=await realpath(library);
      const file=await realpath(resolve(base,path));
      const rel=relative(base,file);
      if (!rel || rel===".." || rel.startsWith(".."+sep) || isAbsolute(rel) || !(await stat(file)).isFile())
        throw Error("无效的资料路径");
      const raw=await Bun.file(file).slice(0,6400).text();
      // The sample implementation can be thousands of lines. Keep the prose and point to the file.
      const prose=raw.split(/^\x60\x60\x60/m)[0]!.trim();
      const excerpt=prose.slice(0,900);
      return {...ref,excerpt,truncated:excerpt.length<raw.trim().length};
    } catch {
      return {...ref,excerpt:"",truncated:false,unavailable:true};
    }
  }));
  return {items,omitted:paths.size-items.length};
}
