# Kandla GIS — Local Setup Guide (Windows)

How to reproduce the Kandla GIS development setup on a Windows 10/11 laptop.
Architecture details: see `PROJECT_SETUP_REPORT.md`.

## 1. Prerequisites

| Software | Version used | Install |
|---|---|---|
| Git for Windows | 2.56.1 | `winget install --id Git.Git -e` |
| Node.js LTS | 26.13.1 (npm 11.20) | `winget install --id OpenJS.NodeJS.LTS -e` |
| Python | 3.11.9 (3.12+ also fine) | python.org installer |
| PostgreSQL + PostGIS | 17 + PostGIS 3.7 | EDB installer + Stack Builder (PostGIS bundle) |
| GitHub CLI (optional) | 2.105.0 | `winget install --id GitHub.cli -e` |

Docker and a system-wide GDAL are **not** required: rasterio's wheel bundles GDAL, and TiTiler runs from Python.
Open a **new** PowerShell window after installing so `git`, `node` and `npm` are on `PATH`.

## 2. Get the code

The repository is private. Sign in through the browser (never put a token in a file):

```powershell
gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git
```
(or simply run the `git` command below — Git Credential Manager opens a GitHub sign-in window.)

```powershell
git clone https://github.com/sarangmendhe2000/Kasez.git C:\Users\<you>\Desktop\Kandla
cd C:\Users\<you>\Desktop\Kandla
git checkout main
```

If the folder already exists and contains a `.venv`, clone without touching it:
```powershell
git init -b main
git remote add origin https://github.com/sarangmendhe2000/Kasez.git
git fetch origin
git checkout -b main --track origin/main
```

## 3. Python backend and TiTiler

One virtual environment at the project root (`.venv`) serves both the API and TiTiler.

```powershell
py -3.11 -m venv .venv            # skip if .venv already exists
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

Check:
```powershell
.\.venv\Scripts\python.exe -c "import rasterio, titiler.application, psycopg, geoalchemy2; print(rasterio.__version__, rasterio.__gdal_version__)"
```
Expected: `1.4.4 3.10.3` on Python 3.11 (Python 3.12+ resolves a newer rasterio — also fine).

> Note: `backend/run_titiler.py` overrides `PROJ_LIB`/`GDAL_DATA` with rasterio's own data, because PostgreSQL's
> installer sets them system-wide to an older PROJ. Always start TiTiler through that script.

## 4. Configuration — `backend/.env`

```powershell
Copy-Item backend\.env.example backend\.env
notepad backend\.env
```

| Variable | Value |
|---|---|
| `DB_USER` | PostgreSQL user (e.g. `postgres`) |
| `DB_PASSWORD` | **you type it here; the file is git-ignored** |
| `DB_HOST` / `DB_PORT` | `localhost` / `5432` |
| `DB_NAME` | the Kandla database (see § 5) |
| `ORTHOPHOTO_PATH` | full path to the orthophoto GeoTIFF, forward slashes (see § 7) |
| `TITILER_URL` | `http://127.0.0.1:8001` |

Frontend: only needed if the API is not on `http://127.0.0.1:8000` — create `frontend\.env.local` with
`VITE_API_URL=http://host:port`.

## 5. PostgreSQL / PostGIS

1. Service running: `Get-Service postgresql-x64-17`
2. Create the database (in pgAdmin or psql, as the `postgres` user) — only if it does not already exist:
   ```sql
   CREATE DATABASE kandla_gis WITH ENCODING 'UTF8' TEMPLATE template0;   -- must match DB_NAME
   \c kandla_gis
   CREATE EXTENSION IF NOT EXISTS postgis;
   SELECT PostGIS_Full_Version();
   ```
3. Read-only check of the connection, PostGIS, GeoAlchemy2 and the expected tables:
   ```powershell
   .\.venv\Scripts\python.exe backend\check_db.py
   ```
4. Tables the API expects (no migrations exist in the repo; they are imported from GIS files):
   `kasez_plot_final_20261119` (current), `plot_number_lookup_20261119` (optional, via
   `backend\build_plot_lookup.py --apply`), and for legacy links `"KASEZ_Plot_Final_Updated"`,
   `plot_number_lookup`, `kandla_parcels`.
