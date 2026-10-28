
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

const API_BASE = "http://127.0.0.1:8000";

function ParcelReport() {
  const { featureId } = useParams();

  const [plot, setPlot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadReport() {
      setLoading(true);
      setError("");
      setPlot(null);

      try {
        const response = await fetch(
          `${API_BASE}/source-parcels/${encodeURIComponent(featureId)}`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error(
            response.status === 404
              ? "Parcel not found."
              : `Unable to load report (${response.status}).`
          );
        }

        const data = await response.json();
        setPlot(data);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message || "Unable to load parcel report.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadReport();

    return () => controller.abort();
  }, [featureId]);

  if (loading) {
    return <main style={styles.message}>Loading parcel report...</main>;
  }

  if (error) {
    return (
      <main style={styles.message}>
        <h2>Unable to load report</h2>
        <p>{error}</p>
        <Link to="/">Return to Home</Link>
      </main>
    );
  }

  const area = plot.area_sq_m ?? plot.area_sqm;

  const details = [
    ["Feature ID", plot.feature_pk ?? plot.id],
    ["Plot Number", plot.plot_number],
    ["Unit / Company", plot.unit_name],
    [
      "Area",
      area == null
        ? null
        : `${Number(area).toLocaleString("en-IN", {
            maximumFractionDigits: 2,
          })} m²`,
    ],
  ];

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <Link to="/" style={styles.backLink}>
          ← Back to Home
        </Link>

        <span style={styles.brand}>KANDLA GIS</span>
      </header>

      <section style={styles.content}>
        <div style={styles.eyebrow}>LAND INTELLIGENCE</div>

        <h1 style={styles.title}>Parcel Report</h1>

        <p style={styles.subtitle}>
          Parcel information retrieved from the Kandla GIS database.
        </p>

        <section style={styles.card}>
          <h2 style={styles.sectionTitle}>Parcel Overview</h2>

          <div style={styles.grid}>
            {details.map(([label, value]) => (
              <div style={styles.detail} key={label}>
                <span style={styles.label}>{label}</span>
                <strong style={styles.value}>
                  {value == null || value === ""
                    ? "Not available"
                    : String(value)}
                </strong>
              </div>
            ))}
          </div>
        </section>

        <p style={styles.note}>
          This report currently displays available parcel attributes.
          Land-use regulations, restrictions, and compliance findings
          will require additional verified GIS layers and rule data.
        </p>

        <button
          type="button"
          style={styles.printButton}
          onClick={() => window.print()}
        >
          Print / Save as PDF
        </button>
      </section>
    </main>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "#f1f4ef",
    color: "#293c37",
    fontFamily: "Inter, Arial, sans-serif",
  },
  header: {
    height: 62,
    padding: "0 5%",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    background: "#ffffff",
    borderBottom: "1px solid #dce4dd",
  },
  backLink: {
    color: "#527d70",
    textDecoration: "none",
    fontSize: 14,
    fontWeight: 600,
  },
  brand: {
    fontWeight: 800,
    letterSpacing: 1.2,
  },
  content: {
    width: "min(900px, 90%)",
    margin: "48px auto",
  },
  eyebrow: {
    color: "#628b7c",
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: 700,
  },
  title: {
    margin: "10px 0",
    fontSize: 34,
  },
  subtitle: {
    color: "#708079",
    lineHeight: 1.6,
  },
  card: {
    marginTop: 28,
    padding: 26,
    border: "1px solid #dce5dc",
    borderRadius: 16,
    background: "#ffffff",
    boxShadow: "0 6px 22px rgba(40, 65, 52, 0.06)",
  },
  sectionTitle: {
    marginTop: 0,
    fontSize: 19,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
    gap: 22,
  },
  detail: {
    display: "flex",
    flexDirection: "column",
    gap: 7,
    overflowWrap: "anywhere",
  },
  label: {
    color: "#718078",
    fontSize: 12,
  },
  value: {
    fontSize: 15,
  },
  note: {
    marginTop: 22,
    color: "#66776e",
    fontSize: 13,
    lineHeight: 1.7,
  },
  printButton: {
    marginTop: 14,
    padding: "11px 18px",
    border: "none",
    borderRadius: 9,
    background: "#557f72",
    color: "#ffffff",
    fontWeight: 700,
    cursor: "pointer",
  },
  message: {
    padding: 40,
    color: "#293c37",
    fontFamily: "Arial, sans-serif",
  },
};

export default ParcelReport;
