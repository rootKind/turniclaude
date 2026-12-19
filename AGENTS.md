# Turni Sala C.C.C. — istruzioni di progetto

> Unico file di istruzioni: l'agente lo legge a ogni sessione. Regole correnti, comandi,
> invarianti e trappole. Niente cronaca: la storia dei fix vive in `git log`, i file si
> guardano nelle cartelle. Se una riga descrive un file che non esiste, è una regola morta:
> si cancella, non si aggiorna.

## Cos'è

PWA per i turni della sala C.C.C.: turni giornalieri DCO/Noni, scambi con interessi,
ferie/vacanze con rotazione e catene, layout sala con desk e pallini (anche da PDF),
«Il tuo turno» (griglia personale + confronto), notifiche push con registry e override admin,
pannello admin (utenti, statistiche, changelog, debug notifiche).

**Stack:** Next.js 16 (App Router; il middleware è `proxy.ts`), React 19, TypeScript,
Tailwind v4, `@tanstack/react-query`, `zustand`, Supabase (auth + Postgres + realtime +
storage), `web-push`, `framer-motion`, `sonner`, `@base-ui/react`, `pdf-parse`,
`react-day-picker`.
**Package manager: pnpm** (unico lockfile `pnpm-lock.yaml`; `package-lock.json` non si usa).

## Comandi

| Azione | Comando |
|---|---|
| Dev server | `pnpm dev` (poi `http://localhost:3000`) |
| Build | `pnpm build` |
| Typecheck | `npx tsc --noEmit` |
| Lint | `pnpm lint` — esce NON-ZERO per violazioni preesistenti accettate (vedi «Verifica») |
| Test E2E | `npx playwright test` (dev server attivo, o `E2E_BASE_URL`) |
| Install | `pnpm install` (pnpm 10 è nel PATH; altrimenti `npx --yes pnpm@10 install`) |
| Sync lockfile | `npx --yes pnpm@10 install --lockfile-only` |
| Migrations | `node scripts/apply-release-migrations.mjs [--prod] --from N --to M [--apply]` — `N`/`M` a una o tre cifre (`39` = `039`) |
| Matcher del middleware | `node scripts/verify-proxy-matcher.mjs` |
| Contratti notifiche | `node scripts/check-notif-templates.mjs` |
| Emulatore Android | `node scripts/android.mjs avvia` — SDK e AVD locali in `.android-sdk/` (git-ignored) |

`scripts/README.md` dice cosa fa ogni strumento riusabile; `tests/README.md` come generare la
sessione e lanciare i gruppi di test.

## Emulatore Android (Windows)

SDK e AVD sono **dentro il progetto**, in `.android-sdk/` (git-ignored, ~6 GB):
`rm -rf .android-sdk` li elimina senza toccare il resto della macchina. Dentro ci sono
command-line tools, platform-tools, emulator, API 34 e l'immagine
`system-images;android-34;default;x86_64`. L'AVD si chiama **`pwa-test`**: 720×1280 @320,
2 GB di RAM, 2 core, GPU host, niente audio — è nato leggero di proposito, per lasciare il PC
usabile mentre gira. `ANDROID_AVD_HOME` punta a `.android-sdk/home/avd` (senza quella
variabile l'emulatore risponde «Unknown AVD name» anche se l'AVD esiste).

```bash
node scripts/android.mjs avvia                   # boot (~40 s) + adb reverse tcp:3000
node scripts/android.mjs dimensione 360 640 320  # prova un'altra misura/densità, stesso AVD
node scripts/android.mjs dimensione auto         # torna a 720×1280 @320
node scripts/android.mjs stato | stop
```

- La porta 3000 della macchina diventa `localhost:3000` **dentro** l'emulatore (`adb reverse`):
  si apre Chrome lì e il dev server è lo stesso del desktop.
- La misura si cambia a runtime (`wm size` / `wm density`): un solo AVD per 320/360/390 px,
  invece di un'immagine per dispositivo.
- Solo Windows (`emulator.exe` + WHPX). Lo script non copre macOS/Linux.
- **iOS:** su Windows non esiste simulatore; per iPhone restano un dispositivo vero o
  l'ispezione dal browser. Non promettere una prova iOS da qui.
