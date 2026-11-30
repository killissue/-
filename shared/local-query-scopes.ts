// Derived reads can be expensive. They refresh only when their source data changes,
// even when an action still has to broadcast a broad refresh for older UI panels.
export const derivedQueryScopes = ["human-tasks", "capability-usage", "design-resource-usage"] as const;
export const derivedQueryScopeSet: ReadonlySet<string> = new Set(derivedQueryScopes);
export type DerivedQueryScope = typeof derivedQueryScopes[number];
