import { useMemo, useState } from 'react'
import {
  BookOpen,
  Circle,
  LogOut,
  PanelLeftClose,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { type RunState } from './model'
import { type Session } from './useResearch'
import { VirtualList } from './VirtualList'
import { DeleteConversation } from './DeleteConversation'
function dateGroup(value?: string) {
  if (!value) return 'Saved sessions'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Saved sessions'
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const week = new Date(today)
  week.setDate(week.getDate() - 7)
  if (date >= today) return 'Today'
  if (date >= yesterday) return 'Yesterday'
  if (date >= week) return 'Previous 7 days'
  return 'Earlier'
}
export function Sidebar({
  sessions,
  runs,
  selectedId,
  onSelect,
  onNew,
  onCollapse,
  username,
  onLogout,
  historyLoading,
  historyError,
  onReload,
  mock,
  newLabel,
  onDelete,
}: {
  sessions: Session[]
  runs: Record<string, RunState>
  selectedId: string
  onSelect: (session: Session) => void
  onNew: () => void
  onCollapse: () => void
  username: string
  onLogout: () => void
  historyLoading: boolean
  historyError: string
  onReload: () => void
  mock: boolean
  newLabel: string
  onDelete: (session: Session) => Promise<void>
}) {
  const [search, setSearch] = useState('')
  const [deleting, setDeleting] = useState<Session | null>(null)
  const groups = useMemo(() => {
    const map = new Map<string, Session[]>()
    const filtered = sessions
      .filter((s) => s.title.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0))
    for (const session of filtered) {
      const group = dateGroup(session.createdAt)
      map.set(group, [...(map.get(group) ?? []), session])
    }
    return [...map.entries()]
  }, [sessions, search])
  return (
    <aside className="session-pane" aria-label="Research sessions">
      <div className="brand">
        <span className="brand-symbol">
          <Sparkles size={18} />
        </span>
        Research
        <button className="icon-button" aria-label="Collapse sessions" onClick={onCollapse}>
          <PanelLeftClose size={17} />
        </button>
      </div>
      <button className="primary new-research" onClick={onNew}>
        <Plus size={16} /> {newLabel}
        <span className="keyboard-hint">N</span>
      </button>
      <label className="search-field">
        <Search size={15} />
        <input
          placeholder="Search sessions"
          aria-label="Search sessions"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <kbd>/</kbd>
      </label>
      <div className="sessions-list">
        {historyLoading ? (
          <div aria-label="Loading sessions">
            <div className="skeleton" />
            <div className="skeleton short" />
            <div className="skeleton" />
          </div>
        ) : groups.length ? (
          groups.map(([group, items]) => (
            <section key={group}>
              <h2 className="eyebrow">{group}</h2>
              <VirtualList
                items={items}
                estimate={54}
                itemKey={(session) => session.id}
                label={group + ' research sessions'}
                render={(session) => (
                  <div className="session-row">
                    <button
                      className={'session-item' + (selectedId === session.id ? ' active' : '')}
                      onClick={() => onSelect(session)}
                      aria-current={selectedId === session.id ? 'page' : undefined}
                      title={session.title}
                    >
                      <BookOpen size={14} />
                      <span>{session.title}</span>
                      {runs[session.id]?.status === 'running' && (
                        <Circle className="session-live" size={7} />
                      )}
                    </button>
                    <button
                      className="icon-button session-delete"
                      aria-label={'Delete ' + session.title}
                      onClick={() => setDeleting(session)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              />
            </section>
          ))
        ) : (
          <p className="sidebar-empty">
            {search
              ? 'No sessions match your search.'
              : 'Your research starts here. Every session keeps its trail of evidence.'}
          </p>
        )}
        {historyError && (
          <div className="history-error" role="alert">
            <p>{historyError}</p>
            <button className="text-button" onClick={onReload}>
              Retry history
            </button>
          </div>
        )}
      </div>
      <DeleteConversation
        session={deleting}
        onClose={() => setDeleting(null)}
        onDelete={onDelete}
      />
      <div className="account-row">
        <span className="avatar">{username.slice(0, 1).toUpperCase()}</span>
        <div>
          <strong>{username}</strong>
          <small>{mock ? 'Mock replay workspace' : 'Research workspace'}</small>
        </div>
        {!mock && (
          <button className="icon-button" aria-label="Sign out" onClick={onLogout}>
            <LogOut size={16} />
          </button>
        )}
      </div>
    </aside>
  )
}
