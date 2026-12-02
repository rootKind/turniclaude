# Strumenti da riga di comando (`scripts/`)

Strumenti riusabili: manutenzione DB, verifica della rotazione teorica, generazione icone,
sessioni E2E, misure di performance. Gli script di **analisi one-off** NON vanno committati
qui: i loro output (JSON/TXT) erano artefatti di studio e sono stati ripuliti (settembre 2026).

**Env:** gli script che toccano il DB leggono `.env.local` (cercandolo verso l'alto, i
worktree non ne hanno una copia). Serve `NEXT_PUBLIC_SUPABASE_URL` (+ chiavi) e, per la
Management API, `SUPABASE_ACCESS_TOKEN`. Il ref dev è `uokfixddsuqcjddbfkln`, produzione
`zrbbzfingrdpdflkndgl` (vedi AGENTS.md).

## Database: migration e rotazione

| Script | A cosa serve | Uso |
|---|---|---|
| `apply-release-migrations.mjs` | Applica le migration alla history a timestamp della **produzione** via Management API (su prod `supabase db push` NON si usa). Verifica cosa manca, applica un file per volta in transazione registrando la versione, si ferma al primo errore; `--bundle` scrive il SQL da incollare nell'SQL editor. | `node scripts/apply-release-migrations.mjs` (sola lettura) · `--prod` (verifica su prod) · `--prod --apply` · `--prod --from 034 --to 034 --apply` (range) · `--bundle release-v5.sql` |
| `allinea-rotazione-prod.mjs` | Porta su **produzione** l'allineamento della rotazione teorica riparato su dev (anchor 2026-03-01, cicli 84gg, pattern turno+sezione). | `node scripts/allinea-rotazione-prod.mjs` (dry-run) · `--apply` · `--only=NOME` (un solo membro) |
| `apply-super-cycle.mjs` | Applica alle `shift_types` il ciclo «sup» dedotto dai PDF (cycle_days, anchor comune 2026-03-01, pattern turno+sezione) — su **dev**. | `node scripts/apply-super-cycle.mjs` (anteprima, NON scrive) · `--apply` (con backup JSON) · `--apply --only=NOME` · `--dump` |
| `ripara-riposi-pattern.mjs` | Ripara le posizioni riposo/disponibilità dei pattern (il teorico dei PDF dice RC dove il seed aveva dedotto D). | `node scripts/ripara-riposi-pattern.mjs` (dry-run) · `--apply` (scrive su dev E prod) |
| `generate-seed.mjs` | Rigenera `supabase/migrations/020_seed_shift_teams.sql` dai PDF di luglio 2026 (pattern per voto di maggioranza). | `node scripts/generate-seed.mjs [dir-pdf]` |
| `verify-seed.mjs` | Verifica il seed 020: token generati dal pattern vs riga reale del PDF (livello famiglia + token completi). | `node scripts/verify-seed.mjs [dir-pdf]` |
| `verify-tuoturno.mjs` | Verifica «Il tuo turno»: teorico calcolato vs reale PDF vs riga base, per un cognome. | `node scripts/verify-tuoturno.mjs [frase-cognome]` (default: minino) |
| `verify-scorte-fix.mjs` | Backtest del fix scorte: riposi teorici vs reali dell'ultimo PDF + coerenza dei riposi dentro ogni mini-squadra. | `node scripts/verify-scorte-fix.mjs [YYYY-MM]` |
| `analizza-scorte-semplici.mjs` | Analisi storica delle «scorte semplici» (sottogruppi, ciclo 28gg, pattern per fase). | `node scripts/analizza-scorte-semplici.mjs [dir-pdf] [mode] [targets]` |

## Notifiche e sala (sonde)

| Script | A cosa serve | Uso |
|---|---|---|
| `check-notif-templates.mjs` | **Contratto del registry notifiche**: chiavi uniche, override applicati/ripristinati, variabili, legame registry↔route (nessun titolo hardcoded). Da rilanciare quando si tocca `lib/notification-templates.ts` o un route push. | `node scripts/check-notif-templates.mjs` |
| `sala-gialli-mese.mjs` | Sonda manuale d'emergenza: dice quanto è ricco di celle gialle il mese caricato (i test E2E dei gialli sono tarati su un mese ricco: se cambia il DATO, le loro guardie diventano rosse). | `node scripts/sala-gialli-mese.mjs [YYYY-MM]` |

