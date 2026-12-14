import type { RunState } from './model'
export function RunHeader({ state, title }: { state: RunState; title: string }) {
  return (
    <div className="user-message" data-run-status={state.status}>
      <p>{state.query || title}</p>
    </div>
  )
}
