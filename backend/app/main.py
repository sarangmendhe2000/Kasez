
import json
import re

from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES

from app.database import get_db
from app.models import KandlaParcel
from app.parcel_fields import (
    SOURCE_TABLE,
    clean_value,
    parcel_attributes,
    select_columns,
)
from app.parcels import router as parcels_router
from app.tiles import router as ortho_tiles_router


app = FastAPI(
    title="Kandla GIS API",
    description="Backend API for Kandla parcel mapping",
    version="1.1.0",
)


# Allow the Vite dev server to call the API from the browser.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["GET"],
    allow_headers=["*"],
)

# Compress larger responses such as the full parcel layer.
# Images are already compressed; gzipping them only costs CPU.
app.add_middleware(
    GZipMiddleware,
    minimum_size=1000,
    exclude_content_types=DEFAULT_EXCLUDED_CONTENT_TYPES
    + ("image/webp", "image/png", "image/jpeg"),
)

# Cached orthophoto tiles in front of TiTiler.
app.include_router(ortho_tiles_router)

# Parcels from the 19-11-2026 client dataset. Registered before the older
# /parcels/{plot_id} route so /parcels/search and /parcels/layer match first.
app.include_router(parcels_router)


@app.get("/")
def root():
    return {"message": "Kandla GIS API is running"}


# --------------------------------------------------
# EXISTING ENDPOINTS — PRESERVED
# --------------------------------------------------

@app.get("/parcels")
def get_parcels(db: Session = Depends(get_db)):
    results = (
        db.query(
            KandlaParcel.id,
            KandlaParcel.plot_number,
            KandlaParcel.area_sq_m,
            KandlaParcel.area_sqm,
            func.ST_AsGeoJSON(KandlaParcel.geom).label("geometry"),
        )
        .filter(KandlaParcel.geom.isnot(None))
        .all()
    )

    return [
        {
            "id": row.id,
            "plot_number": row.plot_number,
            "area_sq_m": (
                float(row.area_sq_m)
                if row.area_sq_m is not None else None
            ),
            "area_sqm": (
                float(row.area_sqm)
                if row.area_sqm is not None else None
            ),
            "geometry": json.loads(row.geometry),
        }
        for row in results
    ]


@app.get("/parcels/{plot_id}")
def get_parcel(plot_id: str, db: Session = Depends(get_db)):
    row = (
        db.query(
            KandlaParcel.id,
            KandlaParcel.plot_number,
            KandlaParcel.area_sq_m,
            KandlaParcel.area_sqm,
            func.ST_AsGeoJSON(KandlaParcel.geom).label("geometry"),
        )
        .filter(KandlaParcel.id == plot_id)
        .first()
    )

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Parcel not found",
        )

    return {
        "id": row.id,
        "plot_number": row.plot_number,
        "area_sq_m": (
            float(row.area_sq_m)
            if row.area_sq_m is not None else None
        ),
        "area_sqm": (
            float(row.area_sqm)
            if row.area_sqm is not None else None
        ),
        "geometry": (
            json.loads(row.geometry)
            if row.geometry else None
        ),
    }


# --------------------------------------------------
# NEW ENDPOINT — PLOT NUMBER AUTOCOMPLETE
# --------------------------------------------------

