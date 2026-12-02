-- CALENDARIO PERSONALE (richiesta 02/12/2026): un feed .ics da abbonare in
-- Google/Apple Calendar, con la sveglia configurabile.
--
-- TABELLA SEPARATA, NON COLONNE SU users: `users` è leggibile da tutti gli
-- autenticati (serve al selettore «Confronta»), quindi un token messo lì
-- sarebbe visibile a chiunque — e chi ha il token vede i turni di quella
-- persona. Qui la RLS è riga-per-riga: ognuno vede e modifica SOLO la sua.
-- Il feed lo legge il server con la chiave service-role (app/api/calendar),
-- che non passa dalla RLS: è l'unico modo perché Google e Apple possano
-- scaricarlo senza sessione.
create table if not exists public.user_calendar_feeds (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- Segreto nell'URL: chi lo ha può leggere il calendario. Rigenerabile
  -- dall'app (nuovo uuid = vecchio link morto).
  token uuid not null unique default gen_random_uuid(),
  -- Minuti prima del turno (0 = nessuna sveglia), turni inclusi, e le due
  -- categorie che non sono turni ma che qualcuno vuole vedere.
  alarm_minutes smallint not null default 60,
  shifts text[] not null default array['M', 'P', 'N']::text[],
  show_rest boolean not null default false,
  show_course boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_calendar_feeds_alarm_range check (alarm_minutes between 0 and 1440)
);

alter table public.user_calendar_feeds enable row level security;

drop policy if exists "user_calendar_feeds_own" on public.user_calendar_feeds;
create policy "user_calendar_feeds_own" on public.user_calendar_feeds
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Senza GRANT esplicito la RLS non basta: il ruolo `authenticated` deve poter
-- leggere e scrivere la tabella (le tabelle create dalle migration non
-- ereditano i permessi di default del progetto).
grant select, insert, update, delete on public.user_calendar_feeds to authenticated;
grant all on public.user_calendar_feeds to service_role;
