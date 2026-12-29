const API_BASE = import.meta.env.VITE_API_URL || ''

async function request(path, options = {}) {
    const res = await fetch(`${API_BASE}${path}`, options)
    if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `Request failed: ${res.status}`)
    }
    return res.json()
}

export function fetchBdms() {
    return request('/api/bdms')
}

export function fetchBdmBeat(bdmCode) {
    return request(`/api/bdm/${encodeURIComponent(bdmCode)}/beat`)
}

export function fetchOutletBrief(outletCode) {
    return request(`/api/outlet/${encodeURIComponent(outletCode)}/brief`)
}

export function submitVisitCheckIn(payload) {
    return request('/api/visits/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    })
}
export function updateOutletLocation(outletCode, latitude, longitude) {
    return request(`/api/outlet/${encodeURIComponent(outletCode)}/location`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ latitude, longitude }),
    })
}

export function fetchManagerDashboard() {
    return request('/api/manager/dashboard')
}

export function reloadAllData() {
    return request('/api/admin/reload', { method: 'POST' })
}

export function uploadCsvFile(fileKey, file) {
    const form = new FormData()
    form.append('file', file)
    return request(`/api/admin/upload/${fileKey}`, {
        method: 'POST',
        body: form,
    })
}

export function formatINR(value) {
    const num = Number(value || 0)
    if (num >= 1e7) return `₹${(num / 1e7).toFixed(2)} Cr`
    if (num >= 1e5) return `₹${(num / 1e5).toFixed(2)} L`
    if (num >= 1e3) return `₹${(num / 1e3).toFixed(1)}K`
    return `₹${Math.round(num).toLocaleString('en-IN')}`
}

export function formatMonth(ym) {
    if (!ym) return ''
    const [y, m] = ym.split('-')
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const idx = parseInt(m, 10) - 1
    return months[idx] ? `${months[idx]} '${y.slice(2)}` : ym
}