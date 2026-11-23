import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import Brand from "../components/Brand";
import Icon from "../components/Icon";
import PlotSearch from "../components/PlotSearch";
import { getParcelLayer } from "../lib/api";
import { cleanText, formatArea, formatNumber } from "../lib/format";
import { mapPath } from "../lib/routes";
import heroImage from "../assets/imagery/kasez-orthophoto-hero.jpg";
import { HERO_PARCELS, HERO_VIEWBOX } from "../assets/imagery/heroParcels";
import "./Home.css";

// Real parcels used as quick-start examples (parcel ids: NZ 9, NZ 10, NZ 11).
const SAMPLE_FEATURES = ["plots_no.4", "plots_no.2", "plots_no.9"];

// Large parcels inside the hero crop, cycled as a gentle highlight.
const HIGHLIGHT_PARCELS = HERO_PARCELS.filter((parcel) => cleanText(parcel.plot)).slice(0, 14);

function useParcelStats() {
  const [layer, setLayer] = useState(null);

  useEffect(() => {
    let alive = true;
    getParcelLayer()
      .then((data) => alive && setLayer(data))
      .catch(() => alive && setLayer(false));
    return () => {
      alive = false;
    };
  }, []);

  return useMemo(() => {
    if (!layer) return { layer, stats: null };

    const features = layer.features;
    const totalArea = features.reduce(
      (sum, feature) => sum + (feature.properties.area_as_per_drone ?? 0),
      0,
    );
    const units = new Set(
      features.map((feature) => cleanText(feature.properties.unit_name)).filter(Boolean),
    );

    return {
      layer,
      stats: {
        parcels: features.length,
        hectares: totalArea / 10000,
        units: units.size,
      },
    };
  }, [layer]);
}

// Subtle pointer parallax on the hero imagery (disabled for touch and reduced motion).
function useParallax(ref) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (reduce || coarse) return undefined;

    let frame = 0;

    const onMove = (event) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x = event.clientX / window.innerWidth - 0.5;
        const y = event.clientY / window.innerHeight - 0.5;
        element.style.setProperty("--px", `${(-x * 18).toFixed(1)}px`);
        element.style.setProperty("--py", `${(-y * 12).toFixed(1)}px`);
      });
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [ref]);
}

function HeroMedia() {
  const mediaRef = useRef(null);
  const [highlight, setHighlight] = useState(0);

  useParallax(mediaRef);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const timer = window.setInterval(
      () => setHighlight((index) => (index + 1) % HIGHLIGHT_PARCELS.length),
      2600,
    );
    return () => window.clearInterval(timer);
  }, []);

  const active = HIGHLIGHT_PARCELS[highlight];

  return (
    <div className="home-hero-media" ref={mediaRef} aria-hidden="true">
      <div className="home-hero-layer">
        <img src={heroImage} alt="" className="home-hero-image" />

        <svg
          className="home-hero-parcels"
          viewBox={HERO_VIEWBOX}
          preserveAspectRatio="xMidYMid slice"
        >
          {HERO_PARCELS.map((parcel, index) => (
            <path
              key={parcel.pk}
              d={parcel.d}
              className={parcel.pk === active?.pk ? "is-highlight" : ""}
              style={{ animationDelay: `${300 + (index % 40) * 35}ms` }}
            />
          ))}
        </svg>
      </div>

      {active && (
        <div className="home-hero-tag" key={active.pk}>
          <span className="home-hero-tag-dot" />
          Plot {active.plot}
        </div>
      )}
    </div>
  );
}

