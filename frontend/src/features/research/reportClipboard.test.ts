import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyReport, reportClipboard } from './reportClipboard'

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'execCommand')
})

describe('complete response clipboard', () => {
  it('preserves long report paragraphs, tables, lists, Unicode without copying the source appendix', () => {
    const paragraphs = Array.from(
      { length: 200 },
      (_, index) => 'Paragraph ' + index + ': ' + 'Evidence with caf\u00e9 and \u03b1. '.repeat(30),
    )
    const markdown = [
      '# Findings',
      '**Strong** and *emphasized* text. See [inline evidence][inline].',
      ...paragraphs,
      '| Method | Result |\n| --- | --- |\n| OCR | Available |',
      '3. Review evidence\n4. Report limitations',
      '```python\nprint("hello")\n```',
      'FINAL PARAGRAPH',
      '## Sources',
      '[Primary evidence][ref]',
      '[ref]: https://example.org/evidence',
      '[inline]: https://example.org/inline',
    ].join('\n\n')
    const { text, html } = reportClipboard(markdown)
    expect(text.startsWith('Findings\n\nStrong and emphasized text.')).toBe(true)
    for (const paragraph of paragraphs) expect(text).toContain(paragraph.trim())
    expect(text).toContain('Method\tResult\nOCR\tAvailable')
    expect(text).toContain('3. Review evidence\n4. Report limitations')
    expect(text).toContain('print("hello")')
    expect(text).toContain('FINAL PARAGRAPH')
    expect(text.endsWith('FINAL PARAGRAPH')).toBe(true)
    expect(text).not.toContain('Primary evidence')
    expect(text).not.toContain('https://example.org/evidence')
    expect(text).not.toMatch(/^#{1,6} /m)
    expect(text).not.toContain('**Strong**')
    expect(html).toContain('<h1>Findings</h1>')
    expect(html).toContain('<strong>Strong</strong>')
    expect(html).toContain('<table>')
    expect(html).toContain('href="https://example.org/inline"')
  })

  it('excludes model HTML and executable URLs from rich clipboard content', () => {
    const { text, html } = reportClipboard(
      '# Safe\n\n<script>alert(1)</script>\n\n[Unsafe](javascript:alert(1))\n\n**<img src=x onerror=alert(1)>**',
    )
    expect(html).not.toMatch(/<script|<img|onerror|javascript:/i)
    expect(text).toContain('Safe')
    expect(text).toContain('Unsafe')
  })

  it('writes both formatted HTML and readable text', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write, writeText },
    })
    const item = vi.fn(function (this: { data: unknown }, data: unknown) {
      this.data = data
    })
    vi.stubGlobal('ClipboardItem', item)
    await copyReport('# Full answer\n\nLast paragraph.')
    const content = item.mock.calls[0][0] as Record<string, Promise<Blob>>
    expect(Object.keys(content)).toEqual(['text/plain', 'text/html'])
    expect((await content['text/plain']).size).toBeGreaterThan(0)
    expect((await content['text/html']).type).toBe('text/html')
    expect(write).toHaveBeenCalledTimes(1)
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back to complete plain text when rich clipboard writes fail', async () => {
    const write = vi.fn().mockRejectedValue(new Error('HTML unavailable'))
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write, writeText },
    })
    vi.stubGlobal('ClipboardItem', class {})
    await copyReport('# Answer\n\n**Final paragraph.**')
    expect(writeText).toHaveBeenCalledWith('Answer\n\nFinal paragraph.')
  })

  it('surfaces clipboard failure so the button cannot claim success', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockRejectedValue(new Error('Clipboard blocked')),
      },
    })
    await expect(copyReport('Full answer')).rejects.toThrow('Clipboard blocked')
  })
})

it('keeps explicit arXiv paper references linked in both clipboard formats', () => {
  const copied = reportClipboard('A finding [arXiv:2507.21046]. Another [arXiv:2507.21046v2].')
  expect(copied.text).toContain('arXiv:2507.21046 (https://arxiv.org/abs/2507.21046)')
  expect(copied.html).toContain('href="https://arxiv.org/abs/2507.21046v2"')
})

it('copies all text through the selection fallback and restores focus and selection', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: vi.fn().mockRejectedValue(new Error('Clipboard API blocked')),
    },
  })
  const button = document.createElement('button')
  const prior = document.createElement('p')
  prior.textContent = 'Keep this selection'
  document.body.append(button, prior)
  button.focus()
  const selection = window.getSelection()!
  const range = document.createRange()
  range.selectNodeContents(prior)
  selection.removeAllRanges()
  selection.addRange(range)
  const text = 'Full paragraph. '.repeat(20000) + 'FINAL PARAGRAPH'
  const command = vi.fn(() => {
    const field = document.activeElement as HTMLTextAreaElement
    expect(field.value).toBe(text)
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe(text.length)
    return true
  })
  Object.defineProperty(document, 'execCommand', { configurable: true, value: command })
  await copyReport(text)
  expect(command).toHaveBeenCalledWith('copy')
  expect(document.activeElement).toBe(button)
  expect(window.getSelection()!.toString()).toBe('Keep this selection')
  expect(document.querySelector('textarea')).toBeNull()
  button.remove()
  prior.remove()
})

it('removes footnote markers and footnote sections while preserving explicit inline source links', () => {
  const { text, html } = reportClipboard(
    'A finding[^1].\n\n[^1]: [Original evidence](https://example.org/paper)\n\n## Sources\n\n[Footer only](https://example.org/footer)',
  )
  expect(text).toContain('A finding Original evidence (https://example.org/paper).')
  expect(text).not.toMatch(/\[\^1\]|Footer only|Footnotes/)
  expect(html).not.toMatch(/footnote|fnref|#user-content/)
})