5. Import the cadastral shapefile and build the search index (each step dry-runs first; `--apply`
   refuses to touch a table that already exists):
   ```powershell
   .\.venv\Scripts\python.exe backend\import_parcels.py                      # dry run (path from PARCEL_SHAPEFILE)
   .\.venv\Scripts\python.exe backend\import_parcels.py --apply              # first import (table must not exist)
   .\.venv\Scripts\python.exe backend\build_plot_lookup.py                   # dry run
   .\.venv\Scripts\python.exe backend\build_plot_lookup.py --apply
   ```
   **Replacing the data later** (e.g. a corrected shapefile): set `PARCEL_SHAPEFILE`, run the dry run, then
   ```powershell
   .\.venv\Scripts\python.exe backend\import_parcels.py --apply --replace    # backs up, loads, validates - one transaction
   .\.venv\Scripts\python.exe backend\build_plot_lookup.py --apply
   ```
   `--replace` renames the current parcel and lookup tables (with their indexes, constraints and sequences)
   to `*_bak_<YYYYMMDDHHMM>`, never drops them, and prints the rollback SQL; save it (e.g. under `data\`).
   The importer writes every text value from the `.dbf` bytes and compares all values with the `.dbf`;
   any difference rolls the whole transaction back. The dry run does the same work and always rolls back.

## 6. Frontend

```powershell
cd frontend
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

## 7. GIS data locations

| Dataset | Where it is configured | This laptop |
|---|---|---|
| Drone orthophoto (GeoTIFF, 26.98 GB) | `ORTHOPHOTO_PATH` in `backend/.env` (read by `app/tiles.py`, passed to TiTiler) | `F:/KASEZ/Kasez_Tif_file_Orthophoto/kasez full map.tif` (read in place, not copied) |
| Orthophoto bounds | hard-coded in `backend/app/tiles.py` (`BOUNDS`), `backend/seed_tile_cache.py`, `frontend/src/config.js` | verified identical to the raster's EPSG:4326 bounds — no change needed |
| Cadastral shapefile (authoritative) | `PARCEL_SHAPEFILE` in `backend/.env` (used only by `import_parcels.py`) | `F:/KASEZ/KASEZ_PLOT_SHAPEFILE_19-11-2026/KASEZ_SHAPEFILE_UPDATED_NEW.shp` → `public.kasez_plot_final_20261119` (323 parcels) |
| Superseded backup shapefile | — | `F:/KASEZ/KASEZ_Plot_Final_Backup_Shp/Kasez_PLOT_FINAL_Backup.shp` — do **not** import; its data is kept in `kasez_plot_final_20261119_bak_202611232148` |

Do **not** use `kandla kasez small area ortho.tif`. Keep data outside the repository or under `data\` (git-ignored).
The API keeps working from `backend/tile_cache` if the F: drive is unavailable, for tiles already rendered.

## 8. Start everything

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
```
Starts TiTiler (8001) → API (8000, auto-reload) → frontend (5173), each in its own window.
Then open http://127.0.0.1:5173/ and check status with:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\check-services.ps1
```

Manual equivalent (three windows, from the project root):
```powershell
.\.venv\Scripts\python.exe backend\run_titiler.py
cd backend; ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
cd frontend; npm run dev
```
After a new orthophoto is configured, pre-render the cache (API + TiTiler running):
`.\.venv\Scripts\python.exe backend\seed_tile_cache.py 12 19`

## 9. Verification log (this laptop, 2026-11-23)

| # | Test | Result | Evidence |
|---|---|---|---|
| 1 | PostgreSQL service | PASS | `postgresql-x64-17` Running, psql 17.12 |
| 1b | PostgreSQL login (SQLAlchemy + psycopg 3, `backend/.env`) | PASS | connected as `postgres` (superuser) to database `postgres` |
| 2 | PostGIS spatial functions | PASS | `postgis 3.7.0` enabled in `postgres` (GEOS 3.15.0, PROJ 9.8.1); GeoAlchemy2 `ST_Area` test = 100.0 |
| 2b | Existing databases | INFO | fresh server: only `postgres` and `template1` existed |
| 2c | Kandla database | PASS | `kandla_gis` created (UTF8, owner `postgres`) with `postgis 3.7.0`, with your approval; `backend/.env` → `DB_NAME=kandla_gis`; `check_db.py` connects to it, GeoAlchemy2 test = 100.0 |
| 2d | Shapefile import | PASS | `kasez_plot_final_20261119`: 322 rows = 322 `.shx` records; SRID 4326; 0 invalid; 1 source record without geometry (`plots_no.9934`) |
| 2e | Attribute preservation | PASS | 39 ids keep their source CR/LF; NZ 9 `Area_SQ_M` 8533.54 = geodesic `ST_Area` 8533.54 m² |
| 2f | Spatial index / search index | PASS | GiST `geom_idx` and `plot_label_idx` used by the planner; `plot_number_lookup_20261119` 968 rows covering 312 parcels |
| 3 | Backend startup | PASS | uvicorn on 127.0.0.1:8000, 15 routes in `/openapi.json` |
| 4 | Backend health `GET /` | PASS | `{"message":"Kandla GIS API is running"}` |
| 5 | GeoJSON `/parcels/layer` | PASS | 200, FeatureCollection, 321 MultiPolygons (2D, EPSG:4326 lon/lat), 166 ms |
| 5a | Plot search `/parcels/search` | PASS | `NZ 9`→plots_no.4; `nz`, `15`, `9-20`, `c1b`, `oh 17` → expected matches; `zzz` → 0; 5–19 ms |
| 5b | Single parcel / report | PASS | `/parcels/item/plots_no.4` 200 with geometry; `/report` 200; unknown id → 404 |
| 5c | Unit-name search | PASS (no data) | 200 with 0 results — the shapefile has no Name of Unit values |
| 5d | Legacy routes `/parcels`, `/parcels/{id}`, `/source-parcels*`, `/search/plots` | FAIL (expected) | 500: their legacy tables are not in this database (see report § 6) |
| 5e | Orthophoto via API | PASS | `/tiles/ortho/info` source_available=true; preview 200 (379 KB WebP); z18 tile 200 MISS 915 ms → HIT 55 ms; outside tile 404 |
| 6 | Frontend startup | PASS | Vite 8.3.3 ready, `GET /` 200, title "Kandla GIS — Land Intelligence" |
| 7 | Frontend → backend (CORS) | PASS | `Access-Control-Allow-Origin: http://127.0.0.1:5173` on API responses |
| 8 | TiTiler health `/healthz` | PASS | titiler 2.4.0, rasterio 1.4.4, GDAL 3.10.3, PROJ 9.6.0 |
| 9 | Raster access (orthophoto) | PASS | TiTiler `/cog/info` 200 in 41 ms (EPSG:32642, 112422×118017, 4 bands); TileJSON zoom 13–22, bounds match `config.js` |
| 11 | Browser: orthophoto + parcels overlay | PASS | `/map` shows orthophoto with 321 parcel outlines; boundaries follow walls/roads at map zoom ~21 |
| 12 | Browser: search → zoom → highlight | PASS | "NZ 9" → `/map/parcel/plots_no.4`, map flies to the parcel, teal highlight, side card with 8,533.54 m² |
| 13 | Browser: click a parcel | PASS | click → NZ 23 highlighted orange, popup with attributes; "View full report" opens `/report/parcel/plots_no.18` |
| 14 | Browser console | PASS | no errors |
| 15 | `scripts\start-all.ps1` + `check-services.ps1` | PASS | all 7 checks PASS on script-started services (script fixed to add npm's folder to PATH and skip ports already in use) |
| 16 | Tile cache seed | PASS | `seed_tile_cache.py 12 18`: 756 tiles rendered, 7 outside, 116 s, 15.1 MB |

### 9.1 Re-import with `KASEZ_SHAPEFILE_UPDATED_NEW.shp` (2026-11-23)

Rows 2d–2f and 5–5c above describe the superseded backup import. Current state:

| # | Test | Result | Evidence |
|---|---|---|---|
| R1 | Shapefile detected, all parts present | PASS | .shp .shx .dbf .prj .cpg .sbn .sbx .shp.xml; EPSG:4326; PolygonZ |
| R2 | Feature count | PASS | 323 `.shx` records = 323 rows (old: 322) |
| R3 | Attributes identical to the `.dbf` | PASS | 2 907 values compared byte-for-byte, 0 differences (incl. 52 values with CR/LF, leading spaces) |
| R4 | Geometry | PASS | 323 present, 0 invalid, SRID 4326, coordinates identical to the shapefile |
| R5 | Indexes | PASS | GiST geom, UNIQUE id, trimmed id, plot label, unit name |
| R6 | Backups kept | PASS | `*_bak_202611232148` (old data: 322 parcels / 968 lookup), `*_bak_202611232151` (first import: 323 / 970); each backup lookup still references its backup parcels |
| R7 | Search index | PASS | 970 entries / 314 parcels; 6 `search_correction` entries for plots_no.274/277/283 only; no entries for the damaged groups 2, 59, 80, 31 |
| R8 | `/parcels/layer` | PASS | 323 features; every property equals the shapefile value for all 323 parcels |
| R9 | Item + report | PASS | plots_no.4, plots_no.9950 (new), plots_no.274 (corrected label) |
| R10 | Plot search | PASS | `NZ 9`, `259`/`260`→274, `280`/`281`→277, `231`/`232`→283, `667`→9950; `59`/`80`/`31` do not return corrected parcels |
| R11 | Unit search | PASS | `venith`, `kutch` (2 parcels), `edge` (contains → 3), no-match → empty |
| R12 | Browser | PASS | home: 323 parcels / 263 ha / 57 units; unit search → NZ 7 card (11,153.9 m² records / 10,303.13 m² drone); popup values; plot search 259 → plots_no.274; NZ 9 report with dates; orthophoto renders; no console errors |
| R13 | `check-services.ps1` | PASS | 7/7 |
| 10 | Git repository | PASS | `main` tracks `origin/main` at `0b4f2f3`, history intact; `.venv`, `backend/.env`, `node_modules` confirmed ignored |
