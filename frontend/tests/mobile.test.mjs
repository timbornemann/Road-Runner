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

test('the driving error opens the unreachable destination on the same map, then recalculates both stages', async t => {
  const { page, data } = await tripPage(t, 1360)
  stagedRoute(data)
  let corrected = false
  let calculations = 0
  await page.route('**/api/trips/1/places/22', route => {
    const fields = route.request().postDataJSON()
    Object.assign(data.places[1], fields)
    Object.assign(data.stops[1], fields)
    corrected = true
    return route.fulfill({ json: data.places[1] })
  })
  await page.route('**/api/trips/1/road-route', route => {
    const body = route.request().postDataJSON()
    assert.deepEqual(body.visit_ids, [21, 22])
    if (body.calculate) calculations++
    const ok = corrected && body.calculate
    const leg = { from_id: 21, to_id: 22, geometry: [], distance_m: ok ? 2800000 : null, duration_s: ok ? 123456 : null,
      status: !body.calculate ? 'not_calculated' : ok ? 'ok' : 'unavailable',
      ...(!ok && body.calculate ? { message: 'Keine Straße', unreachable: 'to' } : {}) }
    return route.fulfill({ json: { legs: [leg], complete: ok, distance_m: leg.distance_m, duration_s: leg.duration_s } })
  })
  await page.goto(origin + '/#route')
  const surface = await page.locator('#route-map .rr-map-surface').elementHandle()
  await page.getByLabel('Kartenausschnitt nach Etappe').selectOption('2')
  await page.getByRole('button', { name: 'Straßenverlauf' }).click()
  await page.getByRole('button', { name: /Position von „Nordkap“ prüfen/ }).click()
  const editor = page.getByRole('region', { name: 'Ort bearbeiten' })
  assert.equal(await editor.getByLabel('Name', { exact: true }).inputValue(), 'Nordkap')
  await editor.locator('.location-coordinates summary').click()
  await editor.getByLabel('Breitengrad', { exact: true }).fill('71,1689')
  await editor.getByRole('button', { name: 'Ort speichern' }).click()
  await page.getByText('Etappe gesamt').waitFor()
  assert.equal(calculations, 2)
  assert.equal(data.places[1].lat, 71.1689)
  assert.ok(await surface.evaluate(element => element.isConnected))
})

test('overlapping saved markers offer a touch-friendly choice on the existing mobile map', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  data.places.push(samplePlace(), samplePlace({ id: 22, title: 'Steg', category: 'Ort', lat: 47.15001, osm_id: 231 }))
  await page.goto(origin + '/#route')
  await page.getByRole('button', { name: 'Stopp hinzufügen' }).first().tap()
  await page.getByRole('group', { name: 'Ansicht wechseln' }).getByRole('button', { name: 'Karte', exact: true }).tap()
  await page.locator('#route-map .pl-marker[title="2 Orte in der Nähe"]').tap()
  const choices = page.locator('.pl-popup-choices')
  await choices.getByRole('button', { name: /Steg/ }).tap()
  const editor = page.getByRole('region', { name: 'Zur Route hinzufügen' })
  await editor.getByText('Steg', { exact: true }).waitFor()
  assert.equal(await page.locator('.leaflet-container').count(), 1)
  assert.equal(await editor.getByLabel('Art des Besuchs').inputValue(), 'stop')
})

test('right-click actions support keyboard navigation and preserve browser menus on links and selected text', async t => {
  const { page, data } = await tripPage(t, 1360)
  data.purchases.push(purchase(1, 'Kocher', [], {
    links: [{ label: 'Kompakt', url: 'https://shop.example/kocher' }],
  }))
  await page.goto(origin + '/#purchases')
  const row = page.getByRole('button', { name: 'Details zu Kocher' })
  const menu = page.getByRole('menu', { name: 'Aktionen für Kocher' })
  await row.click({ button: 'right' })
  await menu.waitFor()
  await page.keyboard.press('End')
  assert.ok(await menu.getByRole('menuitem', { name: 'Löschen' }).evaluate(el => el === document.activeElement))
  await page.keyboard.press('ArrowDown')
  assert.ok(await menu.getByRole('menuitem', { name: 'Kauf abschließen' }).evaluate(el => el === document.activeElement))
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(await row.evaluate(el => el === document.activeElement))

  const trigger = page.getByRole('button', { name: 'Aktionen für Kocher' })
  await trigger.press('Shift+F10')
  await menu.getByRole('menuitem', { name: 'Löschen' }).click()
  const confirm = page.getByRole('dialog', { name: 'Anschaffung löschen?' })
  await confirm.waitFor()
  await page.keyboard.press('Escape')
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(data.purchases.length, 1)

  await row.click()
  const link = page.getByRole('link', { name: /Kompakt/ })
  const nativeMenu = el => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  assert.ok(await link.evaluate(nativeMenu))
  await row.locator('strong').evaluate(el => window.getSelection().selectAllChildren(el))
  assert.ok(await row.evaluate(nativeMenu))
  assert.equal(await menu.count(), 0)
})

test('quick actions on a narrow phone stay in view and update the basket without checking out', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  data.pantry.push({ id: 1, trip_id: 1, name: 'Saft', tags: [], unit: 'l', quantity: 1 })
  data.shopping.push({ id: 2, trip_id: 1, name: 'Milch', tags: [], unit: 'l', quantity: 1, done: false })
  await page.goto(origin + '/#pantry')
  const menu = page.getByRole('menu')
  await page.getByRole('button', { name: 'Aktionen für Saft' }).tap()
  const rect = await menu.boundingBox()
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 320 && rect.y + rect.height <= 568)
  await menu.getByRole('menuitem', { name: 'Verbrauchen' }).tap()
  const consume = page.getByRole('dialog', { name: 'Verbrauch abbuchen' })
  await consume.waitFor()
  await page.keyboard.press('Escape')
  await consume.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /Einkaufsliste/ }).tap()
  const trigger = page.getByRole('button', { name: 'Aktionen für Milch' })
  const milk = page.getByRole('checkbox', { name: /Milch/ })
  await trigger.tap()
  await menu.getByRole('menuitem', { name: 'In den Korb legen' }).tap()
  assert.ok(await milk.isChecked())
  await trigger.tap()
  await menu.getByRole('menuitem', { name: 'Aus dem Korb nehmen' }).tap()
  assert.equal(await milk.isChecked(), false)
  assert.equal(data.expenses.length, 0)
  await trigger.tap()
  await page.touchscreen.tap(4, 4)
  await menu.waitFor({ state: 'hidden' })
})

