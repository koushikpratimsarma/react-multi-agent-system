import { lazy, memo, Suspense, useCallback } from 'react'
import { MessageAttachments } from '../attachments/MessageAttachments'
import { ChatActivity } from './ChatActivity'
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
  return (
    <section className="previous-turn">
      <div className="user-message">
        <MessageAttachments items={state.attachments} />
        <p>{state.query}</p>
      </div>
      <ChatActivity
        state={state}
        now={state.endedAt ?? 0}
        elapsed={Math.max(0, (state.endedAt ?? 0) - (state.startedAt ?? 0))}
        onSource={onSource}
        onInspect={onInspect}
      />
      <Suspense fallback={null}>
        <Report state={state} chat={chat} onSource={onSource} />
      </Suspense>
    </section>
  )
})
