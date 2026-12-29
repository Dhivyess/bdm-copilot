# BDM Copilot

A BDM-first field sales companion for an Apple iPhone distributor operating across Tamil Nadu, built so that management visibility and visit trust emerge naturally from the BDM's daily counter workflow.

## Live Demo
- **Portal:** https://bdm-copilot.vercel.app/
- **BDM Field App:** https://bdm-copilot.vercel.app/bdm
- **Manager Dashboard:** https://bdm-copilot.vercel.app/manager
- **Direct Territory Example (Madurai):** https://bdm-copilot.vercel.app/bdm?bdm=BDM002
- **GitHub Repo:** https://github.com/Dhivyess/bdm-copilot

> **Note on Vercel Demo Storage:** On Vercel serverless, SQLite runs in ephemeral `/tmp/bdm_copilot.db` and automatically re-seeds from `data/*.csv` on cold starts. Local CSV file uploads return `501` on Vercel and work when running locally or via Docker.

---

## Quick Start (Runs in Under 5 Minutes)

### Option A — Docker (Recommended on any clean machine)
```bash
docker compose up --build
```
Then open:
- Portal: http://localhost:5173
- BDM Field App: http://localhost:5173/bdm
- Manager Dashboard: http://localhost:5173/manager
- FastAPI Docs: http://localhost:8000/docs

### Option B — One-Command Local Script
- **Windows:** `start.bat`
- **macOS / Linux:** `./start.sh`

Both scripts create `backend/.venv`, install dependencies, and start FastAPI (`8000`) + Vite (`5173`).

---

## Two Separate Interfaces

1. **BDM Field App (`/bdm`)** — Mobile-first view for the 12 BDMs:
   - Territory beat prioritised by **Slipping**, **Dormant**, and **Steady** health score (filterable and searchable).
   - Direct shareable territory URLs (e.g. `/bdm?bdm=BDM002`).
   - Pre-visit counter brief with 6-month billing trend, MoM change, credit terms, last visit context, data gaps, and shared-wall warnings.
   - Contextual check-in via **Counter QR scan** or **shop/invoice photo**, plus optional **soft GPS geofence** check (200 m radius) and one-tap **Save Outlet GPS** (`PATCH /api/outlet/{code}/location`) for outlets missing coordinates.
   - Outlet-type-specific checklist (**max 5 items**, loaded from `config/checklists.json`).
   - Quick-chip remarks, optional voice note capture (EN / Tamil), and a **WhatsApp-ready owner summary** in English or Tamil.

2. **Manager Dashboard (`/manager`)** — Desktop view for visibility and visit trust:
   - KPI snapshot across all **820** outlets: **279** active billers in `2026-07` (down from **457** in `2026-02` — silent churn radar), **528** dormant, **90** slipping, **40** shared-wall outlets.
   - 6-month revenue & active-outlet trend charts.
   - BDM Territory Scorecard where each BDM links directly to their `/bdm?bdm=...` beat view.
   - Top reported blockers extracted from visit remarks.
   - Visit Trust & Anomaly Feed flagging **high daily volume** (>12/day), **rapid-fire check-ins** (<5 min gap), and **unverified legacy visits to shared-wall outlets** (**348** flags total).
   - Live CSV reload / swap controls (available locally and in Docker).

---

## Data Cleanup & Real-Row Example (`OA0099` vs `OA0818`)

The supplied CSVs contain realistic messiness that `backend/ingest.py` normalises at load time:
- **Town aliases** (`config/aliases.json`): `Madras → Chennai`, `Nellai → Tirunelveli`, `Tiruppur → Tirupur`, `Tiruchirappalli → Trichy`, `Kovai / Cbe → Coimbatore`, `Mdu → Madurai`, `Tanjore → Thanjavur`. Without `cbe`, `mdu`, and `tanjore`, 62 outlets were invisible to their BDM.
- **Invalid phone values:** `"0"` and `<10`-digit values are normalised to `null` and flagged in `data_gaps` as `missing_phone` (cleaned 32 outlets and `BDM004`).
- **Mixed date formats & credit terms:** Normalises `DD/MM/YYYY`, `YYYY-MM-DD`, and `DD-Mon-YY` dates, plus `COD` / `Cash` / `30 days` credit terms.
- **Shared-wall detection (`OA0099`):** In Madurai (`BDM002`), **`OA0099`** and **`OA0818`** are both named **`Selvam Agencies`** and sit at **0.0 m** distance on GPS. The BDM brief flags the shared-wall cluster so GPS alone is never trusted as proof — the BDM verifies the specific counter with QR scan or photo, while the Manager Anomaly Feed flags all 24 legacy unverified visits to Madurai shared-wall outlets.

