import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
    AlertTriangle,
    Camera,
    Check,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Circle,
    Clock,
    Copy,
    ExternalLink,
    FileWarning,
    LocateFixed,
    MapPin,
    Mic,
    MicOff,
    Navigation,
    Phone,
    QrCode,
    Search,
    Send,
} from 'lucide-react'
import {
    fetchBdmBeat,
    fetchOutletBrief,
    formatINR,
    formatMonth,
    submitVisitCheckIn,
    updateOutletLocation,
} from '../api'

const QUICK_REMARKS = [
    'Order confirmed',
    'Asked for better margin',
    'Stock-out on Pro models',
    'Collection pending',
    'Display updated',
    'Owner not available',
]

const TOWN_DEMO_COORDS = {
    Chennai: [13.0827, 80.2707],
    Madurai: [9.9252, 78.1198],
    Karur: [10.9601, 78.0766],
    Tirupur: [11.1085, 77.3411],
    Vellore: [12.9165, 79.1325],
    Thanjavur: [10.787, 79.1378],
    Dindigul: [10.3673, 77.9803],
    Coimbatore: [11.0168, 76.9558],
    Trichy: [10.7905, 78.7047],
    Tirunelveli: [8.7139, 77.7567],
    Erode: [11.341, 77.7172],
    Salem: [11.6643, 78.146],
}

function healthBadgeClass(health) {
    if (health === 'Slipping') return 'badge-slipping'
    if (health === 'Dormant') return 'badge-dormant'
    return 'badge-steady'
}

