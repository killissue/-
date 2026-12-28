import { isSameOrigin } from "../../shared/same-origin";

export function OutputReference({ label, reference }: { label: string; reference: string }) {
  const local = reference.replace(/^(?:~|\/home\/hatch)?\/workspace\/creative-harness\//, "").replace(/^\.\//, "");
  const supported = ["viz3d-run/", "design-systems/", "guides/", "architecture/", "research/", "deliverables/"];
  if (!supported.some((prefix) => local.startsWith(prefix))) return <>{label} → {reference}</>;
  const url = new URL(`/${local}`, window.location.origin);
  if (!isSameOrigin(url.href, window.location.origin)) return <>{label} → {reference}</>;
  return <a href={url.href} target="_blank" rel="noreferrer" className="underline underline-offset-2" style={{ color: "var(--accent)" }}>{label} ↗</a>;
}