---

## Assumptions

All thresholds are configurable in `config/thresholds.json`:
- **Slipping outlet:** ≥ **30%** MoM billing drop (or dropped to ₹0 after billing the prior month).
- **Dormant outlet:** No positive billing in the last **2** months (`2026-06` and `2026-07`).
- **Active biller:** Positive billing value (`value > 0`) in that month — `₹0` rows in `billing-monthly.csv` are excluded from active counts.
- **Shared-wall cluster:** Two outlets within **25 m** using Haversine distance.
- **Soft geofence radius:** **200 m** (`in_zone` / `out_of_zone` / `no_outlet_gps` / `not_captured`), used as a supporting signal rather than a hard blocker.
- **Unrealistic visit volume / gap:** > **12** visits in a day (`high` severity) or < **5 min** gap between different outlets (`medium` severity).
- **Checklist limit:** Always capped at **5** items per outlet type.

---

## What Was Deliberately Left Out (and Why)

1. **Authentication / OTP login:** Adding login walls slows down reviewers and obscures the BDM-first flow during evaluation. Switching via `/bdm?bdm=...` keeps testing immediate.
2. **Hard GPS blocking at check-in:** Because outlets literally share walls (and 108 outlets are missing GPS in `outlets.csv`), hard geofence rejection would punish real BDMs and encourage fake logs. Check-in uses QR/photo verification + soft GPS flagging instead.
3. **Managed database on Vercel:** SQLite keeps local/Docker setup zero-config and under 5 minutes. On Vercel serverless, `/tmp` resets on cold starts — documented explicitly rather than forcing external DB credentials into the repo.
4. **Live WhatsApp Business API / ERP billing sync:** Replaced with a pre-filled WhatsApp summary link (`wa.me`) and CSV reload/upload endpoints so the prototype stays self-contained and runs anywhere.
5. **Server-side photo blob storage:** Photo verification currently captures the filename/timestamp proof and in-browser preview; persistent S3/Blob storage belongs in production.

---

## What I Would Do Next

1. **Persistent database & object storage:** Swap `/tmp` SQLite for Postgres (e.g. Neon/Supabase) on hosted deployments and store counter verification photos in cloud object storage.
2. **Offline-first PWA queue:** Cache the BDM's territory beat and queue check-ins in `localStorage`/IndexedDB when signal drops inside retail shops.
3. **Real QR validation:** Enforce that a scanned QR token matches the selected `outlet_code` (and alert immediately if a neighbour's shared-wall QR is scanned by mistake).
4. **Structured outcomes & follow-up loops:** Track promised support actions (schemes, demo units, credit exceptions) and surface open commitments on the next visit card.
5. **Expanded anomaly signals:** Flag duplicate `(BDM, Date, Outlet)` entries (**223** in the supplied log) and blank durations (**811**), plus clickable blocker drill-downs in the Manager view.

---

## Project Structure

```text
bdm-copilot/
├── api/index.py             # Vercel serverless FastAPI entrypoint (also serves frontend/dist)
├── backend/
│   ├── main.py              # FastAPI routes (beats, briefs, GPS patch, check-in, dashboard, CSV admin)
│   ├── analytics.py         # Health classification, shared-wall clustering, anomaly detection
│   ├── ingest.py            # CSV normalisation & SQLite loader
│   ├── database.py          # SQLite schema & Vercel /tmp fallback
│   ├── requirements.txt
│   └── Dockerfile
├── config/
│   ├── aliases.json         # Town, status, and purpose normalisation rules
│   ├── checklists.json      # Max 5-item checklists per outlet type
│   └── thresholds.json      # Configurable churn, anomaly, and geofence thresholds
├── data/                    # Supplied synthetic CSV datasets
├── frontend/                # React + Vite SPA (/ portal, /bdm field app, /manager dashboard)
├── docker-compose.yml
├── start.bat / start.sh
├── vercel.json
├── README.md
└── AI-USAGE.md
```