function stagedRoute(data) {
  data.stages = ['Anreise', 'Nordnorwegen'].map((name, position) => ({
    id: position + 1, trip_id: 1, position, name, notes: '', active_variant_id: null, variants: [],
  }))
  const start = samplePlace({ id: 21, title: 'Hamburg', category: 'Ort', lat: 53.55, lon: 9.99 })
  const end = samplePlace({ id: 22, title: 'Nordkap', lat: 71.169, lon: 25.7835, osm_id: 231 })
  data.places = [start, end]
  data.stops = data.places.map((p, index) => ({ ...p, place_id: p.id, position: index, saved: false, done: false,
    stage_id: index + 1, variant_id: null, notes: '', kind: index ? 'sleep' : 'stop', date: null, time: null }))
  data.visits = data.stops
}

const mockImage = route => route.fulfill({
  contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
})

test('mobile map styles persist between places and route and keep markers and attribution', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  stagedRoute(data)
  await page.route('https://tiles.maps.eox.at/**', mockImage)
  await page.route('https://tile.openstreetmap.org/**', mockImage)
  await page.goto(origin + '/#places')
  const places = page.locator('#places-map')
  const route = page.locator('#route-map')
  const satellite = '.leaflet-tile-loaded[src*="s2cloudless-2025_3857"]'
  const labels = '.leaflet-tile-loaded[src*="overlay_bright_3857"]'
  const street = '.leaflet-tile-loaded[src*="tile.openstreetmap.org"]'
  const style = (map, name) => map.getByRole('button', { name, exact: true })
  await places.locator(street).first().waitFor()
  await style(places, 'Kartenstil').tap()
  await style(places, 'Satellit').tap()
  await places.locator(satellite).first().waitFor()
  assert.equal(await places.locator(labels + ',' + street).count(), 0)
  await places.getByRole('link', { name: 'EOxCloudless' }).waitFor()
  await style(places, 'Kartenstil').tap()
  await style(places, 'Kombi').tap()
  await places.locator(labels).first().waitFor()
  await places.locator(satellite).first().waitFor()
  await places.locator('.pl-marker[title="Hamburg"]').waitFor()

  await page.goto(origin + '/#route')
  await page.reload()
  await page.getByRole('group', { name: 'Ansicht wechseln' }).getByRole('button', { name: 'Karte' }).tap()
  await route.locator(satellite).first().waitFor()
  await route.locator(labels).first().waitFor()
  await route.getByRole('link', { name: 'OpenStreetMap-Mitwirkende' }).waitFor()
  await style(route, 'Kartenstil').tap()
  assert.equal(await style(route, 'Kombi').getAttribute('aria-pressed'), 'true')
  await style(route, 'Karte').tap()
  await route.locator(street).first().waitFor()
  assert.equal(await route.locator(satellite + ',' + labels).count(), 0)
  await route.locator('.rr-map-marker[title="Hamburg"]').waitFor()
})

for (const [section, width] of [['places', 1360], ['route', 320]]) {
  test(section + ' map previews a search result and loads Wikipedia only on request without saving', async t => {
    const { page, data } = await tripPage(t, width)
    stagedRoute(data)
    const point = { title: 'Kölner Dom', address: 'Domkloster 4', lat: 50.9413, lon: 6.9583,
      category: 'Sehenswürdigkeit', osm_type: 'way', osm_id: 910 }
    const image = { url: 'https://upload.wikimedia.org/wikipedia/commons/test.jpg',
      source: 'https://commons.wikimedia.org/wiki/File:Test.jpg', author: 'Testfotograf',
      license: 'CC BY 4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/' }
    const article = { title: point.title, url: 'https://de.wikipedia.org/wiki/Kölner_Dom',
      distance_m: 12, image, extract: 'Eine gotische Kathedrale am Rhein.' }
    const writes = [], searches = [], infos = []
    page.on('request', request => {
      if (request.url().startsWith(origin + '/api/') && request.method() !== 'GET') writes.push(request.url())
    })
    await page.route(image.url, mockImage)
    await page.route('**/api/geo/search**', route => {
      searches.push(new URL(route.request().url()).searchParams.get('q'))
      return route.fulfill({ json: { items: [point] } })
    })
    await page.route('**/api/geo/info**', route => {
      infos.push(Object.fromEntries(new URL(route.request().url()).searchParams))
      if (infos.length === 1) return route.fulfill({ status: 503 })
      return route.fulfill({ json: { items: [article, { title: 'Domplatte', distance_m: 58,
        url: 'https://de.wikipedia.org/wiki/Domplatte', extract: 'Der Platz um den Dom.', image: null }] } })
    })
    await page.goto(origin + '/#' + section)
    const mobile = width === 320
    const press = button => mobile ? button.tap() : button.click()
    if (mobile) {
      await page.getByRole('group', { name: 'Ansicht wechseln' }).getByRole('button', { name: 'Karte' }).tap()
    }
    const map = page.locator('#' + section + '-map')
    const surface = await map.locator('.leaflet-container').elementHandle()
    await press(map.getByRole('button', { name: 'Ort suchen', exact: true }))
    const input = map.getByRole('searchbox', { name: 'Ort oder Adresse suchen' })
    await input.fill(point.title)
    assert.deepEqual(searches, [])
    await input.press('Enter')
    await press(map.getByRole('button', { name: /Kölner Dom/ }))
    const popup = map.locator('.pl-popup-body')
    await popup.getByText(point.title, { exact: true }).waitFor()
    assert.deepEqual(searches, [point.title])
    assert.deepEqual(infos, [])
    assert.equal(await page.locator('.map-editor').count(), 0)
    assert.equal(await page.locator('.leaflet-container').count(), 1)
    assert.ok(await surface.evaluate(element => element.isConnected))

    await press(popup.getByRole('button', { name: 'Infos & Bilder' }))
    await press(popup.getByRole('button', { name: 'Erneut versuchen' }))
    await popup.getByText(article.extract).waitFor()
    const params = { title: point.title, lat: String(point.lat), lon: String(point.lon) }
    assert.deepEqual(infos, [params, params])
    const preview = popup.locator('figure img')
    assert.equal(await preview.getAttribute('src'), image.url)
    assert.equal(await popup.getByRole('link', { name: /Testfotograf/ }).getAttribute('href'), image.source)
    assert.equal(await popup.getByRole('link', { name: image.license }).getAttribute('href'), image.license_url)
    assert.equal(await popup.getByRole('link', { name: 'Wikipedia' }).getAttribute('href'), article.url)
    assert.ok(await popup.locator('.pl-popup-scroll').evaluate(el => el.scrollWidth <= el.clientWidth))
    await press(popup.getByRole('button', { name: 'Nächster Artikel' }))
    await popup.getByText('Der Platz um den Dom.').waitFor()
    assert.equal(await preview.count(), 0)
    await press(popup.getByRole('button', { name: 'Karten-Popup schließen' }))
    await popup.waitFor({ state: 'hidden' })
    assert.deepEqual(writes, [])
  })
}

