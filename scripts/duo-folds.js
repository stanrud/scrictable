// ╭────────────────────────────────────────────────╮
// │  DUO FOLDS · build 1                           │
// │  Counts every open and close of your iPhone    │
// │  Duo, and shows it on your Home/Lock Screen.   │
// ╰────────────────────────────────────────────────╯
//
//  How it runs
//    • From a Shortcuts automation → logs one fold, returns the new total
//    • Inside the Scriptable app   → menu: previews, undo, backup copy
//    • As a widget                 → small · medium · large · extra large · lock screen
//
//  Widget parameter (long-press widget → Edit Widget → Parameter):
//    dark (default) · light · auto
//
//  History stays in duo_folds.json (same file as earlier builds),
//  so replacing this code never touches your count.

const VERSION = 1          // name kept so earlier builds' updater recognises this one
const UPDATE_URL = ""      // raw URL of the hosted script, once there is one
const PER_LEVEL = 250
const MONDAY_FIRST = true
const HEAT_WEEKS = 17
const REFRESH_MIN = 10

const RANKS = ["Hinge Rookie", "Snap Apprentice", "Fold Regular", "Crease Captain", "Hinge Virtuoso", "Fold Mythic"]
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WEEK_LETTERS = MONDAY_FIRST ? "MTWTFSS" : "SMTWTFS"
const WEEK_NAMES = MONDAY_FIRST
    ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

// ═════════════════════ calendar math ═════════════════════

const pad2 = n => String(n).padStart(2, "0")
const stamp = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const unstamp = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d) }
const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n) // DST-safe
const dayGap = (a, b) => Math.round((dayStart(b) - dayStart(a)) / 864e5)
const rowOf = d => MONDAY_FIRST ? (d.getDay() + 6) % 7 : d.getDay()
const zeros = n => new Array(n).fill(0)
const isStamp = k => /^\d{4}-\d\d-\d\d$/.test(k)

// ═════════════════════ storage ═════════════════════

const Store = (() => {
    let fm
    try { fm = FileManager.iCloud(); fm.documentsDirectory() } catch (_) { fm = FileManager.local() }
    const at = name => fm.joinPath(fm.documentsDirectory(), name)
    const MAIN = at("duo_folds.json")
    const BACKUP = at("duo_folds.backup.json")
    const LEGACY = at("duo_count.txt")

    async function pull(path) {
        if (!fm.fileExists(path)) return null
        try { await fm.downloadFileFromiCloud(path) } catch (_) { }
        return fm.readString(path)
    }

    async function readJSON(path) {
        const raw = await pull(path)
        if (raw === null || raw === undefined) return { missing: true }
        try {
            const v = JSON.parse(raw)
            return v && typeof v === "object" ? { value: v } : { broken: true }
        } catch (_) { return { broken: true } }
    }

    // Repairs shape only; never lowers a number that is already there.
    function normalise(raw) {
        const db = Object.assign({}, raw)
        db.total = Math.max(0, Number.isFinite(+db.total) ? Math.floor(+db.total) : 0)
        const days = {}
        if (db.days && typeof db.days === "object") {
            for (const [k, n] of Object.entries(db.days)) if (isStamp(k) && +n >= 0) days[k] = Math.floor(+n)
        }
        db.days = days
        const h = db.hours && Array.isArray(db.hours.h) && db.hours.h.length === 24 ? db.hours.h.map(x => +x || 0) : zeros(24)
        db.hours = { date: (db.hours && db.hours.date) || "", h }
        db.hourTotals = Array.isArray(db.hourTotals) && db.hourTotals.length === 24 ? db.hourTotals.map(x => +x || 0) : h.slice()
        db.last = Number.isFinite(+db.last) && +db.last > 0 ? +db.last : null
        return db
    }

    async function load() {
        const main = await readJSON(MAIN)
        if (main.value) return { db: normalise(main.value), note: null }

        let note = null
        if (main.broken) {
            // Keep the unreadable file aside instead of overwriting it.
            try { fm.copy(MAIN, at(`duo_folds.unreadable-${Date.now()}.json`)) } catch (_) { }
            note = "Your data file couldn't be read. A copy was kept next to it."
        }

        const backup = await readJSON(BACKUP)
        if (backup.value) {
            return { db: normalise(backup.value), note: (note ? note + " " : "") + "Restored from the daily backup." }
        }

        const fresh = normalise({})
        const legacy = await pull(LEGACY)
        if (legacy) fresh.total = Math.max(0, parseInt(legacy, 10) || 0)
        return { db: fresh, note }
    }

    function save(db) {
        const today = stamp(new Date())
        if (db.backupDay !== today && fm.fileExists(MAIN)) {
            // One snapshot per day of yesterday's last good state.
            try {
                const raw = fm.readString(MAIN)
                JSON.parse(raw) // never let a broken file replace a good backup
                fm.writeString(BACKUP, raw)
                db.backupDay = today
            } catch (_) { }
        }
        db.v = VERSION
        fm.writeString(MAIN, JSON.stringify(db))
    }

    function exportCopy(db) {
        const name = `duo_folds.export-${stamp(new Date())}.json`
        fm.writeString(at(name), JSON.stringify(db, null, 2))
        return name
    }

    return { load, save, exportCopy }
})()

