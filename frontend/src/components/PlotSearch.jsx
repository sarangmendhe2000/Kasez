import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import Icon from "./Icon";
import { usePlotSearch } from "../hooks/usePlotSearch";
import { cleanText, formatArea } from "../lib/format";
import "./PlotSearch.css";

const PAGE_SIZE = 15;
const MAX_RESULTS = 50; // API maximum

// The two search modes share one component, one hook and one endpoint.
// Tabs follow this order; Name of Unit comes first and is the default.
const MODES = {
  unit_name: {
    label: "Name of Unit",
    short: "Unit",
    icon: "company",
    placeholder: { hero: "Company or unit name", compact: "Search unit name…" },
    empty: "No unit name contains “{q}”. Try part of the company name.",
    prompt: "Type a company or unit name to search.",
  },
  plot_number: {
    label: "Plot Number",
    short: "Plot",
    icon: "hash",
    placeholder: { hero: "Plot number, e.g. NZ 26", compact: "Search plot number…" },
    empty: "No plot matches “{q}”. Check the number, or try only its first characters.",
    prompt: "Type a plot number to search.",
  },
};

const DEFAULT_MODE = "unit_name";

function normalise(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}

// Extra context that tells apart results sharing the same plot number.
function describePlotMatch(item) {
  const tags = [];
  const source = cleanText(item.source_plot_text);

  if (item.match_type === "source_text") {
    // Whole-label match; only worth noting when the label lists several plots.
    if (source && /[,&]|\bto\b|\d\s*-\s*\d/i.test(source)) tags.push("Combined plot label");
  } else if (source && normalise(source) !== normalise(item.plot_number)) {
    tags.push(`Part of “${source}”`);
  }

  if (item.shared_count > 1) {
    tags.push(`Shared by ${item.shared_count} parcels`);
  }

  return tags;
}

function ResultAreas({ item }) {
  // The shapefile stores an empty "Area as per Records" as 0.
  const records = Number(item.area_as_per_records) ? formatArea(item.area_as_per_records, 0) : null;
  const drone = formatArea(item.area_as_per_drone, 0);
  return (
    <span className="kg-search-result-areas">
      <span title="Area as per Records">
        <small>Records</small>
        {records ?? "—"}
      </span>
      <span title="Area as per Drone">
        <small>Drone</small>
        {drone ?? "—"}
      </span>
    </span>
  );
}

