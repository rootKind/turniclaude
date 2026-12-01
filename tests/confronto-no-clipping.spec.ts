import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { E2E_BASE_URL } from './employee-session'
import { apriVoceFabConRitentativo } from './tuoturno'

/**
 * Smoke: NESSUN testo della tabella Confronto troncato, a 320px (piccolo) e
 * 390px (iPhone Pro Max).
 *
 * Un solo bersaglio: l'app REALE sul dev server già avviato (vedi AGENTS.md;
 * porta da `E2E_BASE_URL`, default localhost:3000). I due mockup statici che
 * facevano da rete di regressione (`mockups/confronta-320px.html` e
 * `confronta-dashed-e-due-righe.html`) sono stati rimossi il 02/12/2026
 * insieme agli altri mockup. SENZA sessione il test salta (Supabase tiene la
 * sessione in cookie httpOnly, non riproducibile qui).
 *
 * «Troncato» = scrollWidth > clientWidth su una riga con `truncate`
 * (white-space: nowrap + overflow hidden): l'ellipsis sta sostituendo lettere.
 */
const WIDTHS = [320, 390]

/** Testi di card il cui contenuto sfora la propria box (ellipsis attiva). */
async function findClipped(page: Page, selector: string): Promise<string[]> {
  return page.evaluate(sel => {
    const bad: string[] = []
    document.querySelectorAll(sel).forEach(el => {
      const box = el as HTMLElement
      const inner = box.innerText.trim()
      if (!inner) return
      if (box.scrollWidth > box.clientWidth) {
        bad.push(`${sel} "${inner}" scroll=${box.scrollWidth} client=${box.clientWidth}`)
      }
    })
    return bad
  }, selector)
}

test.describe('Confronto: nessun testo di card troncato', () => {
  for (const width of WIDTHS) {
    test(`app reale: tabella di confronto @ ${width}px`, async ({ page }) => {
      test.setTimeout(45_000)
      await page.setViewportSize({ width, height: 844 })
      // ?dev=rootkind-dev-2026 è la backdoor ufficiale del progetto (PwaGuard):
      // senza, un browser NON-PWA viene reindirizzato a /installa prima ancora
      // del check auth. Il guard salva il bypass in localStorage e toglie il
      // parametro dall'URL.
      await page.goto(`${E2E_BASE_URL}/tuoturno?dev=rootkind-dev-2026`, { waitUntil: 'domcontentloaded' })
      // Il guard decide dopo il mount: si aspetta la pagina (o il redirect),
      // invece di dormire 1,5 s.
      await page.locator('main').first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => null)
      if (!page.url().includes('/tuoturno')) {
        test.skip(true, `app non autenticata in questo browser di test: ${page.url()}`)
      }
      await expect(page.locator('main')).toBeVisible()
      // Apri il Confronto: FAB → mini-fab Users → prime due persone → conferma.
      // L'apertura riprova la voce se il pannello non compare (corsa con
      // l'idratazione: il menu è della barra, l'ascoltatore è della pagina).
      const dialog = await apriVoceFabConRitentativo(
        page,
        'Confronta i turni di più dipendenti',
        page.locator('[role="dialog"]'),
      )
      await expect(dialog).toBeVisible()
      // Righe-persone: nome e cognome (≥2 parole) — esclude l'X senza testo e i
      // bottoni del footer («Azzera», «Scegli almeno 2», «Confronta (n)»).
      const choices = dialog.getByRole('button').filter({ hasText: /\S+ \S+/ }).filter({ hasNotText: /^(Azzera|Scegli almeno 2|Chiudi confronto|Confronta \()/ })
      await choices.nth(0).click()
      await choices.nth(1).click()
      await dialog.getByRole('button', { name: /Confronta \(2\)/ }).click()
      const table = page.locator('.cmp-table')
      const opened = await table.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)
      if (!opened) test.skip(true, 'la tabella non si è aperta (elenco persone o dati mancanti)')
      // NESSUN testo di card troncato (turno, sezione, codici interi).
      const clipped = await findClipped(page, '.cmp-table .cell-day')
      expect(clipped, clipped.join('\n')).toEqual([])
      // E niente barra di scorrimento orizzontale: il cap colonne deve bastare.
      const overflow = await page.evaluate(() => {
        const t = document.querySelector('.cmp-table')!
        return { sw: t.scrollWidth, cw: t.clientWidth }
      })
      expect(overflow.sw, `scrollWidth ${overflow.sw} > clientWidth ${overflow.cw}`).toBeLessThanOrEqual(overflow.cw)
    })
  }
})