function Home() {
  const navigate = useNavigate();
  const { layer, stats } = useParcelStats();
  const [menuOpen, setMenuOpen] = useState(false);

  const openPlot = (item) => navigate(mapPath(item.parcel_id));

  const samples = useMemo(() => {
    if (!layer) return [];
    return SAMPLE_FEATURES.map((pk) =>
      layer.features.find((feature) => feature.properties.parcel_id === pk),
    )
      .filter(Boolean)
      .map((feature) => feature.properties);
  }, [layer]);

  return (
    <div className="home">
      <header className={`home-nav ${menuOpen ? "is-open" : ""}`}>
        <Brand />

        <div className="home-nav-right">
          <nav
            id="home-nav-links"
            className="home-nav-links"
            aria-label="Main"
            onClick={() => setMenuOpen(false)}
          >
            <a href="#how-it-works">How it works</a>
            <a href="#sample-plots">Sample plots</a>
            <a href="#imagery">Imagery</a>
          </nav>

          <Link to="/map" className="kg-btn kg-btn--primary home-nav-map">
            <Icon name="layers" size={17} />
            <span>Open full map</span>
          </Link>

          <button
            type="button"
            className="home-nav-menu"
            aria-expanded={menuOpen}
            aria-controls="home-nav-links"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name={menuOpen ? "close" : "menu"} size={18} />
          </button>
        </div>
      </header>

      <section className="home-hero">
        <HeroMedia />
        <div className="home-hero-veil" />

        {/* Grid: text on the left, search at the top right (stacked on small screens). */}
        <div className="home-hero-content">
          <div className="home-hero-text">
            <p className="home-eyebrow">
              <span />
              Kandla Special Economic Zone · Gandhidham, Gujarat
            </p>

            <h1 className="home-title">
              Explore Kandla.
              <span>Understand every plot.</span>
            </h1>

            <p className="home-lede">
              One geospatial view of industrial parcels, high-resolution drone
              imagery and recorded land information — find any plot in seconds.
            </p>
          </div>

          <div className="home-search-card" id="plot-search">
            <div className="home-search-card-head">
              <h2>Find a plot</h2>
              <p>Search by the name of the unit or by plot number.</p>
            </div>
            <PlotSearch
              variant="hero"
              onSelect={openPlot}
            />
          </div>

          <dl className="home-stats" aria-live="polite">
            <div>
              <dt>Parcels mapped</dt>
              <dd>{stats ? formatNumber(stats.parcels, 0) : "—"}</dd>
            </div>
            <div>
              <dt>Area covered</dt>
              <dd>{stats ? `${formatNumber(stats.hectares, 0)} ha` : "—"}</dd>
            </div>
            <div>
              <dt>Recorded units</dt>
              <dd>{stats ? formatNumber(stats.units, 0) : "—"}</dd>
            </div>
          </dl>

          {layer === false && (
            <p className="home-offline">
              <Icon name="alert" size={15} />
              Live statistics are unavailable — the API could not be reached.
            </p>
          )}
        </div>

        <p className="home-hero-credit">
          <Icon name="image" size={14} />
          KASEZ drone orthophoto with recorded parcel boundaries
        </p>
      </section>

      <section className="home-section" id="how-it-works">
        <div className="home-section-head">
          <span className="home-kicker">How it works</span>
          <h2>From plot number to parcel report in three steps</h2>
        </div>

        <ol className="home-steps">
          <li>
            <span className="home-step-icon"><Icon name="search" size={20} /></span>
            <h3>Search a plot</h3>
            <p>
              Type a plot number. Combined labels such as “9 TO 20” and
              prefixes such as “NZ” are understood, and shared numbers are
              listed separately.
            </p>
          </li>
          <li>
            <span className="home-step-icon"><Icon name="layers" size={20} /></span>
            <h3>See it on the orthophoto</h3>
            <p>
              The map flies to the parcel over centimetre-level drone imagery,
              with every surrounding boundary shown for context.
            </p>
          </li>
          <li>
            <span className="home-step-icon"><Icon name="file" size={20} /></span>
            <h3>Open the report</h3>
            <p>
              Review lease, LOA and rent details recorded for the parcel, and
              print or save the report as a PDF.
            </p>
          </li>
        </ol>
      </section>

      <section className="home-section home-section--tinted" id="sample-plots">
        <div className="home-section-head">
          <span className="home-kicker">Start exploring</span>
          <h2>Sample plots</h2>
          <p>Open a recorded parcel directly, or browse the full layout.</p>
        </div>

        <div className="home-samples">
          {samples.map((plot) => (
            <button
              type="button"
              key={plot.parcel_id}
              className="home-sample"
              onClick={() => openPlot(plot)}
            >
              <span className="home-sample-icon"><Icon name="parcel" size={20} /></span>
              <span className="home-sample-body">
                <strong>Plot {plot.plot_number}</strong>
                <span>{cleanText(plot.unit_name) ?? "Unit not recorded"}</span>
              </span>
              <span className="home-sample-area">{formatArea(plot.area_as_per_drone, 0)}</span>
              <Icon name="arrowRight" size={18} className="home-sample-arrow" />
            </button>
          ))}

          <Link to="/map" className="home-sample home-sample--all">
            <span className="home-sample-icon"><Icon name="expand" size={20} /></span>
            <span className="home-sample-body">
              <strong>Full parcel layout</strong>
              <span>All {stats ? stats.parcels : ""} mapped parcels</span>
            </span>
            <Icon name="arrowRight" size={18} className="home-sample-arrow" />
          </Link>
        </div>
      </section>

      <footer className="home-footer" id="imagery">
        <Brand compact />
        <p>
          Imagery: KASEZ drone orthophoto (EPSG:32642), served through TiTiler.
          Parcels: KASEZ plot layer in PostGIS.
        </p>
      </footer>
    </div>
  );
}

export default Home;
