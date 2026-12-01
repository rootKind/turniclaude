# Turni Sala C.C.C.

PWA interna per i turni della sala: turni giornalieri DCO/Noni, scambi con interessi,
ferie e vacanze con rotazione e catene, layout sala con desk e pallini (anche importati da
PDF), «Il tuo turno» con confronto fra colleghi, notifiche push e pannello admin.

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · Supabase · Vercel.

## Avvio

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

Serve un `.env.local` con le variabili Supabase (URL e chiavi) e VAPID per il push: non è
versionato, chiedilo a chi gestisce il progetto.

## Comandi

| Cosa | Comando |
|---|---|
| Typecheck | `npx tsc --noEmit` |
| Lint | `pnpm lint` (esce non-zero per violazioni preesistenti accettate) |
| Build | `pnpm build` |
| Test E2E | `npx playwright test` (con il dev server attivo) |

## Prima di mettere mano al codice

`AGENTS.md` contiene le regole dure del progetto (ruoli e RLS, cache, parser della sala,
cicli dei turni, regole visive, trappole volute) e la verifica da fare prima di chiudere.
`scripts/README.md` e `tests/README.md` spiegano strumenti e suite.

Si sviluppa su `dev`; `master` è la produzione.
