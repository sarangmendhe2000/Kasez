
import { Routes, Route } from "react-router-dom";

import Home from "./pages/Home";
import MapPage from "./pages/MapPage";
import ParcelReport from "./pages/ParcelReport";

function App() {
  return (
    <Routes>
      {/* Kandla GIS landing page */}
      <Route path="/" element={<Home />} />

      {/* Interactive parcel map */}
      <Route
        path="/map/plot/:plotId"
        element={<MapPage />}
      />

      {/* Full parcel report */}
      <Route
        path="/report/plot/:featureId"
        element={<ParcelReport />}
      />
    </Routes>
  );
}

export default App;
