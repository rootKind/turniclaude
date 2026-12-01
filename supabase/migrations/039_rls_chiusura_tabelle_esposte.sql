-- 039_rls_chiusura_tabelle_esposte.sql
-- TRE TABELLE RIMASTE APERTE IN PRODUZIONE (13/10/2026).
--
-- Cosa è successo: `feedback`, `push_subscriptions` e `otp_codes` non avevano
-- RLS né policy, quindi erano leggibili e scrivibili con la sola chiave
-- pubblica. Verificato con una richiesta HTTP da fuori: `select *` restituiva le
-- 42 iscrizioni push (chiavi dei dispositivi: `auth` e `p256dh`) e i testi dei
-- feedback. La causa non è il SQL: è che la history delle migration di
-- produzione non riconosce i file numerati (001-017 non esistono come voci lì),
-- quindi le policy di 011_rls_hardening.sql non sono mai arrivate. Questo file
-- ripara le tre tabelle e si registra in `supabase_migrations.schema_migrations`.
--
-- COME TUTTO IL RESTO: RLS accesa, policy solo per il ruolo `authenticated`
-- (`anon` non ha niente da fare su queste tabelle: l'app è tutta dietro il
-- login, la barra di navigazione e le pagine protette esistono solo dentro la
-- sessione). Idempotente: rilanciarlo non fa danno.
--
-- NB i GRANT di default a `anon` restano, come su tutte le altre tabelle del
-- progetto: con RLS accesa e nessuna policy per quel ruolo non servono a niente
-- (un SELECT non trova policy e torna zero righe, una scrittura viene
-- rifiutata). Revocarli non cambierebbe nulla di osservabile.

-- ── push_subscriptions: solo le proprie righe ───────────────────────────────
-- L'app scrive da /api/push/subscribe con la sessione dell'utente; le notifiche
-- vengono inviate da lib/push/send-to-user.ts con la chiave di servizio, che
-- non passa dalla RLS.

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users can read own push subscriptions" on public.push_subscriptions;
create policy "Users can read own push subscriptions" on public.push_subscriptions
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can insert own push subscriptions" on public.push_subscriptions;
create policy "Users can insert own push subscriptions" on public.push_subscriptions
  for insert to authenticated with check (auth.uid() = user_id);

-- Senza WITH CHECK, un UPDATE usa la stessa espressione della USING anche sulla
-- riga nuova: non si può "regalare" la propria iscrizione a un altro utente.
drop policy if exists "Users can update own push subscriptions" on public.push_subscriptions;
create policy "Users can update own push subscriptions" on public.push_subscriptions
  for update to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can delete own push subscriptions" on public.push_subscriptions;
create policy "Users can delete own push subscriptions" on public.push_subscriptions
  for delete to authenticated using (auth.uid() = user_id);

-- ── feedback: proprie righe + l'admin che le gestisce ───────────────────────
-- Le policy dell'admin NON sono un di più: la lista dei feedback e il badge dei
-- non letti li legge il client (components/admin/feedback-list.tsx e
-- app-chrome.tsx) con la sessione dell'admin, e da lì arrivano anche "segna
-- letto" e il cestino. L'uuid è quello di types/database.ts (ADMIN_ID), lo
-- stesso già usato in 011: esiste anche in produzione.

alter table public.feedback enable row level security;

drop policy if exists "Users can read own feedback" on public.feedback;
create policy "Users can read own feedback" on public.feedback
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can insert own feedback" on public.feedback;
create policy "Users can insert own feedback" on public.feedback
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Admin can read all feedback" on public.feedback;
create policy "Admin can read all feedback" on public.feedback
  for select to authenticated using (auth.uid() = 'fdd6c008-7a22-42d5-a75b-c44d9edfef12'::uuid);

drop policy if exists "Admin can update feedback" on public.feedback;
create policy "Admin can update feedback" on public.feedback
  for update to authenticated using (auth.uid() = 'fdd6c008-7a22-42d5-a75b-c44d9edfef12'::uuid);

-- Il cestino della lista feedback: senza questa, in produzione il pulsante
-- smetterebbe di funzionare (finora funzionava solo perché la RLS era spenta).
drop policy if exists "Admin can delete feedback" on public.feedback;
create policy "Admin can delete feedback" on public.feedback
  for delete to authenticated using (auth.uid() = 'fdd6c008-7a22-42d5-a75b-c44d9edfef12'::uuid);

-- ── otp_codes: tabella morta → RLS accesa, nessuna policy per i client ──────
-- Nessuna riga di codice la legge o la scrive (gli OTP li manda Supabase Auth):
-- resta chiusa a chiunque passi da PostgREST, come in dev.

alter table public.otp_codes enable row level security;
