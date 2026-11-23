"""Build public.plot_number_lookup_20261119 from public.kasez_plot_final_20261119.

Every searchable plot number gets one row pointing at its source parcel.
A source label such as "NZ 12, 13, 15, & 16" or "97 to 100" becomes several
rows; text that cannot be interpreted safely is kept as written and flagged.

    python backend/build_plot_lookup.py            # dry run: parse and report, writes nothing
    python backend/build_plot_lookup.py --apply    # create and fill the new table (one transaction)

The script never modifies the source table or the old public.plot_number_lookup,
and refuses to run --apply if the new table already exists.
Rollback:  DROP TABLE public.plot_number_lookup_20261119;
"""
import collections
import re
import sys

sys.path.insert(0, __import__("os").path.dirname(__file__))

from sqlalchemy import text  # noqa: E402

from app.database import engine  # noqa: E402

SOURCE_TABLE = "public.kasez_plot_final_20261119"
LOOKUP_TABLE = "public.plot_number_lookup_20261119"
OLD_LOOKUP = "public.plot_number_lookup"

MAX_RANGE = 100  # larger spans are kept as text rather than expanded

# Search-only corrections for plot labels damaged in KASEZ_SHAPEFILE_UPDATED_NEW.shp
# (19-11-2026): the numbers were digit-grouped, e.g. "259,260" stored as "2,59,260".
# The parcel table keeps the label exactly as in the shapefile; only the search
# index uses the corrected numbers. Keyed by the exact (trimmed) parcel id and
# applied only while the label is still exactly the damaged text, so a fixed
# shapefile is used as-is. Rows are stored with match_type 'search_correction'.
#   parcel id: (damaged label in the shapefile, label used for search)
SEARCH_CORRECTIONS = {
    "plots_no.274": ("2,59,260", "259,260"),
    "plots_no.277": ("2,80,281", "280,281"),
    "plots_no.283": ("2,31,232", "231,232"),
}

DDL = f"""
CREATE TABLE {LOOKUP_TABLE} (
    lookup_id               bigserial PRIMARY KEY,
    display_plot_number     text NOT NULL,
    normalized_plot_number  text NOT NULL,
    sort_number             integer,
    source_id               text NOT NULL,
    source_pk               varchar NOT NULL
        REFERENCES {SOURCE_TABLE} (id) ON DELETE CASCADE,
    source_plot_text        text NOT NULL,
    match_type              text NOT NULL CHECK (match_type IN
        ('exact', 'list_item', 'range_expansion', 'prefix_expansion', 'raw_text', 'manual_review',
         'search_correction')),
    created_at              timestamptz NOT NULL DEFAULT now(),
    UNIQUE (normalized_plot_number, source_pk)
);
CREATE INDEX ix_plot_lookup_20261119_normalized
    ON {LOOKUP_TABLE} (normalized_plot_number text_pattern_ops);
CREATE INDEX ix_plot_lookup_20261119_source
    ON {LOOKUP_TABLE} (source_pk);
COMMENT ON TABLE {LOOKUP_TABLE} IS
    'Plot-number search index for kasez_plot_final_20261119 (client shapefile 19-11-2026). Built by backend/build_plot_lookup.py.';
"""

PLACEHOLDER = re.compile(r"^\(\s*BLANKS?\s*\)$", re.I)
NUMBER = re.compile(r"^\d+$")
RANGE = re.compile(r"^(\d+)\s*(?:TO|-)\s*(\d+)$", re.I)
# A short letter prefix (NZ, O.H., W.B.) followed by a number or range.
PREFIXED = re.compile(r"^([A-Z]{1,4}(?:\.[A-Z]{1,3})*\.?)\s+(\d+(?:\s*(?:TO|-)\s*\d+)?)$", re.I)
# Alphanumeric plot codes: 278B, 278-A, A-1, C1B, A1
CODE = re.compile(r"^(?=.*\d)[A-Z0-9]+(?:-[A-Z0-9]+)?$", re.I)
NUMBER_WITH_NOTE = re.compile(r"^(\d+)\s*\((.+)\)$")


def normalise(value):
    return re.sub(r"\s+", " ", value).strip().lower()


def leading_number(value):
    match = re.search(r"\d+", value)
    return int(match.group()) if match else None


def parse(label):
    """Yield (display, match_type) for one source plot-number label."""
    label = re.sub(r"\s+", " ", label).strip()
    if not label or PLACEHOLDER.match(label):
        return

    tokens = []
    for part in label.split(","):
        # ", & 16" -> "16"
        part = part.strip(" &")
        # "227, 228." -> 228
        part = re.sub(r"^(\d+)\.$", r"\1", part)
        if not part:
            continue
        # Split on "&" only when every piece is a plot number ("NZ 15 & 16");
        # names such as "Haria Export & Sabnani Ind." stay whole.
        pieces = [p.strip() for p in part.split("&") if p.strip()]
        if len(pieces) > 1 and all(
            NUMBER.match(p) or RANGE.match(p) or PREFIXED.match(p) for p in pieces
        ):
            tokens.extend(pieces)
        else:
            tokens.append(part)
    single = len(tokens) == 1
    prefix = None  # carried forward: "NZ 12, 13" -> NZ 13

    for token in tokens:
        if NUMBER.match(token):
            if prefix:
                yield f"{prefix} {token}", "prefix_expansion"
            else:
                yield token, "exact" if single else "list_item"
            continue

        match = RANGE.match(token)
        if match:
            start, end = int(match.group(1)), int(match.group(2))
            if start < end <= start + MAX_RANGE:
                for n in range(start, end + 1):
                    yield (f"{prefix} {n}" if prefix else str(n)), "range_expansion"
            else:
                yield token, "manual_review"
            continue

        match = PREFIXED.match(token)
        if match:
            prefix = match.group(1).upper()
            rest = match.group(2)
            inner = RANGE.match(rest)
            if inner:
                start, end = int(inner.group(1)), int(inner.group(2))
                if start < end <= start + MAX_RANGE:
                    for n in range(start, end + 1):
                        yield f"{prefix} {n}", "range_expansion"
                else:
                    yield token, "manual_review"
            else:
                yield f"{prefix} {rest}", "prefix_expansion"
            continue

        if CODE.match(token):
            yield token.upper(), "raw_text"
            continue

        match = NUMBER_WITH_NOTE.match(token)
        if match:
            # "256 (HANSA POLYMAR)": the number is searchable, the note is kept for review.
            yield match.group(1), "list_item"
            yield token, "manual_review"
            continue

        # Names and free text ("ADM. BUILDING", "OPEN PLOT & P.N. 1/2" parts):
        # searchable exactly as written.
        yield token, "raw_text" if single else "manual_review"


