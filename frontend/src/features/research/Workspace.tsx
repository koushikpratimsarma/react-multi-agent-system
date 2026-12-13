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
import { ArrowDown, FlaskConical, Moon, PanelLeft, PanelRight, Sun } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { Sources } from './Sources'
import { PhaseStepper, Timeline } from './Timeline'
import { ResearchPlan } from './ResearchControls'
import { Composer } from './Composer'
import { ChatActivity, ChatMetrics } from './ChatActivity'
import { PastTurn } from './PastTurn'
import { MobilePane, PaneBoundary } from './primitives'
import { NewResearch } from './NewResearch'
import { RunHeader } from './RunHeader'
import { RunNotices } from './RunNotices'
import { ModeSwitcher, type ConversationMode } from './ModeSwitcher'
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
  const [conversationMode, setConversationMode] = useState<ConversationMode>(() =>
    new URLSearchParams(location.search).get('view') === 'research' || mode === 'mock'
      ? 'research'
      : 'chat',
  )
  const selectedSession = research.sessions.find((session) => session.id === selectedId)
  const isResearch = selectedId
    ? selectedSession?.conversationMode !== 'chat'
    : conversationMode === 'research'
  const previousTurns = []
  let previousId = selectedSession?.previousId
  const visited = new Set<string>()
  while (previousId && !visited.has(previousId)) {
    visited.add(previousId)
    const turn = research.runs[previousId]
    if (turn) previousTurns.unshift(turn)
    previousId = research.sessions.find((session) => session.id === previousId)?.previousId
  }
  const [theme, setTheme] = useState(() =>
    preference(
      'research-theme',
      matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    ),
  )
  const [sidebarOpen, setSidebarOpen] = useState(true),
    [sourcesOpen, setSourcesOpen] = useState(conversationMode === 'research')
  const [mobileSidebar, setMobileSidebar] = useState(false),
    [mobileSources, setMobileSources] = useState(false)
  const [tab, setTab] = useState<'sources' | 'activity'>('sources')
  const [selection, setSelection] = useState<{
    run: string
    source?: string
    tool?: string
    citation?: number
  }>({ run: '' })
  useEffect(() => {
    setSelection({ run: selectedId })
  }, [selectedId])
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
  const onEvidence = useCallback(
    (run: string, kind: 'sources' | 'activity', id: string, citation?: number) => {
      sticking.current = false
      setSelection(kind === 'sources' ? { run, source: id, citation } : { run, tool: id })
      setTab(kind)
      setSourcesOpen(true)
      if (matchMedia('(max-width: 767px)').matches) setMobileSources(true)
    },
    [],
  )
  const onSource = useCallback(
    (id: string, citation?: number) => onEvidence(selectedId, 'sources', id, citation),
    [selectedId, onEvidence],
  )
  const onInspect = useCallback(
    (id: string) => onEvidence(selectedId, 'activity', id),
    [selectedId, onEvidence],
  )
  function submit(event: FormEvent) {
    event.preventDefault()
    const text = query.trim()
    if (!text || active) return
    sticking.current = true
    research.start(text, {
      speed,
      cancelScenario: scenario === 'cancel',
      conversationMode,
      previousId: selectedId || undefined,
      threadId: state.threadId,
    })
    setQuery('')
  }
  const tools = Object.values(state.tools)
  const clock = mock && state.events.length ? state.events[state.events.length - 1].at : now
  const elapsed =
    state.startedAt === undefined ? 0 : Math.max(0, (state.endedAt ?? clock) - state.startedAt)
  const sidebarProps = {
    sessions: research.sessions.filter(
      (session) => !research.sessions.some((next) => next.previousId === session.id),
    ),
    newLabel: conversationMode === 'chat' ? 'New chat' : 'New research',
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
    state: research.runs[selection.run] ?? state,
    selectedSource: selection.source,
    selectedCitation: selection.citation,
    selectedTool: selection.tool,
    tab,
    onTab: setTab,
    onSource: (id: string, citation?: number) =>
      setSelection((previous) => ({ ...previous, source: id, citation })),
  }
  return (
    <div className={'research-shell' + (!isResearch ? ' conversation-chat' : '')}>
      <a className="skip-link" href="#research-main">
        Skip to conversation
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
            <strong className="workspace-title">
              {selectedSession?.title ?? 'New conversation'}
            </strong>
          </div>
          <div className="header-actions">
            <ModeSwitcher
              active={conversationMode}
              onChange={(value) => {
                setConversationMode(value)
                const url = new URL(location.href)
                url.searchParams.set('view', value)
                history.replaceState(null, '', url)
              }}
            />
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
                conversationMode={conversationMode}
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
                {previousTurns.map((turn) => (
                  <PastTurn
                    key={turn.id}
                    state={turn}
                    chat={
                      research.sessions.find((session) => session.id === turn.id)
                        ?.conversationMode === 'chat'
                    }
                    onEvidence={onEvidence}
                  />
                ))}
                <RunHeader
                  chat={!isResearch}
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
                  chat={!isResearch}
                  state={state}
                  elapsed={elapsed}
                  onResume={() => research.resume(selectedId)}
                  onRetry={() =>
                    research.start(state.query, {
                      speed,
                      conversationMode: selectedSession?.conversationMode ?? 'research',
                    })
                  }
                  onReload={() => {
                    const session = research.sessions.find((item) => item.id === selectedId)
                    if (session) void research.select(session)
                  }}
                />
                <PaneBoundary key={selectedId + ':timeline'} name="Activity">
                  {isResearch && <PhaseStepper state={state} />}
                  {isResearch && (
                    <ResearchPlan
                      key={
                        selectedId +
                        ':' +
                        state.status +
                        ':' +
                        (state.status === 'awaiting_approval' ? state.plan.length : '')
                      }
                      state={state}
                      onApprove={(plan) => research.approve(selectedId, true, plan)}
                      onReject={() => research.approve(selectedId, false)}
                      onSteer={(question) => research.steer(selectedId, question)}
                    />
                  )}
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
                    {isResearch ? (
                      <Timeline
                        state={state}
                        now={clock}
                        onInspect={onInspect}
                        onSource={onSource}
                      />
                    ) : (
                      <ChatActivity
                        state={state}
                        elapsed={elapsed}
                        now={clock}
                        onInspect={onInspect}
                        onSource={onSource}
                      />
                    )}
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
                    <Report state={state} chat={!isResearch} onSource={onSource} />
                  </Suspense>
                </PaneBoundary>
                {!isResearch && <ChatMetrics state={state} elapsed={elapsed} />}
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
        {selectedId && (
          <Composer
            mode={conversationMode}
            value={query}
            onChange={setQuery}
            onSubmit={submit}
            disabled={active}
          />
        )}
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
