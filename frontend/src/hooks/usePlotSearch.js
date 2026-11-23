import { useEffect, useState } from "react";

import { searchParcels } from "../lib/api";

const EMPTY = { results: [], hasMore: false, loading: false, error: "", query: "" };

// Debounced parcel search backed by /parcels/search, by plot number or by
// Name of Unit. Stale responses are discarded: the previous request is
// aborted, and a response only counts for the exact mode/query/limit it was
// made for. `loading` is true until that response arrives.
export function usePlotSearch(query, { mode = "plot_number", delay = 300, limit = 15 } = {}) {
  const [response, setResponse] = useState({ key: "", results: [], hasMore: false, error: "", query: "" });

  const trimmed = query.trim();
  const key = `${mode}|${limit}|${trimmed}`;

  useEffect(() => {
    if (!trimmed) return undefined;

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      try {
        const { results, hasMore } = await searchParcels(trimmed, {
          mode,
          limit,
          signal: controller.signal,
        });
        setResponse({ key, results, hasMore, error: "", query: trimmed });
      } catch (error) {
        if (error.name === "AbortError") return;
        setResponse({
          key,
          results: [],
          hasMore: false,
          error: error.message || "Search failed.",
          query: trimmed,
        });
      }
    }, delay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, trimmed, mode, delay, limit]);

  if (!trimmed) return EMPTY;

  const loading = response.key !== key;
  // Results from another mode never show; the same mode keeps its previous
  // results visible while the next request is in flight.
  const sameMode = response.key.startsWith(`${mode}|`);

  return {
    results: sameMode ? response.results : [],
    hasMore: !loading && response.hasMore,
    error: loading ? "" : response.error,
    loading,
    query: loading ? "" : response.query,
  };
}
