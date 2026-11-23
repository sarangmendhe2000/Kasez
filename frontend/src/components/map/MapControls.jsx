import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";

import Icon from "../Icon";

function ControlButton({ icon, label, onClick, disabled, pressed }) {
  return (
    <button
      type="button"
      className={`kg-map-control ${pressed ? "is-pressed" : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
    >
      <Icon name={icon} size={18} />
    </button>
  );
}

function MapControls({ layers, onToggleLayer, onFitSelected, onFitAll, hasSelection }) {
  const map = useMap();
  const rootRef = useRef(null);
  const [layersOpen, setLayersOpen] = useState(false);

  // Clicks and scrolls on the controls must not reach the map.
  useEffect(() => {
    if (!rootRef.current) return;
    L.DomEvent.disableClickPropagation(rootRef.current);
    L.DomEvent.disableScrollPropagation(rootRef.current);
  }, []);

  return (
    <div className="kg-map-controls" ref={rootRef}>
      <div className="kg-map-control-group">
        <ControlButton icon="plus" label="Zoom in" onClick={() => map.zoomIn()} />
        <ControlButton icon="minus" label="Zoom out" onClick={() => map.zoomOut()} />
      </div>

      <div className="kg-map-control-group">
        <ControlButton
          icon="target"
          label="Zoom to selected plot"
          onClick={onFitSelected}
          disabled={!hasSelection}
        />
        <ControlButton icon="expand" label="Show full parcel layout" onClick={onFitAll} />
      </div>

      <div className="kg-map-control-group kg-map-layers">
        <ControlButton
          icon="layers"
          label="Map layers"
          pressed={layersOpen}
          onClick={() => setLayersOpen((open) => !open)}
        />

        {layersOpen && (
          <div className="kg-map-layers-panel" role="group" aria-label="Map layers">
            <p>Layers</p>
            {layers.map((layer) => (
              <label key={layer.id} className="kg-map-layer-option">
                <input
                  type="checkbox"
                  checked={layer.visible}
                  onChange={() => onToggleLayer(layer.id)}
                />
                <span className={`kg-map-layer-swatch kg-map-layer-swatch--${layer.id}`} />
                <span>
                  {layer.label}
                  <small>{layer.note}</small>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default MapControls;
