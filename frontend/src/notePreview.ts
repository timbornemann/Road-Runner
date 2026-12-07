import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { NotebookNote } from './NotebookTypes'

const parser = unified().use(remarkParse).use(remarkGfm).freeze()
const previews = new WeakMap<NotebookNote, string>()
const sourceLimit = 2048
const previewLength = 150

function plainText(node: Nodes): string {
  switch (node.type) {
    case 'text':
    case 'code':
    case 'inlineCode':
      return node.value
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'break':
      return ' '
    case 'html':
      return /^<br\s*\/?\s*>$/i.test(node.value) ? ' ' : ''
    case 'footnoteDefinition':
      return ''
  }
  if (!('children' in node)) return ''
  const children = node.children.map(plainText).filter(Boolean)
  switch (node.type) {
    case 'tableRow':
      return children.join(', ')
    case 'root':
    case 'blockquote':
    case 'table':
    case 'list':
    case 'listItem':
      return children.join(' · ')
    default:
      return children.join('')
  }
}

export default function notePreview(note: NotebookNote): string {
  const cached = previews.get(note)
  if (cached !== undefined) return cached
  const source = note.body.slice(0, sourceLimit)
  const text = plainText(parser.parse(source)).replace(/\s+/g, ' ').trim()
  const characters = Array.from(text)
  const truncated = characters.length > previewLength || source.length < note.body.length
  const preview = text && truncated ? characters.slice(0, previewLength - 1).join('').trimEnd() + '…' : text
  previews.set(note, preview)
  return preview
}
