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
  return data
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

function purchase(id, title, tags, fields = {}) {
  return { id, title, tags, trip_id: 1, unit: 'Stk.', quantity: 1, notes: '', date: null,
    done: false, paid: false, expense_id: null, estimated_cost: 0, currency: 'EUR', exchange_rate: 1, ...fields }
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`purchase suggestions, filters and collapsible groups at ${viewport.width}×${viewport.height}`, async t => {
    const mobile = viewport.width === 390
    const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile, locale: 'de-DE' })
    t.after(() => page.close())
    await checkPurchaseFilters(page)
  })
}

async function checkPurchaseFilters(page) {
  const data = await stubTrip(page)
  data.purchases.push(
    purchase(1, 'Stirnlampe', ['Elektronik'], { notes: 'Für draußen' }),
    purchase(2, 'Zeltlampe', ['Camping'], { notes: 'Für draußen' }),
    purchase(3, 'Leselampe', ['Elektronik'], { done: true, notes: 'Für draußen' }),
    purchase(4, 'Netzteil', ['Elektronik']),
    purchase(5, 'Powerbank', ['Camping', 'Elektronik']),
  )
  await page.goto(origin + '/#purchases')
  const search = page.getByRole('combobox', { name: 'Anschaffungen durchsuchen' })
  await search.fill('stirn')
  await page.getByRole('option', { name: 'Stirnlampe', exact: true }).waitFor()
  await search.press('ArrowDown')
  await search.press('Enter')
  assert.equal(await search.inputValue(), 'Stirnlampe')
  assert.equal(await page.getByRole('listbox').count(), 0)
  assert.equal(await page.getByText('Zeltlampe', { exact: true }).count(), 0)
  await search.fill('elektro')
  await page.getByRole('listbox').getByRole('option', { name: 'Elektronik' }).click()
  assert.equal(await search.inputValue(), 'Elektronik')
  await page.getByRole('button', { name: 'Suche löschen' }).click()
  assert.equal(await search.inputValue(), '')
  await page.getByText('Zeltlampe', { exact: true }).waitFor()
  await page.getByRole('button', { name: /^Offen\b/ }).click()
  await page.getByRole('combobox', { name: 'Nach Tag filtern' }).selectOption({ label: 'Elektronik' })
  await search.fill('LAMPE draussen')
  await search.press('Tab')
  await page.getByText('Stirnlampe', { exact: true }).waitFor()
  for (const other of ['Netzteil', 'Zeltlampe', 'Leselampe']) {
    assert.equal(await page.getByText(other, { exact: true }).count(), 0)
  }
  await page.getByRole('button', { name: /^Erledigt\b/ }).click()
  await page.getByText('Leselampe', { exact: true }).waitFor()
  assert.equal(await page.getByText('Stirnlampe', { exact: true }).count(), 0)
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click()
  await page.getByRole('button', { name: 'Nach Tags gruppieren' }).click()
  await page.getByText('5 Artikel', { exact: true }).waitFor()
  const powerbanks = page.getByText('Powerbank', { exact: true })
  assert.equal(await powerbanks.count(), 2)
  const electronics = page.getByRole('button', { name: /Elektronik/ })
  await electronics.click()
  assert.equal(await electronics.getAttribute('aria-expanded'), 'false')
  assert.equal(await page.getByText('Netzteil', { exact: true }).isVisible(), false)
  assert.equal(await powerbanks.filter({ visible: true }).count(), 1)
  await page.getByText('Zeltlampe', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Alle einklappen' }).click()
  assert.equal(await page.getByText('Zeltlampe', { exact: true }).isVisible(), false)
  await search.fill('netz')
  await search.press('Escape')
  await page.getByRole('button', { name: 'Details zu Netzteil' }).waitFor()
  await page.getByRole('button', { name: 'Suche löschen' }).click()
  assert.equal(await electronics.getAttribute('aria-expanded'), 'false')
  await page.getByRole('button', { name: 'Alle aufklappen' }).click()
  assert.equal(await electronics.getAttribute('aria-expanded'), 'true')
  await page.getByText('Netzteil', { exact: true }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
}

test('adding by name inherits the selected tag and opens only the relevant group', async t => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' })
  t.after(() => page.close())
  const data = await stubTrip(page)
  data.purchases.push(purchase(1, 'Isomatte', ['Camping']), purchase(2, 'Powerbank', ['Elektronik']))
  await page.route('**/api/trips/1/purchases', route => {
    const item = purchase(3, 'Neuer Artikel', [], route.request().postDataJSON())
    data.purchases.push(item)
    return route.fulfill({ status: 201, json: item })
  })

  await page.goto(origin + '/#purchases')
  await page.getByRole('button', { name: 'Nach Tags gruppieren' }).click()
  await page.getByRole('button', { name: 'Alle einklappen' }).click()
  const tagFilter = page.getByRole('combobox', { name: 'Nach Tag filtern' })
  await tagFilter.selectOption({ label: 'Camping' })
  const title = page.getByRole('textbox', { name: 'Artikelname' })
  await title.fill('Schlafsack')
  await title.press('Enter')
  await page.getByRole('button', { name: 'Details zu Schlafsack' }).waitFor()
  assert.equal(data.purchases.length, 3)
  assert.deepEqual(data.purchases[2].tags, ['Camping'])
  assert.equal(data.purchases[2].quantity, 1)
  assert.equal(data.purchases[2].estimated_cost, 0)
  assert.equal(await title.inputValue(), '')
  await tagFilter.selectOption({ label: 'Alle Tags' })
  assert.equal(await page.getByRole('button', { name: /Elektronik/ }).getAttribute('aria-expanded'), 'false')
  await page.getByText('Isomatte', { exact: true }).waitFor()
})

test('quick purchase entry and confirmation on a narrow phone', async t => {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, locale: 'de-DE' })
  t.after(() => page.close())
  const data = await stubTrip(page)
  const writes = []
  await page.route('**/api/trips/1/purchases', route => {
    const body = route.request().postDataJSON()
    writes.push(route.request().method())
    const item = purchase(7, body.title, [], { ...body, expense_id: 8 })
    data.purchases.push(item)
    data.expenses.push({ id: 8, trip_id: 1, title: item.title, source_type: 'purchases', source_id: 7,
      currency: 'EUR', exchange_rate: 1, status: 'planned', amount: item.estimated_cost, base_amount: item.estimated_cost,
      notes: '', tags: [], category: 'purchase', items: [] })
    return route.fulfill({ status: 201, json: item })
  })
  await page.route('**/api/trips/1/purchases/7', route => {
    const changes = route.request().postDataJSON()
    writes.push(route.request().method())
    Object.assign(data.purchases[0], changes)
    Object.assign(data.expenses[0], { amount: changes.estimated_cost, base_amount: changes.estimated_cost,
      status: changes.paid ? 'paid' : 'planned' })
    return route.fulfill({ json: data.purchases[0] })
  })

  await page.goto(origin + '/#purchases')
  await page.getByRole('button', { name: 'Neue Anschaffung' }).tap()
  const title = page.getByRole('textbox', { name: 'Artikelname' })
  await title.waitFor()
  assert.ok(await title.evaluate(input => input === document.activeElement))
  await title.fill('Trinkflasche')
  await page.getByRole('spinbutton', { name: 'Menge' }).fill('2')
  await page.getByRole('spinbutton', { name: 'Gesamtpreis (EUR)' }).fill('30')
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).tap()
  const search = page.getByRole('combobox', { name: 'Anschaffungen durchsuchen' })
  await page.getByText('Trinkflasche', { exact: true }).waitFor()
  await search.fill('trink')
  await page.getByRole('listbox').getByRole('option', { name: 'Trinkflasche' }).tap()
  assert.equal(await search.inputValue(), 'Trinkflasche')
  await page.getByRole('button', { name: 'Trinkflasche als gekauft abhaken' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Kauf abschließen' })
  const amount = dialog.getByRole('spinbutton', { name: 'Tatsächlicher Gesamtpreis' })
  assert.equal(Number(await amount.inputValue()), 30)
  await amount.fill('24.90')
  await dialog.getByRole('button', { name: 'Kauf abschließen' }).tap()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(writes, ['POST', 'PATCH'])
  assert.equal(data.purchases[0].done, true)
  assert.equal(data.purchases[0].paid, true)
  assert.equal(data.purchases[0].quantity, 2)
  assert.equal(data.expenses.length, 1)
  assert.equal(data.expenses[0].base_amount, 24.9)
  await page.getByRole('button', { name: 'Details zu Trinkflasche' }).tap()
  await page.getByText('Erledigt · 2 Stk.', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Trinkflasche löschen' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
})
