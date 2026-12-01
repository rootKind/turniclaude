# Istruzioni di progetto — Turni Sala C.C.C. (PWA)

> Questo file è letto dall'agente a ogni sessione: qui stanno **regole correnti e comandi**.
> Il dettaglio lungo (dominio sala, pattern dei turni, storia delle decisioni) sta in
> `knowledge.md`: **non è letto automaticamente**, aprilo quando ti serve il perché.

## Cos'è

PWA per i turni della sala C.C.C.: turni giornalieri DCO/Noni, scambi con interessi,
ferie/vacanze con rotazione e catene, layout sala con desk e pallini (anche da PDF),
«Il tuo turno», notifiche push, pannello admin (utenti, statistiche, changelog, debug push).

**Stack:** Next.js 16 (App Router, il middleware è `proxy.ts`), React 19, TypeScript,
Tailwind v4, `@tanstack/react-query`, `zustand`, Supabase (auth + Postgres + realtime +
storage), `web-push`, `framer-motion`, `sonner`, `@base-ui/react`, `pdf-parse`.
**Package manager: pnpm** (unico lockfile `pnpm-lock.yaml`; `package-lock.json` non esiste).

## Comandi

| Azione | Comando |
|---|---|
| Dev server | `pnpm dev` (poi `http://localhost:3000`) |
| Build | `pnpm build` |
| Typecheck | `npx tsc --noEmit` |
| Lint | `pnpm lint` — esce NON-ZERO per violazioni preesistenti accettate (vedi «Verifica») |
| Test E2E | `npx playwright test` (dev server attivo, o `E2E_BASE_URL`) |
| Install | `pnpm install` |
| Matcher del middleware | `node scripts/verify-proxy-matcher.mjs` |
| Migrations | `node scripts/apply-release-migrations.mjs [--prod] --from N --to M [--apply]` |

## Struttura

```
app/         App Router: (app)/ protetto, (auth)/, admin/, api/* (route handler)
components/  admin, auth, nav, notifications, providers, sala, settings, shifts, ui, vacanze
hooks/       use-* (react-query): shifts, users, vacation-requests, push, app-settings
lib/         queries/* (accesso dati), supabase/*, push/*, cache, pdf-parser, turni-teorici
stores/      zustand (user-store persist, theme-inspector-store)
types/       database.ts — schema + ADMIN_ID + isAdmin/isManager
supabase/    migrations/ 001–041
public/      sw.js (solo push + click), icone
tests/       Playwright (auth, chromium, ios, minimi, perf)
scripts/     strumenti riusabili; i one-off non si committano
```

## Regole dure (non violarle)

- **Ruoli:** `is_secondary=false` → DCO, `true` → Noni; `is_manager` è indipendente ma
  forza `is_secondary=false`. DCO+ (`is_dco_plus`) vede entrambe le categorie; le ferie
  restano DCO. `ADMIN_ID` è hardcoded in `types/database.ts`: non spostarlo in env.
- **Write su tabelle con RLS (es. `vacation_assignments`) solo da route admin con service
  role.** Dal client l'RLS li rifiuta e un catch generico maschera l'errore.
- **PostgREST:** query embedded sempre con la FK esplicita (`users!shifts_user_id_fkey`).
- **Middleware:** in `proxy.ts` c'è `PROTECTED_PREFIXES` e un matcher con **elenco positivo**
  delle stesse rotte. Aggiungere una pagina protetta richiede entrambe: lo script di
  verifica fallisce se restano disallineate. Non tornare al matcher «tutto tranne».
- **Cache:** chiavi user-scoped (`lib/cache.ts`), `AuthCacheGuard` pulisce al cambio utente,
  `clearAllLocalData()` su logout. La cache react-query su IndexedDB non deve mai
  sovrascrivere un dato più nuovo con una copia più vecchia (`ilRestoreVale`).
- **Statistiche admin:** si aggregano in Postgres con RPC (`get_admin_stats`), mai scaricando
  righe via REST (tronca a 1000 righe).
