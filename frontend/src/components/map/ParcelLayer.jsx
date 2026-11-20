import { useEffect, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";

import { cleanText } from "../../lib/format";

// Renders every source parcel once with Leaflet, then reflects the
// normal / hover / selected / active states by toggling CSS classes on the
// SVG paths. Styling lives in MapPage.css so state changes can transition.
function ParcelLayer({ data, selectedPk, activePk, visible, onActivate }) {
  const map = useMap();
  const groupRef = useRef(null);
  const layersRef = useRef(new Map());
  const onActivateRef = useRef(onActivate);

  useEffect(() => {
    onActivateRef.current = onActivate;
  }, [onActivate]);

  // Build the layer once per dataset.
  useEffect(() => {
    if (!data) return undefined;

    const layers = layersRef.current;

    const group = L.geoJSON(data, {
      className: "kg-parcel",
      bubblingMouseEvents: false,
      onEachFeature: (feature, layer) => {
        const pk = feature.properties.parcel_id;
        layers.set(pk, layer);

        const label = cleanText(feature.properties.plot_number);
        if (label) {
          layer.bindTooltip(label, {
            sticky: true,
            direction: "top",
            offset: [0, -10],
            className: "kg-parcel-tooltip",
          });
        }

        layer.on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          onActivateRef.current?.(pk, event.latlng);
        });
        layer.on("mouseover", () => layer.getElement()?.classList.add("is-hover"));
        layer.on("mouseout", () => layer.getElement()?.classList.remove("is-hover"));
      },
    });

    groupRef.current = group;

    return () => {
      group.remove();
      layers.clear();
      groupRef.current = null;
    };
  }, [data]);

  // Show / hide.
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    if (visible) group.addTo(map);
    else group.remove();
  }, [visible, map, data]);

  // Reflect selection state.
  useEffect(() => {
    if (!visible) return;

    layersRef.current.forEach((layer, pk) => {
      const element = layer.getElement();
      if (!element) return;
      element.classList.toggle("is-selected", pk === selectedPk);
      element.classList.toggle("is-active", pk === activePk && pk !== selectedPk);
      element.classList.toggle("is-dimmed", selectedPk != null && pk !== selectedPk && pk !== activePk);
    });

    // Keep the emphasised parcels drawn on top.
    layersRef.current.get(activePk)?.bringToFront();
    layersRef.current.get(selectedPk)?.bringToFront();
  }, [selectedPk, activePk, visible, data]);

  return null;
}

export default ParcelLayer;
