export const LOG_CAP_DEFAULT = 1000;
export const LOG_CAP_MIN = 100;
export const LOG_CAP_MAX = 10000;

export function clampLogCap(value: number) {
  return Math.min(LOG_CAP_MAX, Math.max(LOG_CAP_MIN, Math.trunc(value)));
}
