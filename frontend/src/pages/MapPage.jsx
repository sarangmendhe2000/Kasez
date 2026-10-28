import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import L from "leaflet";

import { MapContainer, TileLayer, GeoJSON, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

const API_BASE = "http://127.0.0.1:8000";

// --------------------------------------------------
// MAP AUTO-ZOOM
// --------------------------------------------------

function ZoomToPlot({ geometry }) {
  const map = useMap();

  useEffect(() => {
    if (!geometry) return;

    const bounds = L.geoJSON(geometry).getBounds();

    if (bounds.isValid()) {
      map.flyToBounds(bounds, {
        paddingTopLeft: [40, 100],
        paddingBottomRight: [40, 40],
        maxZoom: 19,
        duration: 1.5,
      });
    }
  }, [geometry, map]);

  return null;
}

// --------------------------------------------------
// MAP PAGE
// --------------------------------------------------

function MapPage() {
  const { plotId } = useParams();
  const navigate = useNavigate();

  const [plot, setPlot] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Header search state
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const searchRef = useRef(null);
  const requestRef = useRef(0);

  const [showParcelCard, setShowParcelCard] = useState(false);

  // Fetch selected parcel.
  useEffect(() => {
    const controller = new AbortController();

    async function fetchPlot() {
      setLoading(true);
      setError("");
      setPlot(null);
      setGeometry(null);
      setShowParcelCard(false);

      try {
        const isSourcePlot = plotId?.startsWith("source-");

        const endpoint = isSourcePlot
          ? `${API_BASE}/source-parcels/${encodeURIComponent(
              plotId.slice("source-".length),
            )}`
          : `${API_BASE}/parcels/${encodeURIComponent(plotId)}`;

        const response = await fetch(endpoint, {
          signal: controller.signal,
        });

        if (!response.ok) {
          if (response.status === 404) {
            throw new Error(`Plot "${plotId}" was not found.`);
          }

          throw new Error(`Unable to fetch plot. HTTP ${response.status}`);
        }

        const data = await response.json();

        if (!data.geometry) {
          throw new Error("This plot has no geometry to display.");
        }

        setPlot(data);
        setGeometry(
          typeof data.geometry === "string"
            ? JSON.parse(data.geometry)
            : data.geometry,
        );
      } catch (err) {
        if (err.name === "AbortError") return;

        console.error("Kandla plot API error:", err);
        setError(err.message || "Unable to load plot.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    if (!plotId) {
      setError("No plot ID was provided.");
      setLoading(false);
    } else {
      fetchPlot();
    }

    return () => controller.abort();
  }, [plotId]);

  // Header autocomplete: same API as the home page.
  useEffect(() => {
    const searchQuery = query.trim();
    const requestId = ++requestRef.current;

    if (!searchQuery) return;

    const timer = setTimeout(async () => {
      setSearchLoading(true);
      setSearchError("");

      try {
        const response = await fetch(
          `${API_BASE}/search/plots?q=${encodeURIComponent(
            searchQuery,
          )}&limit=15`,
        );

        if (!response.ok) {
          throw new Error(`Search failed (${response.status})`);
        }

        const data = await response.json();

        if (requestId !== requestRef.current) return;

        setSuggestions(data.results || []);
        setActiveIndex(-1);
      } catch (err) {
        if (requestId !== requestRef.current) return;

        setSuggestions([]);
        setSearchError("Unable to search plots. Check the backend.");
      } finally {
        if (requestId === requestRef.current) {
          setSearchLoading(false);
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  const selectPlot = (item) => {
    if (item?.feature_pk == null) return;

    setSearchOpen(false);
    setSuggestions([]);
    setQuery("");

    navigate(`/map/plot/source-${item.feature_pk}`);
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === "Escape") {
      setSearchOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "ArrowDown" && suggestions.length) {
      event.preventDefault();
      setActiveIndex((index) =>
        index < suggestions.length - 1 ? index + 1 : 0,
      );
    }

    if (event.key === "ArrowUp" && suggestions.length) {
      event.preventDefault();
      setActiveIndex((index) =>
        index > 0 ? index - 1 : suggestions.length - 1,
      );
    }

    if (event.key === "Enter" && suggestions.length) {
      event.preventDefault();

      if (activeIndex >= 0) {
        selectPlot(suggestions[activeIndex]);
      } else if (suggestions.length === 1) {
        selectPlot(suggestions[0]);
      }
    }
  };

  const area = plot?.area_sq_m ?? plot?.area_sqm;

  return (
    <div style={styles.page}>
      {/* FULL-SCREEN MAP */}

      {/* FULL-SCREEN MAP */}
      <MapContainer
        center={[23, 70]}
        zoom={5}
        minZoom={3}
        maxZoom={19}
        style={styles.map}
      >
        {/* Kandla orthophoto */}
        <TileLayer
          url="http://127.0.0.1:8001/cog/tiles/WebMercatorQuad/{z}/{x}/{y}.png?url=C%3A%5C%5CUsers%5C%5CHP%5C%5CDownloads%5C%5Ckasez%20full%20map.tif"
          attribution="Kandla Orthophoto"
          minZoom={3}
          maxZoom={19}
          opacity={1}
        />

        {/* Selected parcel polygon */}
        {geometry && (
          <GeoJSON
            key={plotId}
            data={geometry}
            style={{
              color: "#00cbd8",
              weight: 4,
              opacity: 1,
              fillColor: "#36c9c2",
              fillOpacity: 0.25,
            }}
            onEachFeature={(_, layer) => {
              const popup = document.createElement("div");
              popup.className = "kandla-parcel-popup";

              const heading = document.createElement("div");
              heading.className = "kandla-popup-heading";
              heading.textContent = "PARCEL INFORMATION";
              popup.appendChild(heading);

              const title = document.createElement("div");
              title.className = "kandla-popup-title";
              title.textContent = plot.plot_number || "Selected Parcel";
              popup.appendChild(title);

              const divider = document.createElement("div");
              divider.className = "kandla-popup-divider";
              popup.appendChild(divider);

              const fields = [
                ["Unit / Company", plot.unit_name],
                ["Plot Number", plot.plot_number],
                [
                  "Area",
                  area != null
                    ? `${Number(area).toLocaleString("en-IN", {
                        maximumFractionDigits: 2,
                      })} m²`
                    : null,
                ],
                ["Feature ID", plot.feature_pk ?? plot.id],
              ];

              fields.forEach(([label, value]) => {
                const row = document.createElement("div");
                row.className = "kandla-popup-row";

                const labelElement = document.createElement("span");
                labelElement.className = "kandla-popup-label";
                labelElement.textContent = label;

                const valueElement = document.createElement("span");
                valueElement.className = "kandla-popup-value";
                valueElement.textContent =
                  value == null || value === ""
                    ? "Not available"
                    : String(value);

                row.appendChild(labelElement);
                row.appendChild(valueElement);
                popup.appendChild(row);
              });

              const reportButton = document.createElement("button");
              reportButton.type = "button";
              reportButton.className = "kandla-report-button";
              reportButton.textContent = "View Full Report →";

              reportButton.addEventListener("click", () => {
                const reportId = plot.feature_pk ?? plot.id;
                navigate(`/report/plot/${encodeURIComponent(reportId)}`);
              });

              popup.appendChild(reportButton);

              layer.bindPopup(popup, {
                maxWidth: 280,
                minWidth: 260,
                closeButton: true,
                autoPan: false,
                autoClose: true,
                className: "kandla-glass-popup",
                offset: L.point(145, 0),
              });
            }}
          />
        )}

        <ZoomToPlot geometry={geometry} />
      </MapContainer>

      {/* RIGHT-SIDE PARCEL INFORMATION CARD */}
      {showParcelCard && plot && (
        <aside
          className="kandla-parcel-card"
          style={{
            position: "absolute",
            zIndex: 1800,
            top: "50%",
            right: 18,
            transform: "translateY(-50%)",
            width: "min(320px, calc(100vw - 36px))",
            maxHeight: "calc(100vh - 100px)",
            overflowY: "auto",
            boxSizing: "border-box",
          }}
        >
          <button
            type="button"
            className="kandla-card-close"
            onClick={() => setShowParcelCard(false)}
            aria-label="Close parcel information"
          >
            ×
          </button>

          <div className="kandla-popup-heading">PARCEL INFORMATION</div>

          <h3 className="kandla-popup-title">
            {plot.plot_number || "Selected Parcel"}
          </h3>

          <div className="kandla-popup-divider" />

          {[
            ["Unit / Company", plot.unit_name],
            ["Plot Number", plot.plot_number],
            [
              "Area",
              area == null
                ? null
                : `${Number(area).toLocaleString("en-IN", {
                    maximumFractionDigits: 2,
                  })} m²`,
            ],
            ["Feature ID", plot.feature_pk ?? plot.id],
          ].map(([label, value]) => (
            <div className="kandla-popup-row" key={label}>
              <span className="kandla-popup-label">{label}</span>

              <span className="kandla-popup-value">
                {value == null || value === ""
                  ? "Not available"
                  : String(value)}
              </span>
            </div>
          ))}

          <button
            type="button"
            className="kandla-report-button"
            onClick={() =>
              navigate(
                `/report/plot/${encodeURIComponent(
                  plot.feature_pk ?? plot.id,
                )}`,
              )
            }
          >
            View Full Report →
          </button>
        </aside>
      )}

      {/* FLOATING HEADER */}
      <header style={styles.header}>
        {/* LEFT: BACK BUTTON + BRAND */}
        <div style={styles.brandGroup}>
          <button
            type="button"
            onClick={() => navigate("/")}
            style={styles.backButton}
            aria-label="Back to home"
            title="Back to search"
          >
            <span style={{ fontSize: 22 }}>←</span>
          </button>

          <Link to="/" style={styles.brand}>
            <span style={styles.logo}>✦</span>

            <span>
              <strong style={styles.brandTitle}>
                KANDLA <span style={{ color: "#55e5e2" }}>GIS</span>
              </strong>
              <small style={styles.brandCaption}>LAND INTELLIGENCE</small>
            </span>
          </Link>
        </div>

        {/* RIGHT: PLOT SEARCH */}
        <div
          style={styles.searchContainer}
          ref={searchRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setSearchOpen(false);
            }
          }}
        >
          <span style={styles.searchIcon}>⌕</span>

          <input
            value={query}
            type="text"
            autoComplete="off"
            placeholder="Search plot number..."
            aria-label="Search plot number"
            aria-expanded={searchOpen && suggestions.length > 0}
            onFocus={() => setSearchOpen(true)}
            onChange={(event) => {
              const value = event.target.value;

              setQuery(value);
              setSearchOpen(true);
              setActiveIndex(-1);

              if (!value.trim()) {
                requestRef.current += 1;
                setSuggestions([]);
                setSearchError("");
                setSearchLoading(false);
              }
            }}
            onKeyDown={handleSearchKeyDown}
            style={styles.searchInput}
          />

          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                requestRef.current += 1;
                setQuery("");
                setSuggestions([]);
                setSearchError("");
                setSearchLoading(false);
                setSearchOpen(true);
              }}
              style={styles.clearButton}
            >
              ×
            </button>
          )}

          {/* AUTOCOMPLETE DROPDOWN */}
          {searchOpen && query.trim() && (
            <div style={styles.suggestions}>
              {searchLoading && (
                <div style={styles.message}>Searching plots...</div>
              )}

              {!searchLoading && searchError && (
                <div style={styles.message}>{searchError}</div>
              )}

              {!searchLoading && !searchError && suggestions.length === 0 && (
                <div style={styles.message}>No matching plots found.</div>
              )}

              {!searchLoading &&
                suggestions.map((item, index) => (
                  <button
                    type="button"
                    key={`${item.lookup_id}-${item.feature_pk}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectPlot(item)}
                    style={{
                      ...styles.suggestion,
                      ...(activeIndex === index ? styles.suggestionActive : {}),
                    }}
                  >
                    <span style={styles.suggestionText}>
                      <strong>{item.plot_number}</strong>
                      <small>{item.unit_name || "Unit name unavailable"}</small>
                    </span>

                    <span style={styles.area}>
                      {item.area_sq_m != null
                        ? `${Number(item.area_sq_m).toLocaleString("en-IN", {
                            maximumFractionDigits: 2,
                          })} m²`
                        : ""}
                    </span>
                  </button>
                ))}
            </div>
          )}
        </div>
      </header>

      {/* LOADING / ERROR NOTICE */}
      {(loading || error) && (
        <div style={styles.statusCard}>
          {loading ? (
            <>Loading parcel...</>
          ) : (
            <>
              <strong>Unable to load parcel</strong>
              <div>{error}</div>
              <button
                type="button"
                onClick={() => navigate("/")}
                style={styles.errorBack}
              >
                Back to search
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------
// HEADER STYLES
// --------------------------------------------------

const styles = {
  page: {
    height: "100vh",
    width: "100%",
    position: "fixed",
    inset: 0,
    overflow: "hidden",
    fontFamily: "Inter, Arial, sans-serif",
    background: "#e5e7eb",
  },

  map: {
    position: "absolute",
    inset: 0,
    height: "100%",
    width: "100%",
  },

  header: {
    position: "fixed",
    zIndex: 2000,
    top: 0,
    left: 0,
    right: 0,
    height: 54,
    minHeight: 0,
    boxSizing: "border-box",
    padding: "5px 18px",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
    border: "none",
    borderBottom: "1px solid rgba(66, 83, 80, 0.2)",
    borderRadius: 0,
    background: "rgba(244, 244, 235, 0.96)",
    boxShadow: "0 2px 8px rgba(28, 38, 34, 0.16)",
    color: "#263b3b",
  },

  brandGroup: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    minWidth: 0,
  },

  backButton: {
    width: 34,
    height: 34,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    borderRadius: 8,
    border: "1px solid #d1d9d2",
    background: "#ffffff",
    color: "#385653",
    cursor: "pointer",
  },

  brand: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    color: "#ffffff",
    textDecoration: "none",
  },

  logo: {
    width: 30,
    height: 30,
    display: "grid",
    placeItems: "center",
    borderRadius: 8,
    color: "#ffffff",
    fontSize: 19,
    background: "#628b82",
  },

  brandTitle: {
    display: "block",
    fontSize: 13,
    letterSpacing: 0.7,
    whiteSpace: "nowrap",
    color: "#263b3b",
  },

  brandCaption: {
    display: "block",
    marginTop: 1,
    color: "#71817c",
    fontSize: 7,
    letterSpacing: 1.3,
  },

  searchContainer: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: 7,
    width: 270,
    maxWidth: "45%",
    height: 36,
    boxSizing: "border-box",
    padding: "0 10px",
    border: "1px solid #cbd6d0",
    borderRadius: 8,
    background: "#ffffff",
  },

  searchIcon: {
    color: "#628b82",
    fontSize: 22,
    lineHeight: 1,
  },

  searchInput: {
    flex: 1,
    width: 0,
    minWidth: 0,
    outline: "none",
    border: "none",
    background: "transparent",
    color: "#263b3b",
    fontSize: 12,
  },

  clearButton: {
    border: "none",
    background: "transparent",
    color: "#9fb5c5",
    fontSize: 21,
    cursor: "pointer",
  },

  suggestions: {
    position: "absolute",
    top: "calc(100% + 10px)",
    right: 0,
    width: "min(420px, 85vw)",
    maxHeight: "min(420px, 65vh)",
    overflowY: "auto",
    border: "1px solid rgba(105,225,226,0.25)",
    borderRadius: 14,
    background: "#101b27",
    color: "#f5f8fb",
    boxShadow: "0 16px 40px rgba(0,0,0,0.35)",
  },

  suggestion: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "13px 15px",
    border: "none",
    borderBottom: "1px solid rgba(255,255,255,0.08)",
    background: "transparent",
    color: "#ffffff",
    textAlign: "left",
    cursor: "pointer",
  },

  suggestionActive: {
    background: "rgba(76, 218, 221, 0.14)",
  },

  suggestionText: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    minWidth: 0,
  },

  area: {
    flexShrink: 0,
    color: "#a8c5d4",
    fontSize: 11,
  },

  message: {
    padding: 16,
    color: "#b8c8d5",
    fontSize: 13,
  },

  statusCard: {
    position: "absolute",
    zIndex: 1500,
    top: 100,
    left: 20,
    maxWidth: 340,
    padding: 16,
    borderRadius: 12,
    background: "#ffffff",
    color: "#17202a",
    boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
  },

  errorBack: {
    marginTop: 10,
    padding: "7px 12px",
    border: "none",
    borderRadius: 8,
    background: "#0e2532",
    color: "#ffffff",
    cursor: "pointer",
  },
};

export default MapPage;