test('narrow desktop keeps zoom accessible and a failed satellite service leaves the map usable', async t => {
  const { page, data } = await tripPage(t, 768)
  stagedRoute(data)
  data.stops.push({ ...samplePlace({ id: 33 }), place_id: 33, saved: true })
  await page.route('https://tile.openstreetmap.org/**', mockImage)
  await page.goto(origin + '/#route')
  const map = page.locator('#route-map')
  await map.getByRole('button', { name: 'Straßenverlauf' }).click({ trial: true })
  await map.locator('.leaflet-control-zoom-in').click({ trial: true })
  await map.getByRole('button', { name: 'Kartenstil' }).click()
  await map.getByRole('button', { name: 'Satellit', exact: true }).click()
  await map.getByText('Satellitenbild nicht erreichbar').waitFor()
  await map.getByRole('button', { name: 'Zur Karte', exact: true }).click()
  await map.locator('.leaflet-tile-loaded[src*="tile.openstreetmap.org"]').first().waitFor()
  await map.locator('.rr-map-marker[title="Hamburg"]').click()
  await map.getByRole('button', { name: 'Infos & Bilder' }).waitFor()
})

test('route preview reuses saved places and plans new matches only on confirmation in the selected stage', async t => {
  const { page, data } = await tripPage(t, 1360)
  stagedRoute(data)
  const point = { title: 'Hafen', category: 'Ort', address: 'Am Kai', lat: 69.5, lon: 19, osm_type: 'node', osm_id: 75 }
  const writes = []
  await page.route('**/api/geo/search**', route => route.fulfill({ json: { items: [point] } }))
  await page.route('**/api/trips/1/visits', route => {
    writes.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: {} })
  })
  await page.goto(origin + '/#route')
  const map = page.locator('#route-map')
  const search = map.getByRole('button', { name: 'Ort suchen' })
  const query = map.getByRole('searchbox')
  const plan = map.getByRole('button', { name: 'Zur Route hinzufügen' })
  const editor = page.getByRole('region', { name: 'Zur Route hinzufügen' })
  await page.getByLabel('Kartenausschnitt nach Etappe').selectOption('2')
  await search.click()
  await query.fill('Nordkap')
  await query.press('ArrowDown')
  await page.keyboard.press('Enter')
  await plan.click()
  await editor.getByText('Nordkap', { exact: true }).waitFor()
  await editor.getByRole('button', { name: 'Besuch hinzufügen' }).click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].place_id, 22)
  assert.equal(writes[0].place, undefined)
  await search.click()
  await query.fill('Hafen')
  await query.press('Enter')
  await map.getByRole('button', { name: /Hafen/ }).click()
  await plan.click()
  assert.equal(await editor.getByLabel('Etappe', { exact: true }).inputValue(), '2')
  assert.equal(writes.length, 1)
  await editor.getByRole('button', { name: 'Besuch hinzufügen' }).click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 2)
  assert.equal(writes[1].stage_id, 2)
  for (const [field, value] of Object.entries(point)) assert.equal(writes[1].place[field], value)
})

test('driving connects stages with one stop each and uses identical points in the full route', async t => {
  const { page, data } = await tripPage(t, 1360)
  stagedRoute(data)
  const requests = []
  await page.route('**/api/trips/1/road-route', route => {
    const body = route.request().postDataJSON()
    requests.push(body.visit_ids)
    const leg = { from_id: 21, to_id: 22, geometry: [[53.55, 9.99], [71.169, 25.7835]],
      distance_m: 2800000, duration_s: 125000, status: 'ok' }
    return route.fulfill({ json: { legs: [leg], complete: true, distance_m: leg.distance_m, duration_s: leg.duration_s } })
  })
  await page.goto(origin + '/#route')
  const stage = page.getByLabel('Kartenausschnitt nach Etappe')
  await stage.selectOption('2')
  await page.getByRole('button', { name: 'Straßenverlauf' }).click()
  await page.getByText('Inklusive Anfahrt ab Hamburg').waitFor()
  await stage.selectOption('1')
  await page.getByRole('button', { name: 'Gesamte Route anzeigen' }).click()
  await page.getByText('Route gesamt', { exact: true }).waitFor()
  assert.deepEqual(requests, [[21, 22], [21, 22]])
})

