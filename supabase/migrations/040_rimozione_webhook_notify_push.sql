-- 040_rimozione_webhook_notify_push.sql
-- I QUATTRO WEBHOOK PUSH MORTI DI PRODUZIONE (13/10/2026).
--
-- Su `shifts`, `shift_interested_users`, `vacation_requests` e
-- `vacation_request_interests` c'era un trigger `AFTER INSERT` che faceva
-- `supabase_functions.http_request(...)` verso la Edge Function `notify-push`,
-- con il corpo VUOTO `{}` e un token di servizio scritto in chiaro dentro la
-- definizione del trigger.
--
-- PERCHÉ SI TOGLIE — misurato, non supposto:
--   · `net._http_response` in produzione registra 5 risposte, TUTTE con stato
--     401 `{"error":"Unauthorized"}`, l'ultima del 13/10/2026 alle 16:24. Il
--     token nella definizione è un JWT del vecchio formato, ruotato: il percorso
--     non consegna NIENTE da quando le chiavi sono cambiate.
--   · il corpo è vuoto: anche autorizzata, la funzione non sa che cosa
--     notificare.
--   · l'app manda le notifiche per conto suo: i dialog del client chiamano
--     `/api/push/notify` e la consegna è `pushToUser` (web-push + VAPID, service
--     role), con le stesse regole di visibilità e i template. Undici punti del
--     codice passano da lì. Quindi togliere questi trigger non cambia nessuna
--     notifica: cambia solo il conto di invocazioni Edge, richieste in uscita,
--     righe in `net.http_request_queue` e righe di log per ogni INSERT.
--
-- Di rimbalzo sparisce il token di servizio che stava in un oggetto del
-- database (la definizione del trigger è l'unico posto in cui viveva).
--
-- Idempotente: `drop trigger if exists`, e su dev quei trigger non ci sono mai
-- stati, quindi lì non fa nulla.
--
-- Le Edge Function `notify-push`, `send-otp` e `verify-otp` non avevano nessun
-- chiamante rimasto (nessuna riga del repo, nessun hook di Auth, nessun job di
-- pg_cron: il job orario cancella i turni vecchi direttamente in SQL) e sono
-- state CANCELLATE dal progetto di produzione il 13/10/2026.
--
-- `supabase/functions/cleanup-shifts` invece RESTA e il suo sorgente nel repo
-- serve: su DEV il job `0 23 * * *` di pg_cron la chiama ogni notte con
-- `net.http_post` e l'ultima esecuzione è andata a buon fine (200,
-- `{"deleted":2}`). In produzione la stessa pulizia la fa il job orario in SQL.

drop trigger if exists "on-new-shift" on public.shifts;
drop trigger if exists "on-shift-interest" on public.shift_interested_users;
drop trigger if exists "on-new-vacation" on public.vacation_requests;
drop trigger if exists "on-vacation-interest" on public.vacation_request_interests;
