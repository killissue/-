export type ReverseClip = {
  id: string;
  title: string;
  format: "mp4" | "webm";
  bytes: number;
  duration: number;
  width: number;
  height: number;
  at: string;
};