// ═════════════════════ events ═════════════════════

function addFold(db, when = new Date()) {
    const k = stamp(when), h = when.getHours()
    db.total += 1
    db.days[k] = (db.days[k] || 0) + 1
    if (db.hours.date !== k) db.hours = { date: k, h: zeros(24) }
    db.hours.h[h] += 1
    db.hourTotals[h] += 1
    db.last = when.getTime()
}

// Takes back the most recent fold (e.g. a stray automation run). One step only.
function undoFold(db) {
    if (!db.last || db.total <= 0) return false
    const when = new Date(db.last), k = stamp(when), h = when.getHours()
    db.total -= 1
    if (db.days[k] > 0) db.days[k] -= 1
    if (db.hours.date === k && db.hours.h[h] > 0) db.hours.h[h] -= 1
    if (db.hourTotals[h] > 0) db.hourTotals[h] -= 1
    db.last = null
    return true
}

// ═════════════════════ numbers ═════════════════════

const peakIndex = arr => { let at = -1, top = 0; arr.forEach((v, i) => { if (v > top) { top = v; at = i } }); return at }

function analyse(db, now = new Date()) {
    const today = dayStart(now)
    const on = d => db.days[stamp(d)] || 0
    const keys = Object.keys(db.days).filter(isStamp).sort()
    const first = keys.length ? unstamp(keys[0]) : today
    const fullDays = Math.max(0, dayGap(first, today)) // finished days since tracking began

    // one pass over every finished day
    let past = 0
    const wd = Array.from({ length: 7 }, () => ({ sum: 0, days: 0 }))
    for (let i = 0; i < fullDays; i++) {
        const d = plusDays(first, i), n = on(d)
        past += n
        wd[rowOf(d)].sum += n
        wd[rowOf(d)].days += 1
    }
    const ready = fullDays >= 2
    const avg = ready ? past / fullDays : null

    const mStart = new Date(today.getFullYear(), today.getMonth(), 1)
    const mFrom = first > mStart ? first : mStart
    const mDays = Math.max(0, dayGap(mFrom, today))
    let mSum = 0
    for (let i = 0; i < mDays; i++) mSum += on(plusDays(mFrom, i))

    // streak stays alive until today ends without a fold
    let streak = 0
    for (let d = on(today) ? today : plusDays(today, -1); on(d) > 0; d = plusDays(d, -1)) streak++

    let best = null
    for (const k of keys) if (db.days[k] > 0 && (!best || db.days[k] > best.n)) best = { n: db.days[k], date: unstamp(k) }

    const span = n => Array.from({ length: n }, (_, i) => {
        const d = plusDays(today, i - n + 1)
        return { date: d, n: on(d), today: i === n - 1 }
    })

    const heatStart = plusDays(today, -((HEAT_WEEKS - 1) * 7 + rowOf(today)))
    const heat = []
    for (let c = 0; c < HEAT_WEEKS; c++) {
        for (let r = 0; r < 7; r++) {
            const d = plusDays(heatStart, c * 7 + r)
            heat.push({ c, r, date: d, n: on(d), future: d > today, untracked: d < first, today: +d === +today })
        }
    }

    const hoursToday = db.hours.date === stamp(today) ? db.hours.h.slice() : zeros(24)
    const last7 = span(7)
    const level = Math.floor(db.total / PER_LEVEL) + 1

    return {
        total: db.total,
        today: on(today),
        diff: on(today) - on(plusDays(today, -1)),
        last: db.last,
        level,
        rank: RANKS[Math.min(level - 1, RANKS.length - 1)],
        progress: (db.total % PER_LEVEL) / PER_LEVEL,
        toNext: PER_LEVEL - (db.total % PER_LEVEL),
        ready, avg,
        unlockIn: Math.max(1, 2 - fullDays),
        monthAvg: mDays > 0 ? mSum / mDays : null,
        monthName: MONTH[today.getMonth()],
        monthShort: MON[today.getMonth()],
        streak, best,
        usual: peakIndex(db.hourTotals),
        hoursToday,
        peak: peakIndex(hoursToday),
        last7,
        weekTotal: last7.reduce((a, d) => a + d.n, 0),
        last14: span(14),
        heat,
        weekday: wd.map(x => (x.days ? x.sum / x.days : 0)),
    }
}

