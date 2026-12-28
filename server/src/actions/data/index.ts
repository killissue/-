import { exportDataActions } from "./export";
import { importDataActions } from "./import";
import { logsDataActions } from "./logs";

export const dataActions = {
  ...exportDataActions,
  ...importDataActions,
  ...logsDataActions,
};
