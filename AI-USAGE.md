# AI Usage Log

This file documents the AI tools used while building, debugging, and deploying **BDM Copilot**, what they were asked to do, and specific mistakes caught and corrected along the way.

## Tools Used
- **Antigravity (Google DeepMind) — Gemini** (with the official GitHub and Vercel plugins for repo creation and deployment verification)

## What AI Was Used For
1. **Scaffolding & code review:** Auditing sync issues between the FastAPI backend, SQLite ingestion pipeline, JSON configs, and React/Vite frontend.
2. **Data profiling:** Running Python checks on `data/*.csv` to uncover town aliases, invalid phones (`"0"`), `₹0` billing rows, missing GPS coordinates, and exact `0.0 m` shared-wall pairs (`OA0099` / `OA0818`).
3. **Architecture & routing updates:** Splitting the combined view toggle into separate bookmarkable interfaces (`/` portal, `/bdm`, `/manager`) with History API routing and `?bdm=` query-param sync.
4. **Deployment & DevOps:** Fixing Dockerfile path mismatches, writing `api/index.py`, `vercel.json`, and root `requirements.txt` for a single unified Vercel deployment, creating the GitHub repository, verifying live endpoints, and drafting `README.md` / `AI-USAGE.md`.

## Specific Places Where AI / Generated Code Was Wrong — and How It Was Caught

### 1. Vercel Rewrite Intercepted Both `/` and `/api/*` as 404
- **What went wrong:** The first Vercel deployment config added `rewrites` routing `/api/(.*)` to `/api/index.py` and `/(.*)` to `/index.html`, assuming Vercel would serve `frontend/dist` first and preserve the original `/api/*` request path.
- **How it was caught:** Although the Vercel build reported `READY`, probing every live endpoint (`https://bdm-copilot.vercel.app/`, `/bdm`, `/manager`, `/api/health`, `/api/bdms`) returned FastAPI's JSON `{"detail":"Not Found"}` (HTTP 404). Checking the build logs revealed Vercel auto-detected `framework: "fastapi"` and warned that internal rewrites pass the rewritten destination path to backend frameworks.
- **Fix:** Removed `rewrites` from `vercel.json` and mounted `frontend/dist/assets` + SPA `index.html` fallback directly in `api/index.py` after the FastAPI `/api/*` routes. Re-tested all routes live (`200 OK` across frontend, assets, and API).

### 2. Earlier Frontend/Backend Sync Bugs Caught During Code Audit
- **Receipt screen wiped immediately after check-in:** `BDMView.jsx` called `onVisitSaved()` immediately after `setReceipt(res)`, incrementing `refreshKey` — which triggered a `useEffect` that reset `selectedOutletCode`, `brief`, and `receipt` back to `null`. Fixed by splitting the effect with a ref so `refreshKey` refreshes the beat silently without clearing the WhatsApp receipt screen.
- **Misspelled config file crashing 3 endpoints:** `config/threshholds.json` (double `h`) caused `FileNotFoundError` in `analytics.py`, while `/api/bdms` still worked — making the app look half-broken. Renamed to `config/thresholds.json`.
- **Silent data mismatches:**
  - `active_outlets` in the trend chart counted `₹0` billing rows (`285` vs `279` in `2026-07` KPI card) — fixed SQL to `CASE WHEN value > 0`.
  - Missing town aliases (`cbe`, `mdu`, `tanjore`) dropped **62 outlets** from BDM beats and territory scorecards (`758` vs `820`). Added to `config/aliases.json` and re-ingested.
  - `clean_phone("0")` treated `"0"` as a valid phone number across 32 outlets and `BDM004`. Updated to return `None` for `<10` digits or repeated digits.
  - Shared-wall legacy visits incremented scorecard flags without appearing in the Manager Anomaly Feed; summarised them as `shared_wall_unverified` entries so KPI and scorecard totals match (`348` vs `348`).
- **Docker Compose mismatch:** `docker-compose.yml` referenced `backend/Dockerfile` and `frontend/Dockerfile`, while the files were named `Dockerfile.dockerfile`. Renamed both to match.

## Verification Habit
Every fix and deployment step was verified against real data and live responses (ASGI/uvicorn checks, `npm run build`, CSV profiling across all 820 outlets / 5,904 visits, and live `GET` probes on the deployed Vercel URL) rather than trusting build status alone.