@app.get("/search/plots")
def search_plots(
    q: str = Query(..., min_length=1, max_length=100),
    limit: int = Query(default=15, ge=1, le=50),
    db: Session = Depends(get_db),
):
    # Normalize the user's input.
    query = re.sub(r"\s+", " ", q).strip().upper()

    if not query:
        return {"results": []}

    # Treat % and _ typed by the user as literal characters.
    escaped = (
        query.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )

    sql = text(f"""
        SELECT
            l.lookup_id,
            l.display_plot_number,
            l.normalized_plot_number,
            l.source_feature_pk AS feature_pk,
            l.source_id,
            l.source_plot_text,
            l.match_type,
            {select_columns("f")},
            (
                SELECT count(*)
                FROM public.plot_number_lookup AS d
                WHERE d.normalized_plot_number = l.normalized_plot_number
            ) AS shared_count
        FROM public.plot_number_lookup AS l
        JOIN {SOURCE_TABLE} AS f
          ON f.feature_pk = l.source_feature_pk
        WHERE
            regexp_replace(
                upper(trim(l.normalized_plot_number)),
                '\\s+', ' ', 'g'
            ) LIKE :prefix ESCAPE '\\'
        ORDER BY
            CASE
                WHEN regexp_replace(
                    upper(trim(l.normalized_plot_number)),
                    '\\s+', ' ', 'g'
                ) = :query THEN 0
                ELSE 1
            END,
            l.display_plot_number,
            l.source_feature_pk
        LIMIT :limit
    """)

    rows = db.execute(
        sql,
        {
            "query": query,
            "prefix": escaped + "%",
            "limit": limit,
        },
    ).mappings().all()
    rows = list(rows)

    # Also match the original combined label (e.g. "9 TO 20"), so that
    # typing a range finds every source feature that carries it.
    # One row per source feature; features already listed are skipped.
    if len(rows) < limit:
        range_text = re.sub(r"\s*[-–]\s*", " TO ", escaped)
        seen = {row["feature_pk"] for row in rows}

        text_rows = db.execute(
            text(f"""
                SELECT DISTINCT ON (l.source_feature_pk)
                    l.lookup_id,
                    l.source_plot_text AS display_plot_number,
                    l.source_feature_pk AS feature_pk,
                    l.source_id,
                    l.source_plot_text,
                    'source_text' AS match_type,
                    {select_columns("f")},
                    1 AS shared_count
                FROM public.plot_number_lookup AS l
                JOIN {SOURCE_TABLE} AS f
                  ON f.feature_pk = l.source_feature_pk
                WHERE
                    regexp_replace(
                        upper(trim(l.source_plot_text)),
                        '\\s+', ' ', 'g'
                    ) LIKE :prefix ESCAPE '\\'
                ORDER BY l.source_feature_pk, l.lookup_id
            """),
            {"prefix": range_text + "%"},
        ).mappings().all()

        for row in text_rows:
            if len(rows) >= limit:
                break
            if row["feature_pk"] not in seen:
                rows.append(row)
                seen.add(row["feature_pk"])

    results = []
    for row in rows:
        attributes = parcel_attributes(row)
        results.append({
            **attributes,
            "lookup_id": row["lookup_id"],
            # The matched individual number (e.g. "9" within "9 TO 20").
            "plot_number": clean_value("plot_number", row["display_plot_number"]),
            "feature_pk": row["feature_pk"],
            "source_id": clean_value("source_id", row["source_id"]),
            "source_plot_text": clean_value("plot_number", row["source_plot_text"]),
            "match_type": row["match_type"],
            "shared_count": row["shared_count"],
            # Kept for older clients; same value as area_as_per_drone.
            "area_sq_m": attributes["area_as_per_drone"],
        })

    return {"results": results}


# --------------------------------------------------
# NEW ENDPOINT — GEOMETRY FROM THE CLIENT SOURCE TABLE
# --------------------------------------------------

@app.get("/source-parcels/{feature_pk}")
def get_source_parcel(
    feature_pk: int,
    db: Session = Depends(get_db),
):
    sql = text(f"""
        SELECT
            feature_pk,
            id AS source_id,
            {select_columns()},
            ST_AsGeoJSON(geom) AS geometry
        FROM {SOURCE_TABLE}
        WHERE feature_pk = :feature_pk
        LIMIT 1
    """)

    row = db.execute(
        sql,
        {"feature_pk": feature_pk},
    ).mappings().first()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Source parcel not found",
        )

    attributes = parcel_attributes(row)

    return {
        "feature_pk": row["feature_pk"],
        "id": clean_value("source_id", row["source_id"]),
        **attributes,
        # Kept for older clients; same value as area_as_per_drone.
        "area_sq_m": attributes["area_as_per_drone"],
        "geometry": (
            json.loads(row["geometry"])
            if row["geometry"]
            else None
        ),
    }


# --------------------------------------------------
# NEW ENDPOINT — FULL PARCEL LAYER FOR THE MAP
# --------------------------------------------------

@app.get("/source-parcels")
def get_source_parcel_layer(db: Session = Depends(get_db)):
    # 323 features / ~2.5k vertices: small enough to send in one response.
    # Z values are dropped and coordinates rounded to ~1 cm.
    # Each feature carries all client attributes so the popup and the
    # selected-plot card never need a second request.
    sql = text(f"""
        SELECT
            feature_pk,
            id AS source_id,
            {select_columns()},
            ST_AsGeoJSON(ST_Force2D(geom), 7) AS geometry
        FROM {SOURCE_TABLE}
        WHERE geom IS NOT NULL
        ORDER BY feature_pk
    """)

    rows = db.execute(sql).mappings().all()

    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "id": row["feature_pk"],
                "properties": {
                    "feature_pk": row["feature_pk"],
                    "source_id": clean_value("source_id", row["source_id"]),
                    **parcel_attributes(row),
                },
                "geometry": json.loads(row["geometry"]),
            }
            for row in rows
        ],
    }


# --------------------------------------------------
# NEW ENDPOINT — FULL ATTRIBUTE REPORT FOR ONE PARCEL
# --------------------------------------------------

@app.get("/source-parcels/{feature_pk}/report")
def get_source_parcel_report(
    feature_pk: int,
    db: Session = Depends(get_db),
):
    # Only the client-specified attributes (see app/parcel_fields.py).
    sql = text(f"""
        SELECT
            feature_pk,
            id AS source_id,
            {select_columns()}
        FROM {SOURCE_TABLE}
        WHERE feature_pk = :feature_pk
        LIMIT 1
    """)

    row = db.execute(
        sql,
        {"feature_pk": feature_pk},
    ).mappings().first()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Source parcel not found",
        )

    return {
        "feature_pk": row["feature_pk"],
        "source_id": clean_value("source_id", row["source_id"]),
        **parcel_attributes(row),
    }
