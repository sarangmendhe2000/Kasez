// App URLs for a parcel, keyed by its parcel_id (source id, e.g. "plots_no.4").

export const mapPath = (parcelId) => `/map/parcel/${encodeURIComponent(parcelId)}`;

export const reportPath = (parcelId) => `/report/parcel/${encodeURIComponent(parcelId)}`;
