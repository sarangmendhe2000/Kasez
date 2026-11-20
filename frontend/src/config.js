// Service locations. Override with VITE_API_URL in a .env.local file when
// deploying elsewhere.

export const API_BASE =
  import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

// Orthophoto tiles come from the API's disk cache (backend/app/tiles.py),
// which renders each tile once through TiTiler and reuses it afterwards.
// WebP keeps the transparent survey edge and is ~12x smaller than PNG.
// 512 px tiles (used with zoomOffset -1) need a quarter of the requests of
// 256 px tiles at the same sharpness.
export const ORTHOPHOTO_TILE_URL = `${API_BASE}/tiles/ortho/{z}/{x}/{y}.webp`;

// Whole-survey image rendered in Web Mercator over exactly ORTHOPHOTO_BOUNDS;
// shown under the tiles so the real imagery is visible before they arrive.
export const ORTHOPHOTO_PREVIEW_URL = `${API_BASE}/tiles/ortho/preview.webp`;

export const ORTHOPHOTO_TILE_OPTIONS = {
  tileSize: 512,
  zoomOffset: -1,
  updateWhenZooming: false,
  keepBuffer: 3,
};

// Geographic extent and native zoom range reported by TiTiler
// (/cog/WebMercatorQuad/tilejson.json) for the KASEZ orthophoto.
export const ORTHOPHOTO_BOUNDS = [
  [23.01471893389511, 70.11181953467461],
  [23.043327890812385, 70.14128588683265],
];
export const ORTHOPHOTO_MIN_NATIVE_ZOOM = 13;
export const ORTHOPHOTO_MAX_NATIVE_ZOOM = 22;
