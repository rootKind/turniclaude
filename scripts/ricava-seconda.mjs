// RICAVA I PATTERN DELLE SQUADRE IN SECONDA — 26/09/2026 (v2).
//
// STRUTTURA. Il pattern di un membro è una finestra di 84 token sul fiume di
// turni con periodo 3 giorni: [marker, P<sec>, M<sec>] ripetuto. La finestra
// NON parte da un confine di gruppo: il marker può essere all'indice 0, 1 o 2.
// Il 1° ottobre cade all'indice (2026-10-01 − 2026-03-01) mod 84 = 46.
//
// TRASFORMAZIONE. Da ottobre i gruppi ruotano sulle 5 sezioni 4,5,6,7,10
// (prima erano 4,6,7,10: la sezione 5 è nuova). I marker di riposo restano
// quelli di settembre. Ogni membro ha una PROPRIA fase φ sulla sequenza delle
// 5 sezioni. I 3 capi squadra (ALBANO, DI MEO, LANGIONE) sono su PDCIF/MDCIF:
// sezione non numerica, il pattern non cambia.
//
// Il ciclo di 84 giorni non è multiplo di 5, quindi la sequenza delle sezioni
// «salta» una volta per ciclo: è così anche nelle righe fornite dall'utente.
//
// USO: node scripts/ricava-seconda.mjs
import fs from 'node:fs'
import path from 'node:path'

const MESE = '2026-10'
const CICLO5 = ['4', '5', '6', '7', '10']
const MARKER = new Set(['D', 'RI', 'RC', 'RM'])
const sezDi = t => (t ?? '').replace(/^[MNP]/, '').replace(/T$/, '')

