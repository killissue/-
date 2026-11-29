import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  type Preferences,
} from "../../shared/preferences";

const CACHE_KEY = "director.preferences";
export function cachedPreferences() {
  try {
    return parsePreferences(localStorage.getItem(CACHE_KEY));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
export function applyPreferences(preferences: Preferences) {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta)
    meta.content =
      preferences.theme === "system" ? "light dark" : preferences.theme;
  document.documentElement.dataset.palette = preferences.palette;
  document.documentElement.dataset.density = preferences.density;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(preferences));
    if (preferences.theme === "system")
      localStorage.removeItem("director.color-scheme");
    else localStorage.setItem("director.color-scheme", preferences.theme);
  } catch {
    /* Blocked browser storage must not prevent applying settings. */
  }
}

export function usePreferences() {
  const [cached] = useState(cachedPreferences);
  const query = useQuery({
    queryKey: ["preferences"],
    queryFn: () => api.getPreferences({}),
  });
  return { ...query, preferences: query.data?.preferences ?? cached };
}

export function useApplyPreferences() {
  const queryClient = useQueryClient();
  const state = usePreferences();
  useEffect(() => {
    applyPreferences(state.preferences);
  }, [state.preferences]);
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key !== CACHE_KEY) return;
      const preferences = parsePreferences(event.newValue);
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      );
      if (meta)
        meta.content =
          preferences.theme === "system" ? "light dark" : preferences.theme;
      document.documentElement.dataset.palette = preferences.palette;
      document.documentElement.dataset.density = preferences.density;
      void queryClient.invalidateQueries({ queryKey: ["preferences"] });
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [queryClient]);
  return state;
}

export function usePreferenceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Preferences>) =>
      api.updatePreferences({ patch }),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ["preferences"] });
      const previous = queryClient.getQueryData<{ preferences: Preferences }>([
        "preferences",
      ]) ?? { preferences: cachedPreferences() };
      const optimistic = { preferences: { ...previous.preferences, ...patch } };
      queryClient.setQueryData(["preferences"], optimistic);
      applyPreferences(optimistic.preferences);
      return previous;
    },
    onError: (_error, _patch, previous) => {
      if (previous) {
        queryClient.setQueryData(["preferences"], previous);
        applyPreferences(previous.preferences);
      }
    },
    onSuccess: (result) => {
      queryClient.setQueryData(["preferences"], result);
      applyPreferences(result.preferences);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["preferences"] }),
  });
}
