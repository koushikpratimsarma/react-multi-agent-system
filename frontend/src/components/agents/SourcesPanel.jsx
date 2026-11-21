
function SourcesPanel({ sources = [] }) {
  if (!sources.length) return null

  const sourceTypeLabels = {
    web: 'Web',
    paper: 'Research Paper',
    pdf: 'PDF',
    news: 'News',
  }

  return (
    <details className="group mb-3 rounded-lg border border-gray-700">
      <summary className="flex cursor-pointer list-none items-center justify-between p-3 text-sm font-semibold text-gray-300">
        <span>Retrieved Sources ({sources.length})</span>

        <span className="text-gray-400 transition-transform duration-200 group-open:rotate-180">
          ▼
        </span>
      </summary>

      <div className="max-h-64 space-y-2 overflow-y-auto border-t border-gray-700 p-3">
        {sources.map((item, index) => {
          const source = item.source || {}

          let domain = ''

          try {
            domain = new URL(source.url).hostname.replace(/^www\./, '')
          } catch {
            domain = source.url || ''
          }

          if (!source.url) return null

          return (
            <a
              key={`${source.url}-${index}`}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-md bg-gray-800 p-3 hover:bg-gray-700"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-blue-400">
                  {source.title || 'Untitled Source'}
                </p>

                <span className="shrink-0 rounded-full bg-gray-700 px-2 py-1 text-xs text-gray-300">
                  {sourceTypeLabels[source.source_type] || 'Source'}
                </span>
              </div>

              <p className="mt-2 text-xs text-gray-400">
                {domain}
              </p>
            </a>
          )
        })}
      </div>
    </details>
  )
}

export default SourcesPanel
