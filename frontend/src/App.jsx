import React, { useEffect, useState } from 'react'
import { ArrowRight, ExternalLink, LayoutDashboard, Smartphone } from 'lucide-react'
import { fetchBdms } from './api'
import BDMView from './pages/BDMView'
import ManagerView from './pages/ManagerView'

function readRoute() {
    const rawPath = window.location.pathname.replace(/\/+$/, '') || '/'
    const params = new URLSearchParams(window.location.search)
    const bdmParam = params.get('bdm') || ''
    if (rawPath === '/bdm') return { view: 'bdm', bdmParam }
    if (rawPath === '/manager') return { view: 'manager', bdmParam: '' }
    return { view: 'home', bdmParam: '' }
}

function isPlainLeftClick(e) {
    return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}

export default function App() {
    const initial = readRoute()
    const [view, setView] = useState(initial.view)
    const [bdms, setBdms] = useState([])
    const [selectedBdmCode, setSelectedBdmCode] = useState(initial.bdmParam || 'BDM002')
    const [refreshKey, setRefreshKey] = useState(0)
    const [loadError, setLoadError] = useState('')

    const navigate = (path) => {
        if (window.location.pathname + window.location.search !== path) {
            window.history.pushState({}, '', path)
        }
        const next = readRoute()
        setView(next.view)
        if (next.bdmParam) {
            setSelectedBdmCode(next.bdmParam)
        }
        window.scrollTo({ top: 0 })
    }

    const handleLinkClick = (path) => (e) => {
        if (isPlainLeftClick(e)) {
            e.preventDefault()
            navigate(path)
        }
    }

    useEffect(() => {
        const onPopState = () => {
            const next = readRoute()
            setView(next.view)
            if (next.bdmParam) setSelectedBdmCode(next.bdmParam)
        }
        window.addEventListener('popstate', onPopState)
        return () => window.removeEventListener('popstate', onPopState)
    }, [])

    useEffect(() => {
        if (view === 'bdm') {
            document.title = 'BDM Field App — BDM Copilot'
        } else if (view === 'manager') {
            document.title = 'Manager Dashboard — BDM Copilot'
        } else {
            document.title = 'BDM Copilot — Field Sales Intelligence'
        }
    }, [view])

    useEffect(() => {
        fetchBdms()
            .then((list) => {
                setBdms(list)
                setLoadError('')
                if (list.length > 0 && !list.some((b) => b.bdm_code === selectedBdmCode)) {
                    setSelectedBdmCode(list[0].bdm_code)
                }
            })
            .catch(() => {
                setLoadError('Could not reach backend at http://127.0.0.1:8000. Make sure uvicorn is running.')
            })
    }, [refreshKey])

    const handleDataChanged = () => {
        setRefreshKey((k) => k + 1)
    }

    const handleChangeBdm = (code) => {
        setSelectedBdmCode(code)
        if (view === 'bdm') {
            const nextUrl = `/bdm?bdm=${encodeURIComponent(code)}`
            if (window.location.pathname + window.location.search !== nextUrl) {
                window.history.replaceState({}, '', nextUrl)
            }
        }
    }

    const handleInspectBdm = (code) => {
        navigate(`/bdm?bdm=${encodeURIComponent(code)}`)
    }

    if (view === 'home') {
        return (
            <div className="portal-page">
                <div className="portal-shell">
                    <div className="portal-brand">
                        <div className="brand-mark brand-mark-lg">BC</div>
                        <div>
                            <h1 className="portal-title">BDM Copilot</h1>
                            <p className="portal-sub">
                                Choose your workspace — separate interfaces for field BDMs and sales managers.
                            </p>
                        </div>
                    </div>

                    {loadError && <div className="alert-box alert-danger">{loadError}</div>}

                    <div className="portal-grid">
                        <a href="/bdm" className="portal-card portal-card-bdm" onClick={handleLinkClick('/bdm')}>
                            <div className="portal-icon bdm-icon">
                                <Smartphone size={24} />
                            </div>
                            <div className="portal-card-body">
                                <div className="portal-card-title">BDM Field App</div>
                                <p className="muted">
                                    Mobile-first beat list, pre-visit counter brief, QR/photo check-in, 5-point outlet checklist, and Tamil/English WhatsApp owner summary.
                                </p>
                            </div>
                            <div className="portal-card-foot">
                                <code className="route-pill">/bdm</code>
                                <span className="portal-go">
                                    Open <ArrowRight size={15} />
                                </span>
                            </div>
                        </a>

                        <a href="/manager" className="portal-card portal-card-manager" onClick={handleLinkClick('/manager')}>
                            <div className="portal-icon manager-icon">
                                <LayoutDashboard size={24} />
                            </div>
                            <div className="portal-card-body">
                                <div className="portal-card-title">Manager Dashboard</div>
                                <p className="muted">
                                    Territory scorecard, 6-month revenue & silent-churn radar, top reported blockers, visit trust anomalies, and CSV data reload.
                                </p>
                            </div>
                            <div className="portal-card-foot">
                                <code className="route-pill">/manager</code>
                                <span className="portal-go">
                                    Open <ArrowRight size={15} />
                                </span>
                            </div>
                        </a>
                    </div>

                    <div className="portal-tip muted">
                        Tip: Right-click or Ctrl+click either link to open both interfaces side by side in separate tabs.
                    </div>
                </div>
            </div>
        )
    }

    if (view === 'bdm') {
        return (
            <div className="shell-bdm">
                <header className="topbar topbar-bdm">
                    <div className="topbar-inner topbar-inner-mobile">
                        <a href="/" className="brand brand-link" onClick={handleLinkClick('/')}>
                            <div className="brand-mark">BC</div>
                            <div>
                                <div className="brand-title">BDM Field App</div>
                                <div className="brand-sub">Counter brief & verified check-in</div>
                            </div>
                        </a>

                        <a href="/" className="header-link" onClick={handleLinkClick('/')}>
                            All Views
                        </a>
                    </div>
                </header>

                <main className="page-shell">
                    <div className="mobile-frame">
                        {loadError && (
                            <div className="alert-box alert-danger" style={{ marginBottom: 14 }}>
                                {loadError}
                            </div>
                        )}
                        <BDMView
                            bdms={bdms}
                            selectedBdmCode={selectedBdmCode}
                            onChangeBdm={handleChangeBdm}
                            onVisitSaved={handleDataChanged}
                            refreshKey={refreshKey}
                        />
                    </div>
                </main>
            </div>
        )
    }

    return (
        <div className="shell-manager">
            <header className="topbar topbar-manager">
                <div className="topbar-inner">
                    <a href="/" className="brand brand-link" onClick={handleLinkClick('/')}>
                        <div className="brand-mark brand-mark-manager">BC</div>
                        <div>
                            <div className="brand-title">Manager Visibility Dashboard</div>
                            <div className="brand-sub">Territory performance, churn radar & visit trust</div>
                        </div>
                    </a>

                    <div className="row" style={{ gap: 10 }}>
                        <a href="/bdm" className="header-link" target="_blank" rel="noreferrer">
                            <Smartphone size={14} />
                            Open BDM App
                            <ExternalLink size={12} />
                        </a>
                        <a href="/" className="header-link header-link-subtle" onClick={handleLinkClick('/')}>
                            All Views
                        </a>
                    </div>
                </div>
            </header>

            <main className="page-shell">
                <div className="desktop-frame">
                    {loadError && (
                        <div className="alert-box alert-danger" style={{ marginBottom: 14 }}>
                            {loadError}
                        </div>
                    )}
                    <ManagerView
                        refreshKey={refreshKey}
                        onDataChanged={handleDataChanged}
                        onInspectBdm={handleInspectBdm}
                    />
                </div>
            </main>
        </div>
    )
}