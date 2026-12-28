export interface GuideEntry {
  id: string;
  category: string;
  title: string;
  summary: string;
  originalTitle?: string;
}

export { guideScope } from "../../../shared/guide-scope";
