-- SVELLA PER TURNO (richiesta 03/12/2026).
--
-- Prima c'erano UNA durata (`alarm_minutes`) e un elenco di turni abilitati
-- (`alarm_shifts`): tutti quelli accesi suonavano con lo stesso anticipo. La
-- richiesta è una riga per turno con checkbox e rotella dei minuti, quindi
-- l'anticipo diventa per turno: 0 = quel turno non suona, 1–60 = minuti prima.
--
-- Le impostazioni esistenti si portano dietro: chi aveva la sveglia su M a 60
-- minuti si ritrova 60 su M e 0 sugli altri.
--
-- `show_course` sparisce: le giornate di corso entrano SEMPRE nel calendario
-- (08:30–17:06), non c'è più niente da accendere.
alter table public.user_calendar_feeds
  add column if not exists alarm_m smallint not null default 0,
  add column if not exists alarm_p smallint not null default 0,
  add column if not exists alarm_n smallint not null default 0;

update public.user_calendar_feeds
  set alarm_m = case when 'M' = any(alarm_shifts) then alarm_minutes else 0 end,
      alarm_p = case when 'P' = any(alarm_shifts) then alarm_minutes else 0 end,
      alarm_n = case when 'N' = any(alarm_shifts) then alarm_minutes else 0 end;

alter table public.user_calendar_feeds
  drop column if exists alarm_shifts,
  drop column if exists alarm_minutes,
  drop column if exists show_course;
