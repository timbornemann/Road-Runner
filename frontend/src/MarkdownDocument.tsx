import { createContext, memo, useContext, useId, type MouseEvent } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import GithubSlugger from 'github-slugger'
import { toString } from 'hast-util-to-string'
import { visit } from 'unist-util-visit'
import type { Element, Root } from 'hast'
import type { Plugin } from 'unified'
import { targetPages } from './NotebookNavigation'
import type { MarkdownProps } from './Markdown'
import './markdown.css'

// GFM creates the checkbox in the first paragraph (or directly in a tight list item).
// Its list item's source position starts at the actual list marker, including inside quotes.
function labelTask(item: Element, source: string) {
  const start = item.position?.start.offset
  if (start === undefined) return
  const first = item.children.find(child => child.type === 'element')
  const children = first?.tagName === 'p' ? first.children : item.children
  const checkbox = children[0]
  if (checkbox?.type !== 'element' || checkbox.tagName !== 'input') return
  const marker = source.indexOf('[', start)
  if (marker < 0 || !/^\[[ xX]\]$/.test(source.slice(marker, marker + 3))) return
  checkbox.properties.dataTaskOffset = marker + 1
  // Keep nested lists and continuation blocks outside the clickable label.
  const block = children.findIndex(child => child.type === 'element' &&
    /^(?:p|ul|ol|blockquote|pre|table|h[1-6]|hr)$/.test(child.tagName))
  const count = block < 0 ? children.length : block
  const content = children.slice(1, count)
  children.splice(0, count, {
    type: 'element', tagName: 'label', properties: { className: ['rr-md-task'] },
    children: [checkbox, { type: 'element', tagName: 'span', properties: {}, children: content }],
  })
}

const prepareDocument: Plugin<[string], Root> = (scope) => (tree, file) => {
  const slugs = new GithubSlugger()
  const source = file.toString()
  visit(tree, (node, index, parent) => {
    // Allow the common table-cell line break while leaving all other raw HTML inert.
    if (node.type === 'raw' && /^<br\s*\/?\s*>$/i.test(node.value.trim()) && parent && index !== undefined) {
      parent.children[index] = { type: 'element', tagName: 'br', properties: {}, children: [] }
    }
    if (node.type !== 'element') return
    const props = node.properties
    if (node.tagName === 'li' && Array.isArray(props.className) && props.className.includes('task-list-item')) {
      labelTask(node, source)
    }
    if (/^h[1-6]$/.test(node.tagName)) {
      props.id = props.id === 'footnote-label' ? scope + 'footnotes' : scope + 'heading-' + slugs.slug(toString(node))
    }
    if (props.id && node.tagName !== 'a') props.tabIndex = -1
    if (props.dataFootnoteRef) props.ariaDescribedBy = [scope + 'footnotes']
  })
}

const appPages = new Set<string>(['overview', ...Object.values(targetPages)])
const DocumentContext = createContext<MarkdownProps & { scope: string }>({ text: '', scope: '' })

function followAnchor(event: MouseEvent<HTMLAnchorElement>, href: string, scope: string, isFootnote: boolean) {
  // The application also uses location hashes. Only scroll locally for Markdown anchors.
  let name = href.slice(1)
  if (!isFootnote) {
    try {
      name = decodeURIComponent(name)
    } catch {
      event.preventDefault()
      return
    }
  }
  const target = document.getElementById(isFootnote ? name : scope + 'heading-' + name)
  if (!target && !isFootnote && appPages.has(name.split('/')[0])) return
  event.preventDefault()
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'nearest' })
}

const elements: Components = {
  table: ({ children }) => (
    <div className="rr-md-table" role="region" aria-label="Markdown-Tabelle" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  img: ({ src, alt, title }) => src
    ? <img src={src} alt={alt ?? ''} title={title} loading="lazy" decoding="async" />
    : <span>{alt}</span>,
  a: function MarkdownLink({ node, href, children, ...props }) {
    const { scope } = useContext(DocumentContext)
    if (!href) return <span>{children}</span>
    const isFootnote = node?.properties.dataFootnoteRef !== undefined ||
      node?.properties.dataFootnoteBackref !== undefined
    return href.startsWith('#')
      ? <a {...props} href={href} onClick={e => followAnchor(e, href, scope, isFootnote)}>{children}</a>
      : <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
  },
  input: function MarkdownCheckbox({ node, checked }) {
    const { text, onTaskChange, busy } = useContext(DocumentContext)
    const offset = node?.properties.dataTaskOffset
    return (
      <input type="checkbox" checked={!!checked} disabled={busy || !onTaskChange || typeof offset !== 'number'}
        onChange={() => {
          if (typeof offset === 'number') {
            onTaskChange?.(text.slice(0, offset) + (checked ? ' ' : 'x') + text.slice(offset + 1))
          }
        }} />
    )
  },
}

function MarkdownDocument({ text, className = '', onTaskChange, busy = false }: MarkdownProps) {
  const scope = 'rr-md-' + useId() + '-'
  return (
    <DocumentContext.Provider value={{ scope, text, onTaskChange, busy }}>
      <div className={'rr-markdown ' + className}>
        <ReactMarkdown
          skipHtml
          remarkPlugins={[remarkGfm, remarkBreaks]}
          remarkRehypeOptions={{
            clobberPrefix: scope,
            footnoteLabel: 'Fußnoten',
            footnoteBackLabel: (index, reuseIndex) =>
              'Zurück zu Verweis ' + (index + 1) + (reuseIndex > 1 ? ' (Stelle ' + reuseIndex + ')' : ''),
          }}
          rehypePlugins={[[prepareDocument, scope]]}
          components={elements}
        >{text}</ReactMarkdown>
      </div>
    </DocumentContext.Provider>
  )
}

export default memo(MarkdownDocument)
