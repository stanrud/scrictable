// ╭────────────────────────────────────────────────╮
// │  FOLD PET · build 1                            │
// │  A little blob that eats when you fold your    │
// │  iPhone Duo. Feed it, don't stuff it, and      │
// │  please don't fold at 3 AM.                    │
// ╰────────────────────────────────────────────────╯
//
//  How it runs
//    • From a Shortcuts automation → one fold = one snack (+ the odd notification)
//    • Inside the Scriptable app   → visit your pet (animated), rename, previews
//    • As a widget                 → small · medium · large · lock screen
//
//  Setup: add "Run Script → Fold Pet" to the same automation that runs
//  Duo Folds. Turn off "Ask Before Running" and "Show When Run".
//
//  Feeding is balanced on your own habits: if duo_folds.json exists,
//  an average day of folding exactly keeps the pet fed. Otherwise it
//  assumes about 60 folds a day.

const BUILD = 1
const FILE = "fold_pet.json"
const DECAY = 5          // fullness lost per hour, on a 0–100 scale
const BINGE = 12         // folds inside 10 minutes that make the pet dizzy
const SLEEP_FROM = 23    // pet's bedtime (hour)
const SLEEP_TO = 7       // pet's wake-up (hour)
const HUNGRY_AT = 35     // a reminder fires when fullness drops this low
const REFRESH_MIN = 15

// ═════════════════════ the pet's world ═════════════════════

const STAGES = [
    { id: "egg", at: 0, label: "Egg", scale: 0.8 },
    { id: "baby", at: 15, label: "Baby", scale: 0.72, joke: "Mostly eyes. Some blob." },
    { id: "kid", at: 200, label: "Kid", scale: 0.86, joke: "It grew an antenna. Nobody knows why." },
    { id: "grown", at: 1000, label: "Grown-up", scale: 1, joke: "Fully round. Peak blob." },
    { id: "legend", at: 5000, label: "Legend", scale: 1, joke: "It found a crown. It won't say where." },
]

// body, belly, accent
const PALETTE = {
    mint: ["#7fd8b4", "#d3f5e6", "#ff8fb1"],
    peach: ["#ffb08a", "#ffe3d1", "#7fc8ff"],
    lilac: ["#b7a3ff", "#e6deff", "#ffd45c"],
    sky: ["#86c8ff", "#d8edff", "#ff9e6b"],
    lemon: ["#ffd860", "#fff3c4", "#9b7bff"],
    bubblegum: ["#ff9fcb", "#ffdcec", "#6fd6b0"],
}

const NAMES = ["Mochi", "Bean", "Noodle", "Pickle", "Biscuit", "Waffle", "Dumpling", "Tofu"]

const MOODS = {
    egg: { word: "incubating", emoji: "🥚" },
    happy: { word: "happy", emoji: "😊" },
    love: { word: "in love", emoji: "😍" },
    hungry: { word: "hungry", emoji: "🍽️" },
    starving: { word: "starving", emoji: "😩" },
    sulking: { word: "sulking", emoji: "😤" },
    stuffed: { word: "stuffed", emoji: "🫃" },
    dizzy: { word: "dizzy", emoji: "😵‍💫" },
    sleeping: { word: "asleep", emoji: "😴" },
    grumpy: { word: "grumpy", emoji: "😾" },
}

const LINES = {
    egg: ["…", "*wobble*", "Something in here is kicking.", "Keep folding. I'm almost out.", "Is it warm out there?"],
    happy: [
        "Crease-tastic!", "Every fold is a tiny snack. Love that for me.", "Open, close, open, close… is this a dance?",
        "10/10, would fold again.", "Life is good when the hinge is busy.", "I'm basically a hinge enthusiast now.",
    ],
    love: ["Mmm, fresh fold!", "You fed me! You're in my will now.", "Best. Snack. Ever.", "Nom nom crease."],
    hungry: [
        "Was that your hinge squeaking, or my tummy?", "Snack o'clock. Just saying.",
        "A fold would be lovely right about now.", "I'm not saying I'm hungry, but I licked the screen.",
    ],
    starving: [
        "I see a light… oh wait, it's your screen.", "Remember me? The one you're supposed to feed?",
        "So… hungry… fold… please…", "I'm writing my memoirs. Chapter 1: Abandoned.",
    ],
    sulking: ["I'm not talking to you.", "I made friends with these flies. At least THEY visit.", "Oh, NOW you remember me?"],
    stuffed: ["No more. I am a sphere now.", "One more fold and I roll away.", "I need a nap. And stretchier skin.", "Burp. Pardon."],
    dizzy: ["Whoa whoa whoa. Too much flipping!", "Which way is up?", "I see three of you. All folding.", "Is the room folding? The room is folding."],
    sleeping: ["Zzz… crunchy folds… zzz", "Zzz…", "*tiny snore*"],
    grumpy: ["It's the middle of the night. WHY are we folding?", "I was having such a nice dream.", "Go to sleep, human."],
}
const RESCUED = ["FOOD. Finally. I forgive you. Mostly.", "I was THIS close to eating the charger.", "Oh, hi. Didn't see you there. *inhales fold*"]
const POKES = ["Hey!", "That tickles!", "Boop received.", "I'm not a button.", "Fold me, don't poke me.", "Again! No wait, stop.", "Personal space, please."]
const EGG_POKES = ["*knock knock*", "Not yet!", "Five more minutes in here.", "Occupied!"]

// ═════════════════════ small helpers ═════════════════════

const pick = arr => arr[Math.floor(Math.random() * arr.length)]
const pad2 = n => String(n).padStart(2, "0")
const stamp = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))

function mix(a, b, t) {
    const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
    const A = rgb(a), B = rgb(b)
    return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("")
}

function asleepAt(d) {
    const h = d.getHours()
    return SLEEP_FROM > SLEEP_TO ? h >= SLEEP_FROM || h < SLEEP_TO : h >= SLEEP_FROM && h < SLEEP_TO
}

// ═════════════════════ storage ═════════════════════

const fm = (() => {
    try { const f = FileManager.iCloud(); f.documentsDirectory(); return f } catch (_) { return FileManager.local() }
})()
const pathOf = name => fm.joinPath(fm.documentsDirectory(), name)

// null = no file, undefined = file exists but can't be read
async function readJSON(name) {
    const p = pathOf(name)
    if (!fm.fileExists(p)) return null
    try { await fm.downloadFileFromiCloud(p) } catch (_) { }
    try { const v = JSON.parse(fm.readString(p)); return v && typeof v === "object" ? v : undefined } catch (_) { return undefined }
}

