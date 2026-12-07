import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server
let Markdown

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  Markdown = (await server.ssrLoadModule('/src/MarkdownDocument.tsx')).default
})

after(async () => { await server?.close() })

function render(text, props = {}) {
  return renderToStaticMarkup(createElement(Markdown, { text, ...props }))
}

test('GFM tables retain alignment, inline formatting and escaped pipes', () => {
  const html = render([
    '| Etappe | Preis |',
    '| :--- | ---: |',
    '| Hinfahrt \\| Rückfahrt | **24 €** |',
  ].join('\n'))

  assert.match(html, /<table>[\s\S]*<thead>[\s\S]*<tbody>/)
  assert.match(html, /<td[^>]*>Hinfahrt \| Rückfahrt<\/td>/)
  assert.match(html, /<td[^>]*text-align:right[^>]*><strong>24 €<\/strong><\/td>/)
})

test('quoted and nested tasks are editable only with an active change handler', () => {
  const markdown = [
    '> 1. [ ] Fähre buchen',
    '>    - [x] Kabine wählen',
    '',
    '```md',
    '> 1. [ ] Fähre buchen',
    '```',
  ].join('\r\n')

  const readOnly = render(markdown)
  assert.match(readOnly, /<blockquote>[\s\S]*<ol[^>]*>[\s\S]*<ul[^>]*>/)
  assert.match(readOnly, /<pre><code[^>]*>&gt; 1\. \[ \] Fähre buchen\s*<\/code><\/pre>/)

  const onTaskChange = () => {}
  for (const [html, disabled] of [
    [readOnly, true],
    [render(markdown, { onTaskChange }), false],
    [render(markdown, { onTaskChange, busy: true }), true],
  ]) {
    const checkboxes = html.match(/<input\b[^>]*type="checkbox"[^>]*>/g) ?? []
    assert.equal(checkboxes.length, 2)
    assert.deepEqual(checkboxes.map(input => /\bchecked=/.test(input)), [false, true])
    assert.deepEqual(checkboxes.map(input => /\bdisabled=/.test(input)), [disabled, disabled])
  }
})
