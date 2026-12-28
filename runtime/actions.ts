import { z } from "zod";
import type { ActionDefinition } from "../shared/action-definition";

export { z };
export type { LocalDatabase, Ctx, ActionDefinition, ActionsModule } from "../shared/action-definition";

export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(
  definition: ActionDefinition<Req, Res>,
): ActionDefinition<Req, Res> {
  return { ...definition, publicRequest: definition.request };
}
