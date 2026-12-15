import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import { remarkSourceReferences } from './remarkSourceReferences'
import type { Nodes } from 'mdast'
import { splitResponse } from './reportContent'

// Render the complete response, independent of collapsed sources and visible UI controls.
export function reportClipboard(markdown: string) {
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkSourceReferences)
  const parsed = parser.parse(markdown)
  const bodyEnd = splitResponse(markdown).body.length
  // Keep reference definitions so inline links still resolve, without copying the source list.
  parsed.children = parsed.children.filter(
    (node) =>
      node.type === 'definition' ||
      node.type === 'footnoteDefinition' ||
      (node.position?.start.offset ?? 0) < bodyEnd,
  )
  const tree = parser.runSync(parsed)
  const definitions = new Map(
    tree.children
      .filter((node) => node.type === 'definition')
      .map((node) => [node.identifier.toLowerCase(), node.url]),
  )
  function render(node: Nodes): Node {
    if (node.type === 'text' || node.type === 'inlineCode') {
      if (node.type === 'text') return document.createTextNode(node.value)
      const code = document.createElement('code')
      code.textContent = node.value
      return code
    }
    if (node.type === 'html' || node.type === 'definition') return document.createTextNode('')
    if (node.type === 'image' || node.type === 'imageReference')
      return document.createTextNode(node.alt || '')
    if (node.type === 'code') {
      const pre = document.createElement('pre')
      const code = document.createElement('code')
      code.textContent = node.value
      pre.append(code)
      return pre
    }
    const tags: Record<string, string> = {
      paragraph: 'p',
      strong: 'strong',
      emphasis: 'em',
      delete: 'del',
      blockquote: 'blockquote',
      listItem: 'li',
      table: 'table',
      tableRow: 'tr',
      tableCell: 'td',
      break: 'br',
      thematicBreak: 'hr',
    }
    const tag =
      node.type === 'heading'
        ? 'h' + node.depth
        : node.type === 'list'
          ? node.ordered
            ? 'ol'
            : 'ul'
          : node.type === 'link' || node.type === 'linkReference'
            ? 'a'
            : tags[node.type] || 'div'
    const element = document.createElement(tag)
    if (node.type === 'list' && node.ordered && node.start)
      element.setAttribute('start', String(node.start))
    if (node.type === 'listItem' && node.checked !== null && node.checked !== undefined)
      element.append(document.createTextNode(node.checked ? '\u2611 ' : '\u2610 '))
    if (node.type === 'link' || node.type === 'linkReference') {
      const href = node.type === 'link' ? node.url : definitions.get(node.identifier.toLowerCase())
      // Never copy executable links or raw model HTML into another application.
      if (href && /^(https?:|mailto:)/i.test(href)) element.setAttribute('href', href)
    }
    if ('children' in node) for (const child of node.children) element.append(render(child))
    return element
  }
  const content = document.createElement('div')
  for (const child of tree.children) content.append(render(child))
  function plain(node: Node): string {
    if (!(node instanceof HTMLElement)) return node.textContent || ''
    if (node.tagName === 'BR') return '\n'
    if (node.tagName === 'HR') return '\n'
    if (node.tagName === 'PRE') return '\n\n' + node.textContent + '\n\n'
    if (node.tagName === 'OL' || node.tagName === 'UL') {
      const start = Number(node.getAttribute('start') || 1)
      return (
        '\n\n' +
        [...node.children]
          .map(
            (item, index) =>
              (node.tagName === 'OL' ? String(start + index) + '. ' : '\u2022 ') +
              plain(item).trim(),
          )
          .join('\n') +
        '\n\n'
      )
    }
    const text = [...node.childNodes].map(plain).join('')
    if (node.tagName === 'A') {
      const href = node.getAttribute('href')
      return href && text !== href ? text + ' (' + href + ')' : text
    }
    if (node.tagName === 'TR')
      return [...node.children].map((cell) => plain(cell).trim()).join('\t') + '\n'
    return /^(P|H[1-6]|BLOCKQUOTE|TABLE)$/.test(node.tagName) ? '\n\n' + text + '\n\n' : text
  }
  return {
    html: content.outerHTML,
    text: plain(content)
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  }
}

export async function copyReport(markdown: string) {
  // Start the clipboard request during the click, before parsing a large answer.
  const content = Promise.resolve().then(() => reportClipboard(markdown))
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': content.then(({ text }) => new Blob([text], { type: 'text/plain' })),
          'text/html': content.then(({ html }) => new Blob([html], { type: 'text/html' })),
        }),
      ])
      return
    } catch {
      // Some browsers allow plain text but reject rich clipboard content.
    }
  }
  const { text } = await content
  let failure: unknown = new Error('Clipboard unavailable')
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch (error) {
    failure = error
  }
  // Older browsers and restricted contexts may only support a copy selection.
  const previousFocus = document.activeElement
  const selection = window.getSelection()
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) =>
        selection.getRangeAt(index).cloneRange(),
      )
    : []
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.setAttribute('aria-hidden', 'true')
  field.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;'
  document.body.append(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, text.length)
    if (typeof document.execCommand === 'function' && document.execCommand('copy')) return
    throw failure
  } finally {
    field.remove()
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true })
    if (selection) {
      selection.removeAllRanges()
      for (const range of ranges) selection.addRange(range)
    }
  }
}
