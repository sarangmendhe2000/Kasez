
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import Brand from "../components/Brand";
import Icon from "../components/Icon";
import { getParcelReport } from "../lib/api";
import { mapPath } from "../lib/routes";
import { NOT_AVAILABLE } from "../lib/format";
import {
  LEASE_FIELDS,
  LOA_FIELDS,
  PRIMARY_FIELDS,
  displayField,
  formatField,
} from "../lib/parcelFields";
import "./ParcelReport.css";

// Parcel information report. Shows only the client-specified attributes
// (see lib/parcelFields.js), with the primary four in the same order as the
// map popup, followed by possession/lease and Letter of Allotment details.

function FieldList({ fields, report }) {
  return (
    <dl className="rp-fields">
      {fields.map((field) => {
        const value = formatField(field, report[field.key]);
        return (
          <div key={field.key} className="rp-field">
            <dt>
              <Icon name={field.icon} size={15} />
              {field.label}
            </dt>
            <dd className={value == null ? "is-missing" : ""}>{value ?? NOT_AVAILABLE}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function Section({ index, title, children }) {
  return (
    <section className="rp-section" style={{ animationDelay: `${index * 80}ms` }}>
      <h2 className="rp-section-title">
        <span>{String(index).padStart(2, "0")}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function ParcelReport() {
  const { parcelId: featureId } = useParams();
  const [state, setState] = useState({ id: null, report: null, error: "" });

  useEffect(() => {
    const controller = new AbortController();

    getParcelReport(featureId, { signal: controller.signal })
      .then((report) => setState({ id: featureId, report, error: "" }))
      .catch((error) => {
        if (error.name === "AbortError") return;
        setState({
          id: featureId,
          report: null,
          error:
            error.status === 422
              ? "This link does not point to a valid parcel feature."
              : error.message || "Unable to load the parcel report.",
        });
      });

    return () => controller.abort();
  }, [featureId]);

  const generatedOn = useMemo(
    () =>
      new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }),
    [],
  );

  if (state.id !== featureId) {
    return (
      <div className="rp-page">
        <div className="rp-state">
          <span className="kg-spinner" />
          Preparing parcel report…
        </div>
      </div>
    );
  }

  if (state.error) {
    return (
      <div className="rp-page">
        <div className="rp-state rp-state--error">
          <Icon name="alert" size={28} />
          <h1>Report unavailable</h1>
          <p>{state.error}</p>
          <Link to="/" className="kg-btn kg-btn--primary">
            Return to search
          </Link>
        </div>
      </div>
    );
  }

  const { report } = state;
  const [unitField, plotField] = PRIMARY_FIELDS;

  return (
    <div className="rp-page">
      <div className="rp-toolbar">
        <div className="rp-toolbar-inner">
          <Link to={mapPath(report.parcel_id)} className="kg-btn kg-btn--ghost">
            <Icon name="arrowLeft" size={16} />
            <span>Back to map</span>
          </Link>
          <button type="button" className="kg-btn kg-btn--primary" onClick={() => window.print()}>
            <Icon name="printer" size={16} />
            <span>Print / Save as PDF</span>
          </button>
        </div>
      </div>

      <article className="rp-sheet">
        {/* A. Report heading */}
        <header className="rp-header">
          <div className="rp-header-band">
            <Brand compact inverse />
            <span className="rp-header-generated">Generated {generatedOn}</span>
          </div>

          <div className="rp-header-body">
            <p className="rp-kicker">Kandla GIS</p>
            <h1>Parcel Information Report</h1>

            <dl className="rp-identity">
              <div>
                <dt>{unitField.label}</dt>
                <dd>{displayField(unitField, report)}</dd>
              </div>
              <div>
                <dt>{plotField.label}</dt>
                <dd>{displayField(plotField, report)}</dd>
              </div>
              <div>
                <dt>Report date</dt>
                <dd>{generatedOn}</dd>
              </div>
            </dl>
          </div>
        </header>

        {/* B. Primary parcel information — client-specified order */}
        <Section index={1} title="Primary Parcel Information">
          <dl className="rp-primary">
            {PRIMARY_FIELDS.map((field) => {
              const value = formatField(field, report[field.key]);
              return (
                <div key={field.key} className={`rp-primary-card rp-primary-card--${field.key}`}>
                  <dt>
                    <Icon name={field.icon} size={16} />
                    {field.label}
                  </dt>
                  <dd className={value == null ? "is-missing" : ""}>{value ?? NOT_AVAILABLE}</dd>
                </div>
              );
            })}
          </dl>
        </Section>

        {/* C. Possession and lease */}
        <Section index={2} title="Possession and Lease Information">
          <FieldList fields={LEASE_FIELDS} report={report} />
        </Section>

        {/* D. Letter of Allotment */}
        <Section index={3} title="Letter of Allotment Information">
          <FieldList fields={LOA_FIELDS} report={report} />
        </Section>

        <footer className="rp-footer">
          <span>Kandla GIS · Parcel Information Report</span>
          <span>
            Source record {report.parcel_id} · Generated {generatedOn}
          </span>
        </footer>
      </article>
    </div>
  );
}

export default ParcelReport;
