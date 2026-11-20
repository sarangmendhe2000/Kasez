import { Popup } from "react-leaflet";

import Icon from "../Icon";
import { NOT_AVAILABLE } from "../../lib/format";
import { PRIMARY_FIELDS, formatField } from "../../lib/parcelFields";

// Information card for any clicked parcel (selected or surrounding).
// Shows the four client attributes in the client's required order:
// Name of Unit, Plot Number, Area as per Records, Area as per Drone.
function ParcelPopup({ parcel, position, isSelected, onClose, onOpenReport, onSelect }) {
  return (
    <Popup
      position={position}
      className="kg-popup"
      maxWidth={320}
      minWidth={260}
      autoPanPadding={[24, 84]}
      closeButton={false}
      eventHandlers={{ remove: onClose }}
    >
      <article className="kg-popup-card">
        <header className="kg-popup-head">
          <span className={`kg-popup-badge ${isSelected ? "is-selected" : ""}`}>
            <Icon name="parcel" size={13} />
            Parcel information
          </span>
          <button type="button" className="kg-popup-close" onClick={onClose} aria-label="Close">
            <Icon name="close" size={16} />
          </button>
        </header>

        <dl className="kg-popup-fields">
          {PRIMARY_FIELDS.map((field) => {
            const value = formatField(field, parcel[field.key]);
            return (
              <div key={field.key} className={`kg-popup-field kg-popup-field--${field.key}`}>
                <dt>
                  <Icon name={field.icon} size={13} />
                  {field.label}
                </dt>
                <dd className={value == null ? "is-missing" : ""}>{value ?? NOT_AVAILABLE}</dd>
              </div>
            );
          })}
        </dl>

        <footer className="kg-popup-actions">
          <button type="button" className="kg-btn kg-btn--primary" onClick={onOpenReport}>
            <Icon name="file" size={16} />
            View full report
          </button>
          {!isSelected && (
            <button type="button" className="kg-btn kg-btn--ghost" onClick={onSelect}>
              Select
            </button>
          )}
        </footer>
      </article>
    </Popup>
  );
}

export default ParcelPopup;