function newPet(name) {
    const now = Date.now()
    return {
        v: BUILD, name: name || pick(NAMES), color: pick(Object.keys(PALETTE)),
        born: now, folds: 0, full: 70, at: now, recent: [],
        lastPing: 0, grumpyNight: "", feed: null, feedDay: "",
    }
}

async function loadPet() {
    const raw = await readJSON(FILE)
    if (raw === undefined) {
        try { fm.copy(pathOf(FILE), pathOf(`fold_pet.unreadable-${Date.now()}.json`)) } catch (_) { }
    }
    if (!raw) return { pet: newPet(), fresh: true }
    const pet = Object.assign(newPet(), raw)
    if (!PALETTE[pet.color]) pet.color = "mint"
    pet.folds = Math.max(0, Math.floor(+pet.folds) || 0)
    pet.full = clamp(+pet.full || 0, 0, 130)
    pet.at = Number.isFinite(+pet.at) ? +pet.at : Date.now()
    pet.recent = Array.isArray(pet.recent) ? pet.recent.filter(Number.isFinite).slice(-30) : []
    return { pet, fresh: false }
}

function savePet(pet) {
    pet.v = BUILD
    fm.writeString(pathOf(FILE), JSON.stringify(pet))
}

// How much one fold fills the pet, so that your average day breaks even.
async function feedSize(pet) {
    const today = stamp(new Date())
    if (pet.feed && pet.feedDay === today) return pet.feed
    let avg = 60
    try {
        const duo = await readJSON("duo_folds.json")
        if (duo && duo.days) {
            const vals = Object.keys(duo.days).filter(k => k < today).sort().slice(-14).map(k => +duo.days[k] || 0)
            if (vals.length >= 3) {
                const a = vals.reduce((x, y) => x + y, 0) / vals.length
                if (a >= 5) avg = a
            }
        }
    } catch (_) { }
    pet.feed = clamp((DECAY * 24) / avg, 0.3, 12)
    pet.feedDay = today
    return pet.feed
}

// ═════════════════════ state of mind ═════════════════════

function stageIndex(folds) {
    let i = 0
    STAGES.forEach((s, k) => { if (folds >= s.at) i = k })
    return i
}

// Everything is worked out from timestamps, so the widget needs no background job.
function view(pet, now = Date.now()) {
    const hrs = Math.max(0, (now - pet.at) / 36e5)
    const raw = pet.full - DECAY * hrs
    const full = Math.max(0, raw)
    const emptyFor = raw < 0 ? -raw / DECAY : 0
    const lastFed = pet.recent.length ? pet.recent[pet.recent.length - 1] : null
    const sinceFed = lastFed ? (now - lastFed) / 60e3 : Infinity
    const burst = pet.recent.filter(t => now - t < 10 * 60e3).length
    const si = stageIndex(pet.folds)
    const stage = STAGES[si]

    let mood
    if (stage.id === "egg") mood = "egg"
    else if (asleepAt(new Date(now))) mood = sinceFed < 20 ? "grumpy" : "sleeping"
    else if (burst >= BINGE) mood = "dizzy"
    else if (emptyFor >= 12) mood = "sulking"
    else if (full < 15) mood = "starving"
    else if (full > 100) mood = "stuffed"
    else if (sinceFed < 5 && full >= 50) mood = "love"
    else if (full < 40) mood = "hungry"
    else mood = "happy"

    return { full, emptyFor, lastFed, stage, next: STAGES[si + 1] || null, mood, night: asleepAt(new Date(now)) }
}

// What the cartoon should look like right now.
function look(pet, v) {
    const pal = PALETTE[pet.color]
    const dull = v.mood === "starving" ? 0.35 : v.mood === "sulking" ? 0.5 : 0
    const sp = {
        stage: v.stage.id, scale: v.stage.scale, big: v.stage.id === "baby",
        body: mix(pal[0], "#9b9aa6", dull), belly: mix(pal[1], "#d6d6dc", dull), accent: pal[2],
        squash: 0, look: Math.random() * 2 - 1, eyes: "open", mouth: "smile",
        brows: false, cheeks: false, extras: [],
        progress: Math.min(1, pet.folds / STAGES[1].at),
        antenna: v.stage.id === "kid" || v.stage.id === "grown",
        tuft: v.stage.id === "grown", crown: v.stage.id === "legend",
    }
    const r = Math.random()
    const byMood = {
        egg: {},
        happy: { eyes: r < 0.3 ? "happy" : "open", mouth: r < 0.5 ? "grin" : "smile", cheeks: true },
        love: { eyes: "heart", mouth: "grin", cheeks: true, extras: ["hearts"], squash: 0.04 },
        hungry: { mouth: "drool", look: 0.9 },
        starving: { eyes: "teary", mouth: "o", extras: ["sweat"], squash: -0.08 },
        sulking: { eyes: "tired", mouth: "frown", extras: ["flies"], look: -1 },
        stuffed: { eyes: "happy", mouth: "flat", cheeks: true, squash: 0.2, extras: ["crumbs"] },
        dizzy: { eyes: "spiral", mouth: "wavy", extras: ["stars"] },
        sleeping: { eyes: "closed", mouth: "o", cheeks: true, extras: ["zzz"], squash: 0.07 },
        grumpy: { eyes: "tired", brows: true, mouth: "wavy", extras: ["steam"] },
    }
    return Object.assign(sp, byMood[v.mood])
}

// ═════════════════════ feeding ═════════════════════

async function fold(pet, now = Date.now()) {
    const gain = await feedSize(pet)
    const before = view(pet, now)
    pet.full = Math.min(130, before.full + gain * (before.full > 100 ? 0.35 : 1))
    pet.at = now
    pet.folds += 1
    pet.recent.push(now)
    pet.recent = pet.recent.slice(-30)
    const after = view(pet, now)
    try { await announce(pet, before, after, now) } catch (_) { }
    try { await scheduleHungry(pet, after, now) } catch (_) { }
    savePet(pet)
    return after
}

async function announce(pet, b, a, now) {
    const nightKey = stamp(new Date(now - 12 * 36e5))
    const low = m => m === "starving" || m === "sulking"
    let msg = null
    if (b.stage.id !== a.stage.id) {
        msg = a.stage.id === "baby"
            ? ["🥚💥 It hatched!", `Say hi to ${pet.name}. Tiny, round, and already hungry.`]
            : [`${pet.name} grew up! ✨`, `Now a ${a.stage.label.toLowerCase()}. ${a.stage.joke}`]
    } else if (low(b.mood) && !low(a.mood)) {
        msg = [pet.name, pick(RESCUED)]
    } else if (a.mood === "dizzy" && b.mood !== "dizzy") {
        msg = [`${pet.name} is dizzy 😵‍💫`, pick(LINES.dizzy)]
    } else if (a.mood === "grumpy" && b.mood === "sleeping" && pet.grumpyNight !== nightKey) {
        pet.grumpyNight = nightKey
        msg = [`You woke ${pet.name} up 😾`, pick(LINES.grumpy)]
    } else if (now - pet.lastPing > 45 * 60e3 && Math.random() < 1 / 40) {
        msg = [pet.name, pick(LINES[a.mood] || LINES.happy)]
    }
    if (!msg) return
    pet.lastPing = now
    const n = new Notification()
    n.title = msg[0]
    n.body = msg[1]
    n.threadIdentifier = "foldpet"
    await n.schedule()
}

