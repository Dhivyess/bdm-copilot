import os
import sqlite3
import tempfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = (
    Path(tempfile.gettempdir()) / "bdm_copilot.db"
    if os.environ.get("VERCEL")
    else BASE_DIR / "backend" / "bdm_copilot.db"
)


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def ensure_visit_columns(cur):
    existing = {row["name"] for row in cur.execute("PRAGMA table_info(visits)").fetchall()}
    additions = [
        ("checkin_lat", "REAL"),
        ("checkin_lon", "REAL"),
        ("gps_distance_m", "REAL"),
        ("geofence_status", "TEXT DEFAULT 'not_captured'"),
    ]
    for col, col_type in additions:
        if col not in existing:
            cur.execute(f"ALTER TABLE visits ADD COLUMN {col} {col_type}")


def init_db():
    conn = get_connection()
    cur = conn.cursor()

    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS bdms (
            bdm_code TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            territory TEXT NOT NULL,
            phone TEXT,
            joined TEXT
        );

        CREATE TABLE IF NOT EXISTS outlets (
            outlet_code TEXT PRIMARY KEY,
            outlet_name TEXT,
            outlet_type TEXT,
            town TEXT,
            owner_name TEXT,
            phone TEXT,
            onboarded TEXT,
            credit_days INTEGER,
            latitude REAL,
            longitude REAL,
            status TEXT,
            data_gaps TEXT
        );

        CREATE TABLE IF NOT EXISTS billing_monthly (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            outlet_code TEXT NOT NULL,
            month TEXT NOT NULL,
            units INTEGER DEFAULT 0,
            value REAL DEFAULT 0,
            UNIQUE(outlet_code, month)
        );

        CREATE TABLE IF NOT EXISTS visits (
            visit_id TEXT PRIMARY KEY,
            bdm_code TEXT NOT NULL,
            bdm_name TEXT,
            outlet_code TEXT NOT NULL,
            outlet_name TEXT,
            visit_date TEXT,
            check_in TEXT,
            duration_mins REAL,
            purpose TEXT,
            remarks TEXT,
            verification_method TEXT DEFAULT 'legacy_log',
            verification_proof TEXT,
            checklist_json TEXT,
            owner_summary_sent INTEGER DEFAULT 0,
            source TEXT DEFAULT 'csv',
            checkin_lat REAL,
            checkin_lon REAL,
            gps_distance_m REAL,
            geofence_status TEXT DEFAULT 'not_captured'
        );

        CREATE INDEX IF NOT EXISTS idx_billing_outlet ON billing_monthly(outlet_code);
        CREATE INDEX IF NOT EXISTS idx_billing_month ON billing_monthly(month);
        CREATE INDEX IF NOT EXISTS idx_visits_bdm ON visits(bdm_code);
        CREATE INDEX IF NOT EXISTS idx_visits_outlet ON visits(outlet_code);
        CREATE INDEX IF NOT EXISTS idx_visits_date ON visits(visit_date);
        """
    )

    ensure_visit_columns(cur)
    conn.commit()
    conn.close()