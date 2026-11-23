"""Parcel API on the client dataset of 19-11-2026.

Source: public.kasez_plot_final_20261119 (imported from
KASEZ_SHAPEFILE_UPDATED_NEW.shp). Parcels are identified by the source `id`
with surrounding whitespace removed (39 source ids end in a line break; the
trimmed values are still unique).

    GET /parcels/search?search_by=plot_number&q=NZ     plot-number suggestions
    GET /parcels/search?search_by=unit_name&q=kutch    Name of Unit suggestions
    GET /parcels/layer                     all parcels (GeoJSON, 2D)
    GET /parcels/item/{parcel_id}          one parcel with geometry
    GET /parcels/item/{parcel_id}/report   report attributes

Search uses public.plot_number_lookup_20261119 (built by
backend/build_plot_lookup.py). Until that table exists, it matches the
source plot labels directly.
"""
import json
import re
import time

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.parcel_fields import clean_value, parcel_attributes, select_columns

PARCEL_TABLE = "public.kasez_plot_final_20261119"
LOOKUP_TABLE = "public.plot_number_lookup_20261119"

def parcel_id_sql(alias: str = "") -> str:
    """Trimmed source id, used as the public parcel identifier."""
    column = f"{alias}.id" if alias else "id"
    return f"btrim({column}, E' \\r\\n\\t')"


PARCEL_ID = parcel_id_sql()

router = APIRouter(prefix="/parcels", tags=["parcels (19-11-2026 data)"])

_lookup_state = {"exists": None, "checked": 0.0}


def _lookup_available(db: Session) -> bool:
    now = time.monotonic()
    if _lookup_state["exists"] is None or now - _lookup_state["checked"] > 60:
        _lookup_state["exists"] = bool(
            db.execute(text("SELECT to_regclass(:t)"), {"t": LOOKUP_TABLE}).scalar()
        )
        _lookup_state["checked"] = now
    return _lookup_state["exists"]


def _like_escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _parcel(row) -> dict:
    return {"parcel_id": row["parcel_id"], **parcel_attributes(row)}


# --------------------------------------------------
# SEARCH
# --------------------------------------------------

# Name of Unit, normalised: trimmed, single-spaced (CR/LF included), lower case.
UNIT_NAME_NORM = """lower(btrim(regexp_replace("Name_of_Un", '\\s+', ' ', 'g')))"""


def _search_unit_names(db: Session, query: str, limit: int, offset: int) -> dict:
    """Parcels whose Name of Unit matches: exact, then starts-with, then contains.

    One row per parcel; a unit holding several parcels returns each of them.
    """
    rows = db.execute(
        text(f"""
            SELECT
                {PARCEL_ID} AS parcel_id,
                {select_columns()},
                CASE
                    WHEN {UNIT_NAME_NORM} = :query THEN 0
                    WHEN {UNIT_NAME_NORM} LIKE :prefix ESCAPE '\\' THEN 1
                    ELSE 2
                END AS rank,
                count(*) OVER (PARTITION BY {UNIT_NAME_NORM}) AS unit_parcel_count
            FROM {PARCEL_TABLE}
            WHERE "Name_of_Un" IS NOT NULL
              AND {UNIT_NAME_NORM} <> ''
              AND {UNIT_NAME_NORM} LIKE :contains ESCAPE '\\'
            ORDER BY rank, {UNIT_NAME_NORM}, btrim("Plot_numbe"), parcel_id
            LIMIT :fetch OFFSET :offset
        """),
        {
            "query": query,
            "prefix": _like_escape(query) + "%",
            "contains": "%" + _like_escape(query) + "%",
            # One extra row tells the client whether more results exist.
            "fetch": limit + 1,
            "offset": offset,
        },
    ).mappings().all()

    return {
        "search_by": "unit_name",
        "source": PARCEL_TABLE,
        "has_more": len(rows) > limit,
        "offset": offset,
        "results": [
            {
                **_parcel(row),
                "match_type": ("exact", "prefix", "contains")[row["rank"]],
                "unit_parcel_count": row["unit_parcel_count"],
            }
            for row in rows[:limit]
        ],
    }


