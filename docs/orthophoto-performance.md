# Orthophoto tile performance — Kandla GIS

Measured on the development laptop, 20 Nov 2026.

## Environment

| Item | Value |
|---|---|
| CPU / RAM | Intel i3-7020U, 2 cores / 4 threads; 7.9 GB RAM (~1 GB free) |
| Orthophoto | `H:\KASEZ\Kasez_Tif_file_Orthophoto\kasez full map.tif`, 26.98 GB |
| Storage | Seagate Expansion **USB hard drive**, exFAT, 48.8 GB free |
| Raster | 112 422 × 118 017 px, EPSG:32642, 0.0266 m, RGBA uint8, LZW, 256 × 256 tiles, pixel interleave, internal overviews 2…511, alpha band, no sidecar files |
| COG valid? | **No** — main IFD at byte 20 075 478 220 and overviews stored in reverse order (`rio_cogeo.cog_validate`) |
| Software | TiTiler 2.4.0, GDAL 3.12.2, rasterio 1.5.2, PROJ 9.7.1, uvicorn 0.54 |

## What a tile costs (one 512 px tile, single thread)

| Stage | Unread area (disk cold) | Area already read (OS cache) |
|---|---:|---:|
| Open dataset | 19 ms | 17 ms |
| Read + reproject | 463 ms | 155 ms |
| Encode PNG (old) | 176 ms → 325–560 KB | 145 ms |
| Encode WebP (new) | 112 ms → 40–50 KB | 93 ms |
| Encode JPEG q85 (reference) | 33 ms → 46 KB | 6 ms |

**Bottleneck:** per-request rendering on a 2-core CPU (LZW decode + warp
+ PNG encode) plus ~300 ms of USB-disk seek per cold tile. Every repeat
request rendered the tile again; nothing was reused. Four TiTiler workers on
two cores competed for CPU and one worker was killed by uvicorn's health
check mid-request, leaving a tile hanging for 120 s.

## Before / after (map zoom 19 = plot view, 1366 × 768, 6 parallel requests)

| Metric | Before (TiTiler, PNG, 4 workers) | After (disk cache, WebP) |
|---|---:|---:|
| First visible orthophoto tile | 0.50 – 0.73 s | **0.01 – 0.04 s** |
| All visible tiles loaded | 1.35 – 2.36 s (cold areas 2.1 – 5.0 s) | **0.02 – 0.10 s** |
| Second visit (same plot) | 1.38 – 1.82 s | **0.02 – 0.05 s** |
| Changing to another plot (in app, after Enter) | several seconds, grey meanwhile | first tile 0.73 s, all 1.8 s (1.4 s is the fly-to animation); preview imagery shown throughout |
| Average tile response | 0.76 – 1.40 s | **0.02 – 0.05 s** (browser: 75 ms) |
| Average tile size | 384 – 600 KB | 30 – 56 KB |
| Tile errors | 1 of 34 (120 s timeout, worker killed) | 0 |
| Full page load to all tiles (fresh tab) | — | 1.28 s (parcel layer arrives at 1.24 s) |

Deeper zoom (map zoom 20), measured before it was pre-rendered — first visit
2.4 – 3.0 s for all tiles, repeat visit 0.03 – 0.05 s. Tile zoom 19 has since
been pre-rendered too (2 024 tiles, 341 s), so map zoom ≤ 20 is now served
from cache; only map zoom 21 renders on first view.

## What changed

1. **Disk tile cache** — `backend/app/tiles.py`, served by the FastAPI app:
   `GET /tiles/ortho/{z}/{x}/{y}.webp`. Each tile is rendered once through
   TiTiler and stored in `backend/tile_cache/<raster version>/z/x/y.webp`.
   - Raster version = hash of the GeoTIFF path, size and modification time;
     replacing the orthophoto starts a new cache and deletes old versions.
   - Size limit `TILE_CACHE_MAX_MB` (default 2048 MB), least-recently-used
     eviction. Concurrent requests for one tile render it only once.
   - Browser caching: `Cache-Control: public, max-age=604800` + `ETag`
     (304 responses). Images are excluded from gzip.
   - Missing drive → HTTP 503 with a clear message instead of a 500.
2. **Pre-rendered tiles** — `backend/seed_tile_cache.py` renders tile zoom
   12–18 (all plot-view zoom levels: 756 tiles, 16 MB, 226 s) and zoom 19
   (first zoom-in level: 2 024 tiles, 341 s). Cache total: 2 783 tiles, **62 MB**.
3. **WebP instead of PNG** — 9–12× smaller, keeps the transparent edge.
4. **TiTiler launcher** — `backend/run_titiler.py`: rasterio's own PROJ data
   (the system `PROJ_LIB` points at PostgreSQL's older PROJ), 2 workers (one
   per core), 60 s worker health-check timeout, `GDAL_CACHEMAX=200`,
   `GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR` (safe: no sidecar files).
   `GDAL_NUM_THREADS` was measured and gave no benefit, so it is not set.
5. **Map loading experience** — `frontend/src/components/map/OrthophotoLayer.jsx`
   - A 2048 px preview of the whole survey (same raster, rendered in Web
     Mercator over the exact bounds) sits under the tiles, so real imagery
     is visible immediately; detailed tiles fade in over it.
   - Loading state comes from Leaflet's `loading` / `tileerror` / `load`
     events. A small "Loading detailed aerial imagery…" pill appears only if
     loading lasts > 0.4 s; a tile failure shows a count and a Retry button
     (tested by stopping TiTiler and restarting it).

## Running

```
backend\.venv\Scripts\python.exe backend\run_titiler.py
backend\.venv\Scripts\python.exe backend\seed_tile_cache.py 12 19    # after a new orthophoto (~10 min)
```

## Options not yet applied (need approval)

### Optimised COG copy

Converting would mainly speed up the **first** view of zoom levels that are
not pre-rendered, and could move the imagery off the USB drive.

- Command (GDAL COG driver through rasterio; JPEG q90, RGBA → RGB + internal
  mask, 512 px blocks, new internal overviews, original untouched):

  ```
  backend\.venv\Scripts\python.exe -c "import rasterio, rasterio.shutil as s; s.copy(r'H:\KASEZ\Kasez_Tif_file_Orthophoto\kasez full map.tif', r'C:\KandlaGIS\ortho\kasez_full_map_cog_jpeg90.tif', driver='COG', COMPRESS='JPEG', QUALITY=90, BLOCKSIZE=512, OVERVIEW_RESAMPLING='AVERAGE', NUM_THREADS=2, BIGTIFF='YES')"
  ```
- Lossy (JPEG q90). Expected size ~3–5 GB plus a similar amount of temporary
  space during overview generation; C: (NVMe SSD) has 45 GB free.
- Estimated time 1.5–3 h on this CPU.
- Validation: `cog_validate`, CRS/bounds/size comparison with the original,
  side-by-side tile comparison at several zooms, parcel alignment in the
  browser and QGIS.
- A lossless alternative (ZSTD) would be roughly 15–20 GB.

### Static tile pyramid

The seeded cache already behaves like a static pyramid generated on demand.
Full pre-rendering by tile zoom: z12–18 756 tiles / 16 MB, z19 ~2 000 more,
z20 ~7 900 more (~300 MB), z21 ~31 000 more (~1.2 GB). For a client server
the cache folder can be pre-seeded and copied; TiTiler stays the renderer for
anything not yet cached. Switching architecture is not recommended.