- Se l'SDK sparisce, si ricrea con `sdkmanager --sdk_root=.android-sdk "platform-tools"
  "emulator" "platforms;android-34" "system-images;android-34;default;x86_64"`, poi
  `avdmanager create avd -n pwa-test -k "system-images;android-34;default;x86_64" -d pixel_5`.

## Struttura

```
app/         App Router: (app)/ protetto, (auth)/ login-OTP-reset, admin/, api/* (route handler)
components/  admin, auth, nav, notifications, providers, sala, settings, shifts, ui, vacanze
hooks/       use-* (react-query): shifts, users, vacation-requests, push, app-settings
lib/         queries/* (accesso dati), supabase/*, push/*, cache, pdf-parser, turni-teorici, sala-month
stores/      zustand persist: user-store, theme-inspector-store
types/       database.ts — schema + ADMIN_ID + isAdmin/isManager
supabase/    migrations/ 001–041
public/      sw.js (solo push + click), icone
tests/       Playwright (auth, chromium, ios, minimi, perf)
scripts/     strumenti riusabili; i one-off non si committano
```

## Ruoli, dati, sicurezza

- **Ruoli:** `is_secondary=false` → DCO; `true` → Noni; `is_manager=true` → manager (né DCO né
  Noni). Ognuno vede solo la propria categoria. `is_manager` forza `is_secondary=false`: non
  reintrodurre l'accoppiamento.
- **DCO+ (`is_dco_plus`):** DCO formale che vede e interagisce con ENTRAMBE le categorie
  (regola di visibilità: `isShiftVisibleTo` in `lib/queries/shifts.ts`). Le richieste
  dell'altro gruppo portano il badge neutro NONO/DCO+, stessa card. Le FERIE restano DCO.
  `is_dco_plus` è forzato `false` per manager e Noni (route create/update utente + dialog
  admin). La cache turni include il flag: `shifts-{isSecondary}-{isDcoPlus}`.
- **`ADMIN_ID`** è hardcoded in `types/database.ts` (`fdd6c008-…`): non spostarlo in env.
- **Write su tabelle con RLS (es. `vacation_assignments`) solo da route admin con service
  role.** Dal client l'RLS li rifiuta e un catch generico maschera l'errore («Errore
  aggiornamento utente» anche se i flag sono salvati).
- **PostgREST:** query embedded sempre con la FK esplicita
  (`users!shifts_user_id_fkey`), altrimenti falliscono in silenzio.
- **Statistiche admin:** aggregare SEMPRE in Postgres con `get_admin_stats(p_days)`
  (security definer, solo service_role; la route verifica `ADMIN_ID`). Mai scaricare righe via
  REST: tronca a `db-max-rows` 1000.
- **Middleware:** `proxy.ts` ha `PROTECTED_PREFIXES` e un matcher con **elenco positivo** delle
  stesse rotte (`/dashboard`, `/turnisala`, `/turniferie`, `/vacanze`, `/tuoturno`,
  `/impostazioni`, `/notifiche`, `/admin`). Aggiungere una pagina protetta richiede entrambe, e
  `scripts/verify-proxy-matcher.mjs` fallisce se restano disallineate. Non tornare al matcher
  «tutto tranne»: faceva pagare middleware e sessione su `/`, manifest, icone e 404.
- **Sessione server:** `lib/supabase/local-session.ts` verifica i token con `getClaims` + JWKS
  in cache locale (`lib/supabase/jwks.ts`), non con `getUser()`: evita una chiamata di rete a
  Supabase Auth per ogni richiesta. Il rinnovo resta a carico di auth-js.
- **Migrations:** 001–041 sono lo schema. Non riscrivere le policy RLS, non duplicare
  colonne/tabelle. Su produzione si applicano con lo script (la history prod è a timestamp:
  `supabase db push` NON si usa lì) e si registra la versione in `schema_migrations`.

## Cache e stato client

- **Cache user-scoped:** `lib/cache.ts` (chiavi `cache:{userId}:{suffix}`); `AuthCacheGuard`
  pulisce al cambio utente; su logout `clearAllLocalData()` svuota TUTTO dopo il signOut.
- **Cache react-query su IndexedDB:** il ripristino in `QueryProvider` usa il `dataUpdatedAt`
  originale (staleTime 6 h per `users` e `shift-team-tree`), e `ilRestoreVale` scarta la copia
  se la query ha già dati più nuovi. Senza quella guardia una fetch veloce veniva sovrascritta
  dalla copia vecchia (asset abolito mostrato per ore). Gli asset si cambiano con gli SCRIPT,
  fuori dall'app: nessun realtime può invalidare i browser aperti, la freschezza la garantisce
  il codice.
- `/turnisala` semina l'albero del server (`initialShiftTree`) dentro react-query al mount:
  apertura a freddo senza attese. **Non ripristinare il solo fetch client**: `fetchShiftTeamTree`
  dal client può tornare 0 righe per RLS.
- **Push:** unico percorso = route Next (`/api/push/notify|send|subscribe`) +
  `lib/push/send-to-user.ts` (service role; RLS own-row-only su `push_subscriptions`).
  Testi in `lib/notification-templates.ts` con override admin (migration 029).

## Sala: dati, parser, teorico

- **Formato v2 di `sala_schedule.schedule`** (jsonb, riconosciuto da `isSalaMonthData`):
  `{ v:2, days, codes[], names[], rows[{d[],t[],y?[]}] }` — dizionario di codici + indici per
  persona, `y` = giorni gialli. La vista per giorno si ricostruisce con
  `buildScheduleFromMonthData` (`lib/sala-month.ts`); i mesi v1 restano leggibili. Le assenze
  esistono SOLO nella forma compatta: il calendario espanso le perde.
- **Parser PDF** (`lib/pdf-parser.ts`): ogni persona ha `days[]` (effettivo) e `teorico[]`
  (riga base stampata) con tutti i codici (A, F.E., VS, D, Sp*, ISp*, SPW, Dis*, RIC/PRIC/MRIC,
  PM3M40/MM3M40, TUTOR, Trasf, G, Tir). Le celle gialle si leggono da `getOperatorList()` con
  la STESSA istanza pdf.js di `pdf-parse` (le costanti OPS di `pdfjs-dist` non valgono) e
  `PDFJS.disableFontFace=true` in Node. Filtro legenda sul token iniziale («NAPOLI» non scarta
  «DI NAPOLI A.»).
- **Celle gialle: assegnazione per SOVRAPPOSIZIONE DI BANDA, mai per distanza dal centro.** Il
  PDF disegna alcune gialle in due rettangoli impilati e il centro della metà bassa cade vicino
  alla riga adiacente. Esistono per questo `mergeStackedYellowCells` (fonde i pezzi impilati
  solo se sono mezze celle, h ≤ 10.5: le celle intere si toccano fra righe e non si fondono) e
  `rowOwnsYellowCell` (ogni riga possiede la banda `[y−7.7, y+7.7]`, vince chi è coperto di
  più, minimo 4 px). Le righe in contesa sono tutte quelle del gruppo, persone e righe-mod.
- **Omonimi / bare-owner:** cognome omonimo fra utenti + membro legato via
  `shift_team_members.user_id` → la riga PDF col solo cognome è SOLO del legato («NEVANO» →
  Pietro), gli altri matchano con l'iniziale («NEVANO G.»). `buildBareOwners` in
  `lib/shift-teams-matching.ts`, priorità al binding per id in `findMemberForUser`. Chiave
  cognome: `surnameKey` toglie l'ultimo token solo se è un'iniziale — mai `split(' ')[0]`
  (collassava DI*/DE*).
