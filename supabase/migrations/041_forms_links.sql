-- Contenuto del pulsante «Forms» di /dashboard (01/12/2026): elenco di link,
-- ognuno con la sua didascalia, modificabile dal pannello admin. Così il
-- contenuto cambia dal DB e non dal codice. Il default è il modulo di
-- richiesta congedo che era hardcoded in app/(app)/dashboard/page.tsx
-- (stessa lista di FORMS_LINKS_DEFAULT in lib/queries/app-settings.ts).
alter table app_settings
  add column if not exists forms_links jsonb not null
  default '[{"caption":"Richiesta congedo","url":"https://forms.office.com/e/aQWL0B86kC"}]'::jsonb;
