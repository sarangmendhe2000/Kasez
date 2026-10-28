
from sqlalchemy import Column, String, Numeric
from geoalchemy2 import Geometry

from app.database import Base


class KandlaParcel(Base):
    __tablename__ = "kandla_parcels"
    __table_args__ = {"schema": "public"}

    id = Column(String, primary_key=True)
    plot_number = Column("Plot_numbe", String)
    area_sq_m = Column("Area_SQ_M", Numeric)
    area_sqm = Column("Area_SQM", Numeric)

    geom = Column(
        Geometry("MULTIPOLYGON", srid=4326)
    )