let dir = process.cwd()
let env = null
for (;;) {
  const f = path.join(dir, '.env.local')
  if (fs.existsSync(f)) {
    env = {}
    for (const r of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = r.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
    break
  }
  const su = path.dirname(dir)
  if (su === dir) break
  dir = su
}
const MAIN = 'zrbbzfingrdpdflkndgl'
const devRest = (t, s) => fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${t}${s}`, {
  headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
}).then(r => r.json())
const mainQuery = async sql => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${MAIN}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  })
  const t = await r.text()
  if (!r.ok) throw new Error(`Management API ${r.status}: ${t.slice(0, 300)}`)
  return JSON.parse(t)
}
const DAY = 86400000
const pd = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) }
const gf = (a, b) => Math.round((pd(b) - pd(a)) / DAY)
const isoOf = (m, d) => `${m}-${String(d).padStart(2, '0')}`

const [devTypes, devTeams, devMembers] = await Promise.all([
  devRest('shift_types', '?select=id,name,pattern_start'),
  devRest('shift_teams', '?select=id,shift_type_id,name'),
  devRest('shift_team_members', '?select=id,team_id,full_name,pattern,sort_order'),
])
const [pdfRow] = await mainQuery(`select schedule from sala_schedule where month='${MESE}'`)
const pdf = pdfRow.schedule
const pdfT = new Map()
pdf.names.forEach((n, i) => { const r = pdf.rows[i] ?? {}; pdfT.set(n.toUpperCase(), Array.from({ length: pdf.days }, (_, k) => pdf.codes[r.t?.[k] ?? 0] ?? '')) })
const typeById = new Map(devTypes.map(t => [t.id, t]))
const teamById = new Map(devTeams.map(t => [t.id, t]))
const seconda = devMembers.filter(m => typeById.get(teamById.get(m.team_id)?.shift_type_id)?.name === 'Squadra in seconda')
  .map(m => ({ ...m, squadra: teamById.get(m.team_id).name, anchor: typeById.get(teamById.get(m.team_id).shift_type_id).pattern_start }))
  .sort((a, b) => a.squadra.localeCompare(b.squadra) || a.sort_order - b.sort_order)

/** Offset del marker sulla griglia: r tale che old[i] è un marker per i ≡ r. */
function offsetMarker(pattern) {
  for (let r = 0; r < 3; r++) {
    let ok = true
    for (let i = r; i < pattern.length; i += 3) if (!MARKER.has(pattern[i])) { ok = false; break }
    if (ok) {
      const altri = pattern.filter((_, i) => i % 3 !== r)
      if (altri.every(t => /^[PM]/.test(t))) return r
    }
  }
  return null
}
const teoricoDi = (pattern, anchor) => {
  const L = pattern.length
  return Array.from({ length: pdf.days }, (_, i) => pattern[(gf(anchor, isoOf(MESE, i + 1)) % L + L) % L] ?? '')
}

const esito = []
for (const m of seconda) {
  const old = m.pattern ?? []
  const r = offsetMarker(old)
  const riga = pdfT.get(m.full_name.toUpperCase()) ?? []
  const L = old.length
  const idxOf = d => (gf(m.anchor, isoOf(MESE, d)) % L + L) % L
  if (r === null) { console.log(`${m.full_name.padEnd(12)} griglia non riconosciuta`); continue }
  // quale dei due slot non-marker è P e quale M
  const primoP = old.findIndex((t, i) => i % 3 !== r && /^P/.test(t))
  const slotP = primoP % 3
  // vincoli di fase dalle celle PDF con sezione numerica
  const vincoli = []
  for (let d = 1; d <= riga.length; d++) {
    const t = riga[d - 1]
    if (!t || MARKER.has(t)) continue
    const s = sezDi(t)
    if (!CICLO5.includes(s)) continue
    const i = idxOf(d)
    if (i % 3 === r) continue
    const g = Math.floor(((i - r + L * 3) % L) / 3)
    vincoli.push({ g, s, turno: t[0] })
  }
  const fasi = [0, 1, 2, 3, 4].filter(f => vincoli.every(v => CICLO5[(v.g + f) % 5] === v.s && v.turno === CICLO5[(v.g + f) % 5] === sezDi(v.turno + v.s + 'T')))
  const fasiOk = [0, 1, 2, 3, 4].filter(f => vincoli.every(v => CICLO5[(v.g + f) % 5] === v.s))
  const numerica = vincoli.length > 0
  let nuovo
  if (!numerica) {
    nuovo = old                                   // capi squadra: PDCIF/MDCIF
  } else if (fasiOk.length === 1) {
    const f = fasiOk[0]
    nuovo = old.map((t, i) => {
      if (i % 3 === r) return t
      const g = Math.floor(((i - r + L * 3) % L) / 3)
      const s = CICLO5[(g + f) % 5]
      return `${i % 3 === slotP ? 'P' : 'M'}${s}T`
    })
  }
  if (!nuovo) { console.log(`${m.full_name.padEnd(12)} ${m.squadra.padEnd(18)} fasi candidate: ${fasiOk.join(',') || 'NESSUNA'} (${vincoli.length} vincoli)`); continue }
  const calc = teoricoDi(nuovo, m.anchor)
  const diff = riga.map((t, k) => (t === '' || t === calc[k] ? null : `g${k + 1} pdf=${t} calc=${calc[k]}`)).filter(Boolean)
  const st = diff.length ? `DIFF ${diff.length}: ${diff.slice(0, 3).join(', ')}` : 'VERIFICATO 31/31'
  console.log(`${m.full_name.padEnd(12)} ${m.squadra.padEnd(18)} griglia r=${r} fase=${numerica ? fasiOk.join('/') : 'CIF'} → ${st}`)
  if (!diff.length) esito.push({ membro: m.full_name, squadra: m.squadra, id: m.id, fase: numerica ? fasiOk[0] : null, invariato: !numerica, pattern: nuovo })
}
console.log(`\nverificati ${esito.length}/${seconda.length}`)
fs.writeFileSync(path.join('scripts', `piano-seconda-${MESE}.json`), JSON.stringify(esito, null, 2))