test('right click on the route and place markers reuses the map and cross-stage moves work by drag and by menu', async t => {
  const { page, data } = await tripPage(t, 1360)
  stagedRoute(data)
  await page.route('**/api/trips/1/visits/21', route => {
    Object.assign(data.stops[0], route.request().postDataJSON())
    return route.fulfill({ json: data.stops[0] })
  })
  await page.goto(origin + '/#route')
  const surface = page.locator('#route-map .rr-map-surface')
  await surface.waitFor()
  const original = await surface.elementHandle()
  await page.locator('.rr-map-marker[title="Hamburg"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Besuch bearbeiten' }).click()
  await page.getByRole('region', { name: 'Besuch bearbeiten' }).getByText('Abbrechen').click()
  await surface.click({ button: 'right', position: { x: 140, y: 240 } })
  await page.getByRole('menuitem', { name: 'Hier Stopp hinzufügen' }).click()
  await page.getByRole('region', { name: 'Zur Route hinzufügen' }).waitFor()
  assert.equal(await page.locator('.leaflet-container').count(), 1)
  assert.ok(await original.evaluate(element => element.isConnected))
  await page.getByRole('button', { name: 'Abbrechen' }).click()
  const north = page.getByRole('region', { name: 'Nordnorwegen' })
  const home = page.getByRole('region', { name: 'Anreise' })
  await home.locator('.rr-stop-symbol').dragTo(north.locator('.rr-stage-heading'))
  await north.getByText('Hamburg', { exact: true }).waitFor()
  assert.equal(data.stops[0].stage_id, 2)
  await north.getByText('Hamburg', { exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Etappe wechseln' }).click()
  await page.getByLabel('Etappe für Hamburg').selectOption('1')
  await home.getByText('Hamburg', { exact: true }).waitFor()
  assert.equal(data.stops[0].stage_id, 1)
  await page.goto(origin + '/#places')
  await page.locator('.pl-marker[title="Hamburg"]').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ort bearbeiten' }).click()
  await page.getByRole('region', { name: 'Ort bearbeiten' }).waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
})

test('travel view offers the next destination and advances on a tap, with undo and a diary link', async t => {
  const { page, data } = await tripPage(t, 320)
  stagedRoute(data)
  await page.route('**/api/trips/1/visits/21', route => {
    Object.assign(data.stops[0], route.request().postDataJSON())
    return route.fulfill({ json: data.stops[0] })
  })
  await page.goto(origin + '/#route')
  await page.getByRole('button', { name: 'Unterwegs' }).tap()
  const view = page.getByRole('region', { name: 'Unterwegs' })
  const navigation = view.getByRole('link', { name: 'Navigation', exact: true })
  assert.match(await navigation.getAttribute('href'), /53.55%2C9.99/)
  await view.getByText('Schlafplatz', { exact: true }).waitFor()
  await view.getByRole('button', { name: 'Besucht', exact: true }).tap()
  await view.getByText('Nächster Schlafplatz').waitFor()
  assert.match(await navigation.getAttribute('href'), /71.169%2C25.7835/)
  await view.getByRole('button', { name: 'Ins Tagebuch' }).waitFor()
  await view.getByRole('button', { name: 'Wieder öffnen' }).tap()
  await view.getByText('Nächster Stopp').waitFor()
  assert.equal(data.stops[0].done, false)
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
        if (route.request().method() === 'PATCH') {
          Object.assign(trip, route.request().postDataJSON())
          return route.fulfill({ json: trip })
        }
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

async function tripPage(t, width = 390) {
  const mobile = width < 760
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: mobile, isMobile: mobile, locale: 'de-DE' })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const data = await stubTrip(page)
  return { page, data }
}

test('importing from the mobile trip list sends the selected file once, then opens the independent copy', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  const trips = [data.trip]
  const copy = { ...data.trip, id: 2, name: 'Fähren & Fjorde' }
  const file = Buffer.from(JSON.stringify({ schema_version: 5, ...data, trip: { ...data.trip, region: 'Küste' },
    stops: [{ saved: false, variant_id: 1 }, { saved: true }], places: [samplePlace()] }))
  const uploads = []
  await page.route('**/api/trips', route => route.fulfill({ json: trips }))
  await page.route('**/api/trips/2', route => route.fulfill({ json: { ...data, trip: copy } }))
  await page.route('**/api/trips/import**', async route => {
    const request = route.request()
    uploads.push([request.method(), request.headers()['content-type'], new URL(request.url()).searchParams.get('name'),
      request.postDataBuffer()])
    trips.push(copy)
    await route.fulfill({ status: 201, json: copy })
  })
  await page.goto(origin + '/#purchases')
  await page.getByRole('button', { name: 'Reise wechseln: Testreise' }).tap()
  const list = page.getByRole('dialog', { name: 'Meine Reisen' })
  const download = list.getByRole('link', { name: 'Testreise exportieren' })
  assert.equal(await download.getAttribute('href'), '/api/trips/1/export')
  await list.getByRole('button', { name: 'Reise importieren' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Reise importieren' })
  const upload = dialog.getByLabel('JSON-Datei auswählen')
  const submit = dialog.getByRole('button', { name: 'Als neue Reise importieren' })
  assert.ok(await submit.isDisabled())
  await upload.setInputFiles({ name: 'KeineReise.pdf', mimeType: 'application/pdf', buffer: file })
  await dialog.getByRole('alert').waitFor()
  assert.ok(await submit.isDisabled())
  await upload.setInputFiles({ name: 'Nordland'.repeat(12) + '.json', mimeType: 'application/json', buffer: file })
  await dialog.getByText(/Diesen Namen gibt es schon/).waitFor()
  await dialog.getByText('1 Ort · 1 Stopp inkl. Varianten · 0 Tagebucheinträge').waitFor()
  await dialog.getByLabel('Reisename (optional)').fill(copy.name)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
  await submit.evaluate(button => { button.click(); button.closest('form').requestSubmit() })
  await page.getByRole('heading', { name: copy.name }).waitFor()
  assert.deepEqual(uploads, [['POST', 'application/json', copy.name, file]])
  assert.equal(await page.evaluate(() => localStorage.getItem('rr.trip')), '2')
  assert.match(page.url(), /#overview$/)
  await page.getByRole('button', { name: /Reise wechseln/ }).tap()
  await list.getByRole('link', { name: copy.name + ' exportieren' }).waitFor()
  await list.getByRole('button', { name: /Testreise .*In Planung/ }).tap()
  await page.getByRole('heading', { name: data.trip.name }).waitFor()
})

test('an empty installation can import a dropped file and retry a rejected export without losing the name', async t => {
  const { page, data } = await tripPage(t, 1360)
  let attempts = 0
  await page.route('**/api/trips', route => route.fulfill({ json: attempts === 2 ? [data.trip] : [] }))
  await page.route('**/api/trips/import**', route => {
    attempts++
    return attempts === 1 ? route.fulfill({ status: 422, json: { detail: 'Ein Bild fehlt.' } })
      : route.fulfill({ status: 201, json: data.trip })
  })
  await page.goto(origin + '/#overview')
  await page.getByRole('main').getByRole('button', { name: 'Reise importieren' }).click()
  const dialog = page.getByRole('dialog', { name: 'Reise importieren' })
  const submit = dialog.getByRole('button', { name: 'Als neue Reise importieren' })
  await dialog.locator('form').evaluate(form => {
    const files = new DataTransfer()
    files.items.add(new File(['{}'], 'Reise.json', { type: 'application/json' }))
    form.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }))
  })
  const name = dialog.getByLabel('Reisename (optional)')
  await name.fill(data.trip.name)
  await submit.click()
  await dialog.getByText('Ein Bild fehlt.').waitFor()
  assert.equal(await name.inputValue(), data.trip.name)
  await dialog.getByLabel('JSON-Datei auswählen').setInputFiles({
    name: 'Tour.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await submit.click()
  await page.getByRole('heading', { name: data.trip.name }).waitFor()
  await page.getByRole('complementary').getByRole('button', { name: 'Reise importieren' }).click()
  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
  assert.equal(attempts, 2)
})

test('overview opens the shopping list and budget editing keeps the current page', async t => {
  const { page, data } = await tripPage(t, 320)
  data.shopping.push({ id: 8, trip_id: 1, name: 'Hafermilch', tags: [], unit: 'l', quantity: 1, done: false })
  data.expenses.push({ id: 2, trip_id: 1, title: 'Camping', amount: 80, base_amount: 80,
    category: 'lodging', date: '2026-07-20', status: 'planned', tags: [], items: [], currency: 'EUR' })
  await page.goto(origin + '/#overview')
  await page.getByRole('button', { name: 'Budget ändern' }).tap()
  await page.getByLabel('Gesamtbudget (EUR)').fill('60')
  await page.getByText('Über Budget', { exact: false }).waitFor()
  assert.match(await page.locator('.trip-budget-preview').innerText(), /20,00/)
  await page.getByRole('button', { name: 'Budget speichern' }).tap()
  await page.getByRole('button', { name: /Über Budget/ }).waitFor()
  assert.equal(data.trip.budget, 60)
  await page.getByRole('button', { name: /Einkaufsliste/ }).tap()
  await page.getByRole('combobox', { name: 'Einkaufsliste durchsuchen' }).waitFor()
  await page.getByRole('checkbox', { name: /Hafermilch/ }).check()
  await page.getByRole('button', { name: 'Im Korb' }).tap()
  await page.getByRole('button', { name: /Einkauf abschließen/ }).waitFor()
  await page.goto(origin + '/#finance')
  await page.getByRole('button', { name: 'Budget ändern' }).tap()
  await page.getByLabel('Gesamtbudget (EUR)').fill('300')
  await page.getByRole('button', { name: 'Budget speichern' }).tap()
  await page.locator('.ledger-balance').filter({ hasText: /220,00/ }).waitFor()
  assert.ok(page.url().endsWith('#finance'))
})

test('short screens keep finance and transport details accessible, grouped search reveals matches', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  const base = { trip_id: 1, date: '2026-07-12', notes: '', tags: ['Essen'], amount: 25, base_amount: 25,
    category: 'food', status: 'paid', currency: 'EUR', exchange_rate: 1 }
  data.expenses.push(
    { ...base, id: 1, title: 'Einkauf', source_type: 'shopping', items: [{ id: 42, name: 'Äpfel', quantity: 3, unit: 'Stk.' }] },
    { ...base, id: 2, title: 'Stadtpark', tags: ['Ausflug'], category: 'other', items: [] },
    { ...base, id: 3, title: 'Tanken', source_type: 'mobility', source_id: 4, tags: [], category: 'mobility', items: [] },
  )
  data.mobility.push({ id: 4, trip_id: 1, date: base.date, title: 'Tanken', kind: 'fuel', notes: '',
    tags: [], quantity: 10, done: true, paid: true, expense_id: 3, estimated_cost: 25, currency: 'EUR' })
  await page.goto(origin + '/#finance')
  const summary = page.getByRole('button', { name: /Verfügbar.*125,00/ })
  await summary.tap()
  await page.getByRole('button', { name: 'Budget ändern' }).waitFor()
  await summary.tap()
  await page.getByRole('button', { name: 'Tagfilter' }).tap()
  await page.getByRole('button', { name: 'Nach Tags gruppieren' }).tap()
  await page.getByRole('button', { name: 'Alle einklappen' }).tap()
  const search = page.getByLabel('Ausgaben durchsuchen')
  await search.fill('aepfel')
  await page.getByText('Einkauf', { exact: true }).waitFor()
  await search.fill('')
  assert.equal(await page.locator('.ledger-entry').count(), 0)
  await page.getByRole('button', { name: 'Alle aufklappen' }).tap()
  await page.getByText('Stadtpark', { exact: true }).waitFor()
  await page.goto(origin + '/#mobility')
  await page.getByRole('button', { name: /Verkehrskosten.*25,00/ }).tap()
  await page.getByRole('button', { name: 'Nur Tankstopps' }).tap()
  assert.equal(await page.getByLabel('Alle Arten').inputValue(), 'fuel')
  assert.match(await page.locator('.ledger-tank').innerText(), /2,50/)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
})

test('route filters keep the original sequence and places can be planned directly', async t => {
  const { page, data } = await tripPage(t, 1360)
  const place = { trip_id: 1, icon_type: 'emoji', icon: '🌲', category: 'Wald', address: 'Südhang',
    lat: null, lon: null, description: '', tags: ['Draußen'], links: [] }
  data.places.push(...['Berghütte', 'Bergsee', 'Waldweg'].map((title, i) => ({ ...place, title, id: i + 1 })))
  for (const p of data.places.slice(0, 2)) {
    const stop = { ...p, place_id: p.id, stage_id: null, variant_id: null, kind: p.id === 1 ? 'sleep' : 'sight',
      position: p.id, date: '2026-07-01', time: null, end_date: null, saved: false, done: p.id === 1, notes: '' }
    data.stops.push(stop)
    data.visits.push(stop)
  }
  await page.goto(origin + '/#route')
  const search = page.getByRole('combobox', { name: 'Route durchsuchen' })
  await search.fill('see suedhang')
  await page.getByRole('button', { name: 'Details zu Bergsee' }).waitFor()
  assert.deepEqual(await page.locator('.rr-stop-symbol').allTextContents(), ['2'])
  await page.getByRole('button', { name: 'Route filtern und gruppieren' }).click()
  await page.getByLabel('Stopps anzeigen').selectOption('sleep')
  await page.getByText('Keine passenden Orte').waitFor()
  await page.getByRole('button', { name: 'Suche löschen' }).click()
  await page.getByRole('button', { name: 'Details zu Berghütte' }).waitFor()
  await page.getByRole('button', { name: 'Zurücksetzen' }).click()
  await page.getByRole('button', { name: 'Nach Reisetag' }).click()
  await page.locator('details.rr-day summary').click()
  assert.equal(await page.locator('.rr-stop-info').first().isVisible(), false)
  await page.getByRole('button', { name: 'Reihenfolge ändern' }).click()
  await page.getByRole('button', { name: 'Bergsee nach oben' }).waitFor()
  await page.goto(origin + '/#places')
  await page.getByRole('combobox', { name: 'Gespeicherte Orte suchen' }).fill('waldweg draussen')
  await page.getByRole('button', { name: 'Waldweg zur Route hinzufügen' }).click()
  await page.getByRole('region', { name: 'Zur Route hinzufügen' }).getByText('Waldweg', { exact: true }).waitFor()
})

test('notebook task filter skips fenced examples and the journal finds a day by text and date', async t => {
  const { page, data } = await tripPage(t)
  data.notebook.topics.push({ id: 1, trip_id: 1, position: 0, parent_id: null, title: 'Anreise' })
  const note = { topic_id: 1, trip_id: 1, revision: 1, position: 0 }
  data.notebook.notes.push(
    { ...note, id: 2, title: 'Tickets', body: '- [ ] Fähre buchen' },
    { ...note, id: 3, title: 'Vorlage', body: '~~~\n- [ ] Beispiel\n~~~' },
  )
  const entry = { trip_id: 1, text: 'Am Fjord', stop_ids: [], media: [] }
  data.journal_entries.push(
    { ...entry, id: 4, title: 'Überfahrt', date: '2026-07-02' },
    { ...entry, id: 5, title: 'Angekommen', date: '2026-07-03' },
  )
  await page.goto(origin + '/#notebook')
  await page.getByRole('button', { name: /Offene Aufgaben.*1/ }).tap()
  await page.getByText('1 Treffer').waitFor()
  await page.getByLabel('Planungsheft durchsuchen').fill('anreise faehre')
  await page.getByText('Tickets', { exact: true }).first().waitFor()
  await page.goto(origin + '/#journal')
  await page.getByLabel('Reisetagebuch durchsuchen').fill('fjord 02.07.2026')
  await page.getByText('1 Eintrag an 1 Tag').waitFor()
  await page.getByRole('article', { name: 'Überfahrt' }).waitFor()
  await page.getByRole('button', { name: 'Suche beenden' }).tap()
  await page.getByRole('button', { name: 'Nächste Tagesseite' }).tap()
  await page.getByRole('article', { name: 'Angekommen' }).waitFor()
})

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

test('product links carry over from quick entry, open, and can be edited and cleared on a narrow phone', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  const links = [
    { label: 'Kompakt', url: 'https://shop.example/kocher?farbe=rot&modell=1#kauf' },
    { label: 'Alternative', url: 'https://camping.example/leicht' },
  ]
  await page.context().route('https://shop.example/**', route => route.fulfill({ contentType: 'text/html', body: 'Kocher' }))
  await page.route('**/api/trips/1/purchases', route => {
    const item = purchase(7, 'Kocher', [], route.request().postDataJSON())
    data.purchases.push(item)
    return route.fulfill({ status: 201, json: item })
  })
  await page.route('**/api/trips/1/purchases/7', route => {
    Object.assign(data.purchases[0], route.request().postDataJSON())
    return route.fulfill({ json: data.purchases[0] })
  })

  await page.goto(origin + '/#purchases')
  await page.getByRole('button', { name: 'Neue Anschaffung' }).tap()
  await page.getByRole('textbox', { name: 'Artikelname' }).fill('Kocher')
  for (const [i, link] of links.entries()) {
    await page.getByRole('button', { name: 'Produktlink hinzufügen' }).tap()
    const url = page.getByRole('textbox', { name: `Produktlink ${i + 1}` })
    assert.ok(await url.evaluate(input => input === document.activeElement))
    await url.fill(link.url)
    await page.getByRole('textbox', { name: `Bezeichnung für Link ${i + 1}` }).fill(link.label)
  }
  await page.getByRole('button', { name: 'Mit Details planen' }).tap()
  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Speichern' })
  for (const [i, link] of links.entries()) {
    assert.equal(await dialog.getByRole('textbox', { name: `Produktlink ${i + 1}` }).inputValue(), link.url)
    assert.equal(await dialog.getByRole('textbox', { name: `Bezeichnung für Link ${i + 1}` }).inputValue(), link.label)
  }
  await save.tap()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(data.purchases[0].links, links)
  const search = page.getByRole('combobox', { name: 'Anschaffungen durchsuchen' })
  await search.fill('Alternative')
  await page.getByRole('button', { name: 'Details zu Kocher' }).tap()
  await search.fill('')
  const product = page.getByRole('link', { name: /Kompakt/ })
  assert.equal(await page.getByRole('link', { name: /Alternative/ }).getAttribute('href'), links[1].url)
  const [popup] = await Promise.all([page.waitForEvent('popup'), product.tap()])
  await popup.waitForURL(links[0].url)
  await popup.close()

  const edit = page.getByRole('button', { name: 'Kocher bearbeiten' })
  await edit.tap()
  await dialog.getByRole('button', { name: 'Produktlink 1 entfernen' }).tap()
  const remaining = dialog.getByRole('textbox', { name: 'Produktlink 1' })
  assert.equal(await remaining.inputValue(), links[1].url)
  await remaining.fill('https://camping.example/neu')
  await dialog.getByRole('textbox', { name: 'Bezeichnung für Link 1' }).fill('Favorit')
  await save.tap()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('link', { name: /Favorit/ }).getAttribute('href'), 'https://camping.example/neu')
  assert.equal(await product.count(), 0)
  await edit.tap()
  await dialog.getByRole('button', { name: 'Produktlink 1 entfernen' }).tap()
  await save.tap()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(data.purchases[0].links, [])
  assert.equal(await page.locator('.purchase-links a').count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
})

