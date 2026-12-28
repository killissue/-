import type { ReviewEditRange } from "../../../shared/review-video-edit";

export type RulerClip = ReviewEditRange & { href: string; offset: number; label: string; base: boolean; batchId?: string };
export type RulerEdit = {
  fps: number;
  total: number;
  head: number;
  selection: ReviewEditRange | null;
  clips: RulerClip[];
  locked: boolean;
  busy: boolean;
  seek: (frame: number) => void;
  selectRange: (range: ReviewEditRange | null, frame: number) => void;
  boundary: (kind:"start"|"end", value:number) => void;
  dirty:boolean;
  playing:boolean;
  pause: () => void;
};