// ═════════════════════ look ═════════════════════

const THEMES = {
    dark: {
        sky: ["#211a2e", "#0c0a12"], ink: "#f6f1e9", sub: "#a79fb8", faint: "#655e78",
        rail: "#2c2639", panel: "#ffffff", panelAlpha: 0.055,
        warm: "#ffc46b", hot: "#ff7a50", good: "#8be3b0", bad: "#ff6f6f",
    },
    light: {
        sky: ["#fbf7f1", "#efe7dc"], ink: "#231d2b", sub: "#6f6680", faint: "#a39bb0",
        rail: "#e5dccf", panel: "#000000", panelAlpha: 0.045,
        warm: "#f2a93b", hot: "#e3572b", good: "#2f9e66", bad: "#d64545",
    },
}
let T = THEMES.dark

function pickTheme(param) {
    const p = String(param || "").trim().toLowerCase()
    if (p === "light") return THEMES.light
    if (p === "auto") return Device.isUsingDarkAppearance() ? THEMES.dark : THEMES.light
    return THEMES.dark
}

function mix(a, b, t) {
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
    const A = rgb(a), B = rgb(b)
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("")
}

const heatColors = () => [T.rail, mix(T.rail, T.warm, 0.45), T.warm, mix(T.warm, T.hot, 0.55), T.hot]

function heatStep(n, ref) {
    if (n <= 0) return 0
    if (!ref) return 2
    const r = n / ref
    return r < 0.5 ? 1 : r < 1 ? 2 : r < 1.5 ? 3 : 4
}

