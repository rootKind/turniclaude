import { expect, test } from './fixtures'
import { E2E_BASE_URL } from './employee-session'

/**
 * FUMO DELLE PAGINE — un test, sei destinazioni, niente click.
 *
 * Serve dopo le rimozioni (feature tolte a mano, verifiche con tsc+build): una
 * pagina che rende `null`, un `main` vuoto o una lista che non disegna non li
 * vede il compilatore. Per ogni pagina si guarda solo che
 *  (a) resti sulla sua rotta (non rimandata al login),
 *  (b) abbia CONTENUTO VISIBILE (testo nel body: non si cerca un <h1>, l'app
 *      non li usa — `PageHeader` disegna solo lo spazio del titolo),
 *  (c) non abbia scroll ORIZZONTALE (regola di AGENTS.md).
 * Nessuna attesa fissa: si aspetta `main`, che il PwaGuard monta subito.
 *
 * QUANDO SI LANCIA: non a ogni modifica. Prima di un push, o dopo un giro di
 * pulizia che ha toccato più pagine:
 *   npx playwright test tests/fumo.spec.ts
 * (dev server attivo su localhost:3000, o E2E_BASE_URL). La sessione arriva
 * dalla fixture `asEmployee` (service-role in `.env.local`): senza, il test si
 * AUTOSALTA come gli altri spec «app reale».
 *
 * `expect.soft`: se una pagina è rotta le altre vengono comunque provate, così
 * un solo giro dice TUTTE le pagine che non si aprono.
 */

const PAGINE = [
  { path: '/dashboard', nome: 'dashboard' },
  { path: '/vacanze', nome: 'vacanze' },
  { path: '/turniferie', nome: 'turniferie' },
  { path: '/turnisala', nome: 'turnisala' },
  { path: '/tuoturno', nome: 'tuoturno' },
  { path: '/admin', nome: 'admin' },
] as const

test('fumo: le sei pagine si aprono, hanno contenuto e non scorrono in orizzontale', async ({ asEmployee }) => {
  test.setTimeout(90_000)
  // Minino è l'admin delle prove: con lui si aprono anche /admin e le pagine
  // che il manager non vede.
  const pagina = await asEmployee('Minino').catch(() => null)
  if (!pagina) {
    // `test.skip` lancia, ma TypeScript non lo sa: senza return `pagina` resta
    // «possibilmente null» e `tsc` non passa.
    test.skip(true, 'sessione non disponibile (service-role o dipendente assente)')
    return
  }
  const page = pagina

  for (const { path, nome } of PAGINE) {
    await page.goto(`${E2E_BASE_URL}${path}?dev=rootkind-dev-2026`, { waitUntil: 'domcontentloaded' })
    // `main` nelle pagine del gruppo (app); il pannello admin è fuori da quel
    // gruppo e monta il suo header.
    await page.locator('main, [role="main"], header').first()
      .waitFor({ state: 'visible', timeout: 20_000 }).catch(() => null)

    expect.soft(page.url(), `${nome}: rimandata fuori dalla pagina`).toContain(path)

    // Contenuto visibile: il testo può arrivare con l'idratazione, quindi si
    // ASPETTA la condizione (nessun tempo fisso), con un tetto.
    const testo = await page.waitForFunction(
      () => (document.body.innerText.trim().length > 100 ? document.body.innerText.trim().length : null),
      null,
      { timeout: 15_000 },
    ).then(h => h.jsonValue() as Promise<number>).catch(() => 0)
    expect.soft(testo, `${nome}: pagina vuota`).toBeGreaterThan(100)

    const geo = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }))
    expect.soft(geo.scrollW, `${nome}: scroll orizzontale (${geo.scrollW}px su ${geo.innerW}px)`)
      .toBeLessThanOrEqual(geo.innerW + 1)
  }
})
