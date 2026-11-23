import { useEffect, useRef } from "react";
import { ImageOverlay, Pane, TileLayer } from "react-leaflet";

import {
  ORTHOPHOTO_BOUNDS,
  ORTHOPHOTO_MAX_NATIVE_ZOOM,
  ORTHOPHOTO_MIN_NATIVE_ZOOM,
  ORTHOPHOTO_PREVIEW_URL,
  ORTHOPHOTO_TILE_OPTIONS,
  ORTHOPHOTO_TILE_URL,
} from "../../config";

// The KASEZ orthophoto in two layers:
//  1. A single low-resolution image of the whole survey (same raster,
//     rendered in Web Mercator over the exact survey bounds) in a pane below
//     the tiles, so real aerial imagery is visible as soon as the map opens.
//  2. The detailed 512 px tiles, which fade in over it as they arrive.
// Loading state comes from Leaflet's own tile events, never from a timer.
function OrthophotoLayer({ onStatus, retryKey }) {
  const tileRef = useRef(null);
  const errorsRef = useRef(0);
  const onStatusRef = useRef(onStatus);

  useEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);

  // Retry: re-request every tile in the current view.
  useEffect(() => {
    if (retryKey > 0) tileRef.current?.redraw();
  }, [retryKey]);

  const handlers = {
    // A new set of tiles for the current view has started loading.
    loading: () => {
      errorsRef.current = 0;
      onStatusRef.current?.({ state: "loading", errors: 0 });
    },
    tileerror: () => {
      errorsRef.current += 1;
    },
    // Leaflet fires "load" once no tile of the current view is pending,
    // so tiles from an earlier position cannot mark this view as ready.
    load: () => {
      const errors = errorsRef.current;
      onStatusRef.current?.({ state: errors ? "error" : "ready", errors });
    },
  };

  return (
    <>
      <Pane name="ortho-preview" style={{ zIndex: 150 }}>
        <ImageOverlay
          url={ORTHOPHOTO_PREVIEW_URL}
          bounds={ORTHOPHOTO_BOUNDS}
          className="kg-ortho-preview"
          interactive={false}
        />
      </Pane>

      <TileLayer
        ref={tileRef}
        url={ORTHOPHOTO_TILE_URL}
        {...ORTHOPHOTO_TILE_OPTIONS}
        className="kg-ortho-tiles"
        attribution="KASEZ drone orthophoto"
        bounds={ORTHOPHOTO_BOUNDS}
        minNativeZoom={ORTHOPHOTO_MIN_NATIVE_ZOOM}
        maxNativeZoom={ORTHOPHOTO_MAX_NATIVE_ZOOM}
        maxZoom={21}
        zIndex={2}
        eventHandlers={handlers}
      />
    </>
  );
}

export default OrthophotoLayer;
