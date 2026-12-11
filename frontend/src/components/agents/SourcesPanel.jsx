
import { useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  FileText,
  Newspaper,
  GraduationCap,
  BookOpen,
} from 'lucide-react'

function SourcesPanel({ sources = [] }) {
  const [isExpanded, setIsExpanded] = useState(false)

  const validSources = sources.filter(
    (item) => item?.source?.url
  )

  if (!validSources.length) return null

  const sourceTypeConfig = {
    web: {
      label: 'Web',
      icon: Globe,
      style: 'text-blue-400 bg-blue-500/10',
    },
    paper: {
      label: 'Research Paper',
      icon: GraduationCap,
      style: 'text-purple-400 bg-purple-500/10',
    },
    pdf: {
      label: 'PDF',
      icon: FileText,
      style: 'text-orange-400 bg-orange-500/10',
    },
    news: {
      label: 'News',
      icon: Newspaper,
      style: 'text-cyan-400 bg-cyan-500/10',
    },
    arxiv: {
      label: 'ArXiv',
      icon: BookOpen,
      style: 'text-purple-400 bg-purple-500/10',
    },
  }

  const getDomain = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return url
    }
  }

  const sourceCounts = validSources.reduce((counts, item) => {
    const type = item.source.source_type || 'web'
    counts[type] = (counts[type] || 0) + 1
    return counts
  }, {})

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-gray-700/80 bg-gray-900/70">
      {/* Header */}
      <button
        type="button"
        onClick={() => setIsExpanded((previous) => !previous)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-800/60"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10">
            <BookOpen size={17} className="text-blue-400" />
          </div>

          <div>
            <p className="text-sm font-semibold text-gray-200">
              Sources
            </p>

            <p className="text-xs text-gray-500">
              {validSources.length} reference
              {validSources.length !== 1 ? 's' : ''} retrieved
            </p>
          </div>
        </div>

        {isExpanded ? (
          <ChevronDown size={18} className="shrink-0 text-gray-400" />
        ) : (
          <ChevronRight size={18} className="shrink-0 text-gray-400" />
        )}
      </button>

      {/* Source Type Summary */}
      {isExpanded && (
        <div className="border-t border-gray-700/70 p-4">
          <div className="mb-4 flex flex-wrap gap-2">
            {Object.entries(sourceCounts).map(([type, count]) => {
              const config = sourceTypeConfig[type] || {
                label: type,
                icon: FileText,
                style: 'text-gray-400 bg-gray-700/50',
              }

              const Icon = config.icon

              return (
                <span
                  key={type}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${config.style}`}
                >
                  <Icon size={13} />
                  {config.label}: {count}
                </span>
              )
            })}
          </div>

          {/* Source Cards */}
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {validSources.map((item, index) => {
              const source = item.source
              const type = source.source_type || 'web'

              const config = sourceTypeConfig[type] || {
                label: 'Source',
                icon: FileText,
                style: 'text-gray-400 bg-gray-700/50',
              }

              const Icon = config.icon
              const domain = getDomain(source.url)

              return (
                <a
                  key={`${source.url}-${index}`}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group/card block rounded-lg border border-gray-700/70 bg-gray-800/50 p-3 transition hover:border-blue-500/40 hover:bg-gray-800"
                >
                  <div className="flex items-start gap-3">
                    <div className={`mt-0.5 rounded-md p-2 ${config.style}`}>
                      <Icon size={15} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="break-words text-sm font-medium leading-5 text-gray-200 transition group-hover/card:text-blue-400">
                          {source.title || 'Untitled Source'}
                        </p>

                        <ExternalLink
                          size={14}
                          className="mt-0.5 shrink-0 text-gray-500 transition group-hover/card:text-blue-400"
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-gray-500">
                          {domain}
                        </span>

                        <span className="rounded-full bg-gray-700/70 px-2 py-0.5 text-[10px] text-gray-400">
                          {config.label}
                        </span>
                      </div>

                      {source.description && (
                        <p className="mt-2 line-clamp-2 text-xs leading-5 text-gray-400">
                          {source.description}
                        </p>
                      )}
                    </div>
                  </div>
                </a>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export default SourcesPanel
