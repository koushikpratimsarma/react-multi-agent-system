import { useState } from 'react'
function CopyResponse({ content }) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)

      setTimeout(() => {
        setCopied(false)
      }, 2000)
    } catch (error) {
      console.error('Failed to copy response:', error)
    }
  }

  return (
    <button
      onClick={handleCopy}
      className="mt-2 flex items-center gap-2 rounded-md px-2 py-1 text-xs text-gray-500 transition hover:bg-gray-800 hover:text-white"
      title="Copy response"
    >
      {copied ? (
        <>
          <span>✓</span>
          Copied!
        </>
      ) : (
        <>
          <span>▢</span>
          Copy
        </>
      )}
    </button>
  )
}
export default CopyResponse