import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import type { Session } from './useResearch'
export function DeleteConversation({
  session,
  onClose,
  onDelete,
}: {
  session: Session | null
  onClose: () => void
  onDelete: (session: Session) => Promise<void>
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState('')
  return (
    <Dialog.Root
      open={!!session}
      onOpenChange={(open) => {
        if (!open && !pending) {
          setError('')
          onClose()
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="delete-dialog">
          <Dialog.Title>Delete conversation?</Dialog.Title>
          <Dialog.Description>
            This removes this conversation and its saved history. Active research will be stopped
            first.
          </Dialog.Description>
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          <div className="delete-actions">
            <Dialog.Close className="secondary" disabled={pending}>
              Keep conversation
            </Dialog.Close>
            <button
              className="secondary destructive"
              disabled={pending}
              onClick={async () => {
                if (!session) return
                setPending(true)
                setError('')
                try {
                  await onDelete(session)
                  onClose()
                } catch (reason: unknown) {
                  setError(
                    reason instanceof Error
                      ? reason.message
                      : 'Could not delete this conversation.',
                  )
                } finally {
                  setPending(false)
                }
              }}
            >
              {pending ? 'Deleting…' : 'Delete conversation'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
