const LOCALE = "en-IN";

export const NOT_AVAILABLE = "Not available";

export function isBlank(value) {
  if (value == null) return true;
  if (typeof value === "string") {
    const text = value.trim().toUpperCase();
    return text === "" || text === "NULL" || text === "(BLANK)";
  }
  return false;
}

export function formatNumber(value, digits = 2) {
  if (isBlank(value) || Number.isNaN(Number(value))) return null;
  return Number(value).toLocaleString(LOCALE, {
    maximumFractionDigits: digits,
  });
}

export function formatArea(value, digits = 2) {
  const number = formatNumber(value, digits);
  return number == null ? null : `${number} m²`;
}

export function formatHectares(squareMetres) {
  if (isBlank(squareMetres)) return null;
  return `${formatNumber(Number(squareMetres) / 10000, 2)} ha`;
}

export function formatCurrency(value) {
  if (isBlank(value) || Number.isNaN(Number(value))) return null;
  return Number(value).toLocaleString(LOCALE, {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });
}

export function formatDate(value) {
  if (isBlank(value)) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(LOCALE, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function cleanText(value) {
  return isBlank(value) ? null : String(value).trim();
}
