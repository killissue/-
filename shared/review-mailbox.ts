import type { DirectorReference } from "./director-reference";
import type { TextReferences } from "./text-review";

type MailboxItem = {
  id: number;
  version: number;
  text: string;
  at: string;
  href: string;
  reply?: { author: string; body: string };
};

export type MailboxVideoItem = MailboxItem & {
  source: "video";
  run_id: number;
  run_title: string;
  batch_id: string | null;
  address: string;
  frame: number | null;
  media_time: number | null;
  prompt: string;
  skill_id: string;
  design_resources: { id: string; title: string }[];
};

export type MailboxTextItem = MailboxItem & {
  source: "text";
  quote: string;
  version_id: number;
  location: { status: "anchored" | "relocated" | "orphaned"; start: number | null; end: number | null };
  references?: TextReferences;
};

export type MailboxStoryboardItem = MailboxItem & {
  source: "storyboard";
  scene_id: number;
  scene_title: string;
  director_reference?: DirectorReference;
  sound_resources?: {id:string;title:string}[];
};

export type ReviewMailbox = {
  projects: { project_id: number; name: string; items: (MailboxVideoItem | MailboxTextItem | MailboxStoryboardItem)[] }[];
};
