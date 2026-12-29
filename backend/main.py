import json
import os
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from typing import List, Optional
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from analytics import compute_outlet_intelligence, get_manager_dashboard, haversine_meters
from database import get_connection, init_db
from ingest import DATA_DIR, ingest_all, load_config


def ensure_seeded():
    init_db()
    conn = get_connection()
    count = conn.execute("SELECT COUNT(*) FROM outlets").fetchone()[0]
    conn.close()
    if count == 0:
        ingest_all()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_seeded()
    yield


app = FastAPI(title="BDM Copilot API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChecklistItem(BaseModel):
    item: str
    done: bool


class VisitCheckInRequest(BaseModel):
    bdm_code: str
    outlet_code: str
    verification_method: str
    verification_proof: Optional[str] = None
    duration_mins: float = 12.0
    purpose: str = "Routine Visit"
    checklist: List[ChecklistItem]
    remarks: Optional[str] = ""
    owner_summary_sent: bool = True
    language: str = "en"
    checkin_lat: Optional[float] = None
    checkin_lon: Optional[float] = None


class OutletLocationRequest(BaseModel):
    latitude: float
    longitude: float


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/bdms")
def list_bdms():
    conn = get_connection()
    rows = [dict(r) for r in conn.execute("SELECT * FROM bdms ORDER BY bdm_code").fetchall()]
    conn.close()
    return rows


@app.get("/api/bdm/{bdm_code}/beat")
def get_bdm_beat(bdm_code: str, health_filter: Optional[str] = None):
    conn = get_connection()
    bdm = conn.execute("SELECT * FROM bdms WHERE bdm_code = ?", (bdm_code,)).fetchone()
    conn.close()
    if not bdm:
        raise HTTPException(status_code=404, detail="BDM not found")

    bdm = dict(bdm)
    outlets, _ = compute_outlet_intelligence()
    territory_outlets = [o for o in outlets if o["town"].lower() == bdm["territory"].lower()]

    summary = {
        "total": len(territory_outlets),
        "slipping": sum(1 for o in territory_outlets if o["health"] == "Slipping"),
        "dormant": sum(1 for o in territory_outlets if o["health"] == "Dormant"),
        "steady": sum(1 for o in territory_outlets if o["health"] == "Steady"),
    }

    if health_filter and health_filter != "All":
        territory_outlets = [o for o in territory_outlets if o["health"] == health_filter]

    territory_outlets.sort(key=lambda x: x["priority_score"], reverse=True)

    return {
        "bdm": bdm,
        "summary": summary,
        "beat": territory_outlets,
    }


@app.get("/api/outlet/{outlet_code}/brief")
def get_outlet_brief(outlet_code: str):
    outlets, _ = compute_outlet_intelligence()
    match = next((o for o in outlets if o["outlet_code"] == outlet_code), None)
    if not match:
        raise HTTPException(status_code=404, detail="Outlet not found")

    conn = get_connection()
    recent_visits = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM visits WHERE outlet_code = ? ORDER BY visit_date DESC, check_in DESC LIMIT 8",
            (outlet_code,),
        ).fetchall()
    ]
    conn.close()

    return {**match, "recent_visits": recent_visits}


@app.patch("/api/outlet/{outlet_code}/location")
def update_outlet_location(outlet_code: str, payload: OutletLocationRequest):
    conn = get_connection()
    outlet = conn.execute("SELECT * FROM outlets WHERE outlet_code = ?", (outlet_code,)).fetchone()
    if not outlet:
        conn.close()
        raise HTTPException(status_code=404, detail="Outlet not found")

    gaps = []
    if outlet["data_gaps"]:
        try:
            gaps = [g for g in json.loads(outlet["data_gaps"]) if g != "missing_gps"]
        except Exception:
            gaps = []

    conn.execute(
        "UPDATE outlets SET latitude = ?, longitude = ?, data_gaps = ? WHERE outlet_code = ?",
        (round(payload.latitude, 6), round(payload.longitude, 6), json.dumps(gaps), outlet_code),
    )
    conn.commit()
    conn.close()

    return {
        "outlet_code": outlet_code,
        "latitude": round(payload.latitude, 6),
        "longitude": round(payload.longitude, 6),
        "data_gaps": gaps,
    }


