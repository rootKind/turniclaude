// Verifica del matcher di proxy.ts (middleware).
//
// PERCHÉ ESISTE. Il 13/09/2026 il manifest è passato da /manifest.json (file
// statico) a /manifest.webmanifest (route dinamica) e l'esclusione nel matcher
// è rimasta scritta sul vecchio nome → il manifest ha ripreso a passare dal
// middleware (e dalla sessione Supabase) a ogni fetch, senza che nulla lo
// segnalasse. Questo script rende quel caso un test ripetibile.
//
// DAL 13/10/2026 il matcher è un elenco POSITIVO delle rotte protette (prima era
// «tutto tranne…», e il middleware girava anche su / e sui 404). Le due liste —
// PROTECTED_PREFIXES nel codice e i pattern del matcher — devono restare
// d'accordo, e il matcher di Next è analizzato staticamente alla build, quindi
// non può derivare dai prefissi da solo: è QUI che la coppia viene controllata.
// Se domani si aggiunge una rotta protetta e ci si dimentica il matcher, questo
// script FALLISCE invece di lasciare la pagina senza controllo di sessione.
//
// Il verdetto NON viene da una copia della regex scritta a mano: il matcher
// viene compilato da getMiddlewareMatchers di Next, lo stesso codice che Next
// usa a build time, a partire dalle stringhe lette da proxy.ts.
//
// Uso: node scripts/verify-proxy-matcher.mjs

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { getMiddlewareMatchers } = require('next/dist/build/analysis/get-page-static-info')

const src = readFileSync('proxy.ts', 'utf8')

// 1. I prefissi protetti dichiarati nel codice.
const bloccoPrefissi = src.match(/const PROTECTED_PREFIXES = \[([\s\S]*?)\n\]/)
if (!bloccoPrefissi) { console.error('PROTECTED_PREFIXES non trovato in proxy.ts'); process.exit(1) }
const PREFISSI = [...bloccoPrefissi[1].matchAll(/'([^']*)'/g)].map(m => m[1])
if (PREFISSI.length === 0) { console.error('PROTECTED_PREFIXES è vuoto'); process.exit(1) }

// 2. I pattern del matcher.
const blocco = src.match(/matcher:\s*\[([\s\S]*?)\n\s*\]/)
if (!blocco) { console.error('matcher non trovato in proxy.ts'); process.exit(1) }
// Via i commenti prima di estrarre: contengono apostrofi italiani.
const clean = blocco[1].split('\n').filter(line => !line.trim().startsWith('//')).join('\n')
const sources = [...clean.matchAll(/'([^']*)'/g)].map(m => m[1])
if (sources.length === 0) { console.error('nessuna stringa di matcher trovata'); process.exit(1) }

const compiled = getMiddlewareMatchers(sources, {})
const regexes = compiled.map(c => new RegExp(c.regexp))
const runs = path => regexes.some(re => re.test(path))

// [percorso, il middleware deve girare?, etichetta]
const CASES = [
  // Le rotte protette: OGNI prefisso, nudo e con un sotto-percorso.
  ...PREFISSI.flatMap(p => [
    [p, true, `protetta (${p})`],
    [`${p}/2026-09`, true, `protetta (${p}, sotto-pagina)`],
  ]),
  // Tutto il resto non deve pagare il middleware.
  ['/', false, 'landing (pubblica)'],
  ['/manifest.webmanifest', false, 'manifest PWA (dinamico, pubblico)'],
  ['/manifest.json', false, 'vecchio nome (non più servito)'],
  ['/sw.js', false, 'service worker'],
  ['/icons/icon-192.png', false, 'icone'],
  ['/installa', false, 'pagina pubblica di installazione'],
  ['/login', false, 'accesso'],
  ['/reset-password', false, 'password dimenticata'],
  ['/verify-otp', false, 'verifica codice'],
  ['/update-password', false, 'nuova password'],
  ['/confirm-email', false, 'conferma email'],
  ['/auth/confirm', false, 'callback di conferma'],
  ['/api/events', false, 'route API'],
  ['/api/admin/stats', false, 'route API sotto /api (non è /admin)'],
  ['/una-pagina-che-non-esiste', false, '404'],
]

let failed = 0
for (const [path, expected, label] of CASES) {
  const actual = runs(path)
  const ok = actual === expected
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${(actual ? 'gira ' : 'salta')}  ${path.padEnd(20)} ${label}`)
}

// Ogni prefisso protetto deve avere il suo pattern nel matcher (altrimenti la
// rotta resterebbe pubblica: è il caso che questo script esiste per impedire).
for (const p of PREFISSI) {
  const presente = sources.some(s => s === `${p}/:path*` || s.startsWith(p))
  if (!presente) { failed++; console.log(`FAIL  nessun pattern nel matcher per ${p}`) }
}

console.log(`\n${CASES.length + PREFISSI.length - failed}/${CASES.length + PREFISSI.length} casi corretti`)
process.exit(failed === 0 ? 0 : 1)
