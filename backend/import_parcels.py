"""Import the cadastral shapefile into public.kasez_plot_final_20261119.

    .venv\\Scripts\\python.exe backend\\import_parcels.py                      # dry run (validates, writes nothing)
    .venv\\Scripts\\python.exe backend\\import_parcels.py --apply              # create the table (must not exist)
    .venv\\Scripts\\python.exe backend\\import_parcels.py --apply --replace    # back up the current table, then load

Shapefile path: first argument, else PARCEL_SHAPEFILE in backend/.env.
Database: backend/.env (app/database.py). Uses PostGIS's shp2pgsql in INSERT mode
(values containing line breaks are quoted safely; -k keeps mixed-case column
names such as "Plot_numbe"). Every shapefile field is imported with its own name
and values; geometry stays in the shapefile's CRS, which must be EPSG:4326.

The dry run performs the complete load and every check inside a transaction
that is always rolled back, so it reports exactly what --apply would do.

--apply, in ONE transaction (any failed check rolls everything back):
  1. --replace only: renames the current table and the lookup table that
     references it (plot_number_lookup_20261119), together with their indexes,
     constraints and sequences, to *_bak_<YYYYMMDDHHMM>. Nothing is dropped.
  2. loads the shapefile into public.kasez_plot_final_20261119 with a GiST index
  3. adds any column the API reads (app/parcel_fields.py) that the shapefile
     lacks, as an empty column, and reports it
  4. adds UNIQUE(id) and indexes for id lookups, plot-number and unit-name search
  5. validates: row count == .shx records, SRID 4326, no invalid geometry,
     ids present and unique after trimming
Afterwards rebuild the search index:  backend\\build_plot_lookup.py --apply
The exact rollback SQL is printed after a successful --apply.
"""
import datetime
import os
import re
import struct
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))

from psycopg import sql as pgsql  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.database import engine  # noqa: E402  (also loads backend/.env)
from app.parcel_fields import PARCEL_FIELDS  # noqa: E402

SCHEMA, TABLE = "public", "kasez_plot_final_20261119"
LOOKUP = "plot_number_lookup_20261119"  # references TABLE(id); built by build_plot_lookup.py
QUALIFIED = f"{SCHEMA}.{TABLE}"
SRID = 4326
SHP2PGSQL = os.getenv("SHP2PGSQL", r"C:\Program Files\PostgreSQL\17\bin\shp2pgsql.exe")
SQL_TYPES = {"text": "varchar(254)", "number": "numeric", "date": "date"}

POST_LOAD = f"""
ALTER TABLE {QUALIFIED} ADD CONSTRAINT {TABLE}_id_key UNIQUE (id);
CREATE INDEX {TABLE}_parcel_id_idx ON {QUALIFIED} ((btrim(id, E' \\r\\n\\t')));
CREATE INDEX {TABLE}_plot_label_idx ON {QUALIFIED}
    ((lower(regexp_replace(btrim("Plot_numbe"), '\\s+', ' ', 'g'))) text_pattern_ops);
CREATE INDEX {TABLE}_unit_name_idx ON {QUALIFIED}
    ((lower(btrim(regexp_replace("Name_of_Un", '\\s+', ' ', 'g')))) text_pattern_ops);
"""


# ---------- shapefile ----------

def shx_record_count(shp: Path) -> int:
    """Number of records according to the .shx index (header length in 16-bit words)."""
    with open(shp.with_suffix(".shx"), "rb") as f:
        header = f.read(100)
    words = struct.unpack(">i", header[24:28])[0]
    return (words * 2 - 100) // 8


def dbf_fields(shp: Path) -> list[str]:
    with open(shp.with_suffix(".dbf"), "rb") as f:
        header = f.read(32)
        header_len = struct.unpack("<H", header[8:10])[0]
        raw = f.read(header_len - 33)
    return [raw[i:i + 11].split(b"\0")[0].decode("ascii") for i in range(0, len(raw), 32)]


