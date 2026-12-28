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
