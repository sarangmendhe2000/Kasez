
import json
import re

from fastapi import FastAPI, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, text

from app.database import get_db
from app.models import KandlaParcel


app = FastAPI(
    title="Kandla GIS API",
    description="Backend API for Kandla parcel mapping",
    version="1.1.0",
)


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

    sql = text("""
        SELECT
            l.lookup_id,
            l.display_plot_number,
            l.normalized_plot_number,
            l.source_feature_pk AS feature_pk,
            l.source_id,
            l.source_plot_text,
            f."Name_of_Un" AS unit_name,
            f."Area_SQ_M" AS area_sq_m
        FROM public.plot_number_lookup AS l
        JOIN public."KASEZ_Plot_Final_Updated" AS f
          ON f.feature_pk = l.source_feature_pk
        WHERE
            regexp_replace(
                upper(trim(l.normalized_plot_number)),
                '\\s+', ' ', 'g'
            ) LIKE :prefix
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
            "prefix": query + "%",
            "limit": limit,
        },
    ).mappings().all()

    return {
        "results": [
            {
                "lookup_id": row["lookup_id"],
                "plot_number": row["display_plot_number"],
                "feature_pk": row["feature_pk"],
                "source_id": row["source_id"],
                "unit_name": row["unit_name"],
                "area_sq_m": (
                    float(row["area_sq_m"])
                    if row["area_sq_m"] is not None
                    else None
                ),
            }
            for row in rows
        ]
    }


# --------------------------------------------------
# NEW ENDPOINT — GEOMETRY FROM THE CLIENT SOURCE TABLE
# --------------------------------------------------

@app.get("/source-parcels/{feature_pk}")
def get_source_parcel(
    feature_pk: int,
    db: Session = Depends(get_db),
):
    sql = text("""
        SELECT
            feature_pk,
            id AS source_id,
            "Plot_numbe" AS plot_number,
            "Name_of_Un" AS unit_name,
            "Area_SQ_M" AS area_sq_m,
            ST_AsGeoJSON(geom) AS geometry
        FROM public."KASEZ_Plot_Final_Updated"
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
        "id": row["source_id"],
        "plot_number": row["plot_number"],
        "unit_name": row["unit_name"],
        "area_sq_m": (
            float(row["area_sq_m"])
            if row["area_sq_m"] is not None
            else None
        ),
        "geometry": (
            json.loads(row["geometry"])
            if row["geometry"]
            else None
        ),
    }
