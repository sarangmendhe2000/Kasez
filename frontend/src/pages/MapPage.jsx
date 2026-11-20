import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import L from "leaflet";
import { GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

import Brand from "../components/Brand";
import Icon from "../components/Icon";
import PlotSearch from "../components/PlotSearch";
import MapControls from "../components/map/MapControls";
import OrthophotoLayer from "../components/map/OrthophotoLayer";
import ParcelLayer from "../components/map/ParcelLayer";
import ParcelPopup from "../components/map/ParcelPopup";
import { getLegacyParcel, getParcelLayer } from "../lib/api";
import { NOT_AVAILABLE, cleanText } from "../lib/format";
import { PRIMARY_FIELDS, formatField } from "../lib/parcelFields";
import { mapPath, reportPath } from "../lib/routes";
import "./MapPage.css";

const KANDLA_CENTER = [23.0293, 70.1266];

const LAYER_INFO = {
  ortho: { label: "Drone orthophoto", note: "KASEZ survey, TiTiler" },
  parcels: { label: "Parcel boundaries", note: "323 recorded parcels" },
  basemap: { label: "OpenStreetMap", note: "Street context outside the survey" },
};

function isWideScreen() {
  return window.matchMedia("(min-width: 900px)").matches;
}

// Closest zoom used when fitting a parcel automatically (before the
// one-level step back below).
const PARCEL_FIT_MAX_ZOOM = 19;

// Moves the map whenever the selection changes (or to the full layout).
function MapViewport({ focusKey, selectedBounds, allBounds, fitAllRequest }) {
  const map = useMap();

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wide = isWideScreen();

    if (selectedBounds?.isValid()) {
      // Space kept clear of the selected-plot card and map controls.
      const paddingTopLeft = L.point(wide ? 290 : 24, wide ? 40 : 24);
      const paddingBottomRight = L.point(wide ? 80 : 24, wide ? 40 : 150);

      // One zoom level less than the zoom that fits the parcel, so the
      // surrounding parcels and orthophoto stay in view. Only this automatic
      // zoom changes; the user's manual zoom range is untouched.
      const fitZoom = Math.min(
        map.getBoundsZoom(selectedBounds, false, paddingTopLeft.add(paddingBottomRight)),
        PARCEL_FIT_MAX_ZOOM,
      );
      const zoom = Math.max(map.getMinZoom(), fitZoom - 1);

      // Centre on the parcel, shifted by half the padding difference so it
      // sits in the clear part of the map rather than under the card.
      const offset = paddingTopLeft.subtract(paddingBottomRight).divideBy(2);
      const center = map.unproject(
        map.project(selectedBounds.getCenter(), zoom).subtract(offset),
        zoom,
      );

      map.flyTo(center, zoom, { duration: reduce ? 0 : 1.4 });
    } else if (allBounds?.isValid()) {
      map.fitBounds(allBounds, { padding: [32, 32], animate: !reduce });
    }
    // focusKey identifies the selection; bounds objects change identity on render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, fitAllRequest, map, Boolean(allBounds)]);

  return null;
}

// Compact summary of the active parcel (the searched plot, or the parcel
// most recently clicked). Re-renders from the parcel's own properties.
function SelectedPlotCard({ parcelKey, parcel, isSearched, onInfo, onReport, onZoom }) {
  return (
    <section
      className={`kg-selected-card ${isSearched ? "" : "is-clicked"}`}
      aria-label="Selected plot"
      aria-live="polite"
    >
      <header>
        <span className="kg-selected-badge">
          <span className="kg-selected-dot" />
          {isSearched ? "Selected plot" : "Clicked parcel"}
        </span>
        <span className="kg-selected-tools">
          {onInfo && (
            <button type="button" onClick={onInfo} aria-label="Show parcel details" title="Details">
              <Icon name="info" size={15} />
            </button>
          )}
          <button type="button" onClick={onZoom} aria-label="Zoom to parcel" title="Zoom to parcel">
            <Icon name="target" size={15} />
          </button>
        </span>
      </header>

      {/* Same four fields, same order as the parcel popup. */}
      <dl className="kg-selected-body" key={parcelKey}>
        {PRIMARY_FIELDS.map((field) => {
          const value = formatField(field, parcel[field.key]);
          return (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd
                className={
                  value == null ? "is-muted" : field.key === "plot_number" ? "is-primary" : ""
                }
              >
                {value ?? NOT_AVAILABLE}
              </dd>
            </div>
          );
        })}
      </dl>

      {onReport && (
        <button type="button" className="kg-selected-report" onClick={onReport}>
          View full report
          <Icon name="arrowRight" size={14} />
        </button>
      )}
    </section>
  );
}

function Legend() {
  return (
    <aside className="kg-legend" aria-label="Legend">
      <p>Legend</p>
      <ul>
        <li><span className="kg-legend-swatch is-selected" />Selected plot</li>
        <li><span className="kg-legend-swatch is-active" />Clicked parcel</li>
        <li><span className="kg-legend-swatch" />Other parcels</li>
      </ul>
    </aside>
  );
}

function MapPage() {
  // /map/parcel/:parcelId — parcel id from the 19-11-2026 data.
  // /map/plot/:plotId — original kandla_parcels demo links only
  // (numeric source-N links are redirected before reaching this page).
  const { parcelId, plotId: legacyId } = useParams();
  const navigate = useNavigate();

  const sourcePk = parcelId ?? null;
  // Identifies the current URL; a parcel click belongs to the URL it happened on.
  const routeKey = parcelId ?? legacyId ?? null;

  const [layerData, setLayerData] = useState(null);
  const [layerError, setLayerError] = useState("");
  const [legacy, setLegacy] = useState({ id: null, data: null, error: "" });
  const [active, setActive] = useState(null);
  const [fitAllRequest, setFitAllRequest] = useState(0);
  const [focusNonce, setFocusNonce] = useState(0);
  const [visibleLayers, setVisibleLayers] = useState({
    ortho: true,
    parcels: true,
    basemap: false,
  });
  const [imagery, setImagery] = useState({ state: "loading", errors: 0 });
  const [imageryRetry, setImageryRetry] = useState(0);

  // Full parcel layer (shared cache with the home page).
  useEffect(() => {
    let alive = true;
    getParcelLayer()
      .then((data) => alive && setLayerData(data))
      .catch((error) => alive && setLayerError(error.message));
    return () => {
      alive = false;
    };
  }, []);

  // Older links (/map/plot/plots_no.278) still use the original endpoint.
  useEffect(() => {
    if (!legacyId) return undefined;
    const controller = new AbortController();
    getLegacyParcel(legacyId, { signal: controller.signal })
      .then((data) => setLegacy({ id: legacyId, data, error: "" }))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setLegacy({ id: legacyId, data: null, error: error.message });
        }
      });
    return () => controller.abort();
  }, [legacyId]);

  const featuresByPk = useMemo(() => {
    const map = new Map();
    layerData?.features.forEach((feature) => map.set(feature.properties.parcel_id, feature));
    return map;
  }, [layerData]);

  const allBounds = useMemo(
    () => (layerData ? L.geoJSON(layerData).getBounds() : null),
    [layerData],
  );

  const selectedFeature = sourcePk != null ? featuresByPk.get(sourcePk) : null;
  const legacyData = legacy.id === legacyId ? legacy.data : null;
  const legacyError = legacy.id === legacyId ? legacy.error : "";

  const selectedBounds = useMemo(() => {
    if (selectedFeature) return L.geoJSON(selectedFeature).getBounds();
    if (legacyData?.geometry) return L.geoJSON(legacyData.geometry).getBounds();
    return null;
  }, [selectedFeature, legacyData]);

  const selectedPlot = selectedFeature?.properties ?? legacyData ?? null;
  const searchedPk = selectedFeature ? sourcePk : null;

  // One active parcel drives the card, popup, highlight and zoom button.
  // A click belongs to the URL it happened on, so navigating to another
  // plot (search, Select, browser back) resets it to the searched plot.
  const clicked = active?.routeKey === routeKey ? active : null;
  const activePk = clicked ? clicked.pk : searchedPk;
  const activeFeature = activePk != null ? featuresByPk.get(activePk) : null;
  const activeParcel = activeFeature?.properties ?? (clicked ? null : legacyData);
  const openPopup = clicked?.popupOpen && activeFeature ? clicked : null;

  const activeBounds = useMemo(
    () => (activeFeature ? L.geoJSON(activeFeature).getBounds() : selectedBounds),
    [activeFeature, selectedBounds],
  );

  const handleActivate = useCallback(
    (pk, latlng) => setActive({ pk, latlng, routeKey, popupOpen: true }),
    [routeKey],
  );

  const selectPlot = (id) => navigate(mapPath(id));

  const notFound =
    (sourcePk != null && layerData && !selectedFeature) || Boolean(legacyError);

  const layerList = Object.entries(LAYER_INFO).map(([id, info]) => ({
    id,
    ...info,
    visible: visibleLayers[id],
  }));

  return (
    <div className="kg-map-page">
      <header className="kg-map-header">
        <div className="kg-map-header-left">
          <Link to="/" className="kg-map-home" aria-label="Back to home" title="Back to home">
            <Icon name="arrowLeft" size={18} />
          </Link>
          <Brand compact />

          <nav className="kg-breadcrumb" aria-label="Breadcrumb">
            <Link to="/map">Parcel map</Link>
            {selectedPlot && (
              <>
                <span aria-hidden="true">/</span>
                <strong>
                  {cleanText(selectedPlot.plot_number)
                    ? `Plot ${cleanText(selectedPlot.plot_number)}`
                    : "Selected parcel"}
                </strong>
              </>
            )}
          </nav>
        </div>

        <div className="kg-map-header-search">
          <PlotSearch
            variant="compact"
            onSelect={(item) => selectPlot(item.parcel_id)}
          />
        </div>

        {!layerData && !layerError && <div className="kg-map-progress" aria-label="Loading parcels" />}
      </header>

      <div className={`kg-map-stage ${openPopup ? "has-popup" : ""}`}>
        <MapContainer
          center={KANDLA_CENTER}
          zoom={15}
          minZoom={12}
          maxZoom={21}
          zoomControl={false}
          className="kg-map"
          attributionControl
        >
          {visibleLayers.basemap && (
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              maxZoom={21}
              maxNativeZoom={19}
            />
          )}

          {/* Kandla orthophoto */}
          {visibleLayers.ortho && (
            <OrthophotoLayer onStatus={setImagery} retryKey={imageryRetry} />
          )}

          <ParcelLayer
            data={layerData}
            selectedPk={searchedPk}
            activePk={clicked?.pk ?? null}
            visible={visibleLayers.parcels}
            onActivate={handleActivate}
          />

          {/* Older parcel links: draw the legacy geometry as the selection. */}
          {legacyData?.geometry && (
            <GeoJSON
              key={legacyId}
              data={legacyData.geometry}
              pathOptions={{ className: "kg-parcel is-selected", interactive: false }}
            />
          )}

          {openPopup && (
            <ParcelPopup
              key={`${openPopup.pk}-${openPopup.latlng.lat}`}
              parcel={activeFeature.properties}
              position={openPopup.latlng}
              isSelected={openPopup.pk === searchedPk}
              onClose={() =>
                // Closing the popup keeps the parcel active in the card.
                setActive((current) =>
                  current?.pk === openPopup.pk ? { ...current, popupOpen: false } : current,
                )
              }
              onOpenReport={() => navigate(reportPath(openPopup.pk))}
              onSelect={() => selectPlot(openPopup.pk)}
            />
          )}

          <MapViewport
            focusKey={`${routeKey ?? "all"}-${Boolean(selectedBounds)}-${focusNonce}`}
            selectedBounds={activeBounds}
            allBounds={allBounds}
            fitAllRequest={fitAllRequest}
          />

          <MapControls
            layers={layerList}
            onToggleLayer={(id) =>
              setVisibleLayers((layers) => ({ ...layers, [id]: !layers[id] }))
            }
            hasSelection={Boolean(activeBounds)}
            onFitSelected={() => setFocusNonce((value) => value + 1)}
            onFitAll={() => {
              if (routeKey) navigate("/map");
              else setFitAllRequest((value) => value + 1);
            }}
          />
        </MapContainer>

        {activeParcel && (
          <SelectedPlotCard
            parcelKey={activePk ?? legacyId}
            parcel={activeParcel}
            isSearched={!clicked || clicked.pk === searchedPk}
            onZoom={() => setFocusNonce((value) => value + 1)}
            onReport={activePk != null ? () => navigate(reportPath(activePk)) : null}
            onInfo={
              activeFeature
                ? () => handleActivate(activePk, activeBounds.getCenter())
                : null
            }
          />
        )}

        {!routeKey && layerData && !activeParcel && (
          <div className="kg-map-hint">
            <Icon name="info" size={16} />
            Click any parcel for details, or search a plot number above.
          </div>
        )}

        <Legend />

        {visibleLayers.ortho && imagery.state === "loading" && (
          <div className="kg-imagery-status" role="status">
            <span className="kg-imagery-pulse" />
            Loading detailed aerial imagery…
          </div>
        )}

        {visibleLayers.ortho && imagery.state === "error" && (
          <div className="kg-imagery-status is-error" role="alert">
            <Icon name="alert" size={15} />
            {imagery.errors === 1
              ? "1 imagery tile could not be loaded."
              : `${imagery.errors} imagery tiles could not be loaded.`}
            <button type="button" onClick={() => setImageryRetry((value) => value + 1)}>
              Retry
            </button>
          </div>
        )}

        {(layerError || notFound) && (
          <div className="kg-map-toast" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>{layerError ? "Parcels could not be loaded" : "Plot not found"}</strong>
              <span>
                {layerError ||
                  legacyError ||
                  "This plot is not in the parcel layer. Search for another plot number."}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default MapPage;