@app.post("/api/visits/checkin")
def submit_visit(payload: VisitCheckInRequest):
    conn = get_connection()
    bdm = conn.execute("SELECT * FROM bdms WHERE bdm_code = ?", (payload.bdm_code,)).fetchone()
    outlet = conn.execute("SELECT * FROM outlets WHERE outlet_code = ?", (payload.outlet_code,)).fetchone()
    if not bdm or not outlet:
        conn.close()
        raise HTTPException(status_code=404, detail="Invalid BDM or Outlet code")

    thresholds = load_config("thresholds.json")
    geofence_limit = thresholds.get("soft_geofence_radius_meters", 200)

    gps_distance_m = None
    if payload.checkin_lat is None or payload.checkin_lon is None:
        geofence_status = "not_captured"
    elif outlet["latitude"] is None or outlet["longitude"] is None:
        geofence_status = "no_outlet_gps"
    else:
        gps_distance_m = round(
            haversine_meters(outlet["latitude"], outlet["longitude"], payload.checkin_lat, payload.checkin_lon),
            1,
        )
        geofence_status = "in_zone" if gps_distance_m <= geofence_limit else "out_of_zone"

    now = datetime.now()
    visit_id = f"APP-{uuid.uuid4().hex[:8].upper()}"
    done_items = [c.item for c in payload.checklist if c.done]

    conn.execute(
        """
        INSERT INTO visits (
            visit_id, bdm_code, bdm_name, outlet_code, outlet_name,
            visit_date, check_in, duration_mins, purpose, remarks,
            verification_method, verification_proof, checklist_json,
            owner_summary_sent, source,
            checkin_lat, checkin_lon, gps_distance_m, geofence_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'app', ?, ?, ?, ?)
        """,
        (
            visit_id,
            bdm["bdm_code"],
            bdm["name"],
            outlet["outlet_code"],
            outlet["outlet_name"],
            now.strftime("%Y-%m-%d"),
            now.strftime("%H:%M"),
            payload.duration_mins,
            payload.purpose,
            payload.remarks,
            payload.verification_method,
            payload.verification_proof,
            json.dumps([c.model_dump() for c in payload.checklist]),
            1 if payload.owner_summary_sent else 0,
            payload.checkin_lat,
            payload.checkin_lon,
            gps_distance_m,
            geofence_status,
        ),
    )
    conn.commit()
    conn.close()

    if payload.language == "ta":
        summary_msg = (
            f"வணக்கம் {outlet['owner_name'] or outlet['outlet_name']}, "
            f"இன்று ({now.strftime('%d/%m/%Y')}) {bdm['name']} நேரில் சந்தித்த சுருக்கம்: "
            f"{len(done_items)}/{len(payload.checklist)} முக்கிய அம்சங்கள் பேசப்பட்டன. "
            f"குறிப்பு: {payload.remarks or 'அடுத்த ஆர்டர் உறுதி செய்யப்பட்டது'}."
        )
    else:
        summary_msg = (
            f"Hi {outlet['owner_name'] or outlet['outlet_name']}, "
            f"summary of today's visit ({now.strftime('%d/%m/%Y')}) by {bdm['name']}: "
            f"Completed {len(done_items)}/{len(payload.checklist)} checklist items. "
            f"Notes: {payload.remarks or 'Next order & support aligned'}."
        )

    return {
        "visit_id": visit_id,
        "status": "saved",
        "whatsapp_summary": summary_msg,
        "gps_distance_m": gps_distance_m,
        "geofence_status": geofence_status,
    }


@app.get("/api/manager/dashboard")
def manager_dashboard():
    return get_manager_dashboard()


@app.post("/api/admin/reload")
def reload_data():
    counts = ingest_all()
    return {"status": "reloaded", "counts": counts}


@app.post("/api/admin/upload/{file_key}")
async def upload_csv(file_key: str, file: UploadFile = File(...)):
    valid_map = {
        "bdms": "bdms.csv",
        "outlets": "outlets.csv",
        "billing": "billing-monthly.csv",
        "visits": "visit-log.csv",
    }
    if file_key not in valid_map:
        raise HTTPException(status_code=400, detail="Invalid file_key")

    if os.environ.get("VERCEL"):
        raise HTTPException(
            status_code=501,
            detail="CSV file uploads write to local disk and are disabled in the serverless Vercel demo. Run locally or via Docker to swap CSVs.",
        )

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    target = DATA_DIR / valid_map[file_key]
    content = await file.read()
    target.write_bytes(content)
    counts = ingest_all()
    return {"status": "uploaded_and_reloaded", "file": valid_map[file_key], "counts": counts}