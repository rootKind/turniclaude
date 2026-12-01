import { createBrowserClient } from '@supabase/ssr'

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
}

/**
 * I TEST NON SI ISCRIVONO A REALTIME — chiave `e2e-no-realtime` (13/10/2026).
 *
 * PERCHÉ. Misurato con `pg_stat_statements` su dev: un giro di 15 test da 17
 * secondi costa ~526 chiamate al database, e la voce più grossa è l'iscrizione a
 * Realtime — 209 chiamate (40%) della query che risolve le tabelle della
 * pubblicazione e scrive le righe in `realtime.subscription`, più le 202 righe
 * cancellate alla chiusura e il lavoro di consegna del WAL. Sono righe di log
 * che nessun test guarda: NESSUNO spec verifica l'invalidazione realtime (le
 * uniche tracce sono un commento in `ferie-chip.spec.ts` che ne parla come di un
 * fastidio da cui difendersi, e una spec di logica pura che non apre pagine).
 *
 * COME. `tests/browser-setup.ts` scrive la chiave in `localStorage` all'avvio di
 * OGNI contesto di test (la fixture è automatica, e i 13 spec che non la usano
 * non aprono pagine). Chi la trova salta l'iscrizione: la pagina si carica e
 * legge i dati come sempre, semplicemente non aspetta aggiornamenti spinti.
 * In produzione la chiave non esiste per nessuno, quindi il ramo non si prende
 * mai: è la stessa idea della backdoor PWA (`?dev=`, components/providers/
 * pwa-guard.tsx), ma per una cosa che solo i test hanno interesse a spegnere.
 */
export function realtimeSpentoNeiTest(): boolean {
  try {
    return localStorage.getItem('e2e-no-realtime') === '1'
  } catch {
    // Storage negato (contesto opaco): si resta col comportamento vero.
    return false
  }
}