@router.get("/search")
def search_parcels(
    q: str | None = Query(default=None, max_length=100, description="Search text"),
    search_by: str = Query(default="plot_number", pattern="^(plot_number|unit_name)$"),
    # Earlier clients pass the text as ?plot_number=...
    plot_number: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=15, ge=1, le=50),
    offset: int = Query(default=0, ge=0, le=1000),
    db: Session = Depends(get_db),
):
    raw = q if q is not None else plot_number
    if raw is None:
        raise HTTPException(status_code=422, detail="Provide the search text as q.")
    query = re.sub(r"\s+", " ", raw).strip().lower()
    if not query:
        return {"results": [], "search_by": search_by, "source": PARCEL_TABLE, "has_more": False}

    if search_by == "unit_name":
        return _search_unit_names(db, query, limit, offset)

    prefix = _like_escape(query) + "%"
    # Full stops are optional: "oh 17" or "o.h 17" finds "O.H. 17".
    dotless_prefix = _like_escape(query.replace(".", "")) + "%"
    # "9-20" / "9 to 20" also match the original combined label.
    label_prefix = _like_escape(re.sub(r"\s*[-–]\s*", " to ", query)) + "%"

    if _lookup_available(db):
        rows = db.execute(
            text(f"""
                SELECT
                    l.lookup_id,
                    l.display_plot_number,
                    l.source_plot_text,
                    l.match_type,
                    count(*) OVER (PARTITION BY l.normalized_plot_number) AS shared_count,
                    {parcel_id_sql("p")} AS parcel_id,
                    {select_columns("p")}
                FROM {LOOKUP_TABLE} AS l
                JOIN {PARCEL_TABLE} AS p ON p.id = l.source_pk
                WHERE l.normalized_plot_number LIKE :prefix ESCAPE '\\'
                   OR replace(l.normalized_plot_number, '.', '') LIKE :dotless ESCAPE '\\'
                ORDER BY
                    (l.normalized_plot_number = :query) DESC,
                    length(l.normalized_plot_number),
                    l.sort_number NULLS LAST,
                    l.display_plot_number,
                    parcel_id
                LIMIT :limit
            """),
            {"prefix": prefix, "dotless": dotless_prefix, "query": query, "limit": limit},
        ).mappings().all()
        rows = [dict(r) for r in rows]
        lookup_used = True
    else:
        rows, lookup_used = [], False

    # Whole-label matches: "9 to 20", "NZ 12, 13", names; and the fallback
    # when the lookup table has not been created yet.
    if len(rows) < limit:
        seen = {r["parcel_id"] for r in rows}
        label_rows = db.execute(
            text(f"""
                SELECT
                    NULL::bigint AS lookup_id,
                    btrim("Plot_numbe") AS display_plot_number,
                    btrim("Plot_numbe") AS source_plot_text,
                    'source_text' AS match_type,
                    count(*) OVER (PARTITION BY lower(btrim("Plot_numbe"))) AS shared_count,
                    {PARCEL_ID} AS parcel_id,
                    {select_columns()}
                FROM {PARCEL_TABLE}
                WHERE "Plot_numbe" IS NOT NULL
                  AND (
                      lower(regexp_replace(btrim("Plot_numbe"), '\\s+', ' ', 'g'))
                          LIKE :prefix ESCAPE '\\'
                      OR lower(regexp_replace(btrim("Plot_numbe"), '\\s+', ' ', 'g'))
                          LIKE :label_prefix ESCAPE '\\'
                  )
                ORDER BY length(btrim("Plot_numbe")), btrim("Plot_numbe"), parcel_id
                LIMIT :limit
            """),
            {"prefix": prefix, "label_prefix": label_prefix, "limit": limit},
        ).mappings().all()
        for row in label_rows:
            if len(rows) >= limit:
                break
            if row["parcel_id"] not in seen:
                rows.append(dict(row))
                seen.add(row["parcel_id"])

    return {
        "search_by": "plot_number",
        "source": PARCEL_TABLE,
        "has_more": False,
        "lookup": LOOKUP_TABLE if lookup_used else None,
        "results": [
            {
                **_parcel(row),
                "lookup_id": row["lookup_id"],
                # The matched number (e.g. "9" within "9 TO 20").
                "plot_number": clean_value("plot_number", row["display_plot_number"]),
                "source_plot_text": clean_value("plot_number", row["source_plot_text"]),
                "match_type": row["match_type"],
                "shared_count": row["shared_count"],
            }
            for row in rows
        ],
    }


# --------------------------------------------------
# MAP LAYER
# --------------------------------------------------

@router.get("/layer")
def parcel_layer(db: Session = Depends(get_db)):
    # 323 parcels, ~2.5k vertices: one response (~30 KB gzipped).
    # Z is dropped for Leaflet in the response only; stored geometry is untouched.
    rows = db.execute(
        text(f"""
            SELECT
                {PARCEL_ID} AS parcel_id,
                {select_columns()},
                ST_AsGeoJSON(ST_Force2D(geom), 7) AS geometry
            FROM {PARCEL_TABLE}
            WHERE geom IS NOT NULL
            ORDER BY parcel_id
        """)
    ).mappings().all()

    return {
        "type": "FeatureCollection",
        "source": PARCEL_TABLE,
        "features": [
            {
                "type": "Feature",
                "id": row["parcel_id"],
                "properties": _parcel(row),
                "geometry": json.loads(row["geometry"]),
            }
            for row in rows
        ],
    }


# --------------------------------------------------
# SINGLE PARCEL / REPORT
# --------------------------------------------------

def _fetch_parcel(db: Session, parcel_id: str, with_geometry: bool):
    geometry = ", ST_AsGeoJSON(ST_Force2D(geom), 7) AS geometry" if with_geometry else ""
    row = db.execute(
        text(f"""
            SELECT {PARCEL_ID} AS parcel_id, {select_columns()}{geometry}
            FROM {PARCEL_TABLE}
            WHERE {PARCEL_ID} = :parcel_id
            LIMIT 1
        """),
        {"parcel_id": parcel_id.strip()},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail="Parcel not found")
    return row


@router.get("/item/{parcel_id}")
def parcel_item(parcel_id: str, db: Session = Depends(get_db)):
    row = _fetch_parcel(db, parcel_id, with_geometry=True)
    return {**_parcel(row), "geometry": json.loads(row["geometry"]) if row["geometry"] else None}


@router.get("/item/{parcel_id}/report")
def parcel_report(parcel_id: str, db: Session = Depends(get_db)):
    # Only the client-specified attributes (app/parcel_fields.py).
    return _parcel(_fetch_parcel(db, parcel_id, with_geometry=False))