function samplePlace(fields = {}) {
  return { id: 21, trip_id: 1, title: 'Hütte am See', category: 'Schlafplatz', address: 'Südhang',
    lat: 47.15, lon: 11.5, tags: ['Günstig'], description: 'Mit Steg', icon_type: 'emoji', icon: '🌲',
    links: [], osm_type: 'node', osm_id: 230, ...fields }
}

test('route searches local places by keyboard and keeps the selected schedule without duplicating a place', async t => {
  const { page, data } = await tripPage(t, 1360)
  data.places.push(samplePlace(), samplePlace({ id: 22, title: 'Zeltplatz', category: 'Campingplatz', osm_id: 231 }))
  data.stages.push({ id: 1, trip_id: 1, position: 0, name: 'Anreise', notes: '', active_variant_id: 2,
    variants: [{ id: 2, stage_id: 1, name: 'Küste', notes: '' }] })
  const writes = []
  await page.route('**/api/trips/1/visits', route => {
    writes.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  let geocoding = 0
  await page.route('**/api/geo/search**', route => { geocoding++; return route.fulfill({ json: { items: [] } }) })
  await page.goto(origin + '/#route')
  await page.getByRole('button', { name: 'Stopp hinzufügen' }).first().click()
  const editor = page.getByRole('region', { name: 'Zur Route hinzufügen' })
  const search = editor.getByRole('combobox', { name: 'Ortsammlung durchsuchen' })
  await search.fill('see suedhang guenstig')
  assert.equal(await editor.getByRole('option').count(), 1)
  await search.press('ArrowDown')
  await search.press('Enter')
  assert.equal(await editor.getByLabel('Art des Besuchs').inputValue(), 'sleep')
  await editor.getByLabel('Etappe').selectOption('1')
  await editor.getByLabel('Anreise', { exact: true }).fill('2026-07-01')
  await editor.getByRole('button', { name: 'Ort ändern' }).click()
  await search.fill('zelt steg')
  await editor.getByRole('option', { name: /Zeltplatz/ }).click()
  await editor.getByRole('button', { name: 'Besuch hinzufügen' }).click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(geocoding, 0)
  assert.deepEqual(writes, [{ place_id: 22, kind: 'sleep', stage_id: 1, variant_id: 2, position: 0,
    date: '2026-07-01', time: null, end_date: null }])
})

test('the route map plans a saved star and the mobile chooser handles markers and free map points', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.setViewportSize({ width: 320, height: 568 })
  const place = samplePlace()
  data.places.push(place)
  data.stops.push({ ...place, place_id: place.id, kind: 'sleep', notes: '', saved: true, position: 0 })
  const writes = []
  await page.route('**/api/trips/1/visits', route => {
    writes.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  await page.goto(origin + '/#route')
  const view = page.getByRole('group', { name: 'Ansicht wechseln' })
  await view.getByRole('button', { name: 'Karte', exact: true }).tap()
  await page.getByRole('button', { name: 'Ungeplante Orte anzeigen' }).tap()
  await page.locator('.rr-map-marker[title="Hütte am See"]').tap()
  const editor = page.getByRole('region', { name: 'Zur Route hinzufügen' })
  const submit = editor.getByRole('button', { name: 'Besuch hinzufügen' })
  await submit.tap()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes[0].place_id, 21)
  assert.equal(writes[0].place, undefined)
  await view.getByRole('button', { name: 'Routenplan' }).tap()
  await page.getByRole('button', { name: 'Stopp hinzufügen' }).first().tap()
  const mapTab = editor.getByRole('button', { name: 'Suche & Karte' })
  await mapTab.tap()
  await view.getByRole('button', { name: 'Karte', exact: true }).tap()
  await page.locator('#route-map [title="Hütte am See"]').tap()
  await editor.getByText('Hütte am See', { exact: true }).waitFor()
  await editor.getByRole('button', { name: 'Ort ändern' }).tap()
  await mapTab.tap()
  await editor.getByRole('button', { name: 'Auf Karte wählen' }).tap()
  await page.locator('#route-map .rr-map-surface').tap({ position: { x: 70, y: 182 } })
  await editor.getByLabel('Name des Ortes').fill('Neuer Aussichtspunkt')
  assert.equal(await page.locator('.leaflet-container').count(), 1)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth))
  await submit.tap()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 2)
  assert.equal(writes[1].place.title, 'Neuer Aussichtspunkt')
  assert.ok(Math.abs(writes[1].place.lat - 47.15) < .1)
  assert.ok(Math.abs(writes[1].place.lon - 11.5) < .1)
  assert.notEqual(writes[1].place.lon, 11.5)
})

