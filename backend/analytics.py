import json
import math
from collections import Counter, defaultdict
from database import get_connection
from ingest import load_config


def haversine_meters(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def build_shared_wall_map(outlets, max_dist_m):
    with_gps = [o for o in outlets if o["latitude"] is not None and o["longitude"] is not None]
    neighbors = defaultdict(list)
    n = len(with_gps)
    for i in range(n):
        a = with_gps[i]
        for j in range(i + 1, n):
            b = with_gps[j]
            if abs(a["latitude"] - b["latitude"]) > 0.001 or abs(a["longitude"] - b["longitude"]) > 0.001:
                continue
            dist = haversine_meters(a["latitude"], a["longitude"], b["latitude"], b["longitude"])
            if dist <= max_dist_m:
                neighbors[a["outlet_code"]].append({
                    "outlet_code": b["outlet_code"],
                    "outlet_name": b["outlet_name"],
                    "distance_m": round(dist, 1),
                })
                neighbors[b["outlet_code"]].append({
                    "outlet_code": a["outlet_code"],
                    "outlet_name": a["outlet_name"],
                    "distance_m": round(dist, 1),
                })
    return neighbors


def parse_hhmm(val):
    if not val:
        return None
    try:
        parts = str(val).strip().split(":")
        return int(parts[0]) * 60 + int(parts[1])
    except Exception:
        return None


def compute_outlet_intelligence():
    thresholds = load_config("thresholds.json")
    checklists = load_config("checklists.json")
    conn = get_connection()

    outlets = [dict(r) for r in conn.execute("SELECT * FROM outlets").fetchall()]
    billing_rows = [dict(r) for r in conn.execute("SELECT * FROM billing_monthly ORDER BY month ASC").fetchall()]
    visit_rows = [dict(r) for r in conn.execute("SELECT * FROM visits ORDER BY visit_date DESC, check_in DESC").fetchall()]
    conn.close()

    all_months = sorted({r["month"] for r in billing_rows})
    latest_month = all_months[-1] if all_months else None
    prev_month = all_months[-2] if len(all_months) >= 2 else None
    dormant_window = set(all_months[-thresholds["dormant_months_without_billing"]:]) if all_months else set()

    billing_by_outlet = defaultdict(list)
    for b in billing_rows:
        billing_by_outlet[b["outlet_code"]].append(b)

    visits_by_outlet = defaultdict(list)
    for v in visit_rows:
        visits_by_outlet[v["outlet_code"]].append(v)

    shared_wall_map = build_shared_wall_map(outlets, thresholds["shared_wall_distance_meters"])
    enriched = []

    for o in outlets:
        code = o["outlet_code"]
        b_hist = billing_by_outlet.get(code, [])
        b_map = {b["month"]: b["value"] for b in b_hist}
        u_map = {b["month"]: b["units"] for b in b_hist}

        latest_val = b_map.get(latest_month, 0.0) if latest_month else 0.0
        prev_val = b_map.get(prev_month, 0.0) if prev_month else 0.0
        total_6m_val = sum(b_map.values())
        avg_val = total_6m_val / len(b_hist) if b_hist else 0.0

        mom_pct = None
        if prev_val > 0:
            mom_pct = round(((latest_val - prev_val) / prev_val) * 100, 1)

        billed_in_dormant_window = any(b_map.get(m, 0) > 0 for m in dormant_window)

        if not billed_in_dormant_window:
            health = "Dormant"
        elif prev_val > 0 and mom_pct is not None and mom_pct <= -thresholds["slipping_drop_pct"]:
            health = "Slipping"
        elif latest_val == 0 and prev_val > 0:
            health = "Slipping"
        else:
            health = "Steady"

        o_visits = visits_by_outlet.get(code, [])
        last_visit = o_visits[0] if o_visits else None

        score = 0.0
        if health == "Slipping":
            score += 60 + min(40, (prev_val / 100000.0) * 2)
        elif health == "Dormant":
            score += 45 + min(35, (avg_val / 100000.0) * 2)
        else:
            score += 20 + min(30, (latest_val / 100000.0) * 1.5)

        if not last_visit:
            score += 15

        neighbors = shared_wall_map.get(code, [])
        outlet_type = o["outlet_type"] or "General Trade"
        checklist = checklists.get(outlet_type, checklists["default"])[:5]

        enriched.append({
            **o,
            "data_gaps": json.loads(o["data_gaps"]) if o["data_gaps"] else [],
            "health": health,
            "priority_score": round(score, 1),
            "latest_month": latest_month,
            "latest_value": latest_val,
            "latest_units": u_map.get(latest_month, 0) if latest_month else 0,
            "prev_value": prev_val,
            "mom_pct": mom_pct,
            "total_6m_value": total_6m_val,
            "billing_history": [{"month": m, "value": b_map.get(m, 0.0), "units": u_map.get(m, 0)} for m in all_months],
            "visit_count_90d": len(o_visits),
            "last_visit_date": last_visit["visit_date"] if last_visit else None,
            "last_visit_purpose": last_visit["purpose"] if last_visit else None,
            "last_visit_remarks": last_visit["remarks"] if last_visit else None,
            "is_shared_wall": len(neighbors) > 0,
            "shared_wall_neighbors": neighbors,
            "checklist": checklist,
        })

    return enriched, all_months


def detect_visit_anomalies():
    thresholds = load_config("thresholds.json")
    geofence_limit = thresholds.get("soft_geofence_radius_meters", 200)
    conn = get_connection()
    visits = [dict(r) for r in conn.execute("SELECT * FROM visits ORDER BY bdm_code, visit_date, check_in").fetchall()]
    outlets = [dict(r) for r in conn.execute("SELECT outlet_code, outlet_name, latitude, longitude FROM outlets").fetchall()]
    conn.close()

    shared_wall_map = build_shared_wall_map(outlets, thresholds["shared_wall_distance_meters"])
    by_bdm_day = defaultdict(list)
    for v in visits:
        if v["visit_date"]:
            by_bdm_day[(v["bdm_code"], v["visit_date"])].append(v)

    anomalies = []
    bdm_anomaly_counts = Counter()

    for (bdm_code, vdate), day_visits in by_bdm_day.items():
        bdm_name = day_visits[0].get("bdm_name") or bdm_code
        if len(day_visits) > thresholds["max_realistic_visits_per_day"]:
            anomalies.append({
                "type": "high_daily_volume",
                "severity": "high",
                "bdm_code": bdm_code,
                "bdm_name": bdm_name,
                "visit_date": vdate,
                "outlet_code": None,
                "detail": f"Logged {len(day_visits)} visits in a single day (threshold: {thresholds['max_realistic_visits_per_day']})",
            })
            bdm_anomaly_counts[bdm_code] += 1

        timed = sorted([(parse_hhmm(v["check_in"]), v) for v in day_visits if parse_hhmm(v["check_in"]) is not None], key=lambda x: x[0])
        for i in range(1, len(timed)):
            prev_t, prev_v = timed[i - 1]
            curr_t, curr_v = timed[i]
            gap = curr_t - prev_t
            if 0 <= gap < thresholds["min_gap_between_visits_mins"] and prev_v["outlet_code"] != curr_v["outlet_code"]:
                anomalies.append({
                    "type": "rapid_fire_checkin",
                    "severity": "medium",
                    "bdm_code": bdm_code,
                    "bdm_name": bdm_name,
                    "visit_date": vdate,
                    "outlet_code": curr_v["outlet_code"],
                    "detail": f"{gap} min gap between {prev_v['outlet_code']} and {curr_v['outlet_code']} ({prev_v['check_in']} -> {curr_v['check_in']})",
                })
                bdm_anomaly_counts[bdm_code] += 1

    shared_wall_legacy = defaultdict(list)
    for v in visits:
        if v["outlet_code"] in shared_wall_map and v["verification_method"] == "legacy_log":
            shared_wall_legacy[v["bdm_code"]].append(v)
        if v.get("geofence_status") == "out_of_zone":
            dist_txt = f"{round(v['gps_distance_m']):,} m" if v.get("gps_distance_m") is not None else "unknown distance"
            anomalies.append({
                "type": "geofence_mismatch",
                "severity": "high",
                "bdm_code": v["bdm_code"],
                "bdm_name": v.get("bdm_name") or v["bdm_code"],
                "visit_date": v.get("visit_date"),
                "outlet_code": v["outlet_code"],
                "detail": f"Soft geofence mismatch at {v['outlet_code']}: checked in {dist_txt} away (limit: {geofence_limit} m)",
            })
            bdm_anomaly_counts[v["bdm_code"]] += 1

    for bdm_code, sw_visits in shared_wall_legacy.items():
        latest_date = max((v["visit_date"] or "" for v in sw_visits), default="")
        bdm_name = sw_visits[0].get("bdm_name") or bdm_code
        unique_outlets = sorted({v["outlet_code"] for v in sw_visits})
        anomalies.append({
            "type": "shared_wall_unverified",
            "severity": "medium",
            "bdm_code": bdm_code,
            "bdm_name": bdm_name,
            "visit_date": latest_date or None,
            "outlet_code": unique_outlets[0] if unique_outlets else None,
            "detail": f"{len(sw_visits)} legacy visits to {len(unique_outlets)} shared-wall outlet(s) without QR/photo proof",
        })
        bdm_anomaly_counts[bdm_code] += 1

    anomalies.sort(key=lambda x: x["visit_date"] or "", reverse=True)
    anomalies.sort(key=lambda x: 0 if x["severity"] == "high" else 1)
    return anomalies, bdm_anomaly_counts


def get_manager_dashboard():
    enriched_outlets, all_months = compute_outlet_intelligence()
    anomalies, bdm_anomaly_counts = detect_visit_anomalies()

    conn = get_connection()
    bdms = [dict(r) for r in conn.execute("SELECT * FROM bdms ORDER BY bdm_code").fetchall()]
    visits = [dict(r) for r in conn.execute("SELECT * FROM visits").fetchall()]
    live_rows = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM visits WHERE source = 'app' ORDER BY visit_date DESC, check_in DESC, rowid DESC LIMIT 30"
        ).fetchall()
    ]
    billing = [
        dict(r)
        for r in conn.execute(
            """
            SELECT month,
                   COUNT(DISTINCT CASE WHEN value > 0 THEN outlet_code END) as active_outlets,
                   SUM(value) as total_value
            FROM billing_monthly
            GROUP BY month
            ORDER BY month
            """
        ).fetchall()
    ]
    conn.close()

    latest_month = all_months[-1] if all_months else None
    active_latest = sum(1 for o in enriched_outlets if o["latest_value"] > 0)
    dormant_count = sum(1 for o in enriched_outlets if o["health"] == "Dormant")
    slipping_count = sum(1 for o in enriched_outlets if o["health"] == "Slipping")
    shared_wall_count = sum(1 for o in enriched_outlets if o["is_shared_wall"])
    latest_rev = sum(o["latest_value"] for o in enriched_outlets)

    app_visits = [v for v in visits if v["source"] == "app"]
    verified_visits = [v for v in visits if v["verification_method"] in ("qr_scan", "counter_photo")]

    outlets_by_town = defaultdict(list)
    for o in enriched_outlets:
        outlets_by_town[o["town"]].append(o)

    visits_by_bdm = defaultdict(list)
    for v in visits:
        visits_by_bdm[v["bdm_code"]].append(v)

    scorecard = []
    for b in bdms:
        t_outlets = outlets_by_town.get(b["territory"], [])
        b_visits = visits_by_bdm.get(b["bdm_code"], [])
        b_verified = sum(1 for v in b_visits if v["verification_method"] in ("qr_scan", "counter_photo"))
        scorecard.append({
            "bdm_code": b["bdm_code"],
            "name": b["name"],
            "territory": b["territory"],
            "total_outlets": len(t_outlets),
            "active_billers": sum(1 for o in t_outlets if o["latest_value"] > 0),
            "slipping_outlets": sum(1 for o in t_outlets if o["health"] == "Slipping"),
            "dormant_outlets": sum(1 for o in t_outlets if o["health"] == "Dormant"),
            "total_visits": len(b_visits),
            "verified_visits": b_verified,
            "anomaly_flags": bdm_anomaly_counts.get(b["bdm_code"], 0),
        })

    live_visits = []
    for v in live_rows:
        items = []
        if v.get("checklist_json"):
            try:
                items = json.loads(v["checklist_json"])
            except Exception:
                items = []
        live_visits.append({
            "visit_id": v["visit_id"],
            "bdm_code": v["bdm_code"],
            "bdm_name": v["bdm_name"],
            "outlet_code": v["outlet_code"],
            "outlet_name": v["outlet_name"],
            "visit_date": v["visit_date"],
            "check_in": v["check_in"],
            "duration_mins": v["duration_mins"],
            "purpose": v["purpose"],
            "remarks": v["remarks"],
            "verification_method": v["verification_method"],
            "verification_proof": v["verification_proof"],
            "gps_distance_m": v.get("gps_distance_m"),
            "geofence_status": v.get("geofence_status") or "not_captured",
            "checklist_done": sum(1 for c in items if c.get("done")),
            "checklist_total": len(items),
            "owner_summary_sent": bool(v.get("owner_summary_sent")),
        })

    remark_counts = Counter(v["remarks"].strip().lower() for v in visits if v["remarks"] and str(v["remarks"]).strip())
    top_blockers = [{"label": k.title(), "count": c} for k, c in remark_counts.most_common(8)]

    return {
        "kpis": {
            "total_outlets": len(enriched_outlets),
            "active_billers_latest": active_latest,
            "latest_month": latest_month,
            "latest_revenue_inr": latest_rev,
            "dormant_outlets": dormant_count,
            "slipping_outlets": slipping_count,
            "shared_wall_outlets": shared_wall_count,
            "total_visits": len(visits),
            "app_verified_visits": len(verified_visits),
            "new_app_visits": len(app_visits),
            "total_anomalies": len(anomalies),
        },
        "monthly_trend": [dict(r) for r in billing],
        "bdm_scorecard": scorecard,
        "live_visits": live_visits,
        "top_blockers": top_blockers,
        "anomalies": anomalies[:40],
    }