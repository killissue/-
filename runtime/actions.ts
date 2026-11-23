import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { BatchItem } from "drizzle-orm/batch";

export { z };

export type LocalDatabase<T extends Record<string, unknown>> = BunSQLiteDatabase<T> & {
  batch(statements: readonly BatchItem<"sqlite">[]): Promise<unknown[]>;
};

export interface Ctx {
  paths: { root:string; data:string; deliverables:string; library:string };
  db<T extends Record<string, unknown>>(): LocalDatabase<T>;
  invalidateQueries(keys?: readonly string[]): void;
}

export interface ActionDefinition<Req extends z.ZodType = z.ZodType, Res extends z.ZodType = z.ZodType> {
  description: string;
  request: Req;
  publicRequest?: Req;
  response: Res;
  handler(ctx: Ctx, args: z.output<Req>): Promise<z.output<Res>> | z.output<Res>;
}

export type ActionsModule = Record<string, ActionDefinition<any, any>>;

export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(
  definition: ActionDefinition<Req, Res>,
): ActionDefinition<Req, Res> {
  return { ...definition, publicRequest: definition.request };
}
