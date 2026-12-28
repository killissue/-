import { createRunActions } from "./create";
import { lifecycleRunActions } from "./lifecycle";
import { poolsRunActions } from "./pools";
import { queryRunActions } from "./query";
import { sketchRunActions } from "./sketch";
import { stepsRunActions } from "./steps";

export const runActions = {
  ...createRunActions,
  ...queryRunActions,
  ...sketchRunActions,
  ...poolsRunActions,
  ...stepsRunActions,
  ...lifecycleRunActions,
};