## Test E2E, icone e misure

| Script | A cosa serve | Uso |
|---|---|---|
| `make-auth-state.mjs` | Genera `tests/.auth-state.json` (storageState Playwright) da `tests/.sb-session.json` (sessione copiata dal browser, git-ignored). Riscrive il cookie nel formato `@supabase/ssr`. | `node scripts/make-auth-state.mjs [percorso-sessione]` |
| `make-dev-icons.mjs` | Genera le icone PWA «Turni DEV» (banda gialla/nera «lavori in corso») dalle icone di produzione. **Rilanciare se cambia il logo.** | `node scripts/make-dev-icons.mjs` |
| `measure-nav-prod.mjs` | Misura click→contenuto e richieste/byte di rete su `next build && next start` con throttling Fast 3G (catena deterministica di navigazione). | `node scripts/measure-nav-prod.mjs [baseURL] [out.json]` |
| `measure-cache-first.mjs` | Misurazione A/B cache-first: click→contenuto del cambio mese su /turnisala (prima visita = rete, rivisita = cache IndexedDB). | `node scripts/measure-cache-first.mjs [variant] [baseURL] [out.json]` |
| `android.mjs` | **Emulatore Android del progetto**: SDK, immagine e AVD stanno in `.android-sdk/` (git-ignored, `rm -rf` e spariscono). AVD `pwa-test` con 2 GB di RAM, 2 core, GPU host, niente audio: nato leggero per lasciare il PC usabile. La RISOLUZIONE si cambia a runtime (una sola AVD per 320/360/390 px), e `avvia` rimappa `localhost:3000` dentro l'emulatore (`adb reverse`). Se l'SDK manca: `sdkmanager --sdk_root=.android-sdk "platform-tools" "emulator" "platforms;android-34" "system-images;android-34;default;x86_64"`. | `node scripts/android.mjs avvia` · `dimensione 360 640 320` · `dimensione auto` · `stato` · `stop` |

## Rotazione, squadre e dati di ottobre

| Script | A cosa serve | Uso |
|---|---|---|
| `sonda-dev-prod.mjs` | Sola lettura: cosa manca su produzione rispetto a dev (squadre, membri, template, storico dei pattern). Serve a decidere cosa allineare. | `node scripts/sonda-dev-prod.mjs` |
| `allinea-squadre-prod.mjs` | Porta su **produzione** squadre e pattern di dev: `pattern`, storico, template e squadra del membro. Non tocca `user_id`, `is_lead`, `sort_order` esistenti, né sala/turni/layout. | `node scripts/allinea-squadre-prod.mjs` (dry-run) · `--apply` · `--annulla` |
| `allinea-sort-order.mjs` | Allinea la numerazione dei membri (`sort_order`) fra i due ambienti. Non è un asset: non entra nei turni. | vedi header dello script |
| `diff-completo-dev-prod.mjs` | Confronto colonna per colonna di tutte le tabelle delle squadre: dice se resta qualcosa di diverso. | `node scripts/diff-completo-dev-prod.mjs` |
| `ricava-pattern-ottobre.mjs` | Ricava i pattern di ottobre/novembre e li scrive **con la data di validità** (storico `shift_member_patterns`). Backup automatico, rollback con `--annulla`. | `node scripts/ricava-pattern-ottobre.mjs --apply --dal=YYYY-MM-DD` · `--annulla=YYYY-MM-DD` |
| `rifai-template-ottobre.mjs` | Rigenera i 88 template **per slot** sull'assetto di ottobre (nomi «squadra · slot (persona)»), con backup e rollback. | `node scripts/rifai-template-ottobre.mjs` (dry-run) · `--apply` · `--annulla` |
| `cicli-base-rilievo-252.mjs` | Corregge i cicli di base delle scorte di rilievo: era un'approssimazione da 28 giorni, il super-ciclo è da 252. | vedi header dello script |
| `importa-minimi-master.mjs` | Importa i minimi da master (la fotografia di settembre aveva le caselle della JOLLY a 0). | vedi header dello script |
| `sposta-mariotta-rilievo.mjs` | Sposta LONI in seconda e MAROTTA nel rilievo sullo stesso slot 16. | dry-run di default · `--apply` · `--annulla` · `--in=<squadra>` |
| `subentro-coppola-aster.mjs` | Subentro COPPOLA al posto di CASTELLONE in ASTER dal 1° ottobre (membro senza account). | vedi header dello script |
| `verifica-subentro.mjs` | Verifica il subentro mese per mese: COPPOLA deve combaciare con la sua riga del PDF, CASTELLONE non deve esistere dopo. | `node scripts/verifica-subentro.mjs` |
| `verifica-template.mjs` | Verifica che i template siano davvero l'assetto di ottobre e che i nomi non siano duplicati. | `node scripts/verifica-template.mjs` |
| `verifica-terzetti.mjs` | I 9 che ruotano in terza sono tre terzetti (stessa sequenza, fase sfalsata di 28 e 56 giorni)? | `node scripts/verifica-terzetti.mjs` |
| `verifica-terzetti-ordine.mjs` | I terzetti sono in ordine e quale token differisce per ESPOSITO AL. dalla fase 56. | `node scripts/verifica-terzetti-ordine.mjs` |
| `prove-esp-fasi.mjs` | Prova tutte le 28 fasi del terzetto di ESPOSITO AL. contro i PDF di aprile e maggio (mesi provvisori). | `node scripts/prove-esp-fasi.mjs` |
| `dati-template-ottobre.mjs` | I template forniti dall'utente il 26/09/2026, verbatim: è la fonte dei pattern di ottobre. | dati, non si lancia |
| `struttura-squadre.md` | Struttura dei gruppi (squadre, terzetti, posti fissi) come riferimento leggibile. | documento |