// One pending "I'm hungry" reminder, moved forward on every fold. Never during the pet's night.
async function scheduleHungry(pet, a, now) {
    const id = "foldpet.hungry"
    await Notification.removePending([id])
    if (a.stage.id === "egg") return
    let at = new Date(now + Math.max(0.25, (a.full - HUNGRY_AT) / DECAY) * 36e5)
    if (asleepAt(at)) {
        if (at.getHours() >= SLEEP_FROM) at.setDate(at.getDate() + 1)
        at.setHours(SLEEP_TO, 15, 0, 0)
    }
    const n = new Notification()
    n.identifier = id
    n.title = `${pet.name} is hungry`
    n.body = pick(LINES.hungry)
    n.threadIdentifier = "foldpet"
    n.setTriggerDate(at)
    await n.schedule()
}

// ═════════════════════ the cartoon ═════════════════════
// One drawing routine, two "pens": DrawContext for widgets, SVG for the animated page.
// Coordinates live in a 200 × 200 box.

const INK = "#2b2233"

function ctxPen(ctx) {
    const toPath = cmds => {
        const p = new Path()
        for (const c of cmds) {
            if (c[0] === "M") p.move(new Point(c[1], c[2]))
            else if (c[0] === "L") p.addLine(new Point(c[1], c[2]))
            else if (c[0] === "Q") p.addQuadCurve(new Point(c[3], c[4]), new Point(c[1], c[2]))
            else if (c[0] === "C") p.addCurve(new Point(c[5], c[6]), new Point(c[1], c[2]), new Point(c[3], c[4]))
            else if (c[0] === "Z") p.closeSubpath()
        }
        return p
    }
    const paint = (make, st) => {
        if (st.fill) { ctx.addPath(make()); ctx.setFillColor(new Color(st.fill, st.fa ?? 1)); ctx.fillPath() }
        if (st.stroke) { ctx.addPath(make()); ctx.setStrokeColor(new Color(st.stroke, st.sa ?? 1)); ctx.setLineWidth(st.sw || 3); ctx.strokePath() }
    }
    return {
        ellipse(cx, cy, rx, ry, st) {
            paint(() => { const p = new Path(); p.addEllipse(new Rect(cx - rx, cy - ry, rx * 2, ry * 2)); return p }, st)
        },
        path(cmds, st) { paint(() => toPath(cmds), st) },
        text(s, x, y, size, color) {
            ctx.setFont(Font.heavyRoundedSystemFont(size))
            ctx.setTextColor(new Color(color))
            ctx.setTextAlignedCenter()
            ctx.drawTextInRect(s, new Rect(x - 30, y - size * 0.62, 60, size * 1.3))
        },
        group(_, fn) { fn() },
    }
}

function svgPen() {
    const out = []
    const n = v => +(+v).toFixed(1)
    const attrs = st =>
        `fill="${st.fill || "none"}"` +
        (st.fill && st.fa != null ? ` fill-opacity="${st.fa}"` : "") +
        (st.stroke ? ` stroke="${st.stroke}" stroke-width="${st.sw || 3}" stroke-linecap="round" stroke-linejoin="round"` : "") +
        (st.stroke && st.sa != null ? ` stroke-opacity="${st.sa}"` : "")
    return {
        ellipse(cx, cy, rx, ry, st) { out.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" ${attrs(st)}/>`) },
        path(cmds, st) { out.push(`<path d="${cmds.map(c => c[0] + c.slice(1).map(n).join(" ")).join(" ")}" ${attrs(st)}/>`) },
        text(s, x, y, size, color) {
            out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${color}" text-anchor="middle" dominant-baseline="central" font-weight="900" font-family="ui-rounded,system-ui">${esc(s)}</text>`)
        },
        group(cls, fn) { out.push(`<g class="${cls}">`); fn(); out.push("</g>") },
        toString() { return out.join("") },
    }
}

function drop(pen, x, y, s, color) {
    pen.path([["M", x, y], ["Q", x + s * 0.6, y + s, x, y + s * 1.4], ["Q", x - s * 0.6, y + s, x, y], ["Z"]], { fill: color, stroke: INK, sw: 2 })
}

function heart(pen, x, y, h, color) {
    pen.path([
        ["M", x, y + h * 0.75],
        ["C", x - h * 1.5, y - h * 0.15, x - h * 0.7, y - h * 1.25, x, y - h * 0.4],
        ["C", x + h * 0.7, y - h * 1.25, x + h * 1.5, y - h * 0.15, x, y + h * 0.75],
        ["Z"],
    ], { fill: color, stroke: INK, sw: 2.5 })
}

function star(pen, x, y, r) {
    const pts = []
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r
        pts.push([i ? "L" : "M", x + rr * Math.cos(a), y + rr * Math.sin(a)])
    }
    pts.push(["Z"])
    pen.path(pts, { fill: "#ffd84d", stroke: INK, sw: 2 })
}

function fly(pen, x, y) {
    pen.ellipse(x - 4, y - 4, 4, 2.6, { fill: "#ffffff", fa: 0.85, stroke: INK, sw: 1.4 })
    pen.ellipse(x + 4, y - 4, 4, 2.6, { fill: "#ffffff", fa: 0.85, stroke: INK, sw: 1.4 })
    pen.ellipse(x, y, 3.4, 3, { fill: INK })
}

