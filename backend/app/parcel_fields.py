"""Client-facing parcel attributes — the one mapping used by every endpoint.

Source: public."KASEZ_Plot_Final_Updated", which matches the client shapefile
KASEZ_SHAPEFILE_UPDATED_NEW.shp (19-11-2026) feature for feature: same 323
ids, geometries and values for the fields below. The table still holds older
rent/charge columns that the client no longer uses; they are not exposed.

Order matters: the first four are shown, in this order, in the parcel popup
and at the top of the parcel report.
"""

SOURCE_TABLE = 'public."KASEZ_Plot_Final_Updated"'

# (API property, source column, kind)
PARCEL_FIELDS = (
    ("unit_name", "Name_of_Un", "text"),
    ("plot_number", "Plot_numbe", "text"),
    ("area_as_per_records", "Lease_Area", "number"),
    ("area_as_per_drone", "Area_SQ_M", "number"),
    ("date_of_possession", "Date_of_Po", "date"),
    ("lease_expiry_date", "Lea_ExpDt", "date"),
    ("loa_issue_date", "LOA_Issue_", "date"),
    ("loa_expiry_date", "LOA_Expiry", "date"),
)

_KINDS = {name: kind for name, _, kind in PARCEL_FIELDS}


def select_columns(alias: str = "") -> str:
    """SQL select list mapping source columns to API property names."""
    prefix = f"{alias}." if alias else ""
    return ",\n".join(
        f'{prefix}"{column}" AS {name}' for name, column, _ in PARCEL_FIELDS
    )


def clean_value(name: str, value):
    """JSON-ready value; text is trimmed (some source values end in CR/LF)."""
    if value is None:
        return None
    kind = _KINDS.get(name)
    if kind == "text" or name == "source_id":
        text = str(value).strip()
        return text or None
    if kind == "number":
        return float(value)
    if kind == "date":
        return value.isoformat()
    return value


def parcel_attributes(row) -> dict:
    """The client attributes of one row, keyed by API property name."""
    return {name: clean_value(name, row[name]) for name, _, _ in PARCEL_FIELDS}