- **Colori:** nessun override nel database. I colori vivono in `globals.css` (`:root`,
  `.dark`); lo strumento è la Sonda colori admin. Parità WCAG AA (≥4.5:1) in entrambi i temi.
- **Migrations:** non riscrivere le policy RLS, non duplicare colonne/tabelle. Su produzione
  si applicano con lo script (la history è a timestamp: `supabase db push` non si usa lì).
- **Layout:** altezza pagina = `min-height`, mai `height` fissa; pagine `max-w-lg mx-auto px-4`;
  nessuno scroll orizzontale. «Forms» di /dashboard non si nasconde con i breakpoint.
- **Forms, min_year, temi, badge, toolbar N/M/P, manifest «Turni DEV»:** prima di toccarli leggi
  la regola in `knowledge.md` — sono punti con invarianti fissate da test.

## Trappole note (workaround intenzionali: non «correggerli»)

- `?dev=rootkind-dev-2026` in `pwa-guard.tsx`: backdoor dev voluta, nel bundle client.
- `Math.random()` nei nomi canale realtime in `use-shifts`/`use-vacation-requests`: aggira un
  bug Supabase; l'errore lint `react-hooks/purity` è accettato.
- `toggleInterest`/`toggleVacationInterest` ricevono lo **stato corrente** (invertiti di nome).
- Reset password: il flusso OTP a 6 cifre è voluto; il magic-link non è gestito.
- SW in dev non intercetta nulla (solo localhost early-return); in produzione cache-first.
- Animazioni dei pannelli (`dialog.tsx` + `globals.css`): **solo `transform` e `opacity`** con
  `will-change` preventivo. `animate-in`/`slide-in-*` di tw-animate animano anche `filter` e
  riportano iframe e pannelli fuori dal compositor: misurato 1,1–4,5% di frame persi contro
  0–0,4%. I banchi di misura sono stati rimossi il 02/12/2026: i numeri restano qui.
- Dopo una modifica a `globals.css` il dev server può servire il CSS vecchio: `rm -rf .next`
  e riavvio. Misurare il CSS vecchio è il falso «bug» più frequente.
- Espandere una card animando `height` costa ~33% di frame (misurato): preferire
  `grid-template-rows: 0fr→1fr`.

## Verifica prima di chiudere

1. `npx tsc --noEmit` → 0 errori.
2. `pnpm lint` → **non aggiungere violazioni nuove**. Le preesistenti accettate sono
   `no-explicit-any` (`lib/queries/*`), `set-state-in-effect` (alcune pagine, incluso
   `app/(app)/dashboard/page.tsx`), `refs`/`purity` sui workaround documentati. Non
   «sistemarle» senza chiedere.
3. Se hai toccato rotte protette: `node scripts/verify-proxy-matcher.mjs`.
4. Se hai toccato pacchetti, CSS globale o import: `pnpm build`.
5. UI e animazioni: il login non è disponibile in locale su ogni macchina, quindi dichiara
   cosa non hai potuto vedere invece di dire che «funziona».

## Flusso di lavoro

- Si sviluppa su `dev`; release = merge `dev → master` (Vercel deploya da `master`, `fra1`).
- Commit atomici, messaggio in italiano: frase + corpo con il **perché** e le misure.
- Dependency install, migrate o push verso ambienti reali: solo quando l'utente lo chiede.
- **Test E2E:** nei test il realtime è spento (`e2e-no-realtime` scritto da
  `tests/browser-setup.ts`); `E2E_KEEP_REALTIME=1` lo riaccende. Le env del processo battono
  `.env.local`: controlla `NEXT_PUBLIC_SUPABASE_URL` prima di lanciare test che scrivono.
  DB dev `uokfixddsuqcjddbfkln`, prod `zrbbzfingrdpdflkndgl`; `.env.local` non si committa.

## Dove guardare

- `knowledge.md` — dettaglio del dominio (sala/parser, pattern e cicli, ferie/catene,
  notifiche, allineamento dev↔prod). Archivio: aggiornalo quando la regola cambia, non per
  fare cronaca.
- `scripts/README.md` — cosa fa ogni script riusabile.
- `tests/README.md` — come generare la sessione e lanciare i gruppi di test.