def dbf_records(shp: Path):
    """All .dbf records as written in the file: [(field, type), ...], [{field: value}, ...].

    Text: the stored bytes minus the trailing blank padding, decoded UTF-8
    (leading spaces and embedded CR/LF are kept). Number: Decimal. Date: date.
    shp2pgsql's own text values cannot be used as-is: its shapefile library
    strips leading spaces. They are rewritten from these values and every
    value is compared after loading.
    """
    data = shp.with_suffix(".dbf").read_bytes()
    count, header_len, record_len = struct.unpack("<IHH", data[4:12])
    fields, pos = [], 32
    while data[pos] != 0x0D:
        fields.append((data[pos:pos + 11].split(b"\0")[0].decode("ascii"), chr(data[pos + 11]), data[pos + 16]))
        pos += 32
    records = []
    for i in range(count):
        rec = data[header_len + i * record_len: header_len + (i + 1) * record_len]
        if rec[:1] == b"*":
            raise SystemExit(f"Record {i + 1} is marked deleted in the .dbf - clean the shapefile first.")
        off, row = 1, {}
        for name, kind, length in fields:
            raw = rec[off:off + length]
            off += length
            if kind == "C":
                value = raw.rstrip(b" ").decode("utf-8")
                row[name] = value or None
            elif kind in "NF":
                value = raw.strip().decode("ascii")
                row[name] = Decimal(value) if value and set(value) != {"*"} else None
            elif kind == "D":
                value = raw.strip().decode("ascii")
                row[name] = datetime.date(int(value[:4]), int(value[4:6]), int(value[6:])) if value.strip("0") else None
            else:
                row[name] = None
        records.append(row)
    return [(n, k) for n, k, _ in fields], records


def shp2pgsql_sql(shp: Path) -> str:
    result = subprocess.run(
        [SHP2PGSQL, "-c", "-k", "-I", "-s", str(SRID), "-W", "UTF-8", "-g", "geom", str(shp), QUALIFIED],
        capture_output=True,
        check=True,
    )
    # The Windows build of shp2pgsql writes stdout in text mode, which turns every
    # "\n" it prints into "\r\n" - including line breaks inside attribute values
    # (a value ending in "\r\n" would arrive as "\r\r\n"). Replacing "\r\n" with
    # "\n" is the exact inverse and restores the values as stored in the .dbf.
    out = result.stdout
    if os.name == "nt":
        out = out.replace(b"\r\n", b"\n")
    sql = out.decode("utf-8")
    # This script owns the transaction; drop shp2pgsql's own BEGIN/COMMIT/ANALYZE.
    return re.sub(r"^(BEGIN|COMMIT|ANALYZE .*);\s*$", "", sql, flags=re.M)


# ---------- backup by renaming ----------

def rename_with_dependents(cur, table: str, suffix: str) -> list[tuple[str, str, str]]:
    """Rename public.<table> and its constraints, indexes and owned sequences.

    Returns (kind, old name, new name) for the rollback instructions.
    """
    def new_name(name):
        # PostgreSQL names are at most 63 bytes: shorten the base, keep the suffix.
        return name[:63 - len(suffix)] + suffix

    done = []
    cur.execute("""SELECT c.conname FROM pg_constraint c
                   WHERE c.conrelid = %s::regclass ORDER BY 1""", (f"public.{table}",))
    constraints = [r[0] for r in cur.fetchall()]
    cur.execute("""SELECT i.relname FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
                   WHERE x.indrelid = %s::regclass
                     AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = x.indexrelid)
                   ORDER BY 1""", (f"public.{table}",))
    indexes = [r[0] for r in cur.fetchall()]
    cur.execute("""SELECT s.relname FROM pg_depend d JOIN pg_class s ON s.oid = d.objid
                   WHERE d.refobjid = %s::regclass AND s.relkind = 'S' AND d.deptype IN ('a', 'i')
                   ORDER BY 1""", (f"public.{table}",))
    sequences = [r[0] for r in cur.fetchall()]

    backup = new_name(table)
    cur.execute(pgsql.SQL("ALTER TABLE public.{} RENAME TO {}").format(pgsql.Identifier(table), pgsql.Identifier(backup)))
    done.append(("TABLE", table, backup))
    for c in constraints:  # renaming a PK/UNIQUE constraint also renames its index
        cur.execute(pgsql.SQL("ALTER TABLE public.{} RENAME CONSTRAINT {} TO {}").format(
            pgsql.Identifier(backup), pgsql.Identifier(c), pgsql.Identifier(new_name(c))))
        done.append(("CONSTRAINT", c, new_name(c)))
    for i in indexes:
        cur.execute(pgsql.SQL("ALTER INDEX public.{} RENAME TO {}").format(pgsql.Identifier(i), pgsql.Identifier(new_name(i))))
        done.append(("INDEX", i, new_name(i)))
    for s in sequences:
        cur.execute(pgsql.SQL("ALTER SEQUENCE public.{} RENAME TO {}").format(pgsql.Identifier(s), pgsql.Identifier(new_name(s))))
        done.append(("SEQUENCE", s, new_name(s)))
    return done


