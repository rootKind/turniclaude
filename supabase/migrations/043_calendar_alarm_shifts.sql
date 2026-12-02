-- SVELLA SEPARATA DALL'IMPORTAZIONE (richiesta 03/12/2026).
--
-- In 042 un solo elenco (`shifts`) decideva sia cosa entrava in agenda sia
-- cosa suonava. L'utente vuole le due cose indipendenti: importare tutti i
-- turni e svegliarsi solo per alcuni (tipicamente mai per la notte).
-- `alarm_shifts` è il sottoinsieme che riceve il VALARM; resta vuoto =
-- calendario completo e nessuna sveglia.
--
-- `show_rest` sparisce: i riposi non si importano. La richiesta iniziale li
-- citava pensando ai turni STRAORDINARI che cadono su un riposo, e quelli sono
-- già turni normali nel PDF (M/P/N su un giorno che il teorico dava RC).
alter table public.user_calendar_feeds
  add column if not exists alarm_shifts text[] not null default array['M', 'P', 'N']::text[],
  drop column if exists show_rest;