const col = (hex, a = 1) => new Color(hex, a)
const font = (size, weight = "medium", mono = false) => Font[weight + (mono ? "MonospacedSystemFont" : "SystemFont")](size)
const fmt = n => Number(n).toLocaleString()
const compact = n => (n < 10000 ? fmt(n) : (n / 1000).toFixed(n < 100000 ? 1 : 0) + "k")
const hourName = h => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`
const shortDate = d => `${MON[d.getMonth()]} ${d.getDate()}`

// ─── widget building blocks ───

function put(stack, str, size, weight, color, opts = {}) {
    const t = stack.addText(String(str))
    t.font = font(size, weight, opts.mono)
    t.textColor = col(color)
    if (opts.fit) { t.lineLimit = 1; t.minimumScaleFactor = opts.fit }
    return t
}

function caps(stack, str, color = T.faint, size = 9) {
    return put(stack, String(str).toUpperCase(), size, "semibold", color, { mono: true })
}

function icon(stack, name, size, hex) {
    const sym = SFSymbol.named(name) || SFSymbol.named("circle.fill")
    const img = stack.addImage(sym.image)
    img.imageSize = new Size(size, size)
    img.tintColor = col(hex)
    return img
}

function centered(parent, build) {
    const row = parent.addStack()
    row.addSpacer()
    build(row)
    row.addSpacer()
    return row
}

function shell(pad) {
    const w = new ListWidget()
    const g = new LinearGradient()
    g.colors = T.sky.map(h => col(h))
    g.locations = [0, 1]
    g.startPoint = new Point(0.2, 0)
    g.endPoint = new Point(0.8, 1)
    w.backgroundGradient = g
    w.setPadding(pad, pad, pad, pad)
    return w
}

function topBar(parent, withLast) {
    const row = parent.addStack()
    row.centerAlignContent()
    icon(row, "rectangle.split.2x1", 12, T.hot)
    row.addSpacer(5)
    put(row, "DUO FOLDS", 10, "bold", T.sub, { mono: true })
    row.addSpacer()
    if (withLast !== undefined) {
        if (withLast) {
            caps(row, "last ", T.faint)
            const d = row.addDate(new Date(withLast))
            d.applyRelativeStyle() // ticks live between refreshes
            d.font = font(9, "semibold", true)
            d.textColor = col(T.sub)
            d.lineLimit = 1
        } else caps(row, "no folds yet")
    }
    return row
}

function delta(stack, d, size) {
    if (!d) return put(stack, "±0", size, "semibold", T.faint, { mono: true })
    return put(stack, (d > 0 ? "▲" : "▼") + fmt(Math.abs(d)), size, "bold", d > 0 ? T.good : T.bad, { mono: true })
}

function chip(row, title, value, width, extra) {
    const c = row.addStack()
    c.layoutVertically()
    c.setPadding(8, 10, 8, 10)
    c.cornerRadius = 12
    c.backgroundColor = col(T.panel, T.panelAlpha)
    if (width) c.size = new Size(width, 0)
    const t = c.addStack(); caps(t, title); t.addSpacer()
    c.addSpacer(3)
    const v = c.addStack()
    v.bottomAlignContent()
    put(v, value, 18, "heavy", T.ink, { fit: 0.6 })
    if (extra) { v.addSpacer(4); extra(v) }
    v.addSpacer()
    return c
}

function sectionLabel(w, left, right) {
    const r = w.addStack()
    r.centerAlignContent()
    caps(r, left, T.sub)
    r.addSpacer()
    if (typeof right === "function") right(r)
    else if (right) caps(r, right, T.sub)
    return r
}

function picture(w, img, width, height) {
    const i = w.addImage(img)
    i.imageSize = new Size(width, height)
    return i
}

// ─── drawing ───

function canvas(w, h) {
    const c = new DrawContext()
    c.size = new Size(w, h)
    c.opaque = false
    c.respectScreenScale = true
    return c
}

function pill(c, x, y, w, h, r, hex, a = 1) {
    const p = new Path()
    p.addRoundedRect(new Rect(x, y, w, h), r, r)
    c.addPath(p)
    c.setFillColor(col(hex, a))
    c.fillPath()
}

function textAt(c, s, rect, size, weight, hex, align = "center") {
    c.setFont(font(size, weight, true))
    c.setTextColor(col(hex))
    if (align === "left") c.setTextAlignedLeft()
    else if (align === "right") c.setTextAlignedRight()
    else c.setTextAlignedCenter()
    c.drawTextInRect(String(s), rect)
}

// Progress ring, starting at 12 o'clock, with a soft halo and round caps.
function drawRing(size, pct, thick, trackHex, trackA, fillHex) {
    const c = canvas(size, size)
    const cx = size / 2, cy = size / 2, r = (size - thick) / 2 - 3
    c.setLineWidth(thick)
    c.setStrokeColor(col(trackHex, trackA))
    c.strokeEllipse(new Rect(cx - r, cy - r, r * 2, r * 2))

    const p = Math.max(0, Math.min(1, pct))
    if (p <= 0) return c.getImage()
    const steps = Math.max(4, Math.ceil(140 * p))
    const pts = []
    for (let i = 0; i <= steps; i++) {
        const a = -Math.PI / 2 + 2 * Math.PI * p * (i / steps)
        pts.push(new Point(cx + r * Math.cos(a), cy + r * Math.sin(a)))
    }
    for (const [lw, a] of [[thick + 5, 0.18], [thick, 1]]) {
        const path = new Path()
        path.addLines(pts)
        c.addPath(path)
        c.setStrokeColor(col(fillHex, a))
        c.setLineWidth(lw)
        c.strokePath()
    }
    c.setFillColor(col(fillHex))
    for (const e of [pts[0], pts[pts.length - 1]]) {
        c.fillEllipse(new Rect(e.x - thick / 2, e.y - thick / 2, thick, thick))
    }
    return c.getImage()
}

// Capsule columns, one per day. Colour follows how the day compares to your average.
function drawColumns(days, w, h, ref) {
    const c = canvas(w, h)
    const n = days.length, g = n > 10 ? 4 : 7
    const bw = (w - g * (n - 1)) / n
    const top = 15, foot = 15, area = h - top - foot
    const max = Math.max(1, ...days.map(d => d.n))
    const heats = heatColors()
    const r = Math.min(bw / 2, 6)

    days.forEach((d, i) => {
        const x = i * (bw + g)
        pill(c, x, top, bw, area, r, T.rail, 0.5)
        const bh = d.n ? Math.max(r * 2, (d.n / max) * area) : 0
        const tone = d.today ? T.hot : heats[Math.min(3, Math.max(1, heatStep(d.n, ref || max)))]
        if (bh) pill(c, x, top + area - bh, bw, bh, r, tone)
        if (n <= 7 || d.today || d.n === max) {
            textAt(c, compact(d.n), new Rect(x - 10, top + area - bh - 14, bw + 20, 13), 9, d.today ? "bold" : "medium", d.today ? T.ink : T.sub)
        }
        textAt(c, "SMTWTFS"[d.date.getDay()], new Rect(x - 2, h - 12, bw + 4, 12), 9, d.today ? "bold" : "medium", d.today ? T.ink : T.faint)
    })
    return c.getImage()
}

// 24 heat cells for today, with a marker under the current hour.
function drawHourStrip(hours, w, h) {
    const c = canvas(w, h)
    const g = 2, cw = (w - g * 23) / 24, ch = h - 14
    const max = Math.max(1, ...hours)
    const heats = heatColors()
    const nowH = new Date().getHours()
    hours.forEach((v, i) => {
        const step = v ? Math.min(4, 1 + Math.floor((v / max) * 3.999)) : 0
        pill(c, i * (cw + g), 0, cw, ch, 3, heats[step])
        if (i === nowH) pill(c, i * (cw + g), ch + 2, cw, 2, 1, T.ink, 0.8)
    })
        ;[[0, "12a"], [6, "6a"], [12, "12p"], [18, "6p"]].forEach(([hh, t]) => {
            textAt(c, t, new Rect(hh * (cw + g), h - 10, 30, 10), 8, "medium", T.faint, "left")
        })
    return c.getImage()
}

// GitHub-style grid: one column per week, newest on the right.
function drawHeatmap(s, w) {
    const cols = HEAT_WEEKS, g = 3, left = 14, head = 13
    const cell = (w - left - g * (cols - 1)) / cols
    const h = Math.ceil(head + 7 * cell + 6 * g)
    const c = canvas(w, h)
    const heats = heatColors()
    const ref = s.avg || Math.max(1, ...s.heat.map(x => x.n))

    for (let r = 0; r < 7; r += 2) {
        textAt(c, WEEK_LETTERS[r], new Rect(0, head + r * (cell + g) + (cell - 10) / 2, left - 3, 10), 8, "medium", T.faint, "left")
    }

    let prevMonth = -1, lastLabel = -9
    for (let k = 0; k < cols; k++) {
        const d = s.heat[k * 7].date, m = d.getMonth()
        const fresh = k === 0 ? d.getDate() <= 21 : m !== prevMonth
        if (fresh && k - lastLabel >= 3 && k <= cols - 2) {
            textAt(c, MON[m], new Rect(left + k * (cell + g), 0, 40, 11), 8, "semibold", T.sub, "left")
            lastLabel = k
        }
        prevMonth = m
    }

    s.heat.forEach(x => {
        if (x.future) return
        const px = left + x.c * (cell + g), py = head + x.r * (cell + g)
        if (x.today) pill(c, px - 1.5, py - 1.5, cell + 3, cell + 3, 4.5, T.ink)
        if (x.untracked) pill(c, px, py, cell, cell, 3, T.rail, 0.35)
        else pill(c, px, py, cell, cell, 3, heats[heatStep(x.n, ref)])
    })
    return { img: c.getImage(), h }
}

function drawLegend() {
    const c = canvas(48, 8)
    heatColors().forEach((hex, i) => pill(c, i * 10, 0, 8, 8, 2, hex))
    return c.getImage()
}

function drawWeekdays(vals, w, h) {
    const c = canvas(w, h)
    const g = 8, bw = (w - g * 6) / 7, top = 13, foot = 12, area = h - top - foot
    const max = Math.max(0.001, ...vals), best = peakIndex(vals)
    vals.forEach((v, i) => {
        const x = i * (bw + g), hit = i === best
        pill(c, x, top, bw, area, 5, T.rail, 0.5)
        const bh = v ? Math.max(8, (v / max) * area) : 0
        if (bh) pill(c, x, top + area - bh, bw, bh, 5, hit ? T.hot : mix(T.rail, T.warm, 0.6))
        textAt(c, v ? compact(Math.round(v)) : "–", new Rect(x - 6, top + area - bh - 13, bw + 12, 12), 9, hit ? "bold" : "medium", hit ? T.ink : T.sub)
        textAt(c, WEEK_LETTERS[i], new Rect(x, h - 11, bw, 11), 9, "medium", hit ? T.ink : T.faint)
    })
    return c.getImage()
}

// Level bar made of 20 segments that warm up from amber to coral.
function drawSegments(pct, w, h, n = 20) {
    const c = canvas(w, h)
    const g = 2, sw = (w - g * (n - 1)) / n
    for (let i = 0; i < n; i++) {
        const x = i * (sw + g)
        const fill = Math.max(0, Math.min(1, pct * n - i))
        pill(c, x, 0, sw, h, h / 2, T.rail)
        if (fill > 0) pill(c, x, 0, Math.max(h, sw * fill), h, h / 2, mix(T.warm, T.hot, i / (n - 1)))
    }
    return c.getImage()
}

function drawMiniBars(days, w, h) {
    const c = canvas(w, h)
    const g = 3, bw = (w - g * (days.length - 1)) / days.length
    const max = Math.max(1, ...days.map(d => d.n))
    days.forEach((d, i) => {
        const bh = Math.max(3, (d.n / max) * h)
        pill(c, i * (bw + g), h - bh, bw, bh, 2, "#ffffff", d.today ? 1 : 0.45)
    })
    return c.getImage()
}

// ═════════════════════ widgets ═════════════════════

function small(s) {
    const w = shell(12)
    const bar = topBar(w)
    caps(bar, "lv" + s.level, T.warm, 10)
    w.addSpacer()

    centered(w, row => {
        const box = row.addStack()
        box.size = new Size(92, 92)
        box.backgroundImage = drawRing(92, s.progress, 8, T.rail, 1, T.hot)
        box.layoutVertically()
        box.centerAlignContent()
        box.setPadding(0, 13, 0, 13)
        box.addSpacer()
        centered(box, r => put(r, compact(s.total), 22, "heavy", T.ink, { fit: 0.45 }))
        centered(box, r => caps(r, "folds", T.faint, 8))
        box.addSpacer()
    })

    w.addSpacer()
    const f = w.addStack()
    f.centerAlignContent()
    caps(f, "today ")
    put(f, fmt(s.today), 13, "heavy", T.ink)
    f.addSpacer()
    delta(f, s.diff, 11)
    return w
}

function medium(s) {
    const w = shell(14)
    const row = w.addStack()

    const left = row.addStack()
    left.layoutVertically()
    left.size = new Size(116, 130)
    topBar(left)
    left.addSpacer()
    put(left, fmt(s.total), 30, "heavy", T.ink, { fit: 0.5 })
    caps(left, "all-time · lv" + s.level)
    left.addSpacer()

    const line = (k, v, extra) => {
        const r = left.addStack()
        r.centerAlignContent()
        caps(r, k)
        r.addSpacer()
        put(r, v, 12, "bold", T.ink)
        if (extra) { r.addSpacer(4); extra(r) }
    }
    line("today", fmt(s.today), r => delta(r, s.diff, 10))
    left.addSpacer(4)
    line("streak", s.streak + "d")

    row.addSpacer()
    picture(row, drawColumns(s.last14, 180, 130, s.avg), 180, 130)
    return w
}

function large(s) {
    const W = 306
    const w = shell(16)
    topBar(w, s.last)
    w.addSpacer(10)

    const hero = w.addStack()
    hero.centerAlignContent()
    const l = hero.addStack()
    l.layoutVertically()
    put(l, fmt(s.total), 44, "heavy", T.ink, { fit: 0.5 })
    caps(l, "all-time · " + s.rank, T.sub)
    hero.addSpacer()
    const ring = hero.addStack()
    ring.size = new Size(58, 58)
    ring.backgroundImage = drawRing(58, s.progress, 6, T.rail, 1, T.hot)
    ring.layoutVertically()
    ring.centerAlignContent()
    ring.setPadding(0, 8, 0, 8)
    ring.addSpacer()
    centered(ring, r => caps(r, "lv", T.faint, 8))
    centered(ring, r => put(r, s.level, 16, "heavy", T.ink, { fit: 0.6 }))
    ring.addSpacer()

    w.addSpacer(10)
    const chips = w.addStack()
    const cw = (W - 16) / 3
    chip(chips, "today", fmt(s.today), cw, v => delta(v, s.diff, 10))
    chips.addSpacer(8)
    chip(chips, "7 days", fmt(s.weekTotal), cw)
    chips.addSpacer(8)
    chip(chips, "streak", s.streak + "d", cw)

    w.addSpacer(10)
    sectionLabel(w, "last 14 days", s.ready ? "avg " + fmt(Math.round(s.avg)) : null)
    w.addSpacer(3)
    picture(w, drawColumns(s.last14, W, 76, s.avg), W, 76)

    w.addSpacer(8)
    sectionLabel(w, "today by hour", s.peak >= 0 ? "peak " + hourName(s.peak) : "quiet so far")
    w.addSpacer(3)
    picture(w, drawHourStrip(s.hoursToday, W, 26), W, 26)
    w.addSpacer()
    return w
}

function extraLarge(s) {
    const W = 292
    const w = shell(15)
    topBar(w, s.last)
    w.addSpacer(8)

    const hero = w.addStack()
    hero.bottomAlignContent()
    const l = hero.addStack()
    l.layoutVertically()
    put(l, fmt(s.total), 40, "heavy", T.ink, { fit: 0.5 })
    caps(l, "all-time folds")
    hero.addSpacer()
    const r = hero.addStack()
    r.layoutVertically()
    const rt = r.addStack()
    rt.bottomAlignContent()
    rt.addSpacer()
    put(rt, fmt(s.today), 24, "heavy", T.ink)
    rt.addSpacer(5)
    delta(rt, s.diff, 11)
    const rb = r.addStack()
    rb.addSpacer()
    caps(rb, "today vs yesterday")

    w.addSpacer(10)
    const chips = w.addStack()
    const cw = (W - 16) / 3
    if (s.ready) {
        chip(chips, "daily avg", fmt(Math.round(s.avg)), cw)
        chips.addSpacer(8)
        if (s.monthAvg === null) chip(chips, s.monthShort + " avg", "–", cw)
        else {
            const md = Math.round(s.monthAvg) - Math.round(s.avg)
            chip(chips, s.monthShort + " avg", fmt(Math.round(s.monthAvg)), cw, md
                ? v => put(v, (md > 0 ? "+" : "−") + fmt(Math.abs(md)), 10, "bold", md > 0 ? T.good : T.bad, { mono: true })
                : null)
        }
    } else {
        chip(chips, "averages", "in " + s.unlockIn + (s.unlockIn === 1 ? " day" : " days"), cw * 2 + 8)
    }
    chips.addSpacer(8)
    chip(chips, "streak", s.streak + "d", cw)

    w.addSpacer(10)
    sectionLabel(w, `last ${HEAT_WEEKS} weeks`, row => {
        caps(row, "less ")
        const lg = row.addImage(drawLegend())
        lg.imageSize = new Size(48, 8)
        caps(row, " more")
    })
    w.addSpacer(4)
    const hm = drawHeatmap(s, W)
    picture(w, hm.img, W, hm.h)

    w.addSpacer(8)
    const bestDay = peakIndex(s.weekday)
    sectionLabel(w, "avg by weekday", s.ready && bestDay >= 0 ? "busiest " + WEEK_NAMES[bestDay] : null)
    w.addSpacer(3)
    picture(w, drawWeekdays(s.weekday, W, 54), W, 54)

    w.addSpacer(8)
    const rec = w.addStack()
    const a = rec.addStack()
    a.layoutVertically()
    caps(a, "record day", T.sub)
    const av = a.addStack()
    av.bottomAlignContent()
    if (s.best) {
        put(av, fmt(s.best.n) + " ", 14, "heavy", T.ink)
        put(av, shortDate(s.best.date), 11, "medium", T.sub, { mono: true })
    } else put(av, "none yet", 12, "medium", T.sub)
    rec.addSpacer()
    const b = rec.addStack()
    b.layoutVertically()
    const bl = b.addStack(); bl.addSpacer(); caps(bl, "usual hour", T.sub)
    const bv = b.addStack(); bv.addSpacer()
    put(bv, s.usual >= 0 ? hourName(s.usual) : "not sure yet", 14, "heavy", T.ink)

    w.addSpacer(8)
    sectionLabel(w, "today by hour", s.peak >= 0 ? "peak " + hourName(s.peak) : "quiet so far")
    w.addSpacer(3)
    picture(w, drawHourStrip(s.hoursToday, W, 24), W, 24)

    w.addSpacer()
    const lv = w.addStack()
    lv.centerAlignContent()
    put(lv, "Lv " + s.level + "  ", 11, "heavy", T.warm)
    put(lv, s.rank, 11, "medium", T.sub)
    lv.addSpacer()
    caps(lv, fmt(s.toNext) + " to lv" + (s.level + 1), T.sub)
    w.addSpacer(5)
    picture(w, drawSegments(s.progress, W, 6), W, 6)
    return w
}

function lockScreen(s, family) {
    const w = new ListWidget()
    if (family === "accessoryInline") {
        w.addText(`⌁ ${fmt(s.total)} folds · ${fmt(s.today)} today`)
        return w
    }
    if (family === "accessoryCircular") {
        w.backgroundImage = drawRing(76, s.progress, 6, "#ffffff", 0.25, "#ffffff")
        w.addSpacer()
        centered(w, r => {
            const n = r.addText(compact(s.total))
            n.font = font(15, "heavy")
            n.lineLimit = 1
            n.minimumScaleFactor = 0.5
        })
        centered(w, r => { r.addText("FOLDS").font = font(7, "semibold", true) })
        w.addSpacer()
        w.setPadding(0, 10, 0, 10)
        return w
    }
    // accessoryRectangular
    const row = w.addStack()
    row.centerAlignContent()
    const l = row.addStack()
    l.layoutVertically()
    const n = l.addText(fmt(s.total))
    n.font = font(22, "heavy")
    n.lineLimit = 1
    n.minimumScaleFactor = 0.5
    const t = l.addText(`FOLDS · +${fmt(s.today)}`)
    t.font = font(9, "semibold", true)
    t.textOpacity = 0.75
    row.addSpacer()
    const img = row.addImage(drawMiniBars(s.last7, 56, 34))
    img.imageSize = new Size(56, 34)
    return w
}

function render(s, family) {
    const f = String(family || "small")
    if (f.startsWith("accessory")) return lockScreen(s, f)
    if (f === "medium") return medium(s)
    if (f === "large") return large(s)
    if (f.toLowerCase().includes("extralarge")) return extraLarge(s)
    return small(s)
}

// ═════════════════════ in-app ═════════════════════

async function notify(title, message) {
    const a = new Alert()
    a.title = title
    a.message = message
    a.addAction("OK")
    await a.presentAlert()
}

async function offerUpdate() {
    if (!UPDATE_URL) return
    try {
        const code = await new Request(UPDATE_URL).loadString()
        const m = code.match(/const VERSION = (\d+)/)
        if (!m || +m[1] <= VERSION || !code.includes("Script.complete")) return
        const a = new Alert()
        a.title = `Duo Folds build ${m[1]} is out`
        a.message = "Your fold history is kept."
        a.addAction("Install")
        a.addCancelAction("Not now")
        if ((await a.presentAlert()) === -1) return
        FileManager.iCloud().writeString(module.filename, code)
        await notify("Installed", "Run Duo Folds again to load the new build.")
    } catch (_) { }
}

async function menu(db, note) {
    await offerUpdate()
    for (; ;) {
        const s = analyse(db)
        const a = new Alert()
        a.title = "Duo Folds"
        a.message = (note ? note + "\n\n" : "") +
            `${fmt(s.total)} folds · ${fmt(s.today)} today · level ${s.level}\nOpening the script here never adds a fold.`

        const items = [
            ["Preview small", () => small(s).presentSmall()],
            ["Preview medium", () => medium(s).presentMedium()],
            ["Preview large", () => large(s).presentLarge()],
            ["Preview extra large", async () => {
                try { await extraLarge(s).presentExtraLarge() } catch (_) { await extraLarge(s).presentLarge() }
            }],
            ["Save a backup copy", async () => {
                const name = Store.exportCopy(db)
                await notify("Saved", `${name} is in Scriptable's Documents folder.`)
            }],
        ]
        items.forEach(([label]) => a.addAction(label))
        if (db.last) {
            items.push(["undo", async () => {
                if (undoFold(db)) { Store.save(db); await notify("Fold removed", `Total is now ${fmt(db.total)}.`) }
            }])
            a.addDestructiveAction("Undo last fold")
        }
        a.addCancelAction("Close")

        const pick = await a.presentSheet()
        if (pick < 0 || pick >= items.length) break
        await items[pick][1]()
        note = null
    }
}

// ═════════════════════ entry ═════════════════════

const { db, note } = await Store.load()

if (config.runsInWidget) {
    T = pickTheme(args.widgetParameter)
    const widget = render(analyse(db), config.widgetFamily)
    widget.refreshAfterDate = new Date(Date.now() + REFRESH_MIN * 60e3)
    Script.setWidget(widget)
} else if (config.runsWithSiri || !config.runsInApp) {
    addFold(db)
    Store.save(db)
    Script.setShortcutOutput(db.total)
} else {
    await menu(db, note)
}

Script.complete()