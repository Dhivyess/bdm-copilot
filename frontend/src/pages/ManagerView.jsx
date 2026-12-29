import React, { useEffect, useState } from 'react'
import {
    AlertTriangle,
    CheckCircle2,
    ExternalLink,
    Navigation,
    RefreshCw,
    ShieldAlert,
    Upload,
} from 'lucide-react'
import {
    fetchManagerDashboard,
    formatINR,
    formatMonth,
    reloadAllData,
    uploadCsvFile,
} from '../api'

const CSV_SLOTS = [
    { key: 'bdms', label: 'bdms.csv' },
    { key: 'outlets', label: 'outlets.csv' },
    { key: 'billing', label: 'billing-monthly.csv' },
    { key: 'visits', label: 'visit-log.csv' },
]

function renderGeofencePill(status, distanceM) {
    if (status === 'in_zone') {
        return (
            <span className="badge badge-steady">
                <Navigation size={11} /> In Zone ({Math.round(distanceM)} m)
            </span>
        )
    }
    if (status === 'out_of_zone') {
        return (
            <span className="badge badge-slipping">
                <AlertTriangle size={11} /> {Math.round(distanceM).toLocaleString('en-IN')} m away
            </span>
        )
    }
    if (status === 'no_outlet_gps') {
        return <span className="badge badge-blue">No Outlet GPS</span>
    }
    return <span className="badge badge-neutral">Not Captured</span>
}