## Parser PDF e celle gialle

| Script | A cosa serve | Uso |
|---|---|---|
| `confronta-gialli-v9.mjs` | Confronta la vecchia assegnazione delle gialle (centro ±6px) con quella per banda: le differenze attese sono solo i gialli «fantasma». | vedi header dello script |
| `verifica-parse-ottobre.mjs` | Esegue il VERO `parsePdfSchedule` sul PDF di ottobre e asserisce le gialle (CIPOLLETTA, MININO). | `node scripts/verifica-parse-ottobre.mjs` |

## Sonde (usano il codice vero, non copie)

| Script | A cosa serve | Uso |
|---|---|---|
| `_alias-loader.mjs` | Loader Node che risolve l'alias `@/…`: permette a uno script di importare `lib/*.ts` vero. | usato dalle sonde |
| `_sonda-dati.mjs` | Caricamento dati condiviso dalle sonde (lettura sola su produzione, albero come `fetchShiftTeamTree`). | usato dalle sonde |
| `sonda-persona.mjs` | Perché una persona non compare nel teorico ≠ reale: dove sta, reale e teorico, e in quali righe finisce. | `node scripts/sonda-persona.mjs [COGNOME] [YYYY-MM]` |
| `sonda-giorno.mjs` | Cosa scrive la board su un giorno; col solo mese elenca le righe invisibili (sezione senza card). | `node scripts/sonda-giorno.mjs 2026-09-26 [M\|P\|N]` · `node scripts/sonda-giorno.mjs 2026-09` |

## Sicurezza, rotte e misure

| Script | A cosa serve | Uso |
|---|---|---|
| `verify-rls-sala.mjs` | Verifica ripetibile che turni e piantina **non** si leggano con la sola chiave pubblica (policy `to authenticated`, migration 039). | `node scripts/verify-rls-sala.mjs` |
| `verify-proxy-matcher.mjs` | Il matcher di `proxy.ts` copre ogni rotta di `PROTECTED_PREFIXES` e salta le pubbliche (39 casi). | `node scripts/verify-proxy-matcher.mjs` |
| `count-server-requests.mjs` | Conta le richieste che fanno LAVORARE il server in una sessione tipica (render, prefetch, payload RSC) e le query dirette a Supabase. | `node scripts/count-server-requests.mjs [baseURL] [out.json]` |

## Note

- `verify-tuoturno.mjs` e gli altri che leggono `.env.local` lo cercano **verso l'alto**:
  nel worktree funziona comunque (trova quello del progetto principale).
- `allinea-rotazione-prod.mjs`, `ripara-riposi-pattern.mjs` e `apply-super-cycle.mjs`
  SCRIVONO su dev e/o prod: leggere l'header dello script prima di usare `--apply`.
- Gli artefatti (JSON/TXT) degli script di misura vanno tenuti fuori da git.