function eye(pen, sp, x, y, r, side) {
    const line = { stroke: INK, sw: 4 }
    if (sp.eyes === "happy") return pen.path([["M", x - r, y + 3], ["Q", x, y - r * 1.3, x + r, y + 3]], line)
    if (sp.eyes === "closed") return pen.path([["M", x - r, y - 1], ["Q", x, y + r, x + r, y - 1]], line)
    if (sp.eyes === "heart") return heart(pen, x, y, r * 1.15, "#ff4f7b")
    if (sp.eyes === "spiral") {
        pen.ellipse(x, y, r, r, { fill: "#ffffff", stroke: INK, sw: 3 })
        const pts = [["M", x, y]]
        for (let i = 1; i <= 36; i++) {
            const a = i * 0.5 * side, rr = (r * 0.85 * i) / 36
            pts.push(["L", x + rr * Math.cos(a), y + rr * Math.sin(a)])
        }
        return pen.path(pts, { stroke: INK, sw: 2.4 })
    }
    // open, tired, teary
    pen.ellipse(x, y, r * 0.92, r, { fill: "#ffffff", stroke: INK, sw: 3 })
    const lx = sp.look * r * 0.32
    pen.group("pupil", () => {
        pen.ellipse(x + lx, y + 1, r * 0.52, r * 0.56, { fill: INK })
        pen.ellipse(x + lx - r * 0.18, y - r * 0.2, r * 0.17, r * 0.17, { fill: "#ffffff" })
    })
    if (sp.eyes === "tired") {
        pen.path([["M", x - r - 1.5, y + 0.5], ["Q", x, y - r * 2.3, x + r + 1.5, y + 0.5], ["Z"]], { fill: sp.body, stroke: INK, sw: 3 })
    }
    if (sp.eyes === "teary") drop(pen, x + side * r * 0.45, y + r + 1, 8, "#8fd3ff")
}

function mouth(pen, sp, x, y, w) {
    const line = { stroke: INK, sw: 4 }
    switch (sp.mouth) {
        case "grin":
            pen.path([["M", x - w * 1.15, y - 2], ["Q", x, y + w * 2, x + w * 1.15, y - 2], ["Z"]], { fill: "#5b1f3a", stroke: INK, sw: 3.5 })
            return pen.ellipse(x, y + w * 0.6, w * 0.5, w * 0.26, { fill: "#ff7a9c" })
        case "o": return pen.ellipse(x, y + 3, w * 0.42, w * 0.52, { fill: "#5b1f3a", stroke: INK, sw: 3 })
        case "frown": return pen.path([["M", x - w, y + 7], ["Q", x, y - 6, x + w, y + 7]], line)
        case "flat": return pen.path([["M", x - w * 0.8, y + 2], ["L", x + w * 0.8, y + 2]], line)
        case "wavy":
            return pen.path([["M", x - w, y + 3], ["L", x - w / 2, y - 1], ["L", x, y + 3], ["L", x + w / 2, y - 1], ["L", x + w, y + 3]], { stroke: INK, sw: 3.5 })
        case "drool":
            pen.path([["M", x - w, y], ["Q", x, y + w, x + w, y]], line)
            return drop(pen, x + w * 0.55, y + w * 0.3, 8, "#bfe9ff")
        default:
            return pen.path([["M", x - w, y], ["Q", x, y + w, x + w, y]], line)
    }
}

function drawEgg(pen, sp) {
    const cx = 100, top = 58, mid = 118, bottom = 176, rx = 46
    pen.group("egg", () => {
        pen.path([
            ["M", cx, top],
            ["C", cx + rx * 0.8, top, cx + rx, mid - 25, cx + rx, mid + 8],
            ["C", cx + rx, mid + 40, cx + rx * 0.55, bottom, cx, bottom],
            ["C", cx - rx * 0.55, bottom, cx - rx, mid + 40, cx - rx, mid + 8],
            ["C", cx - rx, mid - 25, cx - rx * 0.8, top, cx, top],
            ["Z"],
        ], { fill: "#fff3dc", stroke: INK, sw: 4 })
        pen.ellipse(cx - 20, mid - 26, 9, 6, { fill: sp.body })
        pen.ellipse(cx + 20, mid + 6, 11, 8, { fill: sp.body })
        pen.ellipse(cx - 10, mid + 36, 8, 5, { fill: sp.body })
        if (sp.progress >= 0.3) {
            pen.path([["M", cx - rx + 4, mid - 6], ["L", cx - 30, mid - 13], ["L", cx - 22, mid - 4], ["L", cx - 12, mid - 12]], { stroke: INK, sw: 2.6 })
        }
        if (sp.progress >= 0.6) {
            pen.path([["M", cx + rx - 3, mid + 20], ["L", cx + 30, mid + 13], ["L", cx + 24, mid + 24], ["L", cx + 14, mid + 18]], { stroke: INK, sw: 2.6 })
        }
        if (sp.progress >= 0.8) {
            pen.path([
                ["M", cx - 24, mid - 2], ["L", cx - 13, mid - 11], ["L", cx - 3, mid - 3], ["L", cx + 8, mid - 12],
                ["L", cx + 22, mid - 3], ["L", cx + 13, mid + 7], ["L", cx, mid + 3], ["L", cx - 13, mid + 8], ["Z"],
            ], { fill: INK })
            pen.ellipse(cx - 8, mid - 2, 2.8, 2.8, { fill: "#ffffff" })
            pen.ellipse(cx + 9, mid - 3, 2.8, 2.8, { fill: "#ffffff" })
        }
    })
}

