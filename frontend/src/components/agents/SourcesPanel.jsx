import { useId, useState } from 'react'
import { ArrowUpRight, ChevronDown, FileText, Globe, GraduationCap, Newspaper } from 'lucide-react'
import { getSources } from './activityModel'

const types = {
  web: { label: 'Web', icon: Globe }, paper: { label: 'Paper', icon: GraduationCap },
  arxiv: { label: 'Paper', icon: GraduationCap }, pdf: { label: 'PDF', icon: FileText },
  news: { label: 'News', icon: Newspaper },
}

function sourceDate(value) {
  if (!value || /^(not available|unknown|n\/a)$/i.test(value)) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function SourcesPanel({ sources = [], embedded = false }) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const records = getSources(sources)
  if (!records.length) return null

  const list = <ol className="research-source-list" aria-label="Sources found">
    {records.map((source, index) => {
      const type = types[source.source_type] || types.web
      const Icon = type.icon
      const date = sourceDate(source.published_date)
      const title = !source.title || /^(no title|untitled source)$/i.test(source.title) ? source.domain : source.title
      return <li key={source.url}>
        <a className="research-source-card" href={source.url} target="_blank" rel="noopener noreferrer">
          <span className="research-source-index">{String(index + 1).padStart(2, '0')}</span>
          <span className="research-source-body">
            <span className="research-source-domain"><Icon size={12} aria-hidden="true" />{source.domain}<span className="research-source-type">{type.label}</span></span>
            <span className="research-source-title">{title}</span>
            {source.description && <span className="research-source-description">{source.description}</span>}
            {date && <span className="research-source-date">Published {date}</span>}
          </span>
          <ArrowUpRight size={15} className="research-source-arrow" aria-hidden="true" />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </li>
    })}
  </ol>

  if (embedded) return list

  return <section className="research-sources" aria-label="Sources">
    <button className="research-sources-toggle" type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded((value) => !value)}>
      <Globe size={15} aria-hidden="true" /><span>Sources</span><span className="research-sources-count">{records.length}</span>
      <ChevronDown size={15} className={expanded ? 'is-open' : ''} aria-hidden="true" />
    </button>
    {expanded && <div id={id}>{list}</div>}
  </section>
}

export default SourcesPanel
