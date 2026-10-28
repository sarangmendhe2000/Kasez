import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./Home.css";

const API_BASE = "http://127.0.0.1:8000";

function Home() {
  const navigate = useNavigate();

  const [plotNumber, setPlotNumber] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);

  const searchRef = useRef(null);
  const requestRef = useRef(0);

  // Fetch plot suggestions with a debounce.
  useEffect(() => {
    const query = plotNumber.trim();
    const requestId = ++requestRef.current;

    if (!query) {
      return undefined;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `${API_BASE}/search/plots?q=${encodeURIComponent(query)}&limit=15`
        );

        if (!response.ok) {
          throw new Error(`Search failed (${response.status})`);
        }

        const data = await response.json();

        if (requestId !== requestRef.current) return;

        setSuggestions(data.results || []);
        setActiveIndex(-1);
      } catch {
        if (requestId !== requestRef.current) return;

        setSuggestions([]);
        setError(
          "Unable to search plots. Please check that the backend is running."
        );
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
        }
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [plotNumber]);

  // Open the selected plot on the map.
  const selectPlot = (plot) => {
    if (!plot?.feature_pk) {
      setError("This search result has no feature ID.");
      return;
    }

    setShowSuggestions(false);
    setSuggestions([]);
    setPlotNumber(plot.plot_number || "");

    navigate(
      `/map/plot/source-${encodeURIComponent(plot.feature_pk)}`
    );
  };

  // Keyboard navigation for autocomplete.
  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      setShowSuggestions(false);
      setActiveIndex(-1);
      return;
    }

    if (!showSuggestions || suggestions.length === 0) {
      if (event.key === "Enter") {
        event.preventDefault();
        setShowSuggestions(true);
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();

      setActiveIndex((previous) =>
        previous < suggestions.length - 1 ? previous + 1 : 0
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();

      setActiveIndex((previous) =>
        previous > 0 ? previous - 1 : suggestions.length - 1
      );
    } else if (event.key === "Enter") {
      event.preventDefault();

      if (activeIndex >= 0) {
        selectPlot(suggestions[activeIndex]);
      } else if (suggestions.length === 1) {
        selectPlot(suggestions[0]);
      }
    }
  };

  const handleExplore = () => {
    setShowSuggestions(true);

    if (activeIndex >= 0 && suggestions[activeIndex]) {
      selectPlot(suggestions[activeIndex]);
    } else if (suggestions.length === 1) {
      selectPlot(suggestions[0]);
    }
  };

  // Demo links use the existing map route.
  const navigateToPlot = (id) => {
    const value = String(id ?? "").trim();

    if (value) {
      navigate(`/map/plot/${encodeURIComponent(value)}`);
    }
  };

  const formatArea = (area) => {
    if (area == null || area === "") {
      return "Area unavailable";
    }

    return `${Number(area).toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    })} m²`;
  };

  return (
    <main className="home-page">
      <div className="home-page-glow home-glow-one" />
      <div className="home-page-glow home-glow-two" />

      {/* HEADER */}
      <header className="home-header">
        <a
          className="home-brand"
          href="#top"
          aria-label="Kandla GIS home"
        >
          <span className="home-brand-mark">✦</span>

          <span className="home-brand-copy">
            <span className="home-brand-title">
              KANDLA <b>GIS</b>
            </span>

            <span className="home-brand-subtitle">
              LAND INTELLIGENCE
            </span>
          </span>
        </a>

        <nav className="home-nav" aria-label="Main navigation">
          <a href="#intelligence">Intelligence</a>
          <a href="#planning">Planning</a>
          <a href="#platform">GIS Platform</a>

          <a className="home-nav-cta" href="#plot-search">
            Explore plots <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <div className="home-content" id="top">
        {/* HERO SECTION */}
        <section className="home-hero" id="intelligence">
          <div className="home-hero-copy">
            <div className="home-eyebrow">
              <span className="home-eyebrow-dot" />
              KANDLA PORT · SEZ · LAND INTELLIGENCE
            </div>

            <h1>
              Discover every plot.
              <span>Understand every boundary.</span>
            </h1>

            <p className="home-hero-description">
              Explore Kandla&apos;s industrial landscape through
              parcel boundaries, orthophoto imagery and
              location-based land information — all in one
              interactive GIS platform.
            </p>

            <div className="home-hero-actions">
              <a className="home-primary-action" href="#plot-search">
                Find a plot <span aria-hidden="true">→</span>
              </a>

              <a
                className="home-secondary-action"
                href="#platform"
              >
                Explore the platform
              </a>
            </div>

            {/* PLOT SEARCH */}
            <div
              className="home-search-card"
              id="plot-search"
              ref={searchRef}
              onBlur={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget)
                ) {
                  setShowSuggestions(false);
                }
              }}
            >
              <div className="home-search-card-heading">
                <span
                  className="home-search-icon"
                  aria-hidden="true"
                >
                  ⌕
                </span>

                <div>
                  <h2>Find your plot</h2>
                  <p>Search by plot number or company name</p>
                </div>

                <span className="home-search-tag">
                  LIVE SEARCH
                </span>
              </div>

              <div className="home-search-input-wrap">
                <span
                  className="home-input-icon"
                  aria-hidden="true"
                >
                  ⌕
                </span>

                <input
                  type="text"
                  value={plotNumber}
                  autoComplete="off"
                  placeholder="Try NZ 26 or a company name"
                  aria-label="Search by plot number or company name"
                  aria-autocomplete="list"
                  aria-expanded={
                    showSuggestions && suggestions.length > 0
                  }
                  onFocus={() => setShowSuggestions(true)}
                  onChange={(event) => {
                    const value = event.target.value;

                    setPlotNumber(value);
                    setShowSuggestions(true);
                    setActiveIndex(-1);

                    if (!value.trim()) {
                      setSuggestions([]);
                      setError("");
                      setLoading(false);
                    }
                  }}
                  onKeyDown={handleKeyDown}
                />

                <button
                  type="button"
                  className="home-search-button"
                  disabled={!plotNumber.trim() || loading}
                  onClick={handleExplore}
                >
                  {loading ? "Searching…" : "Explore"}
                  <span aria-hidden="true">→</span>
                </button>
              </div>

              {/* AUTOCOMPLETE RESULTS */}
              {showSuggestions && plotNumber.trim() && (
                <div
                  className="home-suggestions"
                  role="listbox"
                  aria-label="Matching plots"
                >
                  {loading && (
                    <div className="home-search-message">
                      Searching plots…
                    </div>
                  )}

                  {!loading && error && (
                    <div className="home-search-message home-search-error">
                      {error}
                    </div>
                  )}

                  {!loading &&
                    !error &&
                    suggestions.length === 0 && (
                      <div className="home-search-message">
                        No matching plots found.
                      </div>
                    )}

                  {!loading &&
                    suggestions.map((plot, index) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={activeIndex === index}
                        key={`${plot.lookup_id}-${plot.feature_pk}`}
                        className={`home-suggestion ${
                          activeIndex === index ? "is-active" : ""
                        }`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) =>
                          event.preventDefault()
                        }
                        onClick={() => selectPlot(plot)}
                      >
                        <span className="home-suggestion-main">
                          <strong>
                            {plot.plot_number || "Unnamed plot"}
                          </strong>

                          <span>
                            {plot.unit_name ||
                              "Unit name unavailable"}
                          </span>
                        </span>

                        <span className="home-suggestion-area">
                          {formatArea(plot.area_sq_m)}
                        </span>
                      </button>
                    ))}
                </div>
              )}

              <div className="home-search-footnote">
                <span className="home-status-dot" />
                Connected to the Kandla spatial database
              </div>
            </div>

            {/* KEY FEATURES */}
            <div className="home-trust-row">
              <div>
                <strong>01</strong>
                <span>Parcel boundaries</span>
              </div>

              <div>
                <strong>02</strong>
                <span>Orthophoto context</span>
              </div>

              <div>
                <strong>03</strong>
                <span>Plot-level information</span>
              </div>
            </div>
          </div>

          {/* PORT-INSPIRED CSS ILLUSTRATION */}
          <div
            className="home-port-scene"
            aria-label="Illustration of a port and industrial plots"
          >
            <div className="home-scene-sky">
              <span className="home-sun" />

              <span className="home-scene-label">
                KANDLA · GUJARAT, INDIA
              </span>

              <span className="home-scene-coastline" />
            </div>

            <div className="home-sea">
              <span className="home-water-line water-line-one" />
              <span className="home-water-line water-line-two" />
              <span className="home-water-line water-line-three" />
            </div>

            <div className="home-port-land">
              <div className="home-warehouse warehouse-one" />
              <div className="home-warehouse warehouse-two" />
              <div className="home-warehouse warehouse-three" />

              <div className="home-container-stack stack-one">
                <i />
                <i />
                <i />
              </div>

              <div className="home-container-stack stack-two">
                <i />
                <i />
                <i />
              </div>

              <div className="home-port-road" />

              <div className="home-crane crane-one">
                <i />
                <b />
                <em />
              </div>

              <div className="home-crane crane-two">
                <i />
                <b />
                <em />
              </div>

              <div className="home-map-overlay">
                <div className="home-map-overlay-top">
                  <span>
                    <i /> SPATIAL OVERVIEW
                  </span>
                  <span>LIVE DEMO</span>
                </div>

                <div className="home-mini-parcel parcel-a" />
                <div className="home-mini-parcel parcel-b" />
                <div className="home-mini-parcel parcel-c" />
                <div className="home-mini-parcel parcel-d" />

                <div className="home-mini-pin">
                  <span />
                </div>

                <div className="home-map-overlay-bottom">
                  <span>PARCELS</span>
                  <span>BOUNDARIES</span>
                  <span>ORTHOPHOTO</span>
                </div>
              </div>
            </div>

            <div className="home-scene-caption">
              <span className="home-caption-symbol">✦</span>

              <div>
                <strong>Land, connected.</strong>
                <span>One view for better decisions.</span>
              </div>

              <span className="home-caption-arrow">↗</span>
            </div>
          </div>
        </section>

        {/* FEATURES SECTION */}
        <section className="home-feature-section" id="planning">
          <div className="home-section-heading">
            <span>BUILT FOR THE LANDSCAPE</span>

            <h2>
              From aerial imagery to actionable insight.
            </h2>

            <p>
              Bring parcel boundaries and spatial context together
              to explore Kandla with clarity.
            </p>
          </div>

          <div className="home-feature-grid">
            <article className="home-feature-card">
              <span className="home-feature-number">01</span>
              <span className="home-feature-icon">⌖</span>

              <h3>Parcel intelligence</h3>

              <p>
                Find a plot and review its available identifiers,
                company details and area.
              </p>
            </article>

            <article className="home-feature-card">
              <span className="home-feature-number">02</span>
              <span className="home-feature-icon">▧</span>

              <h3>Orthophoto context</h3>

              <p>
                View plot boundaries over drone imagery to
                understand the surrounding site.
              </p>
            </article>

            <article
              className="home-feature-card"
              id="platform"
            >
              <span className="home-feature-number">03</span>
              <span className="home-feature-icon">⌘</span>

              <h3>Spatial platform</h3>

              <p>
                Explore spatial data through a connected map
                experience powered by GIS tools.
              </p>
            </article>
          </div>
        </section>

        {/* DEMO SECTION */}
        <section className="home-demo-strip">
          <div>
            <span className="home-demo-kicker">
              READY TO EXPLORE?
            </span>

            <h2>Start with a sample plot.</h2>

            <p>
              Open one of the demo records or search for a plot above.
            </p>
          </div>

          <div className="home-demo-buttons">
            <button
              type="button"
              onClick={() => navigateToPlot("plots_no.184")}
            >
              W.B. <span>→</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToPlot("plots_no.278")}
            >
              Plot 278 <span>→</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToPlot("plots_no.4")}
            >
              Plot 4 <span>→</span>
            </button>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="home-footer">
          <a className="home-footer-brand" href="#top">
            KANDLA <b>GIS</b>
          </a>

          <span>
            LAND INTELLIGENCE · KANDLA, GUJARAT
          </span>

          <span>
            React · FastAPI · PostgreSQL · PostGIS
          </span>
        </footer>
      </div>
    </main>
  );
}

export default Home;