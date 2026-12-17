import { useMutation, useQuery } from "@tanstack/react-query";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { api, type ApiRequest } from "./api";
import "./library-favorites.css";

export const libraryFavoritesKey = ["library-favorites"] as const;

export function useLibraryFavorites(enabled = true) {
  const query = useQuery({ queryKey: libraryFavoritesKey, queryFn: () => api.getLibraryFavorites({}), enabled });
  return {
    ...query,
    resources: new Set(query.data?.resource_ids),
    capabilities: new Set(query.data?.capability_ids),
    guides: query.data?.picker_stats?.guide ?? {},
    palettes: query.data?.picker_stats?.palette ?? {},
  };
}

export function useCapabilityUsage(enabled = true) {
  const usage = useQuery({ queryKey: ["capability-usage"], queryFn: () => api.getCapabilityUsage({}), staleTime: Infinity, enabled });
  const stats = new Map(usage.data?.rows.map(row => [row.slug, row]));
  const compare = (a: { slug: string }, b: { slug: string }) =>
    (stats.get(b.slug)?.goals ?? 0) - (stats.get(a.slug)?.goals ?? 0) ||
    (stats.get(b.slug)?.finished ?? 0) - (stats.get(a.slug)?.finished ?? 0);
  return { stats, compare };
}

export function useRankedCapabilities<T extends { id: number; slug: string }>(items: readonly T[] = [], enabled = true) {
  const favorites = useLibraryFavorites(enabled);
  const { compare } = useCapabilityUsage(enabled);
  return favoriteFirst(items, item => favorites.capabilities.has(item.id), compare);
}

type Request = ApiRequest<typeof api, "setLibraryFavorite">;
type FavoriteItem = Omit<Extract<Request, { kind: "resource" }>, "favorite">
  | Omit<Extract<Request, { kind: "capability" }>, "favorite">
  | Omit<Extract<Request, { kind: "guide" }>, "favorite">
  | Omit<Extract<Request, { kind: "palette" }>, "favorite">;

export function FavoriteButton({ item, title, active, disabled }: { item: FavoriteItem; title: string; active: boolean; disabled: boolean }) {
  const mutation = useMutation({
    mutationFn: (request: Request) => api.setLibraryFavorite(request),
  });
  return <span className="library-favorite-control">
    <button type="button" className="app-button library-favorite-toggle" aria-label={`收藏 ${title}`} aria-pressed={active}
      title={active ? "取消收藏" : "收藏"} disabled={disabled || mutation.isPending}
      onClick={() => mutation.mutate({ ...item, favorite: !active })}>
      <span aria-hidden="true" data-starred={active && mutation.isSuccess || undefined}>{active ? "★" : "☆"}</span>
    </button>
    {mutation.isError ? <span role="alert" className="library-favorite-error">保存收藏失败：{mutation.error.message}</span> : null}
  </span>;
}
