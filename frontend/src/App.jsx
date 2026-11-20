
import { Routes, Route } from "react-router-dom";

import Home from "./pages/Home";
import { LegacyMapRedirect, LegacyReportRedirect } from "./pages/LegacyRedirect";
import MapPage from "./pages/MapPage";
import ParcelReport from "./pages/ParcelReport";

function App() {
  return (
    <Routes>
      {/* Kandla GIS landing page */}
      <Route path="/" element={<Home />} />

      {/* Full parcel layout without a selected plot */}
      <Route path="/map" element={<MapPage />} />

      {/* Interactive parcel map (parcel id from the 19-11-2026 data) */}
      <Route path="/map/parcel/:parcelId" element={<MapPage />} />

      {/* Full parcel report */}
      <Route path="/report/parcel/:parcelId" element={<ParcelReport />} />

      {/* Older links: redirected to the id-based URLs */}
      <Route path="/map/plot/:plotId" element={<LegacyMapRedirect />} />
      <Route path="/report/plot/:featureId" element={<LegacyReportRedirect />} />
    </Routes>
  );
}

export default App;
