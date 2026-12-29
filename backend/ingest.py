import json
import re
from pathlib import Path
import pandas as pd
from database import BASE_DIR, get_connection, init_db

DATA_DIR = BASE_DIR / "data"
CONFIG_DIR = BASE_DIR / "config"


def load_config(name: str) -> dict:
    with open(CONFIG_DIR / name, "r", encoding="utf-8") as f:
        return json.load(f)


def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    df.columns = [re.sub(r"[^a-z0-9]+", "_", c.strip().lower()).strip("_") for c in df.columns]
    return df


def clean_phone(val):
    if pd.isna(val):
        return None
    digits = re.sub(r"\D", "", str(val))
    if len(digits) < 10:
        return None
    last10 = digits[-10:]
    if len(set(last10)) == 1:
        return None
    return last10


def clean_date(val):
    if pd.isna(val) or str(val).strip() == "":
        return None
    parsed = pd.to_datetime(str(val).strip(), format="mixed", dayfirst=True, errors="coerce")
    return parsed.strftime("%Y-%m-%d") if pd.notna(parsed) else None


def clean_credit_days(val):
    if pd.isna(val):
        return None
    s = str(val).strip().upper()
    if s in ("COD", "CASH", "0"):
        return 0
    m = re.search(r"\d+", s)
    return int(m.group()) if m else None


def normalize_town(val, aliases: dict):
    if pd.isna(val) or str(val).strip() == "":
        return "Unknown"
    raw = str(val).strip()
    key = raw.lower()
    if key in aliases:
        return aliases[key]
    return raw.title()


def normalize_lookup(val, mapping: dict, default="Unknown"):
    if pd.isna(val) or str(val).strip() == "":
        return default
    raw = str(val).strip()
    return mapping.get(raw.lower(), raw.title())


def ingest_all(data_dir: Path = DATA_DIR) -> dict:
    init_db()
    aliases = load_config("aliases.json")
    conn = get_connection()
    cur = conn.cursor()

    counts = {"bdms": 0, "outlets": 0, "billing": 0, "visits": 0}

    bdms_path = data_dir / "bdms.csv"
    if bdms_path.exists():
        df = normalize_columns(pd.read_csv(bdms_path))
        cur.execute("DELETE FROM bdms")
        rows = []
        for _, r in df.iterrows():
            rows.append((
                str(r.get("bdm_code", "")).strip(),
                str(r.get("name", "")).strip(),
                normalize_town(r.get("territory"), aliases["towns"]),
                clean_phone(r.get("phone")),
                clean_date(r.get("joined")),
            ))
        cur.executemany(
            "INSERT OR REPLACE INTO bdms (bdm_code, name, territory, phone, joined) VALUES (?, ?, ?, ?, ?)",
            rows,
        )
        counts["bdms"] = len(rows)

    outlets_path = data_dir / "outlets.csv"
    if outlets_path.exists():
        df = normalize_columns(pd.read_csv(outlets_path))
        cur.execute("DELETE FROM outlets")
        rows = []
        for _, r in df.iterrows():
            gaps = []
            name = None if pd.isna(r.get("outlet_name")) else str(r.get("outlet_name")).strip()
            if not name:
                gaps.append("missing_name")
            phone = clean_phone(r.get("phone"))
            if not phone:
                gaps.append("missing_phone")
            credit_days = clean_credit_days(r.get("credit_days"))
            if credit_days is None:
                gaps.append("missing_credit_days")
            lat = None if pd.isna(r.get("latitude")) else float(r.get("latitude"))
            lon = None if pd.isna(r.get("longitude")) else float(r.get("longitude"))
            if lat is None or lon is None:
                gaps.append("missing_gps")
            status = normalize_lookup(r.get("status"), aliases["statuses"], default="Unknown")
            if status == "Unknown":
                gaps.append("missing_status")

            rows.append((
                str(r.get("outlet_code", "")).strip(),
                name or f"Unnamed ({r.get('outlet_code')})",
                str(r.get("type", "General Trade")).strip() if pd.notna(r.get("type")) else "General Trade",
                normalize_town(r.get("town"), aliases["towns"]),
                None if pd.isna(r.get("owner_name")) else str(r.get("owner_name")).strip(),
                phone,
                clean_date(r.get("onboarded")),
                credit_days,
                lat,
                lon,
                status,
                json.dumps(gaps),
            ))
        cur.executemany(
            """
            INSERT OR REPLACE INTO outlets (
                outlet_code, outlet_name, outlet_type, town, owner_name,
                phone, onboarded, credit_days, latitude, longitude, status, data_gaps
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        counts["outlets"] = len(rows)

    billing_path = data_dir / "billing-monthly.csv"
    if billing_path.exists():
        df = normalize_columns(pd.read_csv(billing_path))
        cur.execute("DELETE FROM billing_monthly")
        rows = []
        for _, r in df.iterrows():
            rows.append((
                str(r.get("outlet_code", "")).strip(),
                str(r.get("month", "")).strip(),
                int(r.get("units", 0)) if pd.notna(r.get("units")) else 0,
                float(r.get("value", 0)) if pd.notna(r.get("value")) else 0.0,
            ))
        cur.executemany(
            "INSERT OR REPLACE INTO billing_monthly (outlet_code, month, units, value) VALUES (?, ?, ?, ?)",
            rows,
        )
        counts["billing"] = len(rows)

    visits_path = data_dir / "visit-log.csv"
    if visits_path.exists():
        df = normalize_columns(pd.read_csv(visits_path))
        cur.execute("DELETE FROM visits WHERE source = 'csv'")
        rows = []
        for _, r in df.iterrows():
            dur = None if pd.isna(r.get("duration_mins")) else float(r.get("duration_mins"))
            rows.append((
                str(r.get("visit_id", "")).strip(),
                str(r.get("bdm_code", "")).strip(),
                None if pd.isna(r.get("bdm_name")) else str(r.get("bdm_name")).strip(),
                str(r.get("outlet_code", "")).strip(),
                None if pd.isna(r.get("outlet_name")) else str(r.get("outlet_name")).strip(),
                clean_date(r.get("visit_date")),
                None if pd.isna(r.get("check_in")) else str(r.get("check_in")).strip(),
                dur,
                normalize_lookup(r.get("purpose"), aliases["purposes"], default="Unspecified"),
                None if pd.isna(r.get("remarks")) else str(r.get("remarks")).strip(),
                "legacy_log",
                None,
                None,
                0,
                "csv",
            ))
        cur.executemany(
            """
            INSERT OR REPLACE INTO visits (
                visit_id, bdm_code, bdm_name, outlet_code, outlet_name,
                visit_date, check_in, duration_mins, purpose, remarks,
                verification_method, verification_proof, checklist_json,
                owner_summary_sent, source
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        counts["visits"] = len(rows)

    conn.commit()
    conn.close()
    return counts


if __name__ == "__main__":
    print(ingest_all())