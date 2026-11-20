"""Pre-render orthophoto tiles into the API's tile cache.

Every plot view opens at map zoom 19 or lower (512 px tiles are requested one
level lower, so tile zoom <= 18). Rendering those levels once means a plot
search never waits for TiTiler. Deeper zoom levels are cached on first view.

Usage (API and TiTiler running), from the project root:
    backend\\.venv\\Scripts\\python.exe backend\\seed_tile_cache.py            # tile zoom 12-18
    backend\\.venv\\Scripts\\python.exe backend\\seed_tile_cache.py 12 19      # also zoom 19
    backend\\.venv\\Scripts\\python.exe backend\\seed_tile_cache.py --count    # only count tiles
"""
import math
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "http://127.0.0.1:8000/tiles/ortho"
# Orthophoto bounds (EPSG:4326), matching app/tiles.py.
WEST, SOUTH, EAST, NORTH = 70.11181953467461, 23.01471893389511, 70.14128588683265, 23.043327890812385
# Two parallel requests: one per TiTiler worker / physical core.
PARALLEL = 2


def tile_range(z):
    n = 2 ** z

    def tx(lon):
        return int((lon + 180) / 360 * n)

    def ty(lat):
        return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)

    return range(tx(WEST), tx(EAST) + 1), range(ty(NORTH), ty(SOUTH) + 1)


def tiles(zmin, zmax):
    for z in range(zmin, zmax + 1):
        xs, ys = tile_range(z)
        for x in xs:
            for y in ys:
                yield z, x, y


def fetch(tile):
    z, x, y = tile
    try:
        with urllib.request.urlopen(f"{API}/{z}/{x}/{y}.webp", timeout=120) as response:
            response.read()
            return response.headers.get("X-Tile-Cache", "?")
    except urllib.error.HTTPError as error:
        return "outside" if error.code == 404 else f"HTTP {error.code}"
    except Exception as error:  # noqa: BLE001 - report and keep seeding
        return type(error).__name__


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    zmin, zmax = (int(args[0]), int(args[1])) if len(args) == 2 else (12, 18)
    todo = list(tiles(zmin, zmax))
    print(f"tile zoom {zmin}-{zmax}: {len(todo)} tiles")
    if "--count" in sys.argv:
        return

    start = time.perf_counter()
    counts = {}
    with ThreadPoolExecutor(PARALLEL) as pool:
        for i, status in enumerate(pool.map(fetch, todo), 1):
            counts[status] = counts.get(status, 0) + 1
            if i % 50 == 0 or i == len(todo):
                elapsed = time.perf_counter() - start
                print(f"  {i}/{len(todo)}  {elapsed:6.0f}s  {counts}", flush=True)


if __name__ == "__main__":
    main()
