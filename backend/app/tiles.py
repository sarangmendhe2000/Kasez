"""Cached orthophoto tiles.

The orthophoto never changes between surveys, so each rendered tile is kept
on local disk and served from there on every later request. TiTiler remains
the renderer; this router only sits in front of it.

    GET /tiles/ortho/info                 bounds + raster version
    GET /tiles/ortho/preview.webp         whole-survey low-res preview
    GET /tiles/ortho/{z}/{x}/{y}.webp     512 px Web-Mercator tile

Cache layout: <TILE_CACHE_DIR>/<raster version>/<z>/<x>/<y>.webp
The raster version is derived from the GeoTIFF's size and modification time,
so replacing the orthophoto starts a fresh cache and old versions are removed.
"""
import hashlib
import os
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response

ORTHOPHOTO_PATH = os.getenv(
    "ORTHOPHOTO_PATH", "H:/KASEZ/Kasez_Tif_file_Orthophoto/kasez full map.tif"
)
TITILER_URL = os.getenv("TITILER_URL", "http://127.0.0.1:8001").rstrip("/")
CACHE_DIR = Path(
    os.getenv("TILE_CACHE_DIR", Path(__file__).resolve().parent.parent / "tile_cache")
)
CACHE_MAX_BYTES = int(os.getenv("TILE_CACHE_MAX_MB", "2048")) * 1024 * 1024

# Geographic bounds of the orthophoto (EPSG:4326), as reported by TiTiler.
BOUNDS = (70.11181953467461, 23.01471893389511, 70.14128588683265, 23.043327890812385)
PREVIEW_SIZE = 2048

BROWSER_CACHE = "public, max-age=604800"

router = APIRouter(prefix="/tiles/ortho", tags=["orthophoto tiles"])