def build_rows(conn):
    sources = conn.execute(text(
        f'SELECT id, "Plot_numbe" FROM {SOURCE_TABLE} ORDER BY id'
    )).fetchall()
    rows, seen = [], set()
    for pk, label in sources:
        if not label:
            continue
        source_id = pk.strip()
        parsed = parse(label)
        correction = SEARCH_CORRECTIONS.get(source_id)
        if correction and label.strip() == correction[0]:
            parsed = ((display, "search_correction") for display, _ in parse(correction[1]))
        for display, match_type in parsed:
            norm = normalise(display)
            if (norm, pk) in seen:
                continue
            seen.add((norm, pk))
            rows.append({
                "display": display,
                "norm": norm,
                "sort": leading_number(display),
                "source_id": source_id,
                "source_pk": pk,
                "source_text": label.strip(),
                "match_type": match_type,
            })
    return sources, rows


def report(conn, sources, rows):
    print(f"source parcels: {len(sources)}  |  with a plot label: {sum(1 for _, l in sources if l)}")
    print(f"lookup rows: {len(rows)}  |  parcels covered: {len({r['source_pk'] for r in rows})}")
    print("by match type:", dict(collections.Counter(r["match_type"] for r in rows)))
    uncovered = [l for pk, l in sources if l and pk not in {r["source_pk"] for r in rows}]
    print("labels producing no rows (placeholders):", sorted(set(uncovered)))
    labels = {pk.strip(): (l or "").strip() for pk, l in sources}
    print("\nsearch corrections:")
    for pid, (damaged, corrected) in SEARCH_CORRECTIONS.items():
        if pid not in labels:
            state = "NOT APPLIED - parcel id not in the source table"
        elif labels[pid] != damaged:
            state = f"NOT APPLIED - label is now {labels[pid]!r}"
        else:
            numbers = [r["display"] for r in rows if r["source_id"] == pid]
            state = f"applied -> searchable as {numbers}"
        print(f"   {pid:14} {damaged!r:12} {state}")
    print("\nmanual_review entries (kept as written):")
    for r in rows:
        if r["match_type"] == "manual_review":
            print(f"   {r['source_text']!r:45} -> {r['display']!r}")

    # Compare with the old lookup (joined through the shared id values),
    # when that older data exists in this database.
    old_tables = (OLD_LOOKUP, 'public."KASEZ_Plot_Final_Updated"')
    if not all(conn.execute(text("SELECT to_regclass(:t)"), {"t": t}).scalar() for t in old_tables):
        print("\nold lookup tables not present - comparison skipped")
        return
    old = conn.execute(text(f"""
        SELECT btrim(f.id, E' \\r\\n\\t'), l.normalized_plot_number
        FROM {OLD_LOOKUP} l JOIN public."KASEZ_Plot_Final_Updated" f ON f.feature_pk = l.source_feature_pk
    """)).fetchall()
    old_set = {(sid, norm) for sid, norm in old}
    new_set = {(r["source_id"], r["norm"]) for r in rows}
    added, removed = sorted(new_set - old_set), sorted(old_set - new_set)
    print(f"\nvs old lookup: same {len(new_set & old_set)}, new {len(added)}, no longer present {len(removed)}")
    for label, items in (("new", added), ("no longer present", removed)):
        if items:
            print(f"  {label}:", ", ".join(f"{sid}:{norm}" for sid, norm in items[:40]))


def main():
    apply = "--apply" in sys.argv
    with engine.connect() as conn:
        if not apply:
            conn.execute(text("SET TRANSACTION READ ONLY"))
        sources, rows = build_rows(conn)
        report(conn, sources, rows)

        if not apply:
            conn.rollback()
            print("\nDry run only - nothing written. Re-run with --apply to create", LOOKUP_TABLE)
            return

        exists = conn.execute(text("SELECT to_regclass(:t)"), {"t": LOOKUP_TABLE}).scalar()
        if exists:
            conn.rollback()
            sys.exit(f"{LOOKUP_TABLE} already exists - not modified.")

        for statement in filter(str.strip, DDL.split(";")):
            conn.execute(text(statement))
        conn.execute(text(f"""
            INSERT INTO {LOOKUP_TABLE}
                (display_plot_number, normalized_plot_number, sort_number,
                 source_id, source_pk, source_plot_text, match_type)
            VALUES (:display, :norm, :sort, :source_id, :source_pk, :source_text, :match_type)
        """), rows)
        conn.commit()
        print(f"\nCreated {LOOKUP_TABLE} with {len(rows)} rows.")


if __name__ == "__main__":
    main()
