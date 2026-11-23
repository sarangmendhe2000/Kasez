"""Read-only database check for Kandla GIS.

    .venv\\Scripts\\python.exe backend\\check_db.py

Uses backend/.env. Reports the server, PostGIS, a GeoAlchemy2 spatial query,
and which of the tables the API expects exist. Writes nothing.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

from geoalchemy2.functions import ST_Area, ST_GeomFromText  # noqa: E402
from sqlalchemy import select, text  # noqa: E402

from app.database import engine  # noqa: E402
from app.parcel_fields import PARCEL_FIELDS  # noqa: E402

EXPECTED = [
    "public.kasez_plot_final_20261119",      # app/parcels.py (current data)
    "public.plot_number_lookup_20261119",    # optional; built by build_plot_lookup.py
    'public."KASEZ_Plot_Final_Updated"',     # app/main.py /source-parcels, /search/plots
    "public.plot_number_lookup",             # app/main.py /search/plots
    "public.kandla_parcels",                 # app/models.py legacy /parcels
]


def main():
    with engine.connect() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        print("server  :", conn.execute(text("SELECT version()")).scalar())
        print("database:", conn.execute(text("SELECT current_database()")).scalar())
        try:
            print("postgis :", conn.execute(text("SELECT PostGIS_Full_Version()")).scalar())
        except Exception as error:  # noqa: BLE001
            conn.rollback()
            conn.execute(text("SET TRANSACTION READ ONLY"))
            print("postgis : NOT ENABLED in this database ->", str(error).splitlines()[0])
        else:
            area = conn.execute(
                select(ST_Area(ST_GeomFromText("POLYGON((0 0,10 0,10 10,0 10,0 0))", 0)))
            ).scalar()
            print("geoalchemy2 ST_Area test (expect 100):", area)
        for table in EXPECTED:
            exists = conn.execute(text("SELECT to_regclass(:t)"), {"t": table}).scalar()
            count = conn.execute(text(f"SELECT count(*) FROM {table}")).scalar() if exists else None
            print(f"table {table:40} {'present, ' + str(count) + ' rows' if exists else 'MISSING'}")

        # Columns the API reads (app/parcel_fields.py) must exist in the parcel table.
        columns = set(conn.execute(text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'kasez_plot_final_20261119'")).scalars())
        if columns:
            needed = ["id", "geom"] + [column for _, column, _ in PARCEL_FIELDS]
            missing = [c for c in needed if c not in columns]
            print("API columns  :", "all present" if not missing else f"MISSING {missing}")
            print("table comment:", conn.execute(text(
                "SELECT obj_description('public.kasez_plot_final_20261119'::regclass)")).scalar())

        backups = conn.execute(text(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE '%\\_bak\\_%' ORDER BY 1")).scalars().all()
        for table in backups:
            count = conn.execute(text(f'SELECT count(*) FROM public."{table}"')).scalar()
            print(f"backup {table:47} {count} rows")
        conn.rollback()


if __name__ == "__main__":
    main()