function drawPet(pen, sp) {
    const k = sp.scale
    const rx = 60 * k * (1 + sp.squash), ry = 54 * k * (1 - sp.squash)
    const ground = 178, cx = 100, cy = ground - ry - 8 * k
    pen.ellipse(cx, 183, sp.stage === "egg" ? 36 : rx * 0.85, 6, { fill: "#000000", fa: 0.16 })
    if (sp.stage === "egg") return drawEgg(pen, sp)

    const top = cy - ry
    const er = (sp.big ? 13 : 11) * Math.max(k, 0.85)
    const ex = rx * 0.36, ey = cy - ry * 0.12, my = cy + ry * 0.3, mw = 13 * Math.max(k, 0.8)

    pen.group("pet", () => {
        for (const s of [-1, 1]) pen.ellipse(cx + s * rx * 0.42, ground - 4, 14 * k, 8 * k, { fill: sp.body, stroke: INK, sw: 3.5 })
        for (const s of [-1, 1]) pen.group(s < 0 ? "arm left" : "arm right", () =>
            pen.ellipse(cx + s * (rx - 3), cy + ry * 0.15, 10 * k, 14 * k, { fill: sp.body, stroke: INK, sw: 3.5 }))
        if (sp.antenna) pen.group("antenna", () => {
            pen.path([["M", cx + 4, top + 6], ["Q", cx + 20, top - 14, cx + 12, top - 28 * k]], { stroke: INK, sw: 3.5 })
            pen.ellipse(cx + 12, top - 31 * k, 7, 7, { fill: sp.accent, stroke: INK, sw: 3 })
        })
        if (sp.tuft) {
            pen.path([["M", cx - 14, top + 5], ["Q", cx - 18, top - 10, cx - 6, top - 13], ["M", cx - 6, top + 3], ["Q", cx - 4, top - 12, cx + 4, top - 11]], { stroke: INK, sw: 3 })
        }
        pen.ellipse(cx, cy, rx, ry, { fill: sp.body, stroke: INK, sw: 4 })
        pen.ellipse(cx, cy + ry * 0.38, rx * 0.58, ry * 0.45, { fill: sp.belly })

        if (sp.cheeks) for (const s of [-1, 1]) pen.ellipse(cx + s * rx * 0.6, my - 4, 9 * k, 5 * k, { fill: "#ff7a9c", fa: 0.45 })
        const blinks = sp.eyes === "open" || sp.eyes === "teary"
        pen.group(blinks ? "eyes blinky" : "eyes", () => { for (const s of [-1, 1]) eye(pen, sp, cx + s * ex, ey, er, s) })
        if (sp.brows) for (const s of [-1, 1]) pen.path([["M", cx + s * (ex + er), ey - er - 7], ["L", cx + s * (ex - er * 0.6), ey - er + 1]], { stroke: INK, sw: 4 })
        mouth(pen, sp, cx, my, mw)

        if (sp.crown) pen.group("crown", () => {
            const b = top + 6
            pen.path([["M", cx - 22, b], ["L", cx - 27, b - 24], ["L", cx - 11, b - 12], ["L", cx, b - 30], ["L", cx + 11, b - 12], ["L", cx + 27, b - 24], ["L", cx + 22, b], ["Z"]], { fill: "#ffcf3f", stroke: INK, sw: 3 })
            pen.ellipse(cx, b - 8, 4, 4, { fill: "#ff4f7b", stroke: INK, sw: 2 })
        })
    })

    for (const e of sp.extras) {
        if (e === "zzz") pen.group("zzz", () => {
            pen.text("z", 150, top - 2, 16, "#7d84c4")
            pen.text("z", 164, top - 20, 21, "#7d84c4")
            pen.text("Z", 178, top - 42, 27, "#7d84c4")
        })
        if (e === "sweat") pen.group("sweat", () => drop(pen, cx + rx * 0.78, top + ry * 0.35, 9, "#8fd3ff"))
        if (e === "hearts") pen.group("hearts", () => {
            heart(pen, 34, top + 4, 8, "#ff6b95")
            heart(pen, 168, top - 6, 10, "#ff6b95")
            heart(pen, 176, top + 34, 6, "#ff6b95")
        })
        if (e === "stars") pen.group("stars", () => {
            star(pen, cx - rx * 0.8, top - 4, 7)
            star(pen, cx, top - 20, 8)
            star(pen, cx + rx * 0.8, top - 6, 7)
        })
        if (e === "flies") pen.group("flies", () => { fly(pen, cx - rx - 2, top); fly(pen, cx + rx - 4, top - 16) })
        if (e === "crumbs") [[-10, 15], [6, 19], [14, 12]].forEach(([dx, dy]) => pen.ellipse(cx + dx, my + dy, 2.4, 2.4, { fill: "#c58b4a" }))
        if (e === "steam") pen.group("steam", () => {
            [[-26, 0, 7], [0, -10, 9], [26, 0, 7]].forEach(([dx, dy, r]) =>
                pen.ellipse(cx + dx, top - 12 + dy, r, r * 0.8, { fill: "#ffffff", fa: 0.9, stroke: "#9a9aa6", sw: 2 }))
        })
    }
}

function petImage(sp) {
    const ctx = new DrawContext()
    ctx.size = new Size(200, 200)
    ctx.opaque = false
    ctx.respectScreenScale = true
    drawPet(ctxPen(ctx), sp)
    return ctx.getImage()
}

// ═════════════════════ widgets ═════════════════════

function sky(night) {
    return night
        ? { bg: ["#262d58", "#0f1226"], ink: "#f2f0ff", sub: "#a9aed6", bubble: "#ffffff", bubbleA: 0.12 }
        : { bg: ["#bfe6ff", "#fff3e0"], ink: "#2b2233", sub: "#6c6580", bubble: "#ffffff", bubbleA: 0.75 }
}

const font = (size, weight = "semibold") => Font[weight + "RoundedSystemFont"](size)

function put(stack, str, size, weight, color, fit) {
    const t = stack.addText(String(str))
    t.font = font(size, weight)
    t.textColor = new Color(color)
    if (fit) { t.lineLimit = 1; t.minimumScaleFactor = fit }
    return t
}

function centered(parent, build) {
    const row = parent.addStack()
    row.addSpacer()
    build(row)
    row.addSpacer()
    return row
}

function shell(th, pad) {
    const w = new ListWidget()
    const g = new LinearGradient()
    g.colors = th.bg.map(h => new Color(h))
    g.locations = [0, 1]
    w.backgroundGradient = g
    w.setPadding(pad, pad, pad, pad)
    return w
}

function barColor(full) {
    return full > 100 ? "#b48cff" : full < 15 ? "#ff6b6b" : full < 40 ? "#ffb547" : "#4fd08f"
}

function fullBar(full, w, h, track = "#000000", trackA = 0.12, color) {
    const c = new DrawContext()
    c.size = new Size(w, h)
    c.opaque = false
    c.respectScreenScale = true
    const pill = (width, hex, a) => {
        const p = new Path()
        p.addRoundedRect(new Rect(0, 0, width, h), h / 2, h / 2)
        c.addPath(p)
        c.setFillColor(new Color(hex, a))
        c.fillPath()
    }
    pill(w, track, trackA)
    if (full > 0) pill(Math.max(h, (w * Math.min(100, full)) / 100), color || barColor(full), 1)
    return c.getImage()
}

function addPet(stack, sp, size) {
    const i = stack.addImage(petImage(sp))
    i.imageSize = new Size(size, size)
    return i
}

function addBar(stack, full, w, h) {
    const i = stack.addImage(fullBar(full, w, h))
    i.imageSize = new Size(w, h)
}

function bubble(stack, th, text, lines = 3) {
    const b = stack.addStack()
    b.backgroundColor = new Color(th.bubble, th.bubbleA)
    b.cornerRadius = 12
    b.setPadding(7, 10, 7, 10)
    const t = put(b, text, 12, "semibold", th.ink)
    t.lineLimit = lines
    t.minimumScaleFactor = 0.8
    b.addSpacer()
    return b
}

function fedLine(stack, th, v) {
    if (!v.lastFed) return put(stack, v.stage.id === "egg" ? "waiting to hatch" : "never fed", 10, "medium", th.sub)
    put(stack, "fed ", 10, "medium", th.sub)
    const d = stack.addDate(new Date(v.lastFed))
    d.applyRelativeStyle()
    d.font = font(10, "medium")
    d.textColor = new Color(th.sub)
    d.lineLimit = 1
}

