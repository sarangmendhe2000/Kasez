import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";

import { resolveLegacyFeature } from "../lib/api";
import { mapPath, reportPath } from "../lib/routes";
import MapPage from "./MapPage";
import "./ParcelReport.css";

// Older URLs used the previous table's numeric feature_pk:
//   /map/plot/source-3   and   /report/plot/3
// They are redirected to the parcel's id-based URL. Other /map/plot/ links
// (the original kandla_parcels demo ids) are still shown by MapPage.
function useLegacyTarget(featurePk) {
  const [state, setState] = useState({ pk: null, id: null, failed: false });

  useEffect(() => {
    if (featurePk == null) return undefined;
    const controller = new AbortController();
    resolveLegacyFeature(featurePk, { signal: controller.signal })
      .then((id) => setState({ pk: featurePk, id: id?.trim() || null, failed: !id }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ pk: featurePk, id: null, failed: true });
      });
    return () => controller.abort();
  }, [featurePk]);

  return state.pk === featurePk ? state : { id: null, failed: false };
}

function Resolving({ failed }) {
  return (
    <div className="rp-state" style={{ margin: "18vh auto 0" }}>
      {failed ? (
        <>
          <strong>This link is no longer valid.</strong>
          <Link to="/" className="kg-btn kg-btn--primary">
            Search for a plot
          </Link>
        </>
      ) : (
        <>
          <span className="kg-spinner" />
          Opening parcel…
        </>
      )}
    </div>
  );
}

export function LegacyMapRedirect() {
  const { plotId } = useParams();
  const featurePk = plotId?.startsWith("source-") ? plotId.slice("source-".length) : null;
  const { id, failed } = useLegacyTarget(featurePk);

  if (featurePk == null) return <MapPage />;
  if (id) return <Navigate to={mapPath(id)} replace />;
  return <Resolving failed={failed} />;
}

export function LegacyReportRedirect() {
  const { featureId } = useParams();
  const { id, failed } = useLegacyTarget(featureId);

  if (id) return <Navigate to={reportPath(id)} replace />;
  return <Resolving failed={failed} />;
}
