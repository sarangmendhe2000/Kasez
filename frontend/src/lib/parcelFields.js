import { NOT_AVAILABLE, cleanText, formatArea, formatDate } from "./format";

// Client-facing parcel attributes, in the order the client specified.
// Property names match the API (backend/app/parcel_fields.py); the popup,
// the selected-plot card and the report all read from these lists.

export const PRIMARY_FIELDS = [
  { key: "unit_name", label: "Name of Unit", type: "text", icon: "building" },
  { key: "plot_number", label: "Plot Number", type: "text", icon: "hash" },
  { key: "area_as_per_records", label: "Area as per Records", type: "area", icon: "file" },
  { key: "area_as_per_drone", label: "Area as per Drone", type: "area", icon: "area" },
];

export const LEASE_FIELDS = [
  { key: "date_of_possession", label: "Date of Possession", type: "date", icon: "calendar" },
  { key: "lease_expiry_date", label: "Lease Expiry Date", type: "date", icon: "calendar" },
];

export const LOA_FIELDS = [
  { key: "loa_issue_date", label: "LOA Issue Date", type: "date", icon: "calendar" },
  { key: "loa_expiry_date", label: "LOA Expiry Date", type: "date", icon: "calendar" },
];

// Formatted value, or null when the source holds no value. The shapefile
// stores an empty "Area as per Records" (Lease_Area) as 0, so 0 is treated
// as not recorded there rather than shown as a real area of 0 m².
export function formatField(field, value) {
  if (field.type === "date") return formatDate(value);
  if (field.type === "area") {
    if (value == null || Number(value) === 0) return null;
    return formatArea(value, 2);
  }
  return cleanText(value);
}

export function displayField(field, parcel) {
  return formatField(field, parcel?.[field.key]) ?? NOT_AVAILABLE;
}
