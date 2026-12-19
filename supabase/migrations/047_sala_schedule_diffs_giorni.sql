-- 047_sala_schedule_diffs_giorni.sql
--
-- Ogni riga di `sala_schedule_diffs` diventa un confronto completo: da quale
-- PDF (e giorno) a quale PDF (e giorno). Serve a due cose:
--   1. salvare anche i confronti MANUALI di /admin/differenze (source='manual'):
--      due PDF scelti a mano, col giorno di riferimento che indica l'admin;
--   2. mostrare il giorno accanto al nome file (i PDF escono di norma uno al
--      giorno): per gli upload source='upload', to_date = giorno dell'upload
--      (Europe/Rome), from_date = giorno dell'upload precedente del mese.
-- `changes` resta la sola lista delle celle cambiate; NULL = primo caricamento
-- del mese (non è una coppia). Nessuna policy RLS, come la 046.
alter table public.sala_schedule_diffs
  add column if not exists source text not null default 'upload',
  add column if not exists from_date date,
  add column if not exists to_date date;

alter table public.sala_schedule_diffs
  drop constraint if exists sala_schedule_diffs_source_check;
alter table public.sala_schedule_diffs
  add constraint sala_schedule_diffs_source_check check (source in ('upload', 'manual'));

create index if not exists sala_schedule_diffs_to_date_idx
  on public.sala_schedule_diffs (month, to_date desc, uploaded_at desc);
