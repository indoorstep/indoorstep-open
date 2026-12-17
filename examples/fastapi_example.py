"""
FastAPI integration example for IndoorStep (zero external geocoding APIs!).
Run with: pip install fastapi uvicorn && uvicorn fastapi_example:app --reload
"""
from typing import Optional
from fastapi import FastAPI, HTTPException, Query
import sys, os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "packages", "python")))
import indoorstep as cp

app = FastAPI(title="IndoorStep FastAPI Integration Demo", version="1.0.0")


@app.get("/locate")
def locate(lat: float, lon: float, floor: str = "", spot: str = "", checked_floor: bool = False):
    return cp.encode(lat, lon, floor=floor, spot=spot, checked_floor=checked_floor)


@app.get("/resolve/{code:path}")
def resolve(code: str, ref_lat: Optional[float] = Query(None), ref_lon: Optional[float] = Query(None)):
    v = cp.validate(code, ref_lat=ref_lat, ref_lon=ref_lon)
    if not v["valid"]:
        raise HTTPException(
            status_code=422,
            detail={
                "error": v["reason"],
                "did_you_mean": v.get("corrections", []),
            },
        )
    return cp.decode(code)
