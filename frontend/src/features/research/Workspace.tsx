import {
  lazy,
  Profiler,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  ArrowDown,
  FlaskConical,
  Moon,
  PanelLeft,
  PanelRight,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { Sidebar } from './Sidebar'
import { Sources } from './Sources'
import { PhaseStepper, PlanCard, Timeline } from './Timeline'
import { MobilePane, PaneBoundary } from './primitives'
import { NewResearch } from './NewResearch'
import { RunHeader } from './RunHeader'
import { RunNotices } from './RunNotices'
import { ModeSwitcher } from './ModeSwitcher'
import { useResearch } from './useResearch'
const Report = lazy(() => import('./Report'))
function preference(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
export default function Workspace({
  mode,
  owner,
  username,
  onLogout,
}: {
  mode: 'live' | 'mock'
  owner: string
  username: string
  onLogout: () => void
}) {
  const research = useResearch(mode, owner),
    { state, selectedId } = research
  const [theme, setTheme] = useState(() =>
    preference(
      'research-theme',
      matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    ),
  )
  const [sidebarOpen, setSidebarOpen] = useState(true),
    [sourcesOpen, setSourcesOpen] = useState(true)
  const [mobileSidebar, setMobileSidebar] = useState(false),
    [mobileSources, setMobileSources] = useState(false)
  const [tab, setTab] = useState<'sources' | 'activity'>('sources')
  const [selection, setSelection] = useState<{
    run: string
    source?: string
    tool?: string
    citation?: number
  }>({ run: '' })
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('query') ?? '')
  const [speed, setSpeed] = useState(
    () => Number(new URLSearchParams(location.search).get('speed')) || 1,
  )
  const [scenario, setScenario] = useState('complete')
  const [now, setNow] = useState(Date.now()),
    [jumpVisible, setJumpVisible] = useState(false)
  const scroll = useRef<HTMLDivElement>(null),
    sticking = useRef(true),
    textarea = useRef<HTMLTextAreaElement>(null)
  const mock = mode === 'mock',
    active = ['running', 'awaiting_approval'].includes(state.status)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('research-theme', theme)
    } catch {
      /* Theme remains active for this tab. */
    }
  }, [theme])
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  useLayoutEffect(() => {
    if (sticking.current && scroll.current && active)
      scroll.current.scrollTop = scroll.current.scrollHeight
  }, [state.events.length, active])
  const resetResearch = research.newResearch
  const newResearch = useCallback(() => {
    resetResearch()
    setMobileSidebar(false)
    sticking.current = true
    setQuery('')
    setTimeout(() => textarea.current?.focus(), 0)
  }, [resetResearch])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      )
        return
      if (event.key === 'n') {
        event.preventDefault()
        newResearch()
      }
      if (event.key === '/') {
        event.preventDefault()
        const input = document.querySelector<HTMLInputElement>('.session-pane input')
        input?.focus()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [newResearch])
  const onSource = useCallback(
    (id: string, citation?: number) => {
      sticking.current = false
      setSelection((previous) => ({ ...previous, run: selectedId, source: id, citation }))
      setTab('sources')
      setSourcesOpen(true)
      if (matchMedia('(max-width: 767px)').matches) setMobileSources(true)
    },
    [selectedId],
  )
  const onInspect = useCallback(
    (id: string) => {
      sticking.current = false
      setSelection((previous) => ({ ...previous, run: selectedId, tool: id }))
      setTab('activity')
      setSourcesOpen(true)
      if (matchMedia('(max-width: 767px)').matches) setMobileSources(true)
    },
    [selectedId],
  )
  function submit(event: FormEvent) {
    event.preventDefault()
    const text = query.trim()
    if (!text) return
    sticking.current = true
    research.start(text, { speed, cancelScenario: scenario === 'cancel' })
    setQuery('')
  }
  const tools = Object.values(state.tools)
  const clock = mock && state.events.length ? state.events[state.events.length - 1].at : now
  const elapsed =
    state.startedAt === undefined ? 0 : Math.max(0, (state.endedAt ?? clock) - state.startedAt)
  const selected =
    selection.run === selectedId
      ? selection
      : { source: undefined, tool: undefined, citation: undefined }
  const sidebarProps = {
    sessions: research.sessions,
    runs: research.runs,
    selectedId,
    onSelect: (session: Parameters<typeof research.select>[0]) => {
      sticking.current = false
      void research.select(session)
      setMobileSidebar(false)
    },
    onNew: newResearch,
    onCollapse: () => {
      setSidebarOpen(false)
      setMobileSidebar(false)
    },
    username,
    onLogout,
    historyLoading: research.historyLoading,
    historyError: research.historyError,
    onReload: () => void research.refreshHistory(),
    mock,
  }
  const sourceProps = {
    state,
    selectedSource: selected.source,
    selectedCitation: selected.citation,
    selectedTool: selected.tool,
    tab,
    onTab: setTab,
    onSource,
  }
  return (
    <div className="research-shell">
      <a className="skip-link" href="#research-main">
        Skip to research
      </a>
      {sidebarOpen && !mobileSidebar && (
        <PaneBoundary name="Sessions">
          <Sidebar {...sidebarProps} />
        </PaneBoundary>
      )}
      <main className="run-pane" id="research-main">
        <header className="workspace-bar">
          <div className="workspace-location">
            <button
              className={'icon-button sidebar-toggle' + (!sidebarOpen ? ' is-collapsed' : '')}
              aria-label="Open sessions"
              onClick={() => {
                if (matchMedia('(max-width: 1023px)').matches) setMobileSidebar(true)
                else setSidebarOpen(true)
              }}
            >
              <PanelLeft size={17} />
            </button>
            <span>Workspace</span>
            <span className="muted">/</span>
            <strong>Deep research</strong>
          </div>
          <div className="header-actions">
            <ModeSwitcher active="research" draft={query} />
            {mock && (
              <span className="badge mock-badge">
                <FlaskConical size={12} />
                Mock replay
              </span>
            )}
            <button
              className="icon-button"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="icon-button"
              aria-label="Toggle evidence panel"
              aria-expanded={sourcesOpen}
              onClick={() => {
                if (matchMedia('(max-width: 767px)').matches) setMobileSources(true)
                else setSourcesOpen((value) => !value)
              }}
            >
              <PanelRight size={17} />
            </button>
          </div>
        </header>
        {mock && (
          <div className="mock-banner">
            <FlaskConical size={13} />
            <span>Illustrative fixture · no live searches · {speed}× playback</span>
            <span className="mock-duration">3-minute research run</span>
          </div>
        )}
        <div
          className="run-scroll"
          ref={scroll}
          onScroll={(event) => {
            const el = event.currentTarget
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 100
            sticking.current = near
            setJumpVisible(!near)
          }}
        >
          <div className="run-content">
            {research.storageWarning && (
              <div className="notice warning" role="status">
                {research.storageWarning}
              </div>
            )}
            {!selectedId ? (
              <NewResearch
                query={query}
                setQuery={setQuery}
                submit={submit}
                textarea={textarea}
                mock={mock}
                speed={speed}
                setSpeed={setSpeed}
                scenario={scenario}
                setScenario={setScenario}
              />
            ) : (
              <>
                <RunHeader
                  state={state}
                  title={research.sessions.find((s) => s.id === selectedId)?.title ?? ''}
                  elapsed={elapsed}
                  active={active}
                  onCancel={() => research.cancel(selectedId)}
                  timeUnavailable={selectedId.startsWith('history:')}
                />
                <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                  {state.status === 'running'
                    ? state.phase +
                      '. ' +
                      tools.filter((t) => t.status === 'running').length +
                      ' tools running. ' +
                      state.sourceOrder.length +
                      ' sources found.'
                    : state.status.replaceAll('_', ' ')}
                </div>
                <RunNotices
                  state={state}
                  elapsed={elapsed}
                  onResume={() => research.resume(selectedId)}
                  onRetry={() => research.start(state.query, { speed })}
                  onReload={() => {
                    const session = research.sessions.find((item) => item.id === selectedId)
                    if (session) void research.select(session)
                  }}
                />
                <PaneBoundary key={selectedId + ':timeline'} name="Activity">
                  <PhaseStepper state={state} />
                  <PlanCard
                    state={state}
                    onApprove={() => research.approve(selectedId, true)}
                    onReject={() => research.approve(selectedId, false)}
                  />
                  <Profiler
                    id="research-timeline"
                    onRender={(id, phase, actualDuration) => {
                      if (import.meta.env.DEV) {
                        const end = performance.now()
                        performance.measure('research-render', {
                          start: Math.max(0, end - actualDuration),
                          end,
                          detail: { id, phase, actualDuration },
                        })
                      }
                    }}
                  >
                    <Timeline state={state} now={clock} onInspect={onInspect} onSource={onSource} />
                  </Profiler>
                </PaneBoundary>
                <PaneBoundary key={selectedId + ':report'} name="Report">
                  <Suspense
                    fallback={
                      <div className="report-placeholder">
                        <div className="skeleton" />
                        <div className="skeleton short" />
                      </div>
                    }
                  >
                    <Report state={state} onSource={onSource} />
                  </Suspense>
                </PaneBoundary>
                <p className="run-footnote">
                  <ShieldCheck size={13} />
                  Check the original sources. Research can contain errors and evidence gaps.
                </p>
              </>
            )}
          </div>
        </div>
        {jumpVisible && selectedId && (
          <button
            className="jump-latest"
            onClick={() => {
              sticking.current = true
              scroll.current?.scrollTo({
                top: scroll.current.scrollHeight,
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                  ? 'instant'
                  : 'smooth',
              })
              setJumpVisible(false)
            }}
          >
            <ArrowDown size={13} />
            Jump to latest
          </button>
        )}
        <footer className="workspace-footer">
          <span>
            <ShieldCheck size={12} />
            Evidence over assumptions
          </span>
          <span>
            {selectedId
              ? state.status === 'running'
                ? 'Live activity · updates as received'
                : 'Research trail preserved'
              : 'Ready when curiosity strikes'}
          </span>
        </footer>
      </main>
      {sourcesOpen && !mobileSources && (
        <PaneBoundary name="Evidence">
          <Sources {...sourceProps} onClose={() => setSourcesOpen(false)} />
        </PaneBoundary>
      )}
      <MobilePane
        open={mobileSidebar}
        onOpenChange={setMobileSidebar}
        title="Research sessions"
        side="left"
      >
        <Sidebar {...sidebarProps} />
      </MobilePane>
      <MobilePane open={mobileSources} onOpenChange={setMobileSources} title="Sources & activity">
        <Sources {...sourceProps} />
      </MobilePane>
    </div>
  )
}
