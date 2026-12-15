import { useState, type AnchorHTMLAttributes } from 'react'
import { getApiUrl } from '../../api/client'
import { original } from './api'

export function documentLink(href: string | undefined): { id: string; page: number } | undefined {
  if (!href) return
  try {
    const base = new URL(getApiUrl('/'), location.origin)
    const url = new URL(href, base)
    const match = url.pathname.match(/^\/api\/documents\/([0-9a-f-]{36})\/content$/i)
    if (url.origin !== base.origin || !match) return
    return { id: match[1], page: Math.max(1, Number(url.searchParams.get('page')) || 1) }
  } catch {
    return
  }
}

export function EvidenceLink({
  href,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const [error, setError] = useState('')
  const file = documentLink(href)
  return (
    <>
      <a
        {...props}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={
          file
            ? async (event) => {
                event.preventDefault()
                setError('')
                const tab = window.open('about:blank', '_blank')
                if (tab) tab.opener = null
                try {
                  const response = await original(file.id)
                  const url = URL.createObjectURL(await response.blob())
                  const destination = url + '#page=' + file.page
                  if (tab) tab.location.href = destination
                  else {
                    const link = document.createElement('a')
                    link.href = destination
                    link.download = decodeURIComponent(
                      response.headers.get('content-disposition')?.split("filename*=UTF-8''")[1] ||
                        'document',
                    )
                    link.click()
                  }
                  setTimeout(() => URL.revokeObjectURL(url), 60000)
                } catch {
                  tab?.close()
                  setError('Could not open the document. Sign in again or retry.')
                }
              }
            : undefined
        }
      >
        {children}
      </a>
      {error && (
        <span role="alert" className="error-text">
          {error}
        </span>
      )}
    </>
  )
}
