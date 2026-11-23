import { Link } from "react-router-dom";

import "./Brand.css";

function BrandMark({ size = 34 }) {
  return (
    <svg
      className="kg-brand-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" />
      <path d="M8 10.5 15 7l9 4v10.5L17 25l-9-3.5Z" className="kg-brand-mark-outline" />
      <path d="M15 7v18M8 10.5l9 3.5 7-3" className="kg-brand-mark-inner" />
    </svg>
  );
}

function Brand({ to = "/", compact = false, inverse = false }) {
  return (
    <Link
      to={to}
      className={`kg-brand ${compact ? "kg-brand--compact" : ""} ${
        inverse ? "kg-brand--inverse" : ""
      }`}
      aria-label="Kandla GIS home"
    >
      <BrandMark size={compact ? 30 : 36} />
      <span className="kg-brand-text">
        <span className="kg-brand-name">
          Kandla <b>GIS</b>
        </span>
        <span className="kg-brand-tagline">Land intelligence</span>
      </span>
    </Link>
  );
}

export default Brand;