test('place editor geocodes only on request, preserves personal fields and accepts decimal commas', async t => {
  const { page, data } = await tripPage(t, 1360)
  const place = samplePlace({ lat: null, lon: null, osm_type: null, osm_id: null })
  data.places.push(place)
  const item = { title: 'Unterkunft', address: 'Seestraße 3', lat: 47.51, lon: 11.44,
    category: 'Ort', osm_type: 'way', osm_id: 789 }
  const queries = []
  const writes = []
  await page.route('**/api/geo/search**', route => {
    queries.push(new URL(route.request().url()).searchParams.get('q'))
    return route.fulfill({ json: { items: [item] } })
  })
  await page.route('**/api/trips/1/places/21', route => {
    const fields = route.request().postDataJSON()
    Object.assign(place, fields)
    writes.push(fields)
    return route.fulfill({ json: place })
  })
  await page.goto(origin + '/#places')
  await page.locator('.pl-item').first().click()
  const edit = page.getByRole('button', { name: 'Bearbeiten', exact: true })
  await edit.click()
  const editor = page.getByRole('region', { name: 'Ort bearbeiten' })
  const search = editor.getByLabel('Ort oder Adresse online suchen')
  await editor.getByLabel('Adresse', { exact: true }).fill('Seestraße')
  assert.equal(await search.inputValue(), 'Seestraße')
  await search.fill('Seestraße 3')
  assert.equal(queries.length, 0)
  await search.press('Enter')
  await editor.locator('.location-results button').first().click()
  await page.locator('#places-map .pl-pin').waitFor()
  assert.equal(await page.locator('.leaflet-container').count(), 1)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(writes.length, 0)
  assert.deepEqual(queries, ['Seestraße 3'])
  await editor.getByRole('button', { name: 'Ort speichern' }).click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes[0].title, 'Hütte am See')
  assert.equal(writes[0].icon, '🌲')
  assert.equal(writes[0].category, 'Schlafplatz')
  for (const key of ['lat', 'lon', 'address', 'osm_type', 'osm_id']) assert.equal(writes[0][key], item[key])
  await edit.click()
  await editor.getByRole('button', { name: 'Auf Karte wählen' }).click()
  await page.locator('#places-map .pl-map-surface').click({ position: { x: 140, y: 128 } })
  await editor.locator('.location-coordinates summary').click()
  assert.notEqual(await editor.getByLabel('Längengrad', { exact: true }).inputValue(), '11.44')
  await editor.getByLabel('Breitengrad', { exact: true }).fill('46,2')
  await editor.getByLabel('Längengrad', { exact: true }).fill('11,3')
  await editor.getByLabel('Längengrad', { exact: true }).press('Control+Enter')
  await editor.waitFor({ state: 'hidden' })
  assert.deepEqual([writes[1].lat, writes[1].lon, writes[1].osm_id], [46.2, 11.3, null])
})

