import { lazy, memo, Suspense, useCallback } from 'react'
import { ChatActivity, ChatMetrics } from './ChatActivity'
import type { RunState } from './model'
const Report = lazy(() => import('./Report'))

export const PastTurn = memo(function PastTurn({
  state,
  chat,
  onEvidence,
}: {
  state: RunState
  chat: boolean
  onEvidence: (run: string, kind: 'sources' | 'activity', id: string, citation?: number) => void
}) {
  const onSource = useCallback(
    (id: string, citation?: number) => onEvidence(state.id, 'sources', id, citation),
    [state.id, onEvidence],
  )
  const onInspect = useCallback(
    (id: string) => onEvidence(state.id, 'activity', id),
    [state.id, onEvidence],
  )
  const elapsed = Math.max(0, (state.endedAt ?? state.startedAt ?? 0) - (state.startedAt ?? 0))
  return (
    <section className="previous-turn">
      <p className="previous-question">{state.query}</p>
      <ChatActivity
        state={state}
        now={state.endedAt ?? 0}
        elapsed={elapsed}
        onSource={onSource}
        onInspect={onInspect}
      />
      <Suspense fallback={<div className="skeleton" />}>
        <Report state={state} chat={chat} onSource={onSource} />
      </Suspense>
      <ChatMetrics state={state} elapsed={elapsed} />
    </section>
  )
})