function haversineMeters(lat1, lon1, lat2, lon2) {
    const r = 6371000
    const toRad = (d) => (d * Math.PI) / 180
    const dLat = toRad(lat2 - lat1)
    const dLon = toRad(lon2 - lon1)
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
    return Math.round(2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

function geofenceBadge(status, distanceM) {
    if (status === 'in_zone') {
        return { cls: 'badge-steady', text: `In Zone (${Math.round(distanceM)} m)` }
    }
    if (status === 'out_of_zone') {
        return { cls: 'badge-slipping', text: `Out of Zone (${Math.round(distanceM).toLocaleString('en-IN')} m — soft flag)` }
    }
    if (status === 'no_outlet_gps') {
        return { cls: 'badge-blue', text: 'Outlet GPS missing — check-in allowed' }
    }
    return { cls: 'badge-neutral', text: 'GPS not captured' }
}

export default function BDMView({
    bdms,
    selectedBdmCode,
    onChangeBdm,
    onVisitSaved,
    refreshKey,
}) {
    const [beatData, setBeatData] = useState(null)
    const [loadingBeat, setLoadingBeat] = useState(false)
    const [beatError, setBeatError] = useState('')
    const [filter, setFilter] = useState('All')
    const [search, setSearch] = useState('')

    const [selectedOutletCode, setSelectedOutletCode] = useState(null)
    const [brief, setBrief] = useState(null)
    const [loadingBrief, setLoadingBrief] = useState(false)
    const [briefError, setBriefError] = useState('')

    const [verificationMethod, setVerificationMethod] = useState('')
    const [qrInput, setQrInput] = useState('')
    const [photoProof, setPhotoProof] = useState('')
    const [photoPreviewUrl, setPhotoPreviewUrl] = useState('')

    const [gpsMode, setGpsMode] = useState('demo_near')
    const [checkinCoords, setCheckinCoords] = useState(null)
    const [gpsMsg, setGpsMsg] = useState('')
    const [pinningGps, setPinningGps] = useState(false)
    const [pinMsg, setPinMsg] = useState('')
    const [pinFallbackReady, setPinFallbackReady] = useState(false)

    const [checklistState, setChecklistState] = useState([])
    const [purpose, setPurpose] = useState('Routine Visit')
    const [durationMins, setDurationMins] = useState(12)
    const [remarks, setRemarks] = useState('')
    const [language, setLanguage] = useState('en')
    const [listening, setListening] = useState(false)
    const [voiceNoteMsg, setVoiceNoteMsg] = useState('')

    const [submitting, setSubmitting] = useState(false)
    const [submitError, setSubmitError] = useState('')
    const [receipt, setReceipt] = useState(null)
    const [copied, setCopied] = useState(false)

    const fileInputRef = useRef(null)
    const recognitionRef = useRef(null)
    const prevBdmRef = useRef(selectedBdmCode)

    useEffect(() => {
        if (!selectedBdmCode) return
        const bdmChanged = prevBdmRef.current !== selectedBdmCode
        prevBdmRef.current = selectedBdmCode
        if (bdmChanged) {
            setSelectedOutletCode(null)
            setBrief(null)
            setBriefError('')
            setReceipt(null)
        }
        setLoadingBeat(true)
        setBeatError('')
        fetchBdmBeat(selectedBdmCode)
            .then(setBeatData)
            .catch((err) => {
                setBeatData(null)
                setBeatError(err.message || 'Failed to load beat for this BDM.')
            })
            .finally(() => setLoadingBeat(false))
    }, [selectedBdmCode, refreshKey])

    useEffect(() => {
        return () => {
            if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
        }
    }, [photoPreviewUrl])

    const applyGpsMode = (mode, outlet) => {
        setGpsMode(mode)
        setGpsMsg('')
        if (!outlet) return

        const fallback = TOWN_DEMO_COORDS[outlet.town] || [11.0168, 76.9558]
        const baseLat = outlet.latitude ?? fallback[0]
        const baseLon = outlet.longitude ?? fallback[1]

        if (mode === 'demo_near') {
            setCheckinCoords({ lat: Number((baseLat + 0.0001).toFixed(6)), lon: Number((baseLon + 0.00005).toFixed(6)) })
            return
        }
        if (mode === 'demo_far') {
            setCheckinCoords({ lat: Number((baseLat + 0.0225).toFixed(6)), lon: Number(baseLon.toFixed(6)) })
            return
        }
        if (!navigator.geolocation) {
            setCheckinCoords(null)
            setGpsMsg('Browser geolocation is unavailable. Use a Demo GPS option.')
            return
        }
        setGpsMsg('Fetching live GPS...')
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                setCheckinCoords({
                    lat: Number(pos.coords.latitude.toFixed(6)),
                    lon: Number(pos.coords.longitude.toFixed(6)),
                })
                setGpsMsg('')
            },
            () => {
                setCheckinCoords(null)
                setGpsMsg('Location permission denied or unavailable. Switch to Demo GPS to test.')
            },
            { enableHighAccuracy: true, timeout: 8000 }
        )
    }

    const openOutlet = (code) => {
        setSelectedOutletCode(code)
        setLoadingBrief(true)
        setBrief(null)
        setBriefError('')
        setReceipt(null)
        setSubmitError('')
        setVerificationMethod('')
        setQrInput(`QR-${code}`)
        setPhotoProof('')
        setPhotoPreviewUrl('')
        setRemarks('')
        setPurpose('Routine Visit')
        setDurationMins(12)
        setVoiceNoteMsg('')
        setPinMsg('')
        setPinFallbackReady(false)
        fetchOutletBrief(code)
            .then((data) => {
                setBrief(data)
                setChecklistState((data.checklist || []).map((item) => ({ item, done: false })))
                applyGpsMode('demo_near', data)
            })
            .catch((err) => {
                setBrief(null)
                setBriefError(err.message || 'Failed to load outlet brief.')
            })
            .finally(() => setLoadingBrief(false))
    }

    const savePinnedCoords = async (lat, lon) => {
        if (!brief) return
        setPinningGps(true)
        setPinMsg('')
        try {
            const updated = await updateOutletLocation(brief.outlet_code, lat, lon)
            const nextBrief = {
                ...brief,
                latitude: updated.latitude,
                longitude: updated.longitude,
                data_gaps: updated.data_gaps,
            }
            setBrief(nextBrief)
            setPinFallbackReady(false)
            setPinMsg(`Shop GPS pinned (${updated.latitude}, ${updated.longitude})`)
            applyGpsMode(gpsMode, nextBrief)
            if (onVisitSaved) onVisitSaved()
        } catch (err) {
            setPinMsg(err.message || 'Failed to save shop GPS.')
        } finally {
            setPinningGps(false)
        }
    }

    const handlePinShopGps = () => {
        if (!brief) return
        if (!navigator.geolocation) {
            setPinFallbackReady(true)
            setPinMsg('Browser GPS unavailable on this device.')
            return
        }
        setPinningGps(true)
        setPinMsg('Reading current location...')
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                savePinnedCoords(pos.coords.latitude, pos.coords.longitude)
            },
            () => {
                setPinningGps(false)
                setPinFallbackReady(true)
                setPinMsg('Location access blocked. You can pin territory demo coordinates instead.')
            },
            { enableHighAccuracy: true, timeout: 8000 }
        )
    }

    const handlePinDemoCoords = () => {
        if (!brief) return
        const base = TOWN_DEMO_COORDS[brief.town] || [11.0168, 76.9558]
        savePinnedCoords(base[0], base[1])
    }

    const filteredBeat = useMemo(() => {
        const list = beatData?.beat || []
        return list.filter((o) => {
            if (filter !== 'All' && o.health !== filter) return false
            if (!search.trim()) return true
            const q = search.toLowerCase()
            return (
                (o.outlet_name || '').toLowerCase().includes(q) ||
                (o.outlet_code || '').toLowerCase().includes(q) ||
                (o.owner_name || '').toLowerCase().includes(q) ||
                (o.outlet_type || '').toLowerCase().includes(q)
            )
        })
    }, [beatData, filter, search])

    const toggleChecklist = (idx) => {
        setChecklistState((prev) =>
            prev.map((row, i) => (i === idx ? { ...row, done: !row.done } : row))
        )
    }

    const handleQrCheckIn = () => {
        setVerificationMethod('qr_scan')
        if (!qrInput && brief) setQrInput(`QR-${brief.outlet_code}`)
        setSubmitError('')
    }

    const handlePhotoChange = (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        setVerificationMethod('counter_photo')
        setPhotoProof(`${file.name} @ ${new Date().toLocaleTimeString('en-IN')}`)
        setPhotoPreviewUrl(URL.createObjectURL(file))
        setSubmitError('')
    }

    const toggleVoiceCapture = () => {
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition
        if (!SpeechRec) {
            setVoiceNoteMsg('Voice capture is unavailable in this browser. Tap a quick chip or type below.')
            return
        }
        if (listening && recognitionRef.current) {
            recognitionRef.current.stop()
            setListening(false)
            return
        }
        const rec = new SpeechRec()
        rec.lang = language === 'ta' ? 'ta-IN' : 'en-IN'
        rec.interimResults = false
        rec.onresult = (event) => {
            const transcript = event.results?.[0]?.[0]?.transcript || ''
            if (transcript) {
                setRemarks((prev) => (prev ? `${prev}. ${transcript}` : transcript))
            }
            setListening(false)
        }
        rec.onerror = () => {
            setVoiceNoteMsg('Could not capture audio. Check mic permission or use quick chips.')
            setListening(false)
        }
        rec.onend = () => setListening(false)
        recognitionRef.current = rec
        setVoiceNoteMsg('')
        setListening(true)
        rec.start()
    }

    const handleSubmit = async () => {
        if (!brief) return
        if (!verificationMethod) {
            setSubmitError('Verify the counter first using QR scan or a quick shop photo.')
            return
        }
        const proof = verificationMethod === 'qr_scan' ? qrInput || `QR-${brief.outlet_code}` : photoProof
        setSubmitting(true)
        setSubmitError('')
        try {
            const res = await submitVisitCheckIn({
                bdm_code: selectedBdmCode,
                outlet_code: brief.outlet_code,
                verification_method: verificationMethod,
                verification_proof: proof,
                duration_mins: Number(durationMins) || 12,
                purpose,
                checklist: checklistState,
                remarks,
                owner_summary_sent: true,
                language,
                checkin_lat: checkinCoords?.lat ?? null,
                checkin_lon: checkinCoords?.lon ?? null,
            })
            setReceipt(res)
            if (onVisitSaved) onVisitSaved()
        } catch (err) {
            setSubmitError(err.message || 'Failed to save visit.')
        } finally {
            setSubmitting(false)
        }
    }

    const handleCopySummary = () => {
        if (!receipt?.whatsapp_summary) return
        navigator.clipboard?.writeText(receipt.whatsapp_summary)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
    }

    const liveGeoPreview = useMemo(() => {
        if (!brief) return null
        if (!checkinCoords) return { status: 'not_captured', distanceM: null }
        if (brief.latitude == null || brief.longitude == null) {
            return { status: 'no_outlet_gps', distanceM: null }
        }
        const dist = haversineMeters(brief.latitude, brief.longitude, checkinCoords.lat, checkinCoords.lon)
        return { status: dist <= 200 ? 'in_zone' : 'out_of_zone', distanceM: dist }
    }, [brief, checkinCoords])

    if (selectedOutletCode) {
        const maxHistVal = Math.max(...(brief?.billing_history || []).map((b) => b.value), 1)
        const doneCount = checklistState.filter((c) => c.done).length
        const cleanPhone = (brief?.phone || '').replace(/\D/g, '')
        const whatsappHref =
            receipt && cleanPhone.length === 10
                ? `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(receipt.whatsapp_summary)}`
                : null
        const hasMissingGps = (brief?.data_gaps || []).includes('missing_gps')
        const previewGeoBadge = liveGeoPreview ? geofenceBadge(liveGeoPreview.status, liveGeoPreview.distanceM) : null
        const receiptGeoBadge = receipt ? geofenceBadge(receipt.geofence_status, receipt.gps_distance_m) : null

        return (
            <div className="stack">
                <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setSelectedOutletCode(null)}>
                    <ChevronLeft size={16} />
                    Back to Beat
                </button>

                {loadingBrief ? (
                    <div className="card center-state">Loading counter brief...</div>
                ) : briefError || !brief ? (
                    <div className="card stack">
                        <div className="alert-box alert-danger">
                            {briefError || 'Could not load counter brief.'}
                        </div>
                        <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => openOutlet(selectedOutletCode)}>
                            Retry
                        </button>
                    </div>
                ) : receipt ? (
                    <div className="card stack">
                        <div className="alert-box alert-ok">
                            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                            <div>
                                <strong>Visit saved & verified ({receipt.visit_id})</strong>
                                <div style={{ marginTop: 2 }}>
                                    Manager dashboard updated automatically with verified proof and checklist completion.
                                </div>
                                {receiptGeoBadge && (
                                    <div style={{ marginTop: 6 }}>
                                        <span className={`badge ${receiptGeoBadge.cls}`}>
                                            <Navigation size={11} /> {receiptGeoBadge.text}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div>
                            <div className="muted" style={{ marginBottom: 6 }}>
                                Owner WhatsApp summary ({language === 'ta' ? 'தமிழ்' : 'English'})
                            </div>
                            <div className="summary-box">{receipt.whatsapp_summary}</div>
                        </div>

                        <div className="row wrap">
                            <button className="btn btn-primary" style={{ flex: 1 }} onClick={handleCopySummary}>
                                {copied ? <Check size={16} /> : <Copy size={16} />}
                                {copied ? 'Copied' : 'Copy Summary'}
                            </button>
                            {whatsappHref && (
                                <a className="btn btn-outline" href={whatsappHref} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', flex: 1 }}>
                                    <ExternalLink size={16} />
                                    Open WhatsApp
                                </a>
                            )}
                        </div>

                        <button className="btn btn-dark" onClick={() => setSelectedOutletCode(null)}>
                            Next Outlet on Beat
                        </button>
                    </div>
                ) : (
                    <>
                        <div className="card stack">
                            <div className="row-between" style={{ alignItems: 'flex-start' }}>
                                <div>
                                    <div className="row wrap" style={{ gap: 6 }}>
                                        <span className={`badge ${healthBadgeClass(brief.health)}`}>{brief.health}</span>
                                        <span className="badge badge-neutral">{brief.outlet_type}</span>
                                        <span className="badge badge-blue">{brief.outlet_code}</span>
                                    </div>
                                    <h2 style={{ marginTop: 8, fontSize: '1.2rem', letterSpacing: '-0.02em' }}>
                                        {brief.outlet_name}
                                    </h2>
                                    <div className="row muted wrap" style={{ marginTop: 4, gap: 12 }}>
                                        <span className="row" style={{ gap: 4 }}>
                                            <MapPin size={13} />
                                            {brief.town}
                                        </span>
                                        {brief.owner_name && <span>Owner: {brief.owner_name}</span>}
                                        {brief.phone && (
                                            <span className="row" style={{ gap: 4 }}>
                                                <Phone size={13} />
                                                {brief.phone}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <div className="muted">Priority</div>
                                    <div style={{ fontWeight: 700, fontSize: '1.15rem' }}>{brief.priority_score}</div>
                                </div>
                            </div>

                            <div className="stat-grid-3">
                                <div className="mini-stat">
                                    <div className="mini-stat-label">Latest ({formatMonth(brief.latest_month)})</div>
                                    <div className="mini-stat-val">{formatINR(brief.latest_value)}</div>
                                    <div className="muted" style={{ fontSize: '0.72rem' }}>{brief.latest_units} units</div>
                                </div>
                                <div className="mini-stat">
                                    <div className="mini-stat-label">MoM Change</div>
                                    <div
                                        className="mini-stat-val"
                                        style={{
                                            color:
                                                brief.mom_pct == null
                                                    ? 'var(--text-muted)'
                                                    : brief.mom_pct < 0
                                                        ? 'var(--danger)'
                                                        : 'var(--primary-dark)',
                                        }}
                                    >
                                        {brief.mom_pct == null ? '—' : `${brief.mom_pct > 0 ? '+' : ''}${brief.mom_pct}%`}
                                    </div>
                                    <div className="muted" style={{ fontSize: '0.72rem' }}>Prev: {formatINR(brief.prev_value)}</div>
                                </div>
                                <div className="mini-stat">
                                    <div className="mini-stat-label">Credit Terms</div>
                                    <div className="mini-stat-val">
                                        {brief.credit_days === null || brief.credit_days === undefined
                                            ? 'Missing'
                                            : brief.credit_days === 0
                                                ? 'COD'
                                                : `${brief.credit_days} days`}
                                    </div>
                                    <div className="muted" style={{ fontSize: '0.72rem' }}>{brief.visit_count_90d} visits (90d)</div>
                                </div>
                            </div>

                            <div>
                                <div className="muted" style={{ marginBottom: 4 }}>6-Month Billing Trend</div>
                                <div className="bar-chart">
                                    {(brief.billing_history || []).map((b) => (
                                        <div className="bar-col" key={b.month}>
                                            <div className="bar-value">{b.value > 0 ? formatINR(b.value).replace('₹', '') : '0'}</div>
                                            <div className="bar-track">
                                                <div
                                                    className="bar-fill"
                                                    style={{ height: `${b.value > 0 ? Math.max(8, (b.value / maxHistVal) * 100) : 0}%` }}
                                                />
                                            </div>
                                            <div className="bar-label">{formatMonth(b.month).split(' ')[0]}</div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {brief.is_shared_wall && (
                                <div className="alert-box alert-warn">
                                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                                    <div>
                                        <strong>Shared-wall cluster detected</strong>
                                        <div>
                                            Near{' '}
                                            {brief.shared_wall_neighbors
                                                .map((n) => `${n.outlet_name} (${n.outlet_code}, ${n.distance_m}m)`)
                                                .join(', ')}
                                            . GPS alone cannot distinguish this shop — scan counter QR or snap a photo below.
                                        </div>
                                    </div>
                                </div>
                            )}

                            {brief.data_gaps && brief.data_gaps.length > 0 && (
                                <div className="alert-box alert-info" style={{ flexDirection: 'column', gap: 8 }}>
                                    <div className="row" style={{ alignItems: 'flex-start' }}>
                                        <FileWarning size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                                        <div>
                                            <strong>Master data gaps:</strong> {brief.data_gaps.map((g) => g.replace(/_/g, ' ')).join(', ')}
                                        </div>
                                    </div>
                                    {hasMissingGps && (
                                        <div className="row wrap">
                                            <button
                                                type="button"
                                                className="btn btn-primary btn-sm"
                                                disabled={pinningGps}
                                                onClick={handlePinShopGps}
                                            >
                                                <LocateFixed size={14} />
                                                {pinningGps ? 'Pinning GPS...' : 'Pin Shop GPS Now'}
                                            </button>
                                            {pinFallbackReady && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline btn-sm"
                                                    disabled={pinningGps}
                                                    onClick={handlePinDemoCoords}
                                                >
                                                    Use {brief.town} Demo Pin
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {pinMsg && (
                                <div className="alert-box alert-ok">
                                    <LocateFixed size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                                    <div>{pinMsg}</div>
                                </div>
                            )}

                            <div className="mini-stat" style={{ background: '#f8fafc', border: '1px solid var(--border)' }}>
                                <div className="mini-stat-label">Last Visit Context</div>
                                {brief.last_visit_date ? (
                                    <div style={{ fontSize: '0.86rem', marginTop: 3 }}>
                                        <strong>{brief.last_visit_date}</strong> · {brief.last_visit_purpose}
                                        <div className="muted" style={{ marginTop: 2 }}>
                                            {brief.last_visit_remarks || 'No remarks recorded on previous visit'}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="muted" style={{ marginTop: 3 }}>No visits logged in the last 90 days.</div>
                                )}
                            </div>
                        </div>

                        <div className="card stack">
                            <div className="row-between">
                                <div className="section-title">1. Contextual Check-In</div>
                                {verificationMethod && (
                                    <span className="badge badge-steady">
                                        <Check size={12} /> Verified ({verificationMethod === 'qr_scan' ? 'QR' : 'Photo'})
                                    </span>
                                )}
                            </div>

                            <div className="verify-grid">
                                <button
                                    type="button"
                                    className={`verify-tile ${verificationMethod === 'qr_scan' ? 'selected' : ''}`}
                                    onClick={handleQrCheckIn}
                                >
                                    <QrCode size={22} />
                                    <span>Scan Counter QR</span>
                                    <span className="muted" style={{ fontSize: '0.72rem' }}>Instant shop-level proof</span>
                                </button>

                                <button
                                    type="button"
                                    className={`verify-tile ${verificationMethod === 'counter_photo' ? 'selected' : ''}`}
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <Camera size={22} />
                                    <span>Display / Invoice Photo</span>
                                    <span className="muted" style={{ fontSize: '0.72rem' }}>Snap counter or bill</span>
                                </button>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    style={{ display: 'none' }}
                                    onChange={handlePhotoChange}
                                />
                            </div>

                            {verificationMethod === 'qr_scan' && (
                                <div>
                                    <div className="muted" style={{ marginBottom: 4 }}>Counter QR Token (editable for demo)</div>
                                    <input
                                        className="text-input"
                                        value={qrInput}
                                        onChange={(e) => setQrInput(e.target.value)}
                                        placeholder={`QR-${brief.outlet_code}`}
                                    />
                                </div>
                            )}

                            {verificationMethod === 'counter_photo' && photoPreviewUrl && (
                                <div className="stack" style={{ gap: 6 }}>
                                    <img src={photoPreviewUrl} alt="Counter verification" className="photo-preview" />
                                    <span className="muted">{photoProof}</span>
                                </div>
                            )}

                            <div className="gps-panel">
                                <div className="row-between wrap">
                                    <span className="row" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                                        <Navigation size={13} />
                                        Soft Geofence (passive, never blocks)
                                    </span>
                                    {previewGeoBadge && (
                                        <span className={`badge ${previewGeoBadge.cls}`}>{previewGeoBadge.text}</span>
                                    )}
                                </div>

                                <div className="gps-mode-row">
                                    <button
                                        type="button"
                                        className={`gps-pill ${gpsMode === 'live' ? 'active' : ''}`}
                                        onClick={() => applyGpsMode('live', brief)}
                                    >
                                        Live GPS
                                    </button>
                                    <button
                                        type="button"
                                        className={`gps-pill ${gpsMode === 'demo_near' ? 'active' : ''}`}
                                        onClick={() => applyGpsMode('demo_near', brief)}
                                    >
                                        Demo: At Counter
                                    </button>
                                    <button
                                        type="button"
                                        className={`gps-pill ${gpsMode === 'demo_far' ? 'active' : ''}`}
                                        onClick={() => applyGpsMode('demo_far', brief)}
                                    >
                                        Demo: 2.5 km Away
                                    </button>
                                </div>

                                {gpsMsg ? (
                                    <div className="muted" style={{ fontSize: '0.75rem' }}>{gpsMsg}</div>
                                ) : checkinCoords ? (
                                    <div className="muted" style={{ fontSize: '0.74rem' }}>
                                        Captured: {checkinCoords.lat}, {checkinCoords.lon}
                                    </div>
                                ) : null}
                            </div>
                        </div>

                        <div className="card stack">
                            <div className="row-between">
                                <div className="section-title">2. {brief.outlet_type} Checklist</div>
                                <span className="badge badge-neutral">{doneCount}/{checklistState.length} done</span>
                            </div>

                            <div className="stack" style={{ gap: 8 }}>
                                {checklistState.map((row, idx) => (
                                    <button
                                        type="button"
                                        key={idx}
                                        className={`checklist-item ${row.done ? 'done' : ''}`}
                                        onClick={() => toggleChecklist(idx)}
                                    >
                                        {row.done ? <CheckCircle2 size={18} style={{ flexShrink: 0 }} /> : <Circle size={18} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />}
                                        <span style={{ fontSize: '0.88rem', fontWeight: 500 }}>{row.item}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="card stack">
                            <div className="row-between">
                                <div className="section-title">3. Notes & Owner Summary</div>
                                <div className="mode-switch" style={{ padding: 2 }}>
                                    <button
                                        type="button"
                                        className={`mode-btn ${language === 'en' ? 'active' : ''}`}
                                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                                        onClick={() => setLanguage('en')}
                                    >
                                        EN
                                    </button>
                                    <button
                                        type="button"
                                        className={`mode-btn ${language === 'ta' ? 'active' : ''}`}
                                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                                        onClick={() => setLanguage('ta')}
                                    >
                                        தமிழ்
                                    </button>
                                </div>
                            </div>

                            <div className="verify-grid">
                                <div>
                                    <div className="muted" style={{ marginBottom: 4 }}>Purpose</div>
                                    <select className="select-input" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                                        <option>Routine Visit</option>
                                        <option>Collection</option>
                                        <option>Order</option>
                                        <option>Follow Up</option>
                                        <option>Stock Check</option>
                                        <option>Complaint</option>
                                    </select>
                                </div>
                                <div>
                                    <div className="muted" style={{ marginBottom: 4 }}>Duration (mins)</div>
                                    <input
                                        className="text-input"
                                        type="number"
                                        min="1"
                                        max="180"
                                        value={durationMins}
                                        onChange={(e) => setDurationMins(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="pill-row">
                                {QUICK_REMARKS.map((chip) => (
                                    <button
                                        type="button"
                                        key={chip}
                                        className="chip"
                                        onClick={() => setRemarks((prev) => (prev ? `${prev}; ${chip}` : chip))}
                                    >
                                        + {chip}
                                    </button>
                                ))}
                            </div>

                            <textarea
                                className="textarea-input"
                                placeholder="Outcome, blocker, or promised support action..."
                                value={remarks}
                                onChange={(e) => setRemarks(e.target.value)}
                            />

                            <button type="button" className="btn btn-outline btn-sm" onClick={toggleVoiceCapture}>
                                {listening ? <MicOff size={15} /> : <Mic size={15} />}
                                {listening ? 'Listening... tap to stop' : `Voice Note (${language === 'ta' ? 'Tamil' : 'English'})`}
                            </button>
                            {voiceNoteMsg && <div className="muted">{voiceNoteMsg}</div>}

                            {submitError && <div className="alert-box alert-danger">{submitError}</div>}

                            <button type="button" className="btn btn-primary" disabled={submitting} onClick={handleSubmit}>
                                <Send size={16} />
                                {submitting ? 'Saving Visit...' : 'Finish Visit & Send Owner Summary'}
                            </button>
                        </div>
                    </>
                )}
            </div>
        )
    }

    return (
        <div className="stack">
            <div className="card stack">
                <div>
                    <div className="muted" style={{ marginBottom: 5 }}>Select BDM & Territory</div>
                    <select
                        className="select-input"
                        value={selectedBdmCode}
                        onChange={(e) => onChangeBdm(e.target.value)}
                    >
                        {bdms.map((b) => (
                            <option key={b.bdm_code} value={b.bdm_code}>
                                {b.name} — {b.territory} ({b.bdm_code})
                            </option>
                        ))}
                    </select>
                </div>

                {beatData?.summary && (
                    <div className="stat-grid-4">
                        <div className="mini-stat">
                            <div className="mini-stat-label">Total</div>
                            <div className="mini-stat-val">{beatData.summary.total}</div>
                        </div>
                        <div className="mini-stat" style={{ background: 'var(--danger-soft)' }}>
                            <div className="mini-stat-label" style={{ color: 'var(--danger)' }}>Slipping</div>
                            <div className="mini-stat-val" style={{ color: 'var(--danger)' }}>{beatData.summary.slipping}</div>
                        </div>
                        <div className="mini-stat" style={{ background: 'var(--warning-soft)' }}>
                            <div className="mini-stat-label" style={{ color: 'var(--warning)' }}>Dormant</div>
                            <div className="mini-stat-val" style={{ color: 'var(--warning)' }}>{beatData.summary.dormant}</div>
                        </div>
                        <div className="mini-stat" style={{ background: 'var(--primary-soft)' }}>
                            <div className="mini-stat-label" style={{ color: 'var(--primary-dark)' }}>Steady</div>
                            <div className="mini-stat-val" style={{ color: 'var(--primary-dark)' }}>{beatData.summary.steady}</div>
                        </div>
                    </div>
                )}

                <div className="search-wrap">
                    <Search size={16} />
                    <input
                        className="text-input"
                        placeholder="Search shop, code, owner, or type..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                    />
                </div>

                <div className="pill-row">
                    {['All', 'Slipping', 'Dormant', 'Steady'].map((tab) => (
                        <button
                            key={tab}
                            className={`pill-btn ${filter === tab ? 'active' : ''}`}
                            onClick={() => setFilter(tab)}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            {loadingBeat ? (
                <div className="card center-state">Loading prioritised beat...</div>
            ) : beatError ? (
                <div className="card stack">
                    <div className="alert-box alert-danger">{beatError}</div>
                    <button
                        className="btn btn-outline btn-sm"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => {
                            setLoadingBeat(true)
                            setBeatError('')
                            fetchBdmBeat(selectedBdmCode)
                                .then(setBeatData)
                                .catch((err) => setBeatError(err.message || 'Failed to load beat.'))
                                .finally(() => setLoadingBeat(false))
                        }}
                    >
                        Retry
                    </button>
                </div>
            ) : filteredBeat.length === 0 ? (
                <div className="card center-state">No outlets match this filter.</div>
            ) : (
                <div className="stack" style={{ gap: 10 }}>
                    {filteredBeat.map((o) => (
                        <button key={o.outlet_code} className="beat-item" onClick={() => openOutlet(o.outlet_code)}>
                            <div className="row-between" style={{ width: '100%' }}>
                                <div className="row wrap" style={{ gap: 6 }}>
                                    <span className={`badge ${healthBadgeClass(o.health)}`}>{o.health}</span>
                                    <span className="badge badge-neutral">{o.outlet_type}</span>
                                    {o.is_shared_wall && (
                                        <span className="badge badge-wall">
                                            <AlertTriangle size={11} /> Shared Wall
                                        </span>
                                    )}
                                </div>
                                <span className="muted" style={{ fontWeight: 600 }}>#{o.priority_score}</span>
                            </div>

                            <div className="row-between" style={{ width: '100%' }}>
                                <div>
                                    <div className="beat-title">{o.outlet_name}</div>
                                    <div className="muted">
                                        {o.outlet_code} · {o.owner_name || 'Owner not listed'}
                                    </div>
                                </div>
                                <ChevronRight size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                            </div>

                            <div className="row-between wrap muted" style={{ width: '100%', paddingTop: 4, borderTop: '1px solid var(--surface-muted)' }}>
                                <span>
                                    Latest: <strong style={{ color: 'var(--text)' }}>{formatINR(o.latest_value)}</strong>
                                    {o.mom_pct !== null && (
                                        <span style={{ color: o.mom_pct < 0 ? 'var(--danger)' : 'var(--primary-dark)', marginLeft: 5 }}>
                                            ({o.mom_pct > 0 ? '+' : ''}{o.mom_pct}%)
                                        </span>
                                    )}
                                </span>
                                <span className="row" style={{ gap: 4 }}>
                                    <Clock size={12} />
                                    {o.last_visit_date ? `Last: ${o.last_visit_date}` : 'No visit (90d)'}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}