class _Cache:
    def __init__(self):
        self._lock = threading.Lock()
        self._tile_locks = {}
        self._version = None
        self._version_checked = 0.0
        self._size = None
        self._writes = 0
        # False while the GeoTIFF cannot be read (e.g. its drive is unplugged).
        self.source_available = True

    # ---------- raster version ----------

    def version(self):
        """Short token for the current GeoTIFF, re-checked at most every 30 s.

        If the GeoTIFF is not reachable, the newest cache version on disk is
        used instead, so tiles already rendered keep being served. Nothing is
        deleted in that state; versions are only reconciled once the file is
        readable again.
        """
        now = time.monotonic()
        if self._version and now - self._version_checked < 30:
            return self._version
        try:
            stat = os.stat(ORTHOPHOTO_PATH)
        except OSError:
            self.source_available = False
            fallback = self._latest_cached_version()
            if fallback is None:
                self._version = None
                raise HTTPException(
                    status_code=503,
                    detail="The orthophoto file is not reachable and no tiles are cached. "
                    "Check that its drive is connected.",
                )
            self._version = fallback
            self._version_checked = now
            return fallback

        self.source_available = True
        token = hashlib.sha1(
            f"{os.path.abspath(ORTHOPHOTO_PATH)}|{stat.st_size}|{int(stat.st_mtime)}".encode()
        ).hexdigest()[:12]
        if token != self._version:
            self._version = token
            self._drop_old_versions(token)
        self._version_checked = now
        return token

    @staticmethod
    def _latest_cached_version():
        """Name of the most recently written cache version folder, if any."""
        if not CACHE_DIR.exists():
            return None
        folders = [child for child in CACHE_DIR.iterdir() if child.is_dir()]
        if not folders:
            return None
        return max(folders, key=lambda folder: folder.stat().st_mtime).name

    def _drop_old_versions(self, keep):
        if not CACHE_DIR.exists():
            return
        for child in CACHE_DIR.iterdir():
            if child.is_dir() and child.name != keep:
                shutil.rmtree(child, ignore_errors=True)
        self._size = None

    # ---------- storage ----------

    def lock_for(self, key):
        with self._lock:
            return self._tile_locks.setdefault(key, threading.Lock())

    def release(self, key):
        with self._lock:
            self._tile_locks.pop(key, None)

    def store(self, path: Path, data: bytes):
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(f".{threading.get_ident()}.tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)
        with self._lock:
            if self._size is not None:
                self._size += len(data)
            self._writes += 1
            sweep = self._writes % 200 == 0
        if sweep:
            self.enforce_limit()

    def enforce_limit(self):
        """Delete least-recently-used tiles once the cache exceeds its limit."""
        files = [p for p in CACHE_DIR.rglob("*.webp") if p.is_file()]
        total = sum(p.stat().st_size for p in files)
        with self._lock:
            self._size = total
        if total <= CACHE_MAX_BYTES:
            return
        target = CACHE_MAX_BYTES * 0.9
        for p in sorted(files, key=lambda f: f.stat().st_mtime):
            if total <= target:
                break
            try:
                size = p.stat().st_size
                p.unlink()
                total -= size
            except OSError:
                pass
        with self._lock:
            self._size = total

    @staticmethod
    def touch(path: Path):
        # mtime doubles as "last used" for eviction; refresh it at most daily
        # so cache hits do not turn into disk writes.
        try:
            if time.time() - path.stat().st_mtime > 86400:
                os.utime(path)
        except OSError:
            pass


cache = _Cache()


def _render(titiler_path: str, params: dict) -> bytes:
    query = urllib.parse.urlencode({"url": ORTHOPHOTO_PATH, **params})
    url = f"{TITILER_URL}{titiler_path}?{query}"
    try:
        with urllib.request.urlopen(url, timeout=60) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise HTTPException(status_code=404, detail="Tile outside the orthophoto")
        raise HTTPException(status_code=502, detail=f"TiTiler returned HTTP {error.code}")
    except (urllib.error.URLError, TimeoutError):
        raise HTTPException(status_code=503, detail="TiTiler is not reachable")


def _serve(request: Request, key: str, path: Path, render) -> Response:
    """Serve a cached image, rendering it once on the first request."""
    version = cache.version()
    etag = f'"{version}-{key}"'
    headers = {"Cache-Control": BROWSER_CACHE, "ETag": etag}

    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)

    if path.is_file():
        cache.touch(path)
        return FileResponse(path, media_type="image/webp", headers={**headers, "X-Tile-Cache": "HIT"})

    # Offline: only tiles already in the cache can be served.
    if not cache.source_available:
        raise HTTPException(
            status_code=503,
            detail="The orthophoto file is not reachable and this tile has not been cached yet.",
        )

    # Concurrent requests for the same tile wait for one render.
    lock = cache.lock_for(str(path))
    with lock:
        if not path.is_file():
            cache.store(path, render())
            status = "MISS"
        else:
            status = "HIT"
    cache.release(str(path))
    return FileResponse(path, media_type="image/webp", headers={**headers, "X-Tile-Cache": status})


@router.get("/info")
def ortho_info():
    version = cache.version()
    return {
        "bounds": BOUNDS,
        "version": version,
        # False: serving cached tiles only, because the GeoTIFF is unreachable.
        "source_available": cache.source_available,
        "tile_url": "/tiles/ortho/{z}/{x}/{y}.webp",
        "tile_size": 512,
        "preview_url": "/tiles/ortho/preview.webp",
    }


@router.get("/preview.webp")
def ortho_preview(request: Request):
    version = cache.version()
    path = CACHE_DIR / version / "preview.webp"
    minx, miny, maxx, maxy = BOUNDS
    return _serve(
        request,
        "preview",
        path,
        lambda: _render(
            f"/cog/bbox/{minx},{miny},{maxx},{maxy}/{PREVIEW_SIZE}x{PREVIEW_SIZE}.webp",
            {"coord_crs": "epsg:4326", "dst_crs": "epsg:3857"},
        ),
    )


@router.get("/{z}/{x}/{y}.webp")
def ortho_tile(z: int, x: int, y: int, request: Request):
    if not 0 <= z <= 24:
        raise HTTPException(status_code=404, detail="Unsupported zoom level")
    version = cache.version()
    path = CACHE_DIR / version / str(z) / str(x) / f"{y}.webp"
    return _serve(
        request,
        f"{z}-{x}-{y}",
        path,
        lambda: _render(
            f"/cog/tiles/WebMercatorQuad/{z}/{x}/{y}.webp", {"tilesize": 512}
        ),
    )
