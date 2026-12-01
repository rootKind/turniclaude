import { NextRequest, NextResponse } from 'next/server'
import { createMiddlewareClient } from '@/lib/supabase/middleware-client'
import { sessionUser } from '@/lib/supabase/local-session'

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/turnisala',
  '/turniferie',
  '/vacanze',
  '/tuoturno',
  '/impostazioni',
  '/notifiche',
  '/admin',
]

export default async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname
  const isProtected = PROTECTED_PREFIXES.some(p => path === p || path.startsWith(p + '/'))

  // Le rotte pubbliche escono PRIMA di toccare Supabase Auth: niente round-trip
  // di rete e nessun rinnovo cookie sulla landing, sul manifest e sulle icone.
  // Il rinnovo della sessione avviene alla prima rotta protetta, che da lì è
  // sempre a un tocco di distanza.
  if (!isProtected) return NextResponse.next()

  /* I PREFETCH NON SI POSSONO SALTARE — non è pigrizia, è una porta chiusa.

     L'idea: i prefetch sono ~2 richieste su 3 in una sessione tipo (l'app prepara
     in anticipo le pagine vicine), non sono navigazioni, quindi il controllo di
     sessione si potrebbe rimandare a quella vera. Il browser manda l'header
     `Next-Router-Prefetch: 1`... che però il middleware NON vede: Next cancella i
     suoi header interni prima di consegnare la richiesta. Provato il 13/10/2026
     sul server di produzione — il middleware riceve solo accept, host, user-agent
     e x-forwarded-*; `Next-Router-Prefetch` e `RSC` non arrivano, mentre un header
     inventato (`X-Test`) sì. L'unica variante possibile sarebbe saltare il
     controllo su TUTTE le richieste RSC, comprese le navigazioni fatte cliccando,
     e toglierebbe il rimbalzo su /login a chi ha la sessione scaduta: peggio, per
     un risparmio che da oggi non c'è più da fare (sotto). */

  const response = NextResponse.next({ request })
  const supabase = createMiddlewareClient(request, response)

  /* CHI SEI, SENZA CHIEDERE A SUPABASE — vedi lib/supabase/local-session.ts.

     `sessionUser` è la stessa porta che usano le route /api: prima qui c'era
     `getUser()`, cioè una chiamata di rete a Supabase Auth su OGNI richiesta
     protetta (39 in una sessione tipo), con Vercel fermo ad aspettare la
     risposta prima di consegnare la pagina. Ora la firma del token si controlla
     in locale e il middleware non parla con nessuno. */
  const user = await sessionUser(supabase)

  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return response
}

/* DOVE GIRA IL MIDDLEWARE — elenco POSITIVO (13/10/2026).

   Prima era «tutto tranne una lista di esclusioni»: il middleware veniva
   invocato — e pagato su Vercel — anche su /, sul manifest, sulle icone e su
   qualunque percorso inesistente, per poi uscire subito (il codice salta le
   rotte pubbliche prima di toccare Supabase). Ora si elencano le rotte che
   hanno davvero bisogno del controllo di sessione.

   Il matcher di Next è analizzato STATICAMENTE alla build: non può essere una
   variabile né una .map() dei prefissi qui sopra, e per questo le due liste
   convivono. Che restino d'accordo lo verifica
   `node scripts/verify-proxy-matcher.mjs`: legge PROTECTED_PREFIXES da questo
   file e controlla che OGNI prefisso (e un suo sotto-percorso) passi dal
   middleware, e che le rotte pubbliche no. Aggiungere una rotta protetta senza
   toccare il matcher fa fallire quello script, invece di lasciare la pagina
   senza controllo di sessione — è lo stesso inciampo del manifest: il
   13/09/2026 /manifest.json era diventato /manifest.webmanifest e l'esclusione,
   rimasta scritta sul vecchio nome, non agganciava più. */
export const config = {
  matcher: [
    '/dashboard/:path*',
    '/turnisala/:path*',
    '/turniferie/:path*',
    '/vacanze/:path*',
    '/tuoturno/:path*',
    '/impostazioni/:path*',
    '/notifiche/:path*',
    '/admin/:path*',
  ],
}