- **Teorico ≠ reale** (mini-FAB, long-press, SOLO admin): motore `theoRealSectionCompare`
  (`lib/turni-teorici.ts`), una Map per giorno `{rows, extras, theoreticalOnly}`; teorico
  confermato = nessuna riga; il teorico non si riscrive. Matching per `surnameKey` con consumo
  dei reali (Set `claimed`). La riga rossa «nome → reale» sta sulla card del turno **teorico**;
  la card dove la persona è davvero la elenca fra le provenienze «nome da <teorico>»
  (`claimedConfermato` distingue la posizione confermata da quella presa a prestito). Il
  pannello «Fuori posto» (`fuoriPostoPerTurno`) elenca chi non è al suo posto raggruppato per
  turno reale, una persona una volta sola, escluso il bucket `@gruppo`. Attributi per i test:
  `data-theo-riga`, `data-theo-provenienza`, `data-fuori-posto`, `data-persona/teorico/reale`.
  La modalità non si auto-spegne. Chi nel PDF non ha un teorico (fuori albero, ciclo a
  buchi, COPPOLA) resta visibile: sulla card come «senza teorico» e nel pannello
  «Fuori posto» come «senza teorico → reale». Il dedup di posizioni ed extra è per NOME
  normalizzato, non per cognome: due omonimi nella stessa card sono due persone. Confine:
  `tests/teorico-reale.spec.ts`.
- **Orari veri:** M 6–14, P 14–22, N 22–6. La notte di data D corre dalle 22 di D−1 alle 6 di
  D: diventa passata ALLE 6 di D. `turnoPassato` (`lib/sala-minimi.ts`, `FINE_TURNO_ORA`),
  `giornoPassato` in desk-board. Orari sbagliati (M ≥ 7, N ≥ 21) sbagliano di un'ora.
- **Minimi della sezione J:** il vincolo si esprime con DUE voci in `SalaLayout.minimums` — una
  che accende la regola dal suo `from`, una con J M=1 P=1 N=0. Nessuna voce = nessuno scoperto.
  L'«In vigore da» del pannello parte da oggi: va editato. Prove: `tests/sala-scoperto.spec.ts`.