test('stages and variants can be created, edited and removed inline on a narrow phone', async t => {
  const { page, data } = await tripPage(t, 320)
  await page.route('**/api/trips/1/stages', route => {
    assert.equal(route.request().method(), 'POST')
    const stage = { id: 7, trip_id: 1, position: 0, active_variant_id: null, variants: [], ...route.request().postDataJSON() }
    data.stages.push(stage)
    return route.fulfill({ json: stage, status: 201 })
  })
  await page.route('**/api/trips/1/stages/7/variants', route => {
    assert.equal(route.request().method(), 'POST')
    const variant = { id: 12, stage_id: 7, ...route.request().postDataJSON() }
    data.stages[0].variants.push(variant)
    data.stages[0].active_variant_id = variant.id
    return route.fulfill({ json: variant, status: 201 })
  })
  await page.route('**/api/trips/1/stages/7/variants/12', route => {
    const stage = data.stages[0]
    if (route.request().method() === 'DELETE') {
      stage.variants = []
      stage.active_variant_id = null
      return route.fulfill({ status: 204 })
    }
    assert.equal(route.request().method(), 'PATCH')
    Object.assign(stage.variants[0], route.request().postDataJSON())
    return route.fulfill({ json: stage.variants[0] })
  })
  await page.goto(origin + '/#route')
  await page.getByRole('button', { name: 'Etappe anlegen' }).tap()
  const form = page.locator('#route-list .rr-stage-editor form')
  await form.getByLabel('Name', { exact: true }).fill('Lofoten')
  await form.getByLabel('Notizen (Markdown)').fill('**Drei Tage**')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await form.getByRole('button', { name: 'Etappe speichern' }).tap()
  const card = page.getByRole('region', { name: 'Lofoten' })
  await card.getByText('Drei Tage', { exact: true }).waitFor()
  await card.getByRole('button', { name: 'Variante anlegen' }).tap()
  await form.getByLabel('Name', { exact: true }).fill('Tal')
  await form.getByRole('button', { name: 'Variante speichern' }).tap()
  await card.getByRole('button', { name: 'Tal bearbeiten' }).tap()
  await form.getByLabel('Name', { exact: true }).fill('Berge')
  await form.getByRole('button', { name: 'Tal löschen' }).tap()
  await form.getByRole('button', { name: 'Abbrechen' }).tap()
  assert.equal(await form.getByLabel('Name', { exact: true }).inputValue(), 'Berge')
  assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth))
  await form.getByRole('button', { name: 'Variante speichern' }).tap()
  await card.getByRole('button', { name: 'Berge bearbeiten' }).tap()
  await form.getByRole('button', { name: 'Berge löschen' }).tap()
  assert.equal(data.stages[0].variants.length, 1)
  await form.getByRole('button', { name: 'Variante löschen' }).tap()
  await form.waitFor({ state: 'hidden' })
  assert.equal(data.stages[0].variants.length, 0)
  assert.equal(await card.getByLabel('Aktive Variante').count(), 0)
})

