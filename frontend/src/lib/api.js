import { API_BASE } from "../config";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function getJson(path, { signal } = {}) {
  let response;

  try {
    response = await fetch(`${API_BASE}${path}`, { signal });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(
      "The Kandla GIS service could not be reached. Check that the backend is running.",
      0,
    );
  }

  if (!response.ok) {
    throw new ApiError(
      response.status === 404
        ? "The requested parcel was not found."
        : `The server returned an error (HTTP ${response.status}).`,
      response.status,
    );
  }

  return response.json();
}

// Parcels come from the 19-11-2026 client dataset (backend/app/parcels.py)
// and are identified by `parcel_id`, the source id such as "plots_no.4".

// mode: "plot_number" or "unit_name" (Name of Unit).
export function searchParcels(query, { mode = "plot_number", limit = 15, signal } = {}) {
  const params = new URLSearchParams({ q: query, search_by: mode, limit: String(limit) });
  return getJson(`/parcels/search?${params}`, { signal }).then((data) => ({
    results: data.results ?? [],
    hasMore: Boolean(data.has_more),
  }));
}

// The full layer is small (~29 KB gzipped) and identical for every page,
// so it is fetched once and shared between the home page and the map.
let layerPromise = null;

export function getParcelLayer() {
  if (!layerPromise) {
    layerPromise = getJson("/parcels/layer").catch((error) => {
      layerPromise = null;
      throw error;
    });
  }
  return layerPromise;
}

export function getParcelReport(parcelId, { signal } = {}) {
  return getJson(`/parcels/item/${encodeURIComponent(parcelId)}/report`, { signal });
}

// ---------- older links ----------

// Links created before the 19-11-2026 data used the previous table's numeric
// feature_pk; its record carries the same source id as the new table.
export function resolveLegacyFeature(featurePk, { signal } = {}) {
  return getJson(`/source-parcels/${encodeURIComponent(featurePk)}`, { signal }).then(
    (data) => data.id,
  );
}

// Original kandla_parcels demo links (/map/plot/plots_no.278).
export function getLegacyParcel(id, { signal } = {}) {
  return getJson(`/parcels/${encodeURIComponent(id)}`, { signal });
}