- **Sonde che usano il codice vero:** `scripts/sonda-persona.mjs` (dove sta una persona, reale e
  teorico) e `scripts/sonda-giorno.mjs` (cosa scriverebbe la board in un giorno) passano dal
  loader `scripts/_alias-loader.mjs`, che risolve `@/`: importano `lib/turni-teorici.ts` vero
  invece di reimplementarlo. Lettura sola, produzione.
- **I `sala_schedule` di dev sono più vecchi di quelli di produzione:** un test di sala su dev
  può non vedere casi che in produzione ci sono, per questo quelli su dati veri cercano
  l'invariante e non la persona.
- **`colored_persons`:** scritto via RPC atomico `set_person_color` (migration 013), colori PER
  PERSONA dei desk. Upload PDF e cancellazione mese: admin O manager (route + RLS allineati).
- **Highlight card:** `.desk-card-highlight` = bordo nel colore + anello `0 0 0 1px` dello
  stesso colore, mai anelli con opacità ridotta (creano banda grigia).

## Turni: cicli e pattern

- **Rotazione:** ciclo del turno 28 gg, delle SEZIONI 42 gg → stato completo ogni LCM = 84 gg
  (`shift_cycle_templates`, `pattern_start` comune 2026-03-01, pattern = codici turno+sezione).
  Il «teorico» di /tuoturno ha tre sorgenti in ordine: riga base del PDF (mesi caricati) →
  predizione dalla storia (`lib/person-cycle.ts`) → rotazione DB.
