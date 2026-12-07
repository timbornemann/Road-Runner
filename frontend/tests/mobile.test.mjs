// From frontend: npm ci && npx playwright install chromium --only-shell && npm run test:mobile
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

let server
let browser
let origin

before(async () => {
  server = await preview({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  })
  origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  await server?.close()
})

async function stubTrip(page) {
  const trip = { id: 1, name: 'Testreise', region: '', description: '', start_date: null,
    end_date: null, budget: 200, currency: 'EUR', is_demo: false }
  const data = { trip, places: [], visits: [], stops: [], stages: [], favorite_stop_ids: [],
    purchases: [], shopping: [], mobility: [], expenses: [], pantry: [], journal_entries: [],
    notebook: { topics: [], notes: [], areas: [], links: [] } }

  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort() // External map tiles are unnecessary here.
    switch (url.pathname) {
      case '/api/integrations/mcp':
        return route.fulfill({ json: { enabled: false, read_only: true, revision: null } })
      case '/api/trips':
        return route.fulfill({ json: [trip] })
      case '/api/trips/1':
        return route.fulfill({ json: data })
      case '/api/trips/1/expenses': {
        assert.equal(route.request().method(), 'POST')
        const payment = route.request().postDataJSON()
        const expense = { ...payment, id: 1, trip_id: 1, base_amount: payment.amount * payment.exchange_rate }
        data.expenses.push(expense)
        return route.fulfill({ status: 201, json: expense })
      }
      default:
        return url.pathname.startsWith('/api/') ? route.fulfill({ status: 404 }) : route.continue()
    }
  })
}

for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
  test(`mobile navigation, map switch and expense at ${viewport.width}×${viewport.height}`, async t => {
    const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true, locale: 'de-DE' })
    t.after(() => page.close())
    await stubTrip(page)
    await page.goto(origin + '/#notebook')

    const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
    await nav.getByRole('link', { name: 'Route', exact: true }).tap()
    const view = page.getByRole('group', { name: 'Ansicht wechseln' })
    const plan = view.getByRole('button', { name: 'Routenplan' })
    const map = page.getByRole('region', { name: 'Routenkarte' })
    await view.getByRole('button', { name: 'Karte', exact: true }).tap()
    await map.waitFor({ state: 'visible' })
    await plan.tap()
    await map.waitFor({ state: 'hidden' })
    assert.equal(await plan.getAttribute('aria-pressed'), 'true')

    await nav.getByRole('button', { name: 'Menü öffnen' }).tap()
    await page.getByRole('dialog', { name: 'Reisemenü' }).getByRole('link', { name: 'Finanzen' }).tap()
    await page.getByRole('button', { name: 'Ausgabe erfassen' }).tap()
    const dialog = page.getByRole('dialog', { name: 'Ausgabe erfassen' })
    await dialog.getByRole('textbox', { name: 'Bezeichnung' }).fill('Fährticket')
    await dialog.getByRole('spinbutton', { name: 'Betrag', exact: true }).fill('12.50')
    await dialog.getByRole('textbox', { name: 'Notizen' }).fill('Hafen Nord')
    const save = dialog.getByRole('button', { name: 'Speichern' })
    assert.ok(await save.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      return rect.height >= 44 && el.contains(center)
    }), 'Save must be tappable without scrolling the form back up')
    await save.tap()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText('Fährticket', { exact: true }).waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  })
}