function small(pet, v, sp, th) {
    const w = shell(th, 10)
    centered(w, r => addPet(r, sp, 104))
    w.addSpacer(2)
    const row = w.addStack()
    row.centerAlignContent()
    put(row, pet.name, 13, "heavy", th.ink, 0.6)
    row.addSpacer()
    put(row, MOODS[v.mood].emoji, 12, "medium", th.ink)
    w.addSpacer(5)
    addBar(w, v.full, 138, 6)
    return w
}

function medium(pet, v, sp, th) {
    const w = shell(th, 12)
    const row = w.addStack()
    row.centerAlignContent()
    addPet(row, sp, 132)
    row.addSpacer(8)
    const col = row.addStack()
    col.layoutVertically()
    col.size = new Size(172, 134)
    const head = col.addStack()
    head.centerAlignContent()
    put(head, pet.name, 16, "heavy", th.ink, 0.6)
    head.addSpacer()
    put(head, v.stage.label.toUpperCase(), 9, "bold", th.sub)
    col.addSpacer(6)
    bubble(col, th, pick(LINES[v.mood]))
    col.addSpacer()
    addBar(col, v.full, 172, 7)
    col.addSpacer(4)
    const foot = col.addStack()
    put(foot, MOODS[v.mood].word, 10, "bold", th.ink)
    foot.addSpacer()
    fedLine(foot, th, v)
    return w
}

function large(pet, v, sp, th) {
    const w = shell(th, 14)
    const head = w.addStack()
    head.centerAlignContent()
    put(head, pet.name, 20, "heavy", th.ink, 0.6)
    head.addSpacer(6)
    put(head, MOODS[v.mood].emoji, 16, "medium", th.ink)
    head.addSpacer()
    put(head, v.stage.label.toUpperCase(), 10, "bold", th.sub)
    w.addSpacer(2)
    centered(w, r => addPet(r, sp, 186))
    w.addSpacer(4)
    bubble(w, th, pick(LINES[v.mood]), 2)
    w.addSpacer()
    addBar(w, v.full, 310, 8)
    w.addSpacer(6)
    const stats = w.addStack()
    const stat = (k, val) => {
        const s = stats.addStack()
        s.layoutVertically()
        put(s, k.toUpperCase(), 9, "bold", th.sub)
        put(s, val, 14, "heavy", th.ink, 0.6)
    }
    stat("fullness", Math.round(v.full) + "%")
    stats.addSpacer()
    stat("folds eaten", pet.folds.toLocaleString())
    stats.addSpacer()
    stat("age", Math.max(0, Math.floor((Date.now() - pet.born) / 864e5)) + "d")
    stats.addSpacer()
    stat(v.next ? "next stage" : "stage", v.next ? `${(v.next.at - pet.folds).toLocaleString()} folds` : "max")
    return w
}

function lockScreen(pet, v, sp, family) {
    const w = new ListWidget()
    if (family === "accessoryInline") {
        w.addText(`${MOODS[v.mood].emoji} ${pet.name} is ${MOODS[v.mood].word}`)
        return w
    }
    if (family === "accessoryCircular") {
        w.setPadding(2, 2, 2, 2)
        centered(w, r => addPet(r, sp, 62))
        return w
    }
    const row = w.addStack()
    row.centerAlignContent()
    addPet(row, sp, 50)
    row.addSpacer(6)
    const col = row.addStack()
    col.layoutVertically()
    const n = col.addText(pet.name)
    n.font = font(14, "heavy")
    n.lineLimit = 1
    const m = col.addText(MOODS[v.mood].word)
    m.font = font(11, "medium")
    m.textOpacity = 0.8
    col.addSpacer(3)
    const b = col.addImage(fullBar(v.full, 80, 5, "#ffffff", 0.3, "#ffffff"))
    b.imageSize = new Size(80, 5)
    return w
}

function render(pet, family) {
    const v = view(pet)
    const sp = look(pet, v)
    const f = String(family || "small")
    if (f.startsWith("accessory")) return lockScreen(pet, v, sp, f)
    const th = sky(v.night)
    if (f === "medium") return medium(pet, v, sp, th)
    if (f === "large" || f.toLowerCase().includes("extralarge")) return large(pet, v, sp, th)
    return small(pet, v, sp, th)
}

// ═════════════════════ animated visit ═════════════════════