def rollback_sql(renamed: list[tuple[str, str, str]]) -> str:
    """SQL that drops the newly loaded tables and restores the backups."""
    out = ["BEGIN;", f"DROP TABLE IF EXISTS public.{LOOKUP};", f"DROP TABLE public.{TABLE};"]
    current = None  # constraints are renamed on their (already restored) table
    for kind, old, new in renamed:
        if kind == "TABLE":
            current = old
            out.append(f'ALTER TABLE public."{new}" RENAME TO "{old}";')
        elif kind == "CONSTRAINT":
            out.append(f'ALTER TABLE public."{current}" RENAME CONSTRAINT "{new}" TO "{old}";')
        elif kind == "INDEX":
            out.append(f'ALTER INDEX public."{new}" RENAME TO "{old}";')
        elif kind == "SEQUENCE":
            out.append(f'ALTER SEQUENCE public."{new}" RENAME TO "{old}";')
    out.append("COMMIT;")
    return "\n".join(out)


# ---------- load + validate ----------

def load_and_validate(cur, sql: str, fields: list[str], expected: int, shp: Path) -> dict:
    cur.execute(sql)

    # Text attributes exactly as in the .dbf (gid = record number, assigned in file order).
    dbf_fields_typed, records = dbf_records(shp)
    text_fields = [name for name, kind in dbf_fields_typed if kind == "C"]
    for column in text_fields:
        cur.executemany(
            pgsql.SQL("UPDATE {} SET {} = %s WHERE gid = %s").format(pgsql.SQL(QUALIFIED), pgsql.Identifier(column)),
            [(rec[column], gid) for gid, rec in enumerate(records, start=1)],
        )

    added = []
    for name, column, kind in PARCEL_FIELDS:
        if column not in fields:
            cur.execute(pgsql.SQL("ALTER TABLE {} ADD COLUMN {} " + SQL_TYPES[kind]).format(
                pgsql.SQL(QUALIFIED), pgsql.Identifier(column)))
            added.append(column)
    cur.execute(POST_LOAD)

    comment = (
        f"Cadastral parcels imported {datetime.date.today()} by backend/import_parcels.py from "
        f"{shp.name} ({expected} records, CRS EPSG:{SRID}, attributes as in the source)."
        + (f" Columns not in the source, added empty: {', '.join(added)}." if added else "")
    )
    cur.execute(pgsql.SQL("COMMENT ON TABLE {} IS {}").format(pgsql.SQL(QUALIFIED), pgsql.Literal(comment)))

    cur.execute(f"""
        SELECT count(*), count(geom),
               count(*) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsValid(geom)),
               array_agg(DISTINCT ST_SRID(geom)) FILTER (WHERE geom IS NOT NULL),
               count(*) FILTER (WHERE id IS NULL OR btrim(id, E' \\r\\n\\t') = ''),
               count(DISTINCT btrim(id, E' \\r\\n\\t')),
               ST_Extent(geom)::text,
               round((sum(ST_Area(geom::geography)) / 10000)::numeric, 2)
        FROM {QUALIFIED}""")
    rows, with_geom, invalid, srids, blank_ids, distinct_ids, extent, hectares = cur.fetchone()

    filled = {}
    for column in fields + added:
        cur.execute(pgsql.SQL("SELECT count({c}) FILTER (WHERE btrim({c}::text) !~ '^[0.]*$') FROM {t}").format(
            c=pgsql.Identifier(column), t=pgsql.SQL(QUALIFIED)))
        filled[column] = cur.fetchone()[0]

    # Every attribute value must equal the .dbf value.
    names = [name for name, _ in dbf_fields_typed]
    cur.execute(pgsql.SQL("SELECT gid, {} FROM {} ORDER BY gid").format(
        pgsql.SQL(", ").join(pgsql.Identifier(n) for n in names), pgsql.SQL(QUALIFIED)))
    stored = cur.fetchall()
    value_mismatches = []
    for (gid, *values), rec in zip(stored, records):
        for name, value in zip(names, values):
            source = rec[name]
            if isinstance(value, float):
                value = Decimal(str(value))
            if source != value:
                value_mismatches.append((gid, name, source, value))

    problems = []
    if value_mismatches:
        problems.append(f"{len(value_mismatches)} values differ from the .dbf, e.g. {value_mismatches[:3]}")
    if len(records) != expected:
        problems.append(f".dbf has {len(records)} records, .shx {expected}")
    if rows != expected:
        problems.append(f"row count {rows} != {expected} shapefile records")
    if invalid:
        problems.append(f"{invalid} invalid geometries")
    if srids != [SRID]:
        problems.append(f"SRIDs {srids}, expected [{SRID}]")
    if blank_ids:
        problems.append(f"{blank_ids} records without id")
    if distinct_ids != rows:
        problems.append(f"ids not unique after trimming ({distinct_ids} distinct of {rows})")

    return {
        "rows": rows, "with_geom": with_geom, "invalid": invalid, "srids": srids,
        "extent": extent, "hectares": hectares, "added": added, "filled": filled, "problems": problems,
        "values_checked": len(stored) * len(names),
    }


