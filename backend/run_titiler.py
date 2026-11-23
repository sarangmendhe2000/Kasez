"""Start TiTiler with the GDAL/PROJ settings tuned for the KASEZ orthophoto.

Run from the project root:  backend\\.venv\\Scripts\\python.exe backend\\run_titiler.py

Settings were measured on the development laptop (2-core i3, 8 GB RAM,
orthophoto on a USB hard drive); see docs in the performance report.
"""
import importlib.util
import os

# The system-wide PROJ_LIB/GDAL_DATA point at PostgreSQL's older PROJ, which
# breaks rasterio. Use the data bundled with rasterio instead. This must run
# before rasterio is imported anywhere in this process.
_rasterio_dir = os.path.dirname(importlib.util.find_spec("rasterio").origin)
os.environ["PROJ_DATA"] = os.path.join(_rasterio_dir, "proj_data")
os.environ["PROJ_LIB"] = os.environ["PROJ_DATA"]
os.environ["GDAL_DATA"] = os.path.join(_rasterio_dir, "gdal_data")

# GDAL block cache per worker (MB). Neighbouring tiles share source blocks;
# kept small because the laptop has ~1 GB of free RAM.
os.environ.setdefault("GDAL_CACHEMAX", "200")
# The orthophoto has internal overviews and no .ovr/.msk/.aux.xml sidecars,
# so GDAL does not need to list the folder when opening it.
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")

import uvicorn  # noqa: E402

if __name__ == "__main__":
    uvicorn.run(
        "titiler.application.main:app",
        host=os.environ.get("TITILER_HOST", "127.0.0.1"),
        port=int(os.environ.get("TITILER_PORT", "8001")),
        # One worker per physical core. Four workers on two cores competed for
        # CPU and one was killed by the health check mid-request.
        workers=int(os.environ.get("TITILER_WORKERS", "2")),
        # Tile rendering is CPU-bound; give busy workers longer before the
        # supervisor treats them as hung and restarts them.
        timeout_worker_healthcheck=60,
    )