test('right-clicking a stage opens its own actions and changing the order keeps the correct editor', async t => {
  const { page, data } = await tripPage(t, 1360)
  data.stages = ['Anreise', 'Rückweg'].map((name, position) => ({
    id: position + 1, trip_id: 1, position, name, notes: '', active_variant_id: null, variants: [],
  }))
  await page.route('**/api/trips/1/stages/order', route => {
    assert.equal(route.request().method(), 'PUT')
    assert.deepEqual(route.request().postDataJSON(), { ids: [2, 1] })
    data.stages.reverse().forEach((item, index) => { item.position = index })
    return route.fulfill({ json: data.stages })
  })
  await page.route('**/api/trips/1/stages/2', route => {
    assert.equal(route.request().method(), 'PATCH')
    const stage = data.stages.find(item => item.id === 2)
    Object.assign(stage, route.request().postDataJSON())
    return route.fulfill({ json: stage })
  })
  await page.goto(origin + '/#route')
  const card = page.getByRole('region', { name: 'Rückweg' })
  await card.getByRole('heading', { name: /Rückweg/ }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Etappe bearbeiten' }).click()
  const form = card.getByRole('form', { name: 'Etappe bearbeiten' })
  await form.getByLabel('Name', { exact: true }).fill('Küste')
  await card.getByRole('button', { name: 'Rückweg nach oben' }).click()
  await card.getByText('Etappe 1 von 2').waitFor()
  await form.getByRole('button', { name: 'Etappe speichern' }).click()
  await page.getByRole('region', { name: 'Küste' }).waitFor()
  assert.deepEqual(data.stages.map(stage => stage.name), ['Küste', 'Anreise'])
})

test('route reuses the saved place for an online match and protects a scheduled visit from accidental map taps', async t => {
  const { page, data } = await tripPage(t, 1360)
  const place = samplePlace()
  data.places = [place]
  const writes = []
  await page.route('**/api/geo/search**', route => route.fulfill({ json: { items: [
    { ...place, title: 'OSM-Name', category: 'Ort' },
  ] } }))
  await page.route('**/api/trips/1/visits', route => {
    writes.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  await page.goto(origin + '/#route')
  const map = page.locator('#route-map .rr-map-surface')
  const surface = await map.elementHandle()
  await page.getByRole('button', { name: 'Stopp hinzufügen' }).first().click()
  const editor = page.getByRole('region', { name: 'Zur Route hinzufügen' })
  await editor.getByRole('button', { name: 'Suche & Karte' }).click()
  const search = editor.getByLabel('Ort oder Adresse online suchen')
  await search.fill('Bergsee')
  await search.press('Enter')
  await editor.getByRole('button', { name: /OSM-Name/ }).click()
  await editor.getByText(place.title, { exact: true }).waitFor()
  await editor.getByLabel('Anreise', { exact: true }).fill('2026-07-02')
  await map.click({ position: { x: 110, y: 170 } })
  await editor.getByRole('button', { name: 'Besuch hinzufügen' }).click()
  await editor.waitFor({ state: 'hidden' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].place_id, place.id)
  assert.equal(writes[0].date, '2026-07-02')
  assert.equal(writes[0].place, undefined)
  assert.ok(await surface.evaluate(element => element.isConnected))
})

test('a visit without coordinates can be pinned directly on the route map', async t => {
  const { page, data } = await tripPage(t, 1360)
  stagedRoute(data)
  const stop = data.stops[1]
  const place = data.places[1]
  for (const item of [stop, place]) Object.assign(item, { lat: null, lon: null })
  await page.route('**/api/trips/1/places/22', route => {
    assert.equal(route.request().method(), 'PATCH')
    const fields = route.request().postDataJSON()
    Object.assign(place, fields)
    Object.assign(stop, fields)
    return route.fulfill({ json: place })
  })
  await page.goto(origin + '/#route')
  await page.getByRole('region', { name: 'Nordnorwegen' }).getByText('Nordkap', { exact: true }).click()
  await page.getByRole('button', { name: 'Position ergänzen' }).click()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await page.locator('.leaflet-container').count(), 1)
  await page.locator('#route-map .rr-map-surface').click({ position: { x: 185, y: 250 } })
  await page.getByRole('button', { name: 'Ort speichern' }).click()
  await page.locator('.rr-map-marker[title="Nordkap"]').waitFor()
  assert.ok(Number.isFinite(stop.lat) && Number.isFinite(stop.lon))
  assert.equal(stop.stage_id, 2)
  assert.equal(data.places.length, 2)
})

test('a place created from the notebook stays linked on return even if the image upload fails', async t => {
  const { page, data } = await tripPage(t, 1360)
  data.notebook.topics.push({ id: 1, trip_id: 1, title: 'Anreise', parent_id: null, position: 0 })
  data.notebook.notes.push({ id: 2, trip_id: 1, topic_id: 1, title: 'Tickets', body: 'Fähre', position: 0, revision: 1 })
  await page.route('**/api/trips/1/notebook/links/create-target', route => {
    const { source_type, source_id, target_type, fields } = route.request().postDataJSON()
    assert.deepEqual([source_type, source_id, target_type], ['note', 2, 'place'])
    const target = samplePlace(fields)
    const link = { id: 1, trip_id: 1, source_type, source_id, target_type: 'stop', target_id: target.id }
    data.places.push(target)
    data.notebook.links.push(link)
    return route.fulfill({ json: { target, link } })
  })
  await page.route('**/api/trips/1/places/21/image', route =>
    route.fulfill({ status: 422, json: { detail: 'Ungültiges Bild' } }))
  await page.goto(origin + '/#notebook/note/2/1')
  await page.getByRole('button', { name: 'Verknüpfen', exact: true }).click()
  await page.getByRole('button', { name: 'Ort anlegen' }).click()
  const editor = page.getByRole('region', { name: 'Ort anlegen' })
  await editor.getByLabel('Name', { exact: true }).fill('Hafen Nord')
  assert.equal(await page.getByRole('dialog').count(), 0)
  await editor.getByLabel('Titelbild hochladen').setInputFiles({
    name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken'),
  })
  await editor.getByRole('button', { name: 'Ort speichern' }).click()
  await editor.getByText(/Das Titelbild fehlt noch/).waitFor()
  await editor.getByRole('button', { name: 'Zurück zum Heft' }).click()
  await page.locator('.nb-link-chips').getByText(/Hafen Nord/).waitFor()
  assert.match(page.url(), /#notebook\/note\/2/)
  assert.equal(data.places.length, 1)
  assert.equal(data.notebook.links.length, 1)
})
