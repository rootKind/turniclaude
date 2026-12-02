import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { E2E_BASE_URL } from './employee-session'

/**
 * FUMO DELLE PAGINE — sei asserzioni, niente click.
 *
 * Serve dopo le rimozioni (feature tolte a mano, verifiche con tsc+build): un
 * header vuoto, una lista che non renderizza o una pagina che rende `null` non
 * le vede il compilatore. Qui si apre ogni destinazione e si guarda solo che
 * (a) ci sia un titolo, (b) la pagina non sia stata rimandata al login,
 * (c) non ci sia scroll ORIZZONTALE (regola di AGENTS.md: nessuna pagina deve
 * averlo). Niente click, niente attese fisse: fallisce in secondi.
 *
 * QUANDO SI LANCIA: non a ogni modifica. Prima di un push, o dopo un giro di
 * pulizia che ha toccato più pagine:
 *   npx playwright test tests/fumo.spec.ts
 * (dev server attivo su localhost:3000, o E2E_BASE_URL). Senza sessione valida
 * i test si AUTOSALTANO, come gli altri spec «app reale».
 */

const PAGINE = [
  { path: '/dashboard', nome: 'dashboard' },
  { path: '/vacanze', nome: 'vacanze' },
  { path: '/turniferie', nome: 'turniferie' },
  { path: '/turnisala', nome: 'turnisala' },
  { path: '/tuoturno', nome: 'tuoturno' },
  { path: '/admin', nome: 'admin' },
] as const

async function apri(page: Page, path: string) {
  await page.goto(`${E2E_BASE_URL}${path}?dev=rootkind-dev-2026`, { waitUntil: 'domcontentloaded' })
  // PwaGuard decide dopo il mount: o la pagina, o il rimando a /login — si
  // aspetta il primo dei due, senza attese fisse.
  await Promise.race([
    page.locator('main').first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => null),
    page.waitForURL(u => !u.pathname.startsWith(path), { timeout: 20_000 }).catch(() => null),
  ])
}

for (const { path, nome } of PAGINE) {
  test(`fumo: ${nome} si apre senza scroll orizzontale`, async ({ page }) => {
    await apri(page, path)
    if (!page.url().includes(path)) test.skip(true, `non autenticato: ${page.url()}`)

    await expect(page.locator('main').first(), `${nome}: il contenuto c'è`).toBeVisible()
    // Un titolo: <h1> nelle pagine del gruppo (app); /admin ha l'header del pannello.
    const titoli = await page.locator('main h1, main [role="heading"]').count()
    expect(titoli, `${nome}: manca il titolo`).toBeGreaterThan(0)

    const geo = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }))
    expect(geo.scrollW, `${nome}: scroll orizzontale (${geo.scrollW}px su ${geo.innerW}px)`)
      .toBeLessThanOrEqual(geo.innerW + 1)
  })
}