export default function ManagerView({ refreshKey, onDataChanged, onInspectBdm }) {
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [statusMsg, setStatusMsg] = useState('')
    const [statusType, setStatusType] = useState('ok')
    const [uploading, setUploading] = useState('')
    const [severityFilter, setSeverityFilter] = useState('all')

    const load = () => {
        setLoading(true)
        setLoadError('')
        fetchManagerDashboard()
            .then(setData)
            .catch((e) => {
                setData(null)
                setLoadError(e.message || 'Failed to load manager dashboard.')
            })
            .finally(() => setLoading(false))
    }

    useEffect(() => {
        load()
    }, [refreshKey])

    const handleReload = async () => {
        setUploading('reload')
        setStatusMsg('')
        try {
            const res = await reloadAllData()
            setStatusType('ok')
            setStatusMsg(
                `Reloaded: ${res.counts.bdms} BDMs, ${res.counts.outlets} outlets, ${res.counts.billing} billing rows, ${res.counts.visits} visits.`
            )
            onDataChanged?.()
        } catch (e) {
            setStatusType('danger')
            setStatusMsg(`Reload failed: ${e.message}`)
        } finally {
            setUploading('')
        }
    }

    const handleFileUpload = async (fileKey, file) => {
        if (!file) return
        setUploading(fileKey)
        setStatusMsg('')
        try {
            const res = await uploadCsvFile(fileKey, file)
            setStatusType('ok')
            setStatusMsg(`Uploaded ${res.file} and refreshed analytics (${res.counts.outlets} outlets loaded).`)
            onDataChanged?.()
        } catch (e) {
            setStatusType('danger')
            setStatusMsg(`Upload failed: ${e.message}`)
        } finally {
            setUploading('')
        }
    }

    if (loading) {
        return <div className="card center-state">Loading manager visibility dashboard...</div>
    }

    if (loadError || !data) {
        return (
            <div className="card stack">
                <div className="alert-box alert-danger">
                    {loadError || 'Could not load manager dashboard.'}
                </div>
                <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={load}>
                    <RefreshCw size={14} /> Retry
                </button>
            </div>
        )
    }

    const { kpis, monthly_trend, bdm_scorecard, live_visits = [], top_blockers, anomalies } = data
    const maxRev = Math.max(...monthly_trend.map((m) => m.total_value), 1)
    const maxActive = Math.max(...monthly_trend.map((m) => m.active_outlets), 1)
    const maxBlocker = Math.max(...top_blockers.map((b) => b.count), 1)
    const filteredAnomalies =
        severityFilter === 'all' ? anomalies : anomalies.filter((a) => a.severity === severityFilter)

    return (
        <div className="stack" style={{ gap: 18 }}>
            <div className="kpi-grid">
                <div className="kpi-card">
                    <div className="kpi-label">Active Billers ({formatMonth(kpis.latest_month)})</div>
                    <div className="kpi-val">
                        {kpis.active_billers_latest}
                        <span className="muted" style={{ fontSize: '0.95rem', fontWeight: 500 }}> / {kpis.total_outlets}</span>
                    </div>
                    <div className="kpi-sub">Revenue: {formatINR(kpis.latest_revenue_inr)}</div>
                </div>

                <div className="kpi-card">
                    <div className="kpi-label">Dormant Outlets</div>
                    <div className="kpi-val" style={{ color: 'var(--warning)' }}>{kpis.dormant_outlets}</div>
                    <div className="kpi-sub">No billing in recent window</div>
                </div>

                <div className="kpi-card">
                    <div className="kpi-label">Slipping Outlets</div>
                    <div className="kpi-val" style={{ color: 'var(--danger)' }}>{kpis.slipping_outlets}</div>
                    <div className="kpi-sub">Dropped significantly MoM</div>
                </div>

                <div className="kpi-card">
                    <div className="kpi-label">Verified App Visits</div>
                    <div className="kpi-val" style={{ color: 'var(--primary-dark)' }}>{kpis.app_verified_visits}</div>
                    <div className="kpi-sub">{kpis.total_visits} total visits logged</div>
                </div>

                <div className="kpi-card">
                    <div className="kpi-label">Shared-Wall Outlets</div>
                    <div className="kpi-val">{kpis.shared_wall_outlets}</div>
                    <div className="kpi-sub">{kpis.total_anomalies} log anomalies flagged</div>
                </div>
            </div>

            <div className="dash-grid-2">
                <div className="card stack">
                    <div className="row-between">
                        <div className="section-title">Monthly Revenue Trend</div>
                        <span className="badge badge-steady">Last 6 months</span>
                    </div>
                    <div className="bar-chart" style={{ height: 150 }}>
                        {monthly_trend.map((m) => (
                            <div className="bar-col" key={m.month}>
                                <div className="bar-value">{formatINR(m.total_value).replace('₹', '')}</div>
                                <div className="bar-track">
                                    <div className="bar-fill" style={{ height: `${Math.max(8, (m.total_value / maxRev) * 100)}%` }} />
                                </div>
                                <div className="bar-label">{formatMonth(m.month)}</div>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="card stack">
                    <div className="row-between">
                        <div className="section-title">Active Billing Outlets</div>
                        <span className="badge badge-blue">Silent churn radar</span>
                    </div>
                    <div className="bar-chart" style={{ height: 150 }}>
                        {monthly_trend.map((m) => (
                            <div className="bar-col" key={m.month}>
                                <div className="bar-value">{m.active_outlets}</div>
                                <div className="bar-track">
                                    <div className="bar-fill blue" style={{ height: `${Math.max(8, (m.active_outlets / maxActive) * 100)}%` }} />
                                </div>
                                <div className="bar-label">{formatMonth(m.month)}</div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="card stack">
                <div className="row-between wrap">
                    <div>
                        <div className="row" style={{ gap: 6 }}>
                            <CheckCircle2 size={18} color="var(--primary-dark)" />
                            <div className="section-title">Live Verified Visits</div>
                            <span className="badge badge-steady">{live_visits.length} logged via app</span>
                        </div>
                        <div className="muted">Auto-populated from BDM counter check-ins with proof, soft geofence status, and checklist completion</div>
                    </div>
                </div>

                {live_visits.length === 0 ? (
                    <div className="muted">
                        No live app visits yet. Complete a check-in in <a href="/bdm" target="_blank" rel="noreferrer">/bdm</a> to see it appear here immediately.
                    </div>
                ) : (
                    <div className="table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>When</th>
                                    <th>BDM</th>
                                    <th>Outlet</th>
                                    <th>Proof</th>
                                    <th>Soft Geofence</th>
                                    <th>Checklist</th>
                                    <th>Remarks</th>
                                </tr>
                            </thead>
                            <tbody>
                                {live_visits.map((v) => (
                                    <tr key={v.visit_id}>
                                        <td>
                                            <strong>{v.visit_date}</strong>
                                            <div className="muted" style={{ fontSize: '0.72rem' }}>
                                                {v.check_in} · {v.duration_mins}m
                                            </div>
                                        </td>
                                        <td>
                                            <strong>{v.bdm_name}</strong>
                                            <div className="muted" style={{ fontSize: '0.72rem' }}>{v.bdm_code}</div>
                                        </td>
                                        <td>
                                            <strong>{v.outlet_name}</strong>
                                            <div className="muted" style={{ fontSize: '0.72rem' }}>{v.outlet_code}</div>
                                        </td>
                                        <td>
                                            <span className="badge badge-steady">
                                                {v.verification_method === 'qr_scan' ? 'QR Scan' : 'Counter Photo'}
                                            </span>
                                            {v.verification_proof && (
                                                <div className="muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
                                                    {v.verification_proof}
                                                </div>
                                            )}
                                        </td>
                                        <td>{renderGeofencePill(v.geofence_status, v.gps_distance_m)}</td>
                                        <td>
                                            <span className="badge badge-neutral">
                                                {v.checklist_done}/{v.checklist_total}
                                            </span>
                                        </td>
                                        <td className="cell-wrap">
                                            <div>{v.remarks || <span className="muted">—</span>}</div>
                                            {v.owner_summary_sent && (
                                                <div className="muted" style={{ fontSize: '0.72rem', color: 'var(--primary-dark)' }}>
                                                    Owner summary generated
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <div className="card stack">
                <div className="row-between wrap">
                    <div>
                        <div className="section-title">BDM Territory Scorecard</div>
                        <div className="muted">Click any BDM row to open their dedicated mobile beat link</div>
                    </div>
                </div>

                <div className="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>BDM</th>
                                <th>Territory</th>
                                <th>Outlets</th>
                                <th>Active</th>
                                <th>Slipping</th>
                                <th>Dormant</th>
                                <th>Visits</th>
                                <th>App Verified</th>
                                <th>Flags</th>
                            </tr>
                        </thead>
                        <tbody>
                            {bdm_scorecard.map((b) => (
                                <tr key={b.bdm_code} className="clickable-row" onClick={() => onInspectBdm?.(b.bdm_code)}>
                                    <td>
                                        <a
                                            href={`/bdm?bdm=${encodeURIComponent(b.bdm_code)}`}
                                            className="bdm-row-link"
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                                                    e.preventDefault()
                                                    onInspectBdm?.(b.bdm_code)
                                                }
                                            }}
                                        >
                                            <strong>{b.name}</strong>
                                            <ExternalLink size={12} className="muted" />
                                        </a>
                                        <div className="muted" style={{ fontSize: '0.72rem' }}>{b.bdm_code}</div>
                                    </td>
                                    <td>{b.territory}</td>
                                    <td>{b.total_outlets}</td>
                                    <td><span className="badge badge-steady">{b.active_billers}</span></td>
                                    <td><span className="badge badge-slipping">{b.slipping_outlets}</span></td>
                                    <td><span className="badge badge-dormant">{b.dormant_outlets}</span></td>
                                    <td>{b.total_visits}</td>
                                    <td>
                                        <strong style={{ color: b.verified_visits > 0 ? 'var(--primary-dark)' : 'var(--text-muted)' }}>
                                            {b.verified_visits}
                                        </strong>
                                    </td>
                                    <td>
                                        {b.anomaly_flags > 0 ? (
                                            <span className="badge badge-slipping">
                                                <AlertTriangle size={11} /> {b.anomaly_flags}
                                            </span>
                                        ) : (
                                            <span className="muted">0</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="dash-grid-2">
                <div className="card stack">
                    <div className="section-title">Top Reported Blockers</div>
                    {top_blockers.length === 0 ? (
                        <div className="muted">No remarks recorded yet.</div>
                    ) : (
                        <div className="stack" style={{ gap: 10 }}>
                            {top_blockers.map((item) => (
                                <div key={item.label} className="row" style={{ gap: 10 }}>
                                    <div style={{ width: 170, fontSize: '0.84rem', flexShrink: 0 }}>{item.label}</div>
                                    <div className="h-bar-track">
                                        <div className="h-bar-fill" style={{ width: `${(item.count / maxBlocker) * 100}%` }} />
                                    </div>
                                    <div style={{ width: 42, textAlign: 'right', fontSize: '0.82rem', fontWeight: 600 }}>
                                        {item.count}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="card stack">
                    <div className="row-between wrap">
                        <div className="row" style={{ gap: 6 }}>
                            <ShieldAlert size={18} color="var(--danger)" />
                            <div className="section-title">Visit Trust & Anomaly Feed</div>
                            {kpis.total_anomalies > anomalies.length && (
                                <span className="muted" style={{ fontSize: '0.75rem' }}>
                                    (top {anomalies.length} of {kpis.total_anomalies})
                                </span>
                            )}
                        </div>
                        <div className="pill-row">
                            {['all', 'high', 'medium'].map((sev) => (
                                <button
                                    key={sev}
                                    className={`pill-btn ${severityFilter === sev ? 'active' : ''}`}
                                    onClick={() => setSeverityFilter(sev)}
                                >
                                    {sev.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="stack" style={{ gap: 8, maxHeight: 310, overflowY: 'auto' }}>
                        {filteredAnomalies.length === 0 ? (
                            <div className="muted">No anomalies under this filter.</div>
                        ) : (
                            filteredAnomalies.map((a, i) => (
                                <div
                                    key={`${a.bdm_code}-${a.visit_date}-${i}`}
                                    className={`alert-box ${a.severity === 'high' ? 'alert-danger' : 'alert-warn'}`}
                                    style={{ flexDirection: 'column', gap: 3 }}
                                >
                                    <div className="row-between" style={{ width: '100%' }}>
                                        <strong>{a.bdm_name} ({a.bdm_code})</strong>
                                        <span className="muted" style={{ fontSize: '0.74rem' }}>{a.visit_date}</span>
                                    </div>
                                    <div>{a.detail}</div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            <div className="card stack">
                <div className="row-between wrap">
                    <div>
                        <div className="section-title">Swap or Reload CSV Data</div>
                        <div className="muted">Upload real production CSVs anytime — ingestion normalises headers, dates, and town aliases automatically.</div>
                    </div>
                    <button className="btn btn-outline btn-sm" onClick={handleReload} disabled={uploading === 'reload'}>
                        <RefreshCw size={14} />
                        {uploading === 'reload' ? 'Reloading...' : 'Reload /data CSVs'}
                    </button>
                </div>

                <div className="upload-grid">
                    {CSV_SLOTS.map((slot) => (
                        <label key={slot.key} className="upload-box" style={{ cursor: 'pointer' }}>
                            <div className="row" style={{ fontWeight: 600, fontSize: '0.84rem' }}>
                                <Upload size={14} />
                                {slot.label}
                            </div>
                            <span className="muted" style={{ fontSize: '0.74rem' }}>
                                {uploading === slot.key ? 'Uploading & re-ingesting...' : 'Click to replace file'}
                            </span>
                            <input
                                type="file"
                                accept=".csv"
                                style={{ display: 'none' }}
                                onChange={(e) => {
                                    const file = e.target.files?.[0]
                                    if (file) handleFileUpload(slot.key, file)
                                    e.target.value = ''
                                }}
                            />
                        </label>
                    ))}
                </div>

                {statusMsg && <div className={`alert-box ${statusType === 'danger' ? 'alert-danger' : 'alert-ok'}`}>{statusMsg}</div>}
            </div>
        </div>
    )
}