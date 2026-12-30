export const FILM_TYPE_STAGES: readonly [
  "script",
  "visual",
  "direction",
  "production",
  "reverse",
  "revision",
  "review",
  "delivery",
];

export type FilmTypeStage = (typeof FILM_TYPE_STAGES)[number];

export type FilmTypeStageHintMap = Readonly<
  Record<string, Readonly<Partial<Record<FilmTypeStage, string>>>>
>;

export const FILM_TYPE_STAGE_HINTS: FilmTypeStageHintMap;

export function getFilmTypeStageHint(
  filmType: string | null | undefined,
  stage: string | null | undefined,
): string | null;

export const GLOBAL_STAGE_BASELINES: Readonly<{
  visual: string;
  production: string;
  revision: string;
  review: string;
  delivery: string;
}>;

export const FILM_TYPE_PRIMARY_FOCUS: Readonly<{
  launch: readonly string[];
  teaser: readonly string[];
  "feature-demo": readonly string[];
  explainer: readonly string[];
  "engineering-process": readonly string[];
  brand: readonly string[];
  "data-story": readonly string[];
  "music-video": readonly string[];
  social: readonly string[];
  "creative-short": readonly string[];
}>;

export type FilmTypeStageTermMap = Readonly<
  Record<string, Readonly<Partial<Record<FilmTypeStage, readonly string[]>>>>
>;

export const FILM_TYPE_STAGE_TERMS: FilmTypeStageTermMap;

export type FilmTypeFocusBundle = Readonly<{
  primary: readonly string[];
  stage: readonly string[];
  keys: readonly string[];
}>;

export function getGlobalStageBaseline(
  stage: string | null | undefined,
): string | null;

export function getFilmTypePrimaryFocus(
  filmType: string | null | undefined,
): readonly string[];

export function getFilmTypeStageTerms(
  filmType: string | null | undefined,
  stage: string | null | undefined,
): readonly string[];

export function getFilmTypeFocusBundle(
  filmType: string | null | undefined,
  stage: string | null | undefined,
): FilmTypeFocusBundle;