function PlotSearch({ variant = "hero", onSelect, autoFocus = false, placeholder }) {
  const [mode, setMode] = useState(DEFAULT_MODE);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [hint, setHint] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const listId = useId();

  const config = MODES[mode];
  const { results, hasMore, loading, error, query } = usePlotSearch(value, { mode, limit });
  const trimmed = value.trim();
  const settled = !loading && query === trimmed;
  const showPanel = open && trimmed.length > 0;
  const hasDuplicates = mode === "plot_number" && results.some((item) => item.shared_count > 1);

  // Keep the suggestion list inside the viewport so every result can be
  // reached without scrolling the page.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!showPanel || !panel) return undefined;

    const fit = () => {
      const top = panel.getBoundingClientRect().top;
      const space = window.innerHeight - top - 16;
      panel.style.maxHeight = `${Math.max(200, Math.min(430, space))}px`;
    };

    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [showPanel]);

  const resetList = () => {
    setActiveIndex(-1);
    setHint("");
    setLimit(PAGE_SIZE);
  };

  // Switching mode keeps the typed text and searches it again in the new mode;
  // focus returns to the input after the switch renders.
  const [focusRequest, setFocusRequest] = useState(0);

  useEffect(() => {
    if (focusRequest) inputRef.current?.focus();
  }, [focusRequest]);

  const switchMode = (next) => {
    if (next === mode) return;
    setMode(next);
    resetList();
    if (value.trim()) setOpen(true);
    setFocusRequest((count) => count + 1);
  };

  const choose = (item) => {
    if (!item || item.parcel_id == null) return;
    setOpen(false);
    resetList();
    const label = mode === "unit_name" ? cleanText(item.unit_name) : item.plot_number;
    setValue(variant === "compact" ? "" : label ?? "");
    inputRef.current?.blur();
    onSelect?.(item);
  };

  const explore = () => {
    if (!trimmed) {
      setHint(config.prompt);
      inputRef.current?.focus();
      return;
    }

    setOpen(true);

    if (activeIndex >= 0 && results[activeIndex]) {
      choose(results[activeIndex]);
    } else if (settled && results.length === 1) {
      choose(results[0]);
    } else if (settled && results.length > 1) {
      setHint(`${results.length}${hasMore ? "+" : ""} parcels match — choose the correct one below.`);
    } else if (settled && results.length === 0) {
      setHint("");
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      explore();
      return;
    }

    if (!results.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1));
    }
  };

  const modeButtons = Object.entries(MODES).map(([key, item]) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={mode === key}
      className={`kg-search-mode ${mode === key ? "is-active" : ""}`}
      onClick={() => switchMode(key)}
      onMouseDown={(event) => event.preventDefault()}
      title={`Search by ${item.label}`}
    >
      <Icon name={item.icon} size={variant === "hero" ? 15 : 14} />
      <span className="kg-search-mode-label">
        {variant === "hero" ? (
          <>
            <span className="kg-search-mode-prefix">Search by </span>
            {item.label}
          </>
        ) : (
          item.short
        )}
      </span>
    </button>
  ));

  return (
    <div
      className={`kg-search kg-search--${variant}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      {variant === "hero" && (
        <div className="kg-search-modes" role="tablist" aria-label="Search by">
          {modeButtons}
        </div>
      )}

      <div className={`kg-search-field ${showPanel ? "is-open" : ""}`}>
        {variant === "compact" ? (
          <div className="kg-search-modes kg-search-modes--compact" role="tablist" aria-label="Search by">
            {modeButtons}
          </div>
        ) : (
          <Icon name="search" size={22} className="kg-search-icon" />
        )}

        <input
          ref={inputRef}
          type="text"
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck="false"
          placeholder={placeholder?.[mode] ?? config.placeholder[variant]}
          role="combobox"
          aria-label={`Search by ${config.label}`}
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          className="kg-search-input"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setValue(event.target.value);
            setOpen(true);
            resetList();
          }}
          onKeyDown={handleKeyDown}
        />

        {loading && <span className="kg-spinner" aria-hidden="true" />}

        {value && !loading && (
          <button
            type="button"
            className="kg-search-clear"
            aria-label="Clear search"
            onClick={() => {
              setValue("");
              resetList();
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" size={16} />
          </button>
        )}

        {variant === "hero" ? (
          <button type="button" className="kg-btn kg-btn--primary kg-search-go" onClick={explore}>
            Explore
            <Icon name="arrowRight" size={17} />
          </button>
        ) : (
          <button
            type="button"
            className="kg-search-go-compact"
            onClick={explore}
            aria-label="Go to parcel"
            title="Go to parcel"
          >
            <Icon name="arrowRight" size={16} />
          </button>
        )}
      </div>

      {hint && !showPanel && <p className="kg-search-hint">{hint}</p>}

      {showPanel && (
        <div
          ref={panelRef}
          className="kg-search-panel"
          id={listId}
          role="listbox"
          aria-label={mode === "unit_name" ? "Matching units" : "Matching plots"}
        >
          {loading && !results.length && (
            <div className="kg-search-skeleton" aria-label="Searching">
              <span />
              <span />
              <span />
            </div>
          )}

          {!loading && error && (
            <div className="kg-search-message is-error">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          )}

          {settled && !error && results.length === 0 && (
            <div className="kg-search-message">
              <Icon name="info" size={18} />
              <span>{config.empty.replace("{q}", trimmed)}</span>
            </div>
          )}

          {results.length > 0 && (
            <>
              <div className="kg-search-panel-head">
                <span>
                  {results.length}
                  {hasMore ? "+" : ""} {mode === "unit_name" ? "parcel" : "match"}
                  {results.length === 1 && !hasMore ? "" : mode === "unit_name" ? "s" : "es"}
                </span>
                {hint ? (
                  <span className="kg-search-panel-hint">{hint}</span>
                ) : mode === "unit_name" ? (
                  <span className="kg-search-panel-hint">Each parcel of a unit is listed</span>
                ) : (
                  hasDuplicates && (
                    <span className="kg-search-panel-hint">Some plot numbers cover several parcels</span>
                  )
                )}
              </div>

              <ul className="kg-search-results">
                {results.map((item, index) => {
                  const unit = cleanText(item.unit_name);
                  const isUnit = mode === "unit_name";
                  const tags = isUnit
                    ? item.unit_parcel_count > 1
                      ? [`${item.unit_parcel_count} parcels of this unit`]
                      : []
                    : describePlotMatch(item);

                  return (
                    <li key={`${mode}-${item.lookup_id ?? "x"}-${item.parcel_id}`}>
                      <button
                        type="button"
                        id={`${listId}-${index}`}
                        role="option"
                        aria-selected={activeIndex === index}
                        className={`kg-search-result ${activeIndex === index ? "is-active" : ""}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(item)}
                      >
                        <span className="kg-search-result-icon">
                          <Icon name={isUnit ? "building" : "parcel"} size={17} />
                        </span>

                        <span className="kg-search-result-main">
                          {isUnit ? (
                            <>
                              <strong>{unit}</strong>
                              <span>
                                Plot {cleanText(item.plot_number) ?? "not recorded"}
                              </span>
                            </>
                          ) : (
                            <>
                              <strong>{item.plot_number}</strong>
                              <span className={unit ? "" : "is-muted"}>
                                {unit ?? "Unit not recorded"}
                              </span>
                            </>
                          )}
                          {tags.length > 0 && (
                            <span className="kg-search-result-tags">
                              {tags.map((tag) => (
                                <em key={tag}>{tag}</em>
                              ))}
                            </span>
                          )}
                        </span>

                        <ResultAreas item={item} />
                      </button>
                    </li>
                  );
                })}
              </ul>

              {hasMore && limit < MAX_RESULTS && (
                <button
                  type="button"
                  className="kg-search-more"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setLimit((current) => Math.min(current + PAGE_SIZE, MAX_RESULTS))}
                >
                  Show more results
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default PlotSearch;
