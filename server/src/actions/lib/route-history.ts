import type {RunStep} from "../../../../shared/execution";
import type {RunBatch} from "./run";

type Sample = {steps: RunStep[]; batches: RunBatch[]};
type Count = {pass:number; total:number};

// Only compare identical versioned routes. Batch acceptance is corroboration,
// not a claim that any individual tool caused the creative outcome.
export function routeHistory(samples: Sample[]) {
  const counts = new Map<string, Map<string, Count>>();
  const seen = new Set<string>();
  for (const {steps, batches} of samples) {
    for (const step of steps) {
      const plan = step.capability_plan;
      if (!plan || plan.choices.length !== 1 || plan.query.needs.length !== 1) continue;
      const choice = plan.choices[0]!;
      if (!choice.version || choice.need !== plan.query.needs[0]!.key ||
          !step.usage?.some(u => u.slug === choice.slug && u.version === choice.version) ||
          step.usage.some(u => u.slug !== choice.slug || u.version !== choice.version)) continue;
      const probe = step.technical_probes?.at(-1);
      const proof = batches.filter(b => b.reviewed_at).reverse()
        .flatMap(b => b.capability_evidence ?? [])
        .find(p => p.goal_key === step.key && p.need === choice.need);
      const accepted = step.status === "completed" && proof?.kind === "visual-review";
      const digest = accepted ? proof.digest : probe?.digest;
      const result = accepted ? "pass" : probe?.review?.result;
      if (!digest || !result || seen.has(digest)) continue;
      seen.add(digest);
      const key = JSON.stringify([choice.slug,choice.version]);
      const routes = counts.get(key) ?? new Map<string, Count>();
      const tally = routes.get(choice.route) ?? {pass:0,total:0};
      tally.total++;
      if (result === "pass") tally.pass++;
      routes.set(choice.route,tally);
      counts.set(key,routes);
    }
  }
  return (slug:string, version:string) => {
    const routes = counts.get(JSON.stringify([slug,version]));
    const scores = new Map<string,number>();
    routes?.forEach(({pass,total}, route) => {
      if (total >= 3) scores.set(route, (pass+2)/(total+4));
    });
    return scores;
  };
}