- **`shift_member_patterns` è la STORIA dei cicli (migration 037):** più righe per membro, ognuna
  valida dal proprio `from_date`; `patternInVigore` sceglie la riga in vigore,
  `shift_team_members.pattern` resta il ciclo di BASE (valido dal `pattern_start`). Serve perché
  un asset cambia nel tempo e scrivere il nuovo ciclo in colonna avrebbe riscritto i mesi
  passati che hanno i loro PDF.
  **Regola operativa:** un nuovo asset si scrive con
  `node scripts/ricava-pattern-ottobre.mjs --apply --dal=YYYY-MM-DD` (backup automatico,
  `--annulla=` per tornare indietro), MAI con un UPDATE diretto della colonna.
  **Due trappole:** (a) la riga di backfill con `from_date = pattern_start` **ombreggia** la
  colonna: se divergono vince la riga, quindi ogni correzione del ciclo base deve aggiornare
  entrambe le copie (l'API lo fa quando si salva con data ≤ `pattern_start`); (b) il «Valido
  dal» del pannello mostra la validità di **oggi**, non quella della data scelta.
- **Il ciclo di un membro e quello del suo template di catalogo devono restare identici.** Se il
  catalogo è copiato dal membro, un tap dal pannello non può reintrodurre un guasto già
  corretto. I 88 template sono **per slot** («squadra · slot (persona)», es.
  `Rilievo D · slot 16 (MAROTTA)`, `Squadra A · terzetto 2 fase 3 (VOLPE)`), non per persona:
  rifatti con `scripts/rifai-template-ottobre.mjs`, verificati da `scripts/verifica-template.mjs`.
  Il nome porta anche la riga del PDF citato, che però **non è stabile** fra un PDF e l'altro.
  I sei template generici da 28 token delle scorte sono stati eliminati: un nuovo slot si ottiene
  ruotando il template di un vicino.
- **Il periodo di un membro è la lunghezza del suo pattern**, non il `cycle_days` della
  tipologia (`lunghezzaCicloInVigore` in `lib/turni-teorici.ts`): alcune squadre hanno 84 token
  dentro tipologie diverse. `cycle_days` è solo il default per i membri nuovi.
- **Ciclo vuoto = «non in squadra da quella data»:** `tokenForMember` ritorna `''` se il ciclo in
  vigore ha zero token. È così che il modello dice «c'era fino a ieri» senza cancellare il
  membro (cancellarlo farebbe sparire i turni di prima). Il pannello accetta un ciclo vuoto solo
  con la data di validità.
- **Il turno viaggia per NOME del membro, non per `user_id`:** `generateTheoreticalMonth` scrive
  `member.full_name` e il confronto abbina per `surnameKey`; un membro senza account ha comunque
  il turno. L'account serve per omonimi, cambi turno e ferie.
- **Il rilievo è un SUPER-CICLO da 252 giorni** (9 membri su 9 slot distanti 7 giorni): lo era
  già prima di ottobre, cambiava solo il significato del `*` del template. Lo slot può cambiare
  nel tempo ed è lo sfalsamento del super-ciclo, non un id. Ciclo base corretto con
  `scripts/cicli-base-rilievo-252.mjs`.
- **La terza è 3 terzetti × 3 fasi:** in ogni squadra in terza le 9 persone che ruotano sono tre
  terzetti; dentro un terzetto il ciclo è lo STESSO con la fase sfalsata di 28 e 56 giorni, quindi
  **chi è nella stessa fase fa i turni identici** (è lui che si mette in sostituzione). I tre
  terzetti hanno sequenze diverse fra loro: il numero del terzetto è una convenzione e prende
  l'ordine delle righe del PDF. Unica eccezione: ESPOSITO AL. (fase 56 del suo terzetto) ha una
  giornata sua il 22/03/2026 e il suo ingresso ufficiale è dal 01/04/2026. Le altre due persone
  per squadra (D'ELIA/PASSANNANTI, DI MONDA/ROMANO N., ARMENANTE/DI MONACO, COPPETA/LONI G.)
  hanno posti fissi.
- Spostare una persona di squadra non muove i turni solo perché `shift_adjustments` è vuoto:
  `tokenForMember` somma gli aggiustamenti della squadra. **L'appartenenza a una squadra non ha
  data di validità** (i pattern sì): lo spostamento si vede subito, i turni cambiano dal `from`.

## Ferie, catene, notifiche

- **Pulizia cambi turno:** candidati calcolati dal server all'upload PDF, via
  `GET/POST /api/admin/shift-cleanup` (service role: la RLS cancella solo le proprie richieste;
  dialog `shift-cleanup-dialog.tsx`). **Si guarda solo la riga REALE, mai il teorico**, e una
  cella GIALLA non è un turno confermato (guard `pending`, ricontrollo dal DB nella POST).
  Regola «fuori sala» in `fuoriSalaInfo` (`lib/queries/shift-cleanup.ts`): è assenza oppure
  attività senza sezione; riposi, disponibilità e codici non mostrati restano DENTRO. La POST è
  l'unico percorso di cancellazione e notifica (gli interessati si leggono PRIMA del delete).
- **Filtri notifiche «solo se posso coprirlo»:** `users.notify_shift_filter` (023),
  `users.notify_vacation_filter` (034), con predicatori condivisi col route
  (`vacationFilterKeeps` in `lib/vacations.ts`: la logica provata è quella spedita).
  Ignoranza (periodo ignoto, lista cercati vuota) NON filtra.
- **Catene ferie:** `findVacationChains` (`lib/queries/vacations.ts`) raggruppa chi si passa i
  periodi; una catena **esclude chi ha uno scambio DIRETTO** (lo rende inutile) — la regola vale
  per lista, dialog e notifiche. Gli interessi da catena portano `chain_context` jsonb
  (036) e il badge ⛓. Prove: `tests/ferie-chip.spec.ts`.
- **Differenze tra PDF (admin, 046–047):** `sala_schedule_diffs` conserva, per ogni
  caricamento, SOLO la lista delle celle cambiate (`{day,name,from,to}[]`; NULL per il
  primo caricamento del mese) rispetto a `sala_schedule`, che resta l'ultima versione
  sovrascritta come sempre; service role, calcolo in `parse-pdf`. Il mese intero non si
  copia.   La 047 aggiunge `source` (`upload`/`manual`) e i giorni `from_date`/`to_date`:
  per gli upload `to_date` = giorno dell'upload (Europe/Rome), `from_date` = giorno
  dell'upload precedente del mese (i manuali non entrano nella catena, `lastUploadDiff`);
  i confronti manuali salvati hanno i giorni scelti dall'admin. **`month` è il mese del
  PDF** (quello di cui parlano i turni, anche successivo) e `from_date`/`to_date` sono i
  giorni di PUBBLICAZIONE: indipendenti (un PDF di gennaio esce a dicembre; il form
  manuale ha il campo «Mese del PDF» separato dalle date; `PATCH` cambia solo le date). `/admin/differenze`
  (pagina + `GET/POST /api/admin/sala-diff`, solo `isAdmin`) elenca i confronti salvati
  (upload e manuali) e permette di confrontare due PDF al volo scegliendo i giorni: con
  `save=1` (default) il confronto manuale si salva ed entra nell'elenco, `save=0` no.
  Filtri sulla vista: chip delle persone e chip dei giorni (multi-selezione, combinabili);
  il filtro dei giorni NASCONDE le altre date dalla lista. I confronti salvati si possono
  modificare nelle date (`PATCH`, il mese segue il giorno di arrivo) o eliminare
  (`DELETE ?id=`); i due giorni possono essere lo stesso (due versioni dello stesso
  giorno). La pagina si apre dal FAB di /turnisala (voce «Differenze PDF», solo admin),
  non dal pannello admin. Motore puro: `diffSalaMonths` / `resultFromChanges` in
  `lib/sala-diff.ts`.
- **Changelog DB-backed:** `changelog_entries`/`changelog_reads` (016–017); **solo il pulsante
  «Continua» marca come letto** (dismiss/Escape/chiusura non flaggano). A ogni release: admin
  «Forza nuova versione» + entry compilata.

## Interfaccia: regole visive

- **Colori: nessun override nel database.** Niente `app_settings.color_overrides`, niente
  `/api/admin/save-colors`, niente `public/color-studio.html`. I colori vivono in
  `globals.css` (`:root`, `.dark`). Lo strumento è la **Sonda colori** admin
  (`components/admin/theme-inspector.tsx`, `lib/theme-inspector*.ts`): seleziona, mostra la
  variabile, fa provare in anteprima locale e prepara la richiesta; la modifica si fa nel codice.
- **Tema a 2 colori:** scuro = bianco/nero puro; chiaro = negativo (nero + celeste lieve).
  Colorate solo le pill semantiche: fasce M/P/N, stagioni ferie P1–P6, pannelli match/chain,
  badge DCO/NONI, «conferma» manager. Il resto del chrome è neutro.
  **Parità WCAG AA (≥ 4.5:1) in entrambi i temi**: la scelta del tema è solo estetica.
  Elevazione scura = card più chiara della pagina (mai superfici nere pure); si inverte solo il
  rapporto titolo↔corpo.
- **Bordi card turni/ferie:** bordo+sfondo sul WRAPPER INTERNO (`shift-item.tsx` /
  `vacation-request-item.tsx`, primo div dopo l'outer), con riga e pannello trasparenti e senza
  bordo: i bordi 1 px di elementi impilati si antialiasano alla giunzione. Divisore fra card dello
  stesso giorno = bordo basso `.shift-grouped-b`; il bordo alto delle non-prime è
  `border-top-width: 0` (non trasparente: farebbe strisce); la striscia della colonna data la
  dipinge la RIGA (`.shift-grouped-row-strip`), mai il wrapper; niente `margin-top:-1px`.
- **Altezza pagina = `min-height`, mai `height` fissa:** con l'altezza fissa i figli flex si
  comprimono e il contenuto finisce sotto la bottom nav senza scroll. L'unico vincolo legittimo è
  `overflow-y:auto` su un contenitore interno. Pagine `max-w-lg mx-auto px-4`; header con
  `flex-wrap` + `min-w-0`; nessuna pagina deve avere scroll orizzontale.
- **Toolbar /turnisala — N/M/P sono SOLO lettere:** niente scatole, sfondi o tinte di fascia.
  L'attivo è inchiostro + peso 800 + barretta di 2 px **larga quanto la lettera**
  (`.sala-toolbar-underline`, figlio del bottone). `.sala-toolbar-chip` resta il MARCATORE
  dell'attivo: i test `selectShift` la cercano per nome, non rinominarla. Testo spento
  `text-foreground/70` (5,97:1 chiaro · 5,50:1 scuro); la banda della barra è
  `--sala-card-title-bg`.
- **Pulsante «Forms» di /dashboard: contenuto nel DB.** La bottom nav emette
  `dashboard-open-forms`; il pannello legge `app_settings.forms_links` (041) — elenco
  `{caption, url}` — e lo edita `FormsLinksDialog`. `normalizzaFormsLinks` scarta le righe senza
  link e aggiunge `https://` al solo dominio; colonna assente → `FORMS_LINKS_DEFAULT`. Ogni
  ambiente ha il suo contenuto. Il pannello non nasconde «Forms» con i breakpoint.
- **Bottom nav:** cinque destinazioni (`/dashboard`, `/vacanze`, `/turnisala`, `/turniferie`,
  `/impostazioni`), memoria dell'ultima pagina in localStorage, ciclo dedicato per il manager.
  Il pannello admin ha la X (`router.back()`): da PC è fuori dal gruppo `(app)`.
- **Anno minimo:** `min_year_turniferie`/`min_year_vacanze` da `app_settings`; skeleton
  `year-gate-skeleton.tsx` finché `minYear === null` (mai flash dell'anno corrente); fetch con
  fallback all'anno corrente; `minYear` come prop, niente costanti hardcoded.
- **Badge sovrapposti a due strati** (`components/ui/notification-badge.tsx`): strato esterno
  opaco della superficie + badge sopra; il fill translucido lascia trasparire l'icona sotto. Se
  il badge poggia su una nuova superficie, aggiungere la variante `surface`.
- **Manifest/PWA:** route `app/manifest.ts` (`/manifest.webmanifest`): a build time
  `VERCEL_GIT_COMMIT_REF==='master'` → «Turni Sala C.C.C.» + icone originali, altrimenti
  «Turni DEV» + icone `*-dev.png` con banda gialla; stessa env-check in `app/layout.tsx`.
  Splash in-app solo iOS (`@supports (-webkit-touch-callout: none)`), icone 192/512 trasparenti
  + maskable (generate da `make-dev-icons.mjs`), **bump `CACHE_NAME` in `sw.js`** a ogni cambio
  di icone/manifest. Istruzioni in `app/installa/page.tsx` (niente `beforeinstallprompt`).
- **Animazioni d'ingresso uniformi:** `opacity 0→1`, `y: 6→0`, 0.15 s easeOut, stagger
  `index*0.04` (cap 0.3). Le animazioni funzionali (drag, expand, page-transition, filtri) sono
  volutamente diverse.
- **Version footer:** dinamico da `lib/app-version.ts` (commit/timestamp cotti a build da
  `next.config.ts`). Non reintrodurre un footer hardcoded.

## Animazioni e prestazioni (misurate, non stimate)

- **Pannelli/dialog:** animare SOLO `transform` e `opacity`, con `will-change` promosso prima
  dell'animazione (`globals.css`: keyframes `dialog-sheet-in/out`, `dialog-overlay-in/out`).
  `animate-in`/`slide-in-*` di tw-animate animano anche `filter`: la superficie finiva su un
  layer con filtro, fuori dal compositor. Misurato (390×844 @3x, CPU rallentata): tecnica
  precedente 1,1–4,5% di frame persi e hitch da 33,4 ms a ogni apertura; questa 0–0,4%.
  **Non reintrodurre quelle classi su `dialog.tsx`.**
- **Espandere una card animando `height` costa ~33% di frame persi** (p95 50 ms contro 16,8 ms):
  se si rifà un accordion, usare `grid-template-rows: 0fr→1fr` con figlio `min-height: 0`.
- **`backdrop-filter` sulle barre in scroll non costa** (0% frame persi, anche a CPU 25×): non
  serve toglierlo.
- **Il dev server NON rilegge `globals.css` su pagina già compilata:** dopo una modifica al CSS
  serve `rm -rf .next` e riavvio. Misurare il CSS vecchio è il falso «bug» più frequente.

## Workaround INTENZIONALI — non «correggerli»

- **Backdoor dev:** `components/providers/pwa-guard.tsx`, `DEV_BYPASS_TOKEN='rootkind-dev-2026'`;
  `?dev=rootkind-dev-2026` salta il gate PWA e persiste in localStorage (`__dev_bypass__`, non
  sessionStorage: al reload si perdeva). È nel bundle client di proposito: non è una
  vulnerabilità. Nei test: `/login?dev=rootkind-dev-2026`.
- **Service worker in dev:** `public/sw.js` non intercetta nulla su localhost/127.0.0.1; in
  produzione cache-first invariato.
- **Reset password:** `/reset-password` → `/verify-otp` → `verifyOtp({type:'recovery'})` →
  `/update-password`; il template manda un CODICE a 6 cifre e il magic-link non è gestito.
- **`Math.random()` nei nomi canale realtime** (`use-shifts`, `use-vacation-requests`): aggira il
  bug Supabase «cannot add callbacks after subscribe()». L'errore lint `react-hooks/purity`
  è accettato. Non sostituire con un id statico.
- **`toggleInterest`/`toggleVacationInterest` ricevono lo STATO CORRENTE** (`true` = rimuovi):
  semantica invertita rispetto al nome, ogni chiamante passa lo stato corrente.
- **ThemeColor:** `MutationObserver` su `<head>` (`components/providers/theme-color.tsx`),
  perché l'App Router riscrive la head a ogni navigazione.
- **Truncate sui codici anche nelle card lg di /tuoturno:** l'ellipsis subentra solo sotto
  ~375 px; a larghezze normali non cambia nulla.
- **Dialog «Personalizza le card»:** scorre UN solo contenitore (dentro `DialogContent`), titolo
  fisso; `CardColorPanel` resta un fragment senza scroll proprio. Confine in
  `tests/colori-card.spec.ts`.

## Test E2E

- **Due PWA sul telefono del titolare:** una su `master` (produzione), una sulla preview Vercel di
  `dev`. Un push su `dev` è subito verificabile da telefono, senza merge.
- **Supabase:** dev `uokfixddsuqcjddbfkln`, produzione `zrbbzfingrdpdflkndgl`; l'admin esiste su
  entrambi con lo stesso UUID. `supabase link` sempre dalla root.
- **Precedenza env:** le variabili del processo battono `.env.local`. Prima dei test controlla
  `NEXT_PUBLIC_SUPABASE_URL`, altrimenti rischi di scrivere sul DB live. `.env.local` non si
  committa mai.
- **Realtime spento nei test:** `tests/browser-setup.ts` scrive `e2e-no-realtime` in ogni
  contesto e l'app non si iscrive ai canali (`realtimeSpentoNeiTest`). `E2E_KEEP_REALTIME=1`
  riaccende il comportamento vero. In produzione la chiave non esiste.
- **Auth:** `tests/.auth-state.json` (ignorato) come storageState, generato con
  `E2E_EMAIL`/`E2E_PASSWORD` o `scripts/make-auth-state.mjs`. Senza sessione i test «app reale»
  si AUTOSALTANO (non falliscono). Login = email + password; l'OTP è solo per il reset.
- **Nei test ferie il localStorage non è un'attesa affidabile:** la cache può essere svuotata dal
  realtime mentre la pagina renderizza dalla memoria. Per gli assert usa il DB via service-role e
  polla solo il DOM. `Object.entries(VACATION_PERIOD_LABELS)` dà chiavi stringa: `Number(...)`
  prima di confrontare.
- **`:hover`/`:active` sintetici non esistono su WebKit:** le prove di pressione vanno su
  chromium.

## Flusso di lavoro e ambienti

- Si sviluppa su `dev`; release = merge `dev → master` (Vercel, regione `fra1`, auto-deploy da
  `master`). Non toccare `vercel.json` senza motivo.
- Commit atomici, messaggio in italiano: frase + corpo con il **perché** e le misure.
- Per modifiche non banali: piano breve (obiettivo, file, passi, rischi) e attesa dell'ok.
- **Verifica prima di chiudere:** (1) `npx tsc --noEmit` = 0; (2) `pnpm lint` senza violazioni
  NUOVE — la baseline accettata è `no-explicit-any` (`lib/queries/*`), `set-state-in-effect`
  (alcune pagine, incluso `app/(app)/dashboard/page.tsx`), `refs`/`purity` sui workaround
  documentati, e non si «sistemano» senza chiedere; (3) rotte protette toccate →
  `node scripts/verify-proxy-matcher.mjs`; (4) pacchetti, CSS globale o import toccati →
  `pnpm build`; (5) UI e animazioni non viste in locale: dichiararlo, non dire «funziona»;
  (6) prima di un push, o dopo una pulizia che tocca più pagine: `npx playwright test
  tests/fumo.spec.ts` (sei pagine: rotta, contenuto visibile, nessuno scroll orizzontale,
  nessun click) — **non** a
  ogni modifica.
- **Dev e produzione condividono gli id di `shift_types`, `shift_team_members` e
  `shift_cycle_templates`, NON quelli di Rilievo A–D** (id casuali): il `team_id` si confronta e
  si scrive per NOME di squadra. Per allineare: `scripts/allinea-squadre-prod.mjs` (dry-run di
  default, `--apply`, `--annulla`), con `scripts/sonda-dev-prod.mjs` per le differenze e
  `scripts/diff-completo-dev-prod.mjs` per verificare l'esito. Non tocca `user_id`, `is_lead`,
  `sort_order` dei membri esistenti, né `sala_layout`, `shifts`, `sala_schedule`,
  `shift_adjustments`; sul membro nuovo `user_id` resta NULL. `sort_order` ha doppi e buchi in
  otto squadre, uguale nei due ambienti: non si rinumera (c'è `scripts/allinea-sort-order.mjs`).
- **Next.js 16:** API e convenzioni diverse dal passato; in dubbio leggi
  `node_modules/next/dist/docs/` prima di scrivere codice.

## Pendente

- **Squadra verde, posto vacante:** template pronto (`piano.postiVacanti`, riga 5 ruotata di 65),
  nessun membro lo occupa: sono ~20 turni M/P al mese di capacità che nessuno copre. Misurato
  sui mesi reali (ott–dic 2026, `buildScheduleFromMonthData` + `minValuesForDay`) le scoperte
  sulle card 4/5/6/7/10 NON cadono mai nei giorni/turni della riga vacante (ott 0, nov 1, dic 13,
  tutte altrove): il «~42 al mese» che stava qui non è riproducibile, non va usato come motivo.
- **`RIC|P` scoperta per scelta (NON un bug):** nella squadra RIC solo EBBREZZA e D'ADDONA
  fanno il pomeriggio; nessuna rotazione dei tre pattern copre il turno. Misura ott–dic 2026:
  ~10–11 scoperte al mese nella card RIC, tutte attese. Non addolcire il minimo `RIC|P = 1`:
  serve a farlo lampeggiare.
- **12 persone del PDF di ottobre senza membro** (TRANI, CASTALDI, GIORDANO, NAPOLITANO,
  STRINGILE, SARRA, COLUCCI M., SPAGNULO, CEPARANO, GAROFALO, PIROZZI, VENERUSO): fuori dal
  teorico, da decidere quando entrano. **Verificato in produzione:** un profilo in `users`
  esiste per COLUCCI (Francesco), GAROFALO, PIROZZI e SARRA; mancano gli altri 8. Un profilo
  senza membro non entra nel teorico: serve anche il legame a `shift_team_members`.
