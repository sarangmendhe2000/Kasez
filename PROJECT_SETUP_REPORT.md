# Kandla GIS — Project Setup Report

Prepared 2026-11-23 on the new Windows 10 Pro laptop (`<project folder>`).
Source of truth: `https://github.com/sarangmendhe2000/Kasez`, branch `main`.

---

## 1. Repository

| Item | Value |
|---|---|
| Remote | `origin` → `https://github.com/sarangmendhe2000/Kasez.git` (private; HTTPS via Git Credential Manager) |
| Default branch | `main` (checked out, tracking `origin/main`) |
| HEAD | `0b4f2f3` Merge pull request #2 from sarangmendhe2000/fix/tile-cache-offline |
| Other branches | `fix/cors-orthophoto` (`d4a5168`, merged as PR #1), `fix/tile-cache-offline` (`20c4339`, merged as PR #2) — both fully contained in `main` |
| History | 5 commits, preserved intact (`git init` + `fetch` + `checkout`, no rewrite) |

```
*   0b4f2f3 Merge pull request #2 from sarangmendhe2000/fix/tile-cache-offline
| * 20c4339 Add offline orthophoto tile cache fallback
*   51924cd Merge pull request #1 from sarangmendhe2000/fix/cors-orthophoto
| * d4a5168 Integrate 19-11-2026 parcel data and redesign Kandla GIS UI
* 9385663 Initial commit - Kandla GIS project
```

Observations:
- No root `README.md` and no `requirements.txt` were in the repo (only the Vite template `frontend/README.md`).
- `frontend/.git-backup/` is a committed copy of an old nested `.git` folder (template repo history). It is harmless but is not source code; consider removing it in a future commit (not done — needs your approval).
- `kandla_parcels.gpkg` (236 KB) is committed: the **legacy** `kandla_parcels` layer, 322 MultiPolygon Z features, EPSG:4326.
- `frontend/package.json` still carries the template name `bhopal-2047-frontend` (cosmetic only).

## 2. Architecture

```
Browser (React 19 + Leaflet)  http://127.0.0.1:5173
   │  fetch JSON + orthophoto tiles (VITE_API_URL, default http://127.0.0.1:8000)
   ▼
FastAPI "Kandla GIS API" 1.1.0  http://127.0.0.1:8000      backend/app/
   ├─ parcels / search / reports  ──SQLAlchemy + psycopg 3──▶ PostgreSQL 17 + PostGIS
   └─ /tiles/ortho/* (disk tile cache, backend/tile_cache/)
          │ cache miss: urllib → TiTiler
          ▼
TiTiler 2.4.0  http://127.0.0.1:8001 (localhost only)      backend/run_titiler.py
          │ GDAL/rasterio reads ORTHOPHOTO_PATH (GeoTIFF on local disk)
```

The browser never talks to TiTiler directly; only the API does, and only for the single
configured `ORTHOPHOTO_PATH`. TiTiler is bound to `127.0.0.1`, so its `?url=` parameter
(which can open any local raster) is not reachable from other machines.

### 2.1 Frontend — `frontend/`
| Item | Value |
|---|---|
| Stack | React 19.2, Vite 8.3 (`@vitejs/plugin-react` 6), React Router 7, Leaflet 1.9.4 + react-leaflet 5 |
| Lockfile | `package-lock.json` (installed with `npm ci`) |
| Config | `src/config.js`: `API_BASE = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000"`; orthophoto bounds `[23.0147,70.1118]–[23.0433,70.1413]`, native zoom 13–22, 512 px tiles with `zoomOffset -1` |
| Pages | `Home.jsx`, `MapPage.jsx`, `ParcelReport.jsx`, `LegacyRedirect.jsx` (routes in `lib/routes.js`) |
| Map | `components/map/OrthophotoLayer.jsx` (2048 px preview ImageOverlay + cached WebP TileLayer, loading/error/retry state), `ParcelLayer.jsx` (GeoJSON polygons, selection), `ParcelPopup.jsx`, `MapControls.jsx` |
| Search | `components/PlotSearch.jsx` + `hooks/usePlotSearch.js` (plot number or Name of Unit) |
| API client | `lib/api.js`: `/parcels/search`, `/parcels/layer`, `/parcels/item/{id}/report`, legacy `/source-parcels/{pk}`, `/parcels/{id}` |

### 2.2 Backend — `backend/`
| Item | Value |
|---|---|
| Stack | FastAPI 0.165, Uvicorn 0.54, SQLAlchemy 2.1, GeoAlchemy2 0.21, python-dotenv |
| DB driver | **psycopg 3** (`postgresql+psycopg` in `app/database.py`) — psycopg2 is not used by the app |
| Config | `.env` loaded by `app/database.py` (`load_dotenv()` searches upward from `backend/app/`, so `backend/.env` is used) |
| CORS | `http://localhost:5173`, `http://127.0.0.1:5173`, GET only |
| Middleware | GZip (images excluded) |

**API endpoints** (verified present in `/openapi.json`):

| Route | Source | Table(s) |
|---|---|---|
| `GET /` | main.py | — health/status |
| `GET /parcels/search?q=&search_by=plot_number\|unit_name` | parcels.py | `kasez_plot_final_20261119`, optional `plot_number_lookup_20261119` |
| `GET /parcels/layer` | parcels.py | `kasez_plot_final_20261119` (GeoJSON FeatureCollection) |
| `GET /parcels/item/{parcel_id}` | parcels.py | same, with geometry |
| `GET /parcels/item/{parcel_id}/report` | parcels.py | same, attributes |
| `GET /parcels`, `GET /parcels/{plot_id}` | main.py (legacy) | `kandla_parcels` (ORM model `KandlaParcel`) |
| `GET /search/plots` | main.py (legacy) | `plot_number_lookup` + `"KASEZ_Plot_Final_Updated"` |
| `GET /source-parcels`, `/source-parcels/{pk}`, `/source-parcels/{pk}/report` | main.py (legacy links) | `"KASEZ_Plot_Final_Updated"` |
| `GET /tiles/ortho/info` | tiles.py | bounds, cache version, `source_available` |
| `GET /tiles/ortho/preview.webp` | tiles.py | 2048 px whole-survey image via TiTiler `/cog/bbox` |
| `GET /tiles/ortho/{z}/{x}/{y}.webp` | tiles.py | 512 px tile via TiTiler `/cog/tiles/WebMercatorQuad` |

**Client attribute mapping** (`app/parcel_fields.py`): `unit_name←Name_of_Un`, `plot_number←Plot_numbe`,
`area_as_per_records←Lease_Area`, `area_as_per_drone←Area_SQ_M`, `date_of_possession←Date_of_Po`,
`lease_expiry_date←Lea_ExpDt`, `loa_issue_date←LOA_Issue_`, `loa_expiry_date←LOA_Expiry`.

**Utility scripts**
- `backend/build_plot_lookup.py` — builds `plot_number_lookup_20261119` (dry run by default; `--apply` creates it in one transaction; refuses if it exists).
- `backend/seed_tile_cache.py` — pre-renders tile zoom 12–18 (or a given range) through the API.
- `backend/run_titiler.py` — starts TiTiler with rasterio's own PROJ/GDAL data, 2 workers, `GDAL_CACHEMAX=200`.
- `backend/check_db.py` — **added**: read-only DB/PostGIS/table check.

### 2.3 Database (expected by the code)
No schema/migration scripts are in the repo; tables were imported directly on the original laptop.
Database **name is not recorded** in the repo (it lived only in the original `.env`).
On this laptop: database **`kandla_gis`** (PostgreSQL 17.12, PostGIS 3.7.0, UTF8, owner `postgres`,
host `localhost:5432`), created 2026-11-23; `backend/.env` has `DB_NAME=kandla_gis`. It is empty until the data import.

| Table | Used by | Notes from code/docs |
|---|---|---|
| `public.kasez_plot_final_20261119` | current UI (all `/parcels/*`) | imported from `KASEZ_SHAPEFILE_UPDATED_NEW.shp` (19-11-2026), 323 parcels, `id` varchar PK (some ids end in CR/LF), `geom` with Z |
| `public.plot_number_lookup_20261119` | search (optional) | built by `build_plot_lookup.py` |
| `public."KASEZ_Plot_Final_Updated"` | legacy `/source-parcels`, `/search/plots` | needs `feature_pk` integer column; same 323 features |
| `public.plot_number_lookup` | legacy `/search/plots` | old lookup (`source_feature_pk`, `normalized_plot_number`, …) |
| `public.kandla_parcels` | legacy `/parcels` | matches committed `kandla_parcels.gpkg` (322 rows) |

### 2.4 Orthophoto / TiTiler
- Original raster (docs): `H:\KASEZ\Kasez_Tif_file_Orthophoto\kasez full map.tif`, 26.98 GB, 112 422 × 118 017 px,
  EPSG:32642, 0.0266 m, RGBA uint8, LZW, internal overviews, **not** a valid COG.
- `app/tiles.py` reads `ORTHOPHOTO_PATH` (default is the old `H:/…` path), `TITILER_URL`, `TILE_CACHE_DIR`, `TILE_CACHE_MAX_MB`.
  Bounds are **hard-coded** in `app/tiles.py`, `seed_tile_cache.py` and `frontend/src/config.js`.
- Missing file → `/tiles/ortho/*` returns HTTP 503 with a clear message (by design; verified).

### 2.5 Environment variables
| Variable | Read by | Default in code |
|---|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_NAME` | `app/database.py` | none |
| `ORTHOPHOTO_PATH` | `app/tiles.py` | `H:/KASEZ/Kasez_Tif_file_Orthophoto/kasez full map.tif` |
| `TITILER_URL` | `app/tiles.py` | `http://127.0.0.1:8001` |
| `TILE_CACHE_DIR`, `TILE_CACHE_MAX_MB` | `app/tiles.py` | `backend/tile_cache`, `2048` |
| `PARCEL_SHAPEFILE` | `import_parcels.py` (added) | none |
| `TITILER_HOST`, `TITILER_PORT`, `TITILER_WORKERS`, `GDAL_CACHEMAX` | `run_titiler.py` | `127.0.0.1`, `8001`, `2`, `200` |
| `VITE_API_URL` | `frontend/src/config.js` (`frontend/.env.local`) | `http://127.0.0.1:8000` |

### 2.6 Ports (unchanged from the project)
Frontend 5173 · API 8000 · TiTiler 8001 · PostgreSQL 5432.

## 3. Installed software on this laptop

| Component | Version | How |
|---|---|---|
| Windows | 10 Pro 10.0.19045 | existing |
| Python (.venv) | 3.11.9, pip 24.0 | existing `.venv` at project root, preserved |
| Git | 2.56.1 (Git Credential Manager) | installed via winget |
| GitHub CLI | 2.105.0 | installed via winget (not signed in; GCM used instead) |
| Node.js / npm | 26.13.1 / 11.20.0 | installed via winget (OpenJS.NodeJS.LTS) |
| PostgreSQL | 17.12, service `postgresql-x64-17` running | existing |
| PostGIS | 3.7 extension files present (`postgis`, `postgis_raster`, …) | existing |
| TiTiler | titiler.application 2.4.0, rio-tiler 9.4.14, rio-cogeo 7.0.4 | pip into `.venv` |
| rasterio / GDAL / PROJ | 1.4.4 / 3.10.3 (bundled) / 9.6.0 | pip wheel (GTiff + COG drivers available) |
| psycopg (3) | 3.3.9 binary | pip into `.venv` |
| Docker | not installed — not required (TiTiler runs from Python) | — |
| GDAL command line (`gdalinfo`) | not installed — `rio info` (rasterio CLI) is available in `.venv` | — |

**Version difference from the original laptop:** the original ran rasterio 1.5.2 / GDAL 3.12.2 / PROJ 9.7.1, which
require Python ≥ 3.12. With the existing Python 3.11.9 `.venv`, pip resolves rasterio 1.4.4 / GDAL 3.10.3. TiTiler is the
same version (2.4.0) and all raster tests pass. If exact parity is wanted later, create a Python 3.12 venv.

## 4. Changes made locally (uncommitted)

| File | Change |
|---|---|
| `.gitignore` | added rules for rasters, shapefile parts, `data/`, `tile_cache/`, archives |
| `backend/requirements.txt` | **new** — pinned backend + TiTiler dependencies |
| `backend/.env.example` | **new** — all variables, no secrets |
| `backend/.env` | **new, git-ignored** — local settings; password left for you to fill |
| `backend/check_db.py` | **new** — read-only DB check |
| `backend/import_parcels.py` | **new** — shapefile → `kasez_plot_final_20261119`: dry run (rolled back) / `--apply` / `--apply --replace` (backup by rename), exact `.dbf` values, full validation |
| `backend/build_plot_lookup.py` | skips the old-lookup comparison when the legacy tables are absent; `SEARCH_CORRECTIONS` for 3 damaged labels (`search_correction` match type) |
| `scripts/start-all.ps1` | **new** — starts TiTiler → API → frontend in separate windows |
| `scripts/check-services.ps1` | **new** — PASS/FAIL check of the running services |
| `PROJECT_SETUP_REPORT.md`, `LOCAL_SETUP_GUIDE.md` | **new** — this report and the reproduction guide |

Apart from the small `build_plot_lookup.py` guard, no existing source file was modified (frontend unchanged).
Nothing was committed or pushed.

## 5. Verification results

See the table in `LOCAL_SETUP_GUIDE.md` § 9 (kept current there).

## 7. Authoritative parcel data: `KASEZ_SHAPEFILE_UPDATED_NEW.shp` (supersedes § 6.1–6.2)

`F:\KASEZ\KASEZ_PLOT_SHAPEFILE_19-11-2026\KASEZ_SHAPEFILE_UPDATED_NEW.shp` (+ .shx .dbf .prj .cpg .sbn .sbx .shp.xml; 19-11-2026)

| Property | Value |
|---|---|
| CRS / geometry | EPSG:4326 (GCS_WGS_1984); PolygonZ → MultiPolygon ZM (Z, M = 0); 1 part each |
| Features | **323**, all with geometry, 0 invalid; extent lon 70.11259–70.13931, lat 23.01610–23.04253 |
| Fields (9) | `id` C254, `Name_of_Un` C254, `Plot_numbe` C254, `Area_SQ_M` N19.15, `Lease_Area` F19.11, `Date_of_Po` D, `Lea_ExpDt` D, `LOA_Issue_` D, `LOA_Expiry` D |
| Filled values | id 323 · Name_of_Un 69 (57 units) · Plot_numbe 318 · Area_SQ_M 323 · Lease_Area 54 (> 0) · Date_of_Po 52 · Lea_ExpDt 49 · LOA_Issue_ 52 · LOA_Expiry 54 |
| Data quirks (kept as-is) | 39 ids and 13 other text values end in CR/LF; leading spaces in some unit names; 12 duplicate plot labels (32 parcels) |

These are exactly the columns `app/parcel_fields.py` maps (unit name, plot number, area as per records =
`Lease_Area`, area as per drone = `Area_SQ_M`, four dates), so **no backend or frontend code change was needed**.

**Old vs new:** 321 ids in both; new `plots_no.9950` (667, 669, 670) and `plots_no.9951` (66); dropped
`plots_no.9934` (no geometry). 319 geometries identical; `plots_no.9927`, `plots_no.9928` reshaped
(9928 "668 to 672" → "668, 671, 672"). Drone areas now filled for every parcel.

**Damaged labels (search-only correction, approved):** `plots_no.274` "2,59,260", `plots_no.277` "2,80,281",
`plots_no.283` "2,31,232" are stored unchanged; `build_plot_lookup.py` `SEARCH_CORRECTIONS` makes them searchable
as 259/260, 280/281, 231/232 — keyed by exact parcel id and applied only while the label is still the damaged
text. Recommend correcting them in the source shapefile.

**Database (kandla_gis):**

| Table | Rows | Note |
|---|---:|---|
| `kasez_plot_final_20261119` | 323 | production; values identical to the .dbf (2 907 checked) |
| `plot_number_lookup_20261119` | 970 | production search index (incl. 6 `search_correction`) |
| `kasez_plot_final_20261119_bak_202611232148` / `plot_number_lookup_20261119_bak_202611232148` | 322 / 968 | the superseded backup-shapefile data |
| `kasez_plot_final_20261119_bak_202611232151` / `plot_number_lookup_20261119_bak_202611232151` | 323 / 970 | first import of the new file; 52 text values altered by shp2pgsql (see below) |

Rollback scripts: `data\rollback_parcels_bak_202611232148.sql` (restore the old data) and
`data\rollback_parcels_bak_202611232151.sql` (restore the first import); `data\` is git-ignored.
The two `_bak_202611232151` tables have no further use and can be dropped once you approve.

**Importer fixes found during validation:** on Windows `shp2pgsql.exe` writes text-mode output (every `\n`
became `\r\n`, also inside values) and its shapefile library strips leading spaces. `import_parcels.py` now
undoes the newline translation, rewrites all text attributes from the `.dbf` bytes, and compares every value
with the `.dbf` before committing.

## 6. GIS data integration (2026-11-23)

### 6.1 Cadastral shapefile
`F:\KASEZ\KASEZ_Plot_Final_Backup_Shp\Kasez_PLOT_FINAL_Backup.shp` (+ .dbf .shx .prj .cpg .sbn .sbx .shp.xml; dated 10-10-2026)

| Property | Value |
|---|---|
| CRS | GCS_WGS_1984 → **EPSG:4326** (no reprojection needed; same as the app) |
| Geometry | PolygonZ (stored as MultiPolygon **ZM**; Z and M are all 0); every feature has a single part |
| Features | **322** records; 321 with geometry, 1 without (`plots_no.9934`, no plot label) |
| Validity | 0 invalid, 0 empty (besides the null one) |
| Extent | lon 70.11259–70.13931, lat 23.01610–23.04253 (inside the orthophoto) |
| Encoding | UTF-8 (.cpg) |
| Fields (20) | `id`, `Plot_numbe`, `Area_SQ_M`, `Area_SQM`, `Unit_Name`, `Date_of_Po`, `Lease_Area`, `Lea_ExpDt`, `Area_Squar`, `LOA_Issue_`, `LOA_Expiry`, `Year_Expir`, `Rent_pendi`, `Rent_Amoun`, `Interest_3`, `Total_rent`, `User_Charg`, `Int_3_char`, `Tol_Cha_In`, `Tol_am_Ren` |
| Populated fields | only `id`, `Plot_numbe` (316 labelled), `Area_SQ_M`, `Area_SQM`; all other numeric fields are 0, all dates empty |
| Plot/Khasra field | `Plot_numbe` — free text ("NZ 9", "9 TO 20", "C1B", "W.B.", "Sector-3") |
| Area fields | `Area_SQ_M` (drone area, m²) and `Area_SQM` (same, 2 decimals) |
| `id` | unique; 39 values end in CR/LF (trimmed in the API, kept in the table) |
| Duplicate plot labels | 11 labels on 30 features: `C1B`×8, `STANDARD SHED`×3, `(BLANK)`×3, `258`, `26`, `271`, `5,6`, `53`, `54`, `55, 56`, `9 TO 20` ×2 each — kept as in the source |

**Difference from the dataset the code was written for:** the code's comments refer to the 19-11-2026 client file
`KASEZ_SHAPEFILE_UPDATED_NEW.shp` (323 parcels with `Name_of_Un`, lease and LOA values). This backup has 322 parcels,
the same id scheme, but **no `Name_of_Un` field and no lease/LOA data**. Name of Unit, Area as per Records, dates
therefore show "Not available" in the UI, and unit-name search returns no results.

### 6.2 Database objects created in `kandla_gis`

`public.kasez_plot_final_20261119` — created by `backend/import_parcels.py --apply` (shp2pgsql, one transaction)
- all 20 source fields with their source types (numeric/float8/date/varchar), `gid serial` PK, `geom geometry(MultiPolygonZM, 4326)`
- `"Name_of_Un" varchar(254)` added **empty** (selected by `app/parcel_fields.py`; documented in the table comment)
- indexes: GiST `geom_idx`; unique `id_key` (referenced by the lookup FK); `parcel_id_idx` on `btrim(id)` (API id lookups);
  `plot_label_idx` on `lower(regexp_replace(btrim("Plot_numbe"), '\s+', ' ', 'g')) text_pattern_ops` (prefix search)
- validated: 322 rows = `.shx` count, SRID 4326, all valid, geodesic area of NZ 9 = its `Area_SQ_M` (8533.54 m²)

`public.plot_number_lookup_20261119` — created by the repo's `backend/build_plot_lookup.py --apply`: 968 searchable
numbers for 312 parcels (exact 87, list items 292, ranges 513, prefixed 30, raw text 45, manual review 1).
`build_plot_lookup.py` was changed only to skip its comparison with the old lookup when those tables are absent.

Not created (legacy only): `kandla_parcels`, `"KASEZ_Plot_Final_Updated"`, `plot_number_lookup`. They back the
old routes `/parcels`, `/parcels/{id}`, `/search/plots`, `/source-parcels*` (500 here) and the old-link redirect page.
`kandla_parcels` could be loaded from the committed `kandla_parcels.gpkg` if old `/map/plot/...` links matter.

### 6.3 Orthophoto
`F:\KASEZ\Kasez_Tif_file_Orthophoto\kasez full map.tif` — read in place via `ORTHOPHOTO_PATH` in `backend/.env`.

| Property | Value |
|---|---|
| Size | 26.98 GB (25.1 GiB) on F: (internal SATA HDD, 235.8 GB free) |
| CRS | **EPSG:32642** (WGS 84 / UTM 42N) |
| Dimensions / bands | 112 422 × 118 017 px, 4 bands uint8 (R, G, B, alpha) |
| GSD | 0.02665 m (2.7 cm) |
| Bounds (EPSG:32642) | 613933.43, 2545604.40 – 616928.94, 2548748.99 |
| Bounds (EPSG:4326) | 70.11181953, 23.01471893 – 70.14128589, 23.04332789 (identical to the app's hard-coded bounds) |
| NoData | none; transparency via the alpha band |
| Layout | tiled 256×256, LZW, pixel interleave, internal overviews 2…511 |
| COG | **not valid** (main IFD at byte 20 GB, overviews in reverse order) |
| TiTiler | reads it directly: `/cog/info` 41 ms, TileJSON zoom 13–22, z18 tile ~0.9 s first render, 55 ms from cache |

**Recommendation:** no conversion. The strict-COG layout only matters for reads over HTTP; on a local disk GDAL uses the
internal tiles and overviews efficiently, and the API's disk tile cache (`backend/tile_cache`, seeded for zoom 12–18)
makes repeat views instant. A COG copy (JPEG q90 ≈ 3–5 GB, or lossless ZSTD ≈ 15–20 GB, plus temporary space;
1.5–3 h) is optional, would speed up first views of un-cached deep zooms, and fits on C: (147.6 GB free) or F: (235.8 GB free).
Not created — needs your approval.