function page(pet) {
    const v = view(pet)
    const sp = look(pet, v)
    sp.look = 0
    const pen = svgPen()
    drawPet(pen, sp)
    const pct = Math.round(v.full)
    const ageDays = Math.max(0, Math.floor((Date.now() - pet.born) / 864e5))
    const nextText = v.next ? `${(v.next.at - pet.folds).toLocaleString()} folds to ${v.next.label.toLowerCase()}` : "Fully grown. Legendary, even."
    const pokes = v.stage.id === "egg" ? EGG_POKES : POKES

    return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  :root { --ink:#2b2233; --sub:#6c6580; --card:rgba(255,255,255,.72); }
  * { box-sizing:border-box; -webkit-user-select:none; user-select:none; -webkit-tap-highlight-color:transparent }
  html,body { margin:0; height:100%; font-family:ui-rounded,-apple-system,system-ui; color:var(--ink) }
  body { background:linear-gradient(#bfe6ff,#fff3e0 70%); display:flex; flex-direction:column; align-items:center; overflow:hidden }
  body.night { --ink:#f2f0ff; --sub:#a9aed6; --card:rgba(255,255,255,.1); background:linear-gradient(#262d58,#0f1226 75%) }
  body.night::before { content:""; position:fixed; inset:0; pointer-events:none;
    background-image:radial-gradient(1.5px 1.5px at 20% 15%,#fff,transparent),radial-gradient(1px 1px at 70% 10%,#fff,transparent),
    radial-gradient(1.5px 1.5px at 85% 30%,#fff,transparent),radial-gradient(1px 1px at 40% 25%,#fff,transparent),radial-gradient(1px 1px at 10% 40%,#fff,transparent) }
  .scene { position:relative; width:100%; max-width:420px; padding-top:10vh; display:flex; flex-direction:column; align-items:center }
  .bubble { position:relative; max-width:80%; background:var(--card); padding:10px 16px; border-radius:18px; font-weight:700;
    font-size:17px; text-align:center; box-shadow:0 4px 14px rgba(0,0,0,.08); animation:pop .35s ease-out }
  .bubble::after { content:""; position:absolute; left:50%; bottom:-9px; margin-left:-9px; border:9px solid transparent; border-bottom:0; border-top-color:var(--card) }
  #pet { width:min(78vw,320px); height:min(78vw,320px); margin-top:6px; overflow:visible; touch-action:none; position:relative; z-index:1 }
  .hill { width:140%; height:90px; margin-top:-46px; border-radius:50%; background:#9be3a6; box-shadow:inset 0 10px 0 #b6edbd }
  body.night .hill { background:#2f3d6b; box-shadow:inset 0 10px 0 #3a4a80 }
  .card { width:min(92vw,380px); margin-top:-10px; background:var(--card); border-radius:22px; padding:16px 18px; z-index:2; backdrop-filter:blur(8px) }
  .row { display:flex; justify-content:space-between; align-items:baseline }
  h1 { margin:0; font-size:26px; font-weight:900 }
  .tag { font-size:12px; font-weight:800; letter-spacing:.08em; color:var(--sub); text-transform:uppercase }
  .bar { height:12px; border-radius:6px; background:rgba(0,0,0,.12); margin:12px 0 6px; overflow:hidden }
  .bar i { display:block; height:100%; width:${Math.min(100, pct)}%; background:${barColor(v.full)}; border-radius:6px; transition:width 1s }
  .stats { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-top:12px }
  .stats b { display:block; font-size:18px } .stats span { font-size:11px; font-weight:700; color:var(--sub); text-transform:uppercase; letter-spacing:.05em }
  .hint { font-size:13px; color:var(--sub); margin:14px 0 30px; text-align:center }
  .fx { position:fixed; pointer-events:none; font-size:26px; animation:rise 1s ease-out forwards }

  svg g { transform-box:fill-box }
  .pet { transform-origin:50% 100%; animation:bob 1.8s ease-in-out infinite }
  .egg { transform-origin:50% 100%; animation:rock 2.4s ease-in-out infinite }
  .eyes.blinky { transform-origin:50% 50%; animation:blink 4.6s infinite }
  .pupil { transition:transform .12s ease-out }
  .antenna { transform-origin:15% 100%; animation:sway 2.2s ease-in-out infinite }
  .arm.left { transform-origin:100% 30%; } .arm.right { transform-origin:0% 30% }
  .mood-happy .arm.left, .mood-love .arm.left { animation:waveL 1.8s ease-in-out infinite }
  .mood-happy .arm.right, .mood-love .arm.right { animation:waveR 1.8s ease-in-out infinite }
  .zzz text { animation:zfloat 3s ease-in-out infinite; opacity:0 }
  .zzz text:nth-child(2) { animation-delay:1s } .zzz text:nth-child(3) { animation-delay:2s }
  .stars { transform-origin:50% 50%; animation:spin 2.4s linear infinite }
  .hearts > * { transform-box:fill-box; transform-origin:50% 50%; animation:pulse 1.1s ease-in-out infinite }
  .hearts > *:nth-child(2) { animation-delay:.3s } .hearts > *:nth-child(3) { animation-delay:.6s }
  .flies { animation:buzz 1.3s ease-in-out infinite alternate }
  .steam { animation:steam 1.4s ease-in-out infinite }
  .sweat { animation:slide 2s ease-in infinite }

  .mood-sleeping .pet, .mood-sulking .pet { animation:breathe 3.8s ease-in-out infinite }
  .mood-starving .pet { animation:shiver .22s linear infinite }
  .mood-dizzy .pet { animation:wobble 1.3s ease-in-out infinite }
  .mood-stuffed .pet { animation:jelly 3s ease-in-out infinite }
  .mood-love .pet { animation:hop .8s ease-in-out infinite }
  .mood-grumpy .pet { animation:stomp 1.2s ease-in-out infinite }
  #pet.boing { animation:boing .5s ease-out }

  @keyframes bob { 0%,100% { transform:translateY(0) scale(1,1) } 50% { transform:translateY(-6px) scale(.97,1.04) } }
  @keyframes rock { 0%,60%,100% { transform:rotate(0) } 70% { transform:rotate(-7deg) } 80% { transform:rotate(6deg) } 90% { transform:rotate(-3deg) } }
  @keyframes blink { 0%,93%,100% { transform:scaleY(1) } 96% { transform:scaleY(.08) } }
  @keyframes sway { 0%,100% { transform:rotate(-8deg) } 50% { transform:rotate(10deg) } }
  @keyframes waveL { 0%,100% { transform:rotate(0) } 50% { transform:rotate(18deg) } }
  @keyframes waveR { 0%,100% { transform:rotate(0) } 50% { transform:rotate(-18deg) } }
  @keyframes zfloat { 0% { opacity:0; transform:translate(-6px,10px) } 30% { opacity:1 } 100% { opacity:0; transform:translate(8px,-14px) } }
  @keyframes spin { to { transform:rotate(360deg) } }
  @keyframes pulse { 0%,100% { transform:scale(1) } 50% { transform:scale(1.3) } }
  @keyframes buzz { 0% { transform:translate(0,0) } 33% { transform:translate(8px,-6px) } 66% { transform:translate(-5px,4px) } 100% { transform:translate(6px,6px) } }
  @keyframes steam { 0% { opacity:.2; transform:translateY(6px) } 50% { opacity:1 } 100% { opacity:.2; transform:translateY(-8px) } }
  @keyframes slide { 0% { transform:translateY(0); opacity:1 } 100% { transform:translateY(14px); opacity:0 } }
  @keyframes breathe { 0%,100% { transform:scale(1,1) } 50% { transform:scale(1.04,.96) } }
  @keyframes shiver { 0%,100% { transform:translateX(0) } 25% { transform:translateX(-1.5px) } 75% { transform:translateX(1.5px) } }
  @keyframes wobble { 0%,100% { transform:rotate(-9deg) } 50% { transform:rotate(9deg) } }
  @keyframes jelly { 0%,100% { transform:scale(1,1) rotate(0) } 25% { transform:scale(1.04,.96) rotate(-3deg) } 75% { transform:scale(.97,1.03) rotate(3deg) } }
  @keyframes hop { 0%,100% { transform:translateY(0) scale(1.05,.95) } 40% { transform:translateY(-18px) scale(.95,1.06) } }
  @keyframes stomp { 0%,100% { transform:translateY(0) } 15% { transform:translateY(-4px) } 30% { transform:translateY(0) scale(1.06,.94) } }
  @keyframes boing { 0% { transform:scale(1,1) } 25% { transform:scale(1.18,.82) } 50% { transform:scale(.9,1.12) } 75% { transform:scale(1.05,.96) } 100% { transform:scale(1,1) } }
  @keyframes pop { 0% { transform:scale(.6); opacity:0 } 100% { transform:scale(1); opacity:1 } }
  @keyframes rise { 0% { transform:translate(-50%,-50%) scale(.6); opacity:1 } 100% { transform:translate(-50%,-140%) scale(1.3); opacity:0 } }
</style></head>
<body class="mood-${v.mood}${v.night ? " night" : ""}">
  <div class="scene">
    <div class="bubble" id="bubble">${esc(pick(LINES[v.mood]))}</div>
    <svg id="pet" viewBox="0 0 200 200">${pen}</svg>
    <div class="hill"></div>
  </div>
  <div class="card">
    <div class="row"><h1>${esc(pet.name)}</h1><span class="tag">${esc(v.stage.label)} · ${esc(MOODS[v.mood].word)}</span></div>
    <div class="bar"><i></i></div>
    <div class="row"><span class="tag">Fullness ${pct}%</span><span class="tag">${esc(nextText)}</span></div>
    <div class="stats">
      <div><b>${pet.folds.toLocaleString()}</b><span>folds eaten</span></div>
      <div><b>${ageDays}d</b><span>age</span></div>
      <div><b>${MOODS[v.mood].emoji}</b><span>${esc(MOODS[v.mood].word)}</span></div>
    </div>
  </div>
  <p class="hint">Tap ${esc(pet.name)} to poke. Fold your phone to feed.</p>
<script>
  const pokes = ${JSON.stringify(pokes)}
  const fx = ${JSON.stringify(v.stage.id === "egg" ? ["✨", "❔"] : ["💗", "✨", "⭐"])}
  const svg = document.getElementById("pet"), bubble = document.getElementById("bubble")
  let last = -1
  function lookAt(x, y) {
    const r = svg.getBoundingClientRect()
    const dx = Math.max(-1, Math.min(1, (x - (r.left + r.width / 2)) / (r.width / 2)))
    const dy = Math.max(-1, Math.min(1, (y - (r.top + r.height * 0.45)) / (r.height / 2)))
    document.querySelectorAll(".pupil").forEach(g => g.style.transform = "translate(" + dx * 3.5 + "px," + dy * 3 + "px)")
  }
  function poke(x, y) {
    svg.classList.remove("boing"); void svg.getBoundingClientRect(); svg.classList.add("boing")
    let i; do { i = Math.floor(Math.random() * pokes.length) } while (i === last && pokes.length > 1); last = i
    bubble.textContent = pokes[i]; bubble.style.animation = "none"; void bubble.offsetWidth; bubble.style.animation = ""
    for (let k = 0; k < 3; k++) {
      const s = document.createElement("span")
      s.className = "fx"; s.textContent = fx[Math.floor(Math.random() * fx.length)]
      s.style.left = (x + (Math.random() * 60 - 30)) + "px"; s.style.top = (y + (Math.random() * 30 - 15)) + "px"
      s.style.animationDelay = (k * 0.08) + "s"
      document.body.appendChild(s); setTimeout(() => s.remove(), 1300)
    }
    if (navigator.vibrate) navigator.vibrate(15)
  }
  document.addEventListener("touchmove", e => { const t = e.touches[0]; lookAt(t.clientX, t.clientY) }, { passive: true })
  document.addEventListener("mousemove", e => lookAt(e.clientX, e.clientY))
  svg.addEventListener("click", e => { lookAt(e.clientX, e.clientY); poke(e.clientX, e.clientY) })
  setInterval(() => { if (Math.random() < 0.5) { const r = svg.getBoundingClientRect(); lookAt(r.left + Math.random() * r.width, r.top + Math.random() * r.height) } }, 2200)
</script>
</body></html>`
}

// ═════════════════════ in-app ═════════════════════

async function ask(title, message, value) {
    const a = new Alert()
    a.title = title
    a.message = message
    a.addTextField("Name", value || "")
    a.addAction("OK")
    a.addCancelAction("Cancel")
    if ((await a.presentAlert()) === -1) return null
    const name = a.textFieldValue(0).trim().slice(0, 16)
    return name || null
}

async function confirm(title, message, yes) {
    const a = new Alert()
    a.title = title
    a.message = message
    a.addDestructiveAction(yes)
    a.addCancelAction("Cancel")
    return (await a.presentAlert()) === 0
}

async function visit(pet) {
    const wv = new WebView()
    await wv.loadHTML(page(pet))
    await wv.present(false)
}

async function menu(pet, fresh) {
    if (fresh) {
        const name = await ask("A mysterious egg appeared! 🥚", "Name whatever is inside. It hatches after 15 folds.", pet.name)
        if (name) pet.name = name
        savePet(pet)
    }
    for (; ;) {
        const v = view(pet)
        const a = new Alert()
        a.title = `${MOODS[v.mood].emoji} ${pet.name}`
        a.message = `${v.stage.label} · ${MOODS[v.mood].word} · ${Math.round(v.full)}% full\n${pet.folds.toLocaleString()} folds eaten. Opening the script here doesn't feed it.`
        const items = [
            [`Visit ${pet.name}`, () => visit(pet)],
            ["Preview small", () => render(pet, "small").presentSmall()],
            ["Preview medium", () => render(pet, "medium").presentMedium()],
            ["Preview large", () => render(pet, "large").presentLarge()],
            ["Rename", async () => {
                const name = await ask("New name", `What should ${pet.name} be called?`, pet.name)
                if (name) { pet.name = name; savePet(pet) }
            }],
            ["Feed one fold (test)", () => fold(pet)],
        ]
        items.forEach(([label]) => a.addAction(label))
        items.push(["adopt", async () => {
            if (await confirm("Adopt a new pet?", `${pet.name} will pack a tiny suitcase and leave. This can't be undone.`, "Adopt new egg")) {
                Object.assign(pet, newPet())
                const name = await ask("A new egg! 🥚", "Name whatever is inside.", pet.name)
                if (name) pet.name = name
                savePet(pet)
                try { await Notification.removePending(["foldpet.hungry"]) } catch (_) { }
            }
        }])
        a.addDestructiveAction("Adopt a new pet…")
        a.addCancelAction("Close")
        const choice = await a.presentSheet()
        if (choice < 0 || choice >= items.length) break
        await items[choice][1]()
    }
}

// ═════════════════════ entry ═════════════════════

const { pet, fresh } = await loadPet()

if (config.runsInWidget) {
    const widget = render(pet, config.widgetFamily)
    widget.refreshAfterDate = new Date(Date.now() + REFRESH_MIN * 60e3)
    Script.setWidget(widget)
} else if (config.runsWithSiri || !config.runsInApp) {
    const v = await fold(pet)
    Script.setShortcutOutput(Math.round(v.full))
} else {
    await menu(pet, fresh)
}

Script.complete()
