
import { useState } from 'react'

function extractText(node) {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map(extractText).join('')
  }

  if (node?.props?.children) {
    return extractText(node.props.children)
  }

  return ''
}

function CodeBlock({ children }) {
  const [copied, setCopied] = useState(false)

  const codeText = extractText(children.props.children).trimEnd()

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(codeText)
      setCopied(true)

      setTimeout(() => {
        setCopied(false)
      }, 2000)
    } catch (error) {
      console.error('Failed to copy code:', error)
    }
  }

  return (
    <div className="relative group">
      <button
        onClick={handleCopy}
        className="absolute right-3 top-3 z-10 rounded-md border border-gray-600 bg-gray-800 px-3 py-1 text-xs text-gray-300 opacity-0 transition hover:bg-gray-700 group-hover:opacity-100"
      >
        {copied ? 'Copied!' : 'Copy'}
      </button>

      <pre>{children}</pre>
    </div>
  )
}

export default CodeBlock
