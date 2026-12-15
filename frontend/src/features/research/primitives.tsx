import { Component, type ErrorInfo, type ReactNode, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, X } from 'lucide-react'
import * as Dialog from '@radix-ui/react-dialog'
export class PaneBoundary extends Component<
  { children: ReactNode; name: string },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    /* Pane stays recoverable without leaking model data to logs. */
  }
  render() {
    if (this.state.failed)
      return (
        <div className="notice error" role="alert">
          <AlertTriangle size={18} />
          <div>
            <strong>{this.props.name} could not be displayed.</strong>
            <p>Your research is still available.</p>
            <button className="secondary" onClick={() => this.setState({ failed: false })}>
              Reload this pane
            </button>
          </div>
        </div>
      )
    return this.props.children
  }
}
export function CopyButton({
  text,
  label = 'Copy',
  compact = false,
  disabled = false,
  onCopy,
}: {
  text: string
  label?: string
  compact?: boolean
  disabled?: boolean
  onCopy?: () => Promise<void>
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(resetTimer.current), [])
  const copy = async () => {
    clearTimeout(resetTimer.current)
    try {
      if (onCopy) await onCopy()
      else await navigator.clipboard.writeText(text)
      setState('copied')
      resetTimer.current = setTimeout(() => setState('idle'), 2000)
    } catch {
      setState('error')
    }
  }
  return (
    <button
      className={compact ? 'icon-button' : 'secondary'}
      onClick={copy}
      disabled={disabled}
      aria-label={
        state === 'copied'
          ? 'Copied'
          : state === 'error'
            ? 'Copy unavailable, select text manually'
            : label
      }
      title={
        disabled
          ? 'Copy is available when the response finishes.'
          : state === 'error'
            ? 'Clipboard unavailable. Select the text to copy it.'
            : label
      }
    >
      {state === 'copied' ? <Check size={15} /> : <Copy size={15} />}{' '}
      {!compact &&
        (state === 'copied' ? 'Copied' : state === 'error' ? 'Select text to copy' : label)}
    </button>
  )
}
export function MobilePane({
  open,
  onOpenChange,
  title,
  children,
  side = 'right',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  side?: 'right' | 'left'
}) {
  const returnFocus = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          onOpenAutoFocus={() => {
            returnFocus.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnFocus.current?.focus()
          }}
          className={'mobile-pane from-' + side}
        >
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close panel">
              <X size={18} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Inspect your research {side === 'left' ? 'sessions' : 'sources and activity'}. Escape
            closes this panel.
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