def print_summary(result: dict):
    print(f"loaded rows : {result['rows']} (with geometry {result['with_geom']}, invalid {result['invalid']}, "
          f"SRIDs {result['srids']})")
    print(f"dbf check   : {result['values_checked']} attribute values compared with the .dbf")
    print(f"extent      : {result['extent']}")
    print(f"total area  : {result['hectares']} ha (geodesic)")
    print("values per column (non-empty, non-zero):")
    for column, count in result["filled"].items():
        print(f"    {column:12} {count}")
    if result["added"]:
        print(f"added empty : {result['added']} (read by the API, absent from the shapefile)")
    for p in result["problems"]:
        print(f"PROBLEM     : {p}")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply, replace = "--apply" in sys.argv, "--replace" in sys.argv
    source = args[0] if args else os.getenv("PARCEL_SHAPEFILE")
    if not source:
        sys.exit("Give the shapefile path as an argument or set PARCEL_SHAPEFILE in backend/.env")
    shp = Path(source)
    missing_parts = [ext for ext in (".shp", ".shx", ".dbf", ".prj") if not shp.with_suffix(ext).is_file()]
    if missing_parts:
        sys.exit(f"Shapefile parts missing: {missing_parts} ({shp})")

    expected = shx_record_count(shp)
    fields = dbf_fields(shp)
    prj = shp.with_suffix(".prj").read_text(errors="replace").strip()
    print(f"source      : {shp}")
    print(f"records     : {expected}")
    print(f"fields      : {fields}")
    print(f"prj         : {prj}")
    if "WGS_1984" not in prj or "PROJCS" in prj:
        sys.exit(f"Expected a geographic WGS 84 (EPSG:{SRID}) shapefile - check the CRS before importing.")
    if "id" not in fields:
        sys.exit('The shapefile has no "id" field, which the API uses as the parcel identifier.')

    sql = shp2pgsql_sql(shp)
    inserts = len(re.findall(r"^INSERT INTO", sql, flags=re.M))
    print(f"shp2pgsql   : {inserts} INSERT statements")
    if inserts != expected:
        sys.exit("INSERT count does not match the .shx record count - not importing.")

    with engine.connect() as conn:
        exists = conn.execute(text("SELECT to_regclass(:t)"), {"t": QUALIFIED}).scalar()
        lookup_exists = conn.execute(text("SELECT to_regclass(:t)"), {"t": f"{SCHEMA}.{LOOKUP}"}).scalar()
        current_rows = conn.execute(text(f"SELECT count(*) FROM {QUALIFIED}")).scalar() if exists else None
    if exists:
        print(f"current     : {QUALIFIED} exists with {current_rows} rows"
              + (f"; {SCHEMA}.{LOOKUP} exists" if lookup_exists else ""))
        if apply and not replace:
            sys.exit(f"{QUALIFIED} already exists - not modified. Use --apply --replace to back it up and load.")

    suffix = "_bak_" + datetime.datetime.now().strftime("%Y%m%d%H%M")
    raw = engine.raw_connection()
    renamed = []
    try:
        cur = raw.cursor()
        if exists:
            if lookup_exists:
                renamed += rename_with_dependents(cur, LOOKUP, suffix)
            renamed += rename_with_dependents(cur, TABLE, suffix)
            print(f"backup      : {', '.join(new for kind, _, new in renamed if kind == 'TABLE')}")
        result = load_and_validate(cur, sql, fields, expected, shp)
        print()
        print_summary(result)

        if result["problems"]:
            raw.rollback()
            sys.exit("\nValidation failed - transaction rolled back, nothing written.")
        if not apply:
            raw.rollback()
            print("\nDry run - all of the above was rolled back; the database is unchanged.")
            print("Apply with:  backend\\import_parcels.py --apply" + (" --replace" if exists else ""))
            return
        raw.commit()
    except Exception:
        raw.rollback()
        raise
    finally:
        raw.close()

    with engine.connect() as conn:
        conn.execute(text(f"ANALYZE {QUALIFIED}"))
        conn.commit()
    print(f"\nCreated {QUALIFIED} with {result['rows']} rows.")
    print("Next: rebuild the search index with  backend\\build_plot_lookup.py --apply")
    if renamed:
        print("\nRollback (restores the previous tables; run in psql or pgAdmin):\n")
        print(rollback_sql(renamed))


if __name__ == "__main__":
    main()
