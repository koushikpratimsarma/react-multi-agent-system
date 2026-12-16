import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from './api'

export type Attachment = {
  key: string
  filename: string
  status: 'uploading' | 'processing' | 'ready' | 'failed'
  documentId?: string
  error?: string | null
}

export function useAttachments(threadId?: string) {
  const [items, setItems] = useState<Attachment[]>([])
  const [error, setError] = useState('')
  const current = useRef(items)
  current.current = items
  const controllers = useRef(new Map<string, AbortController>())
  const version = useRef(0)
  const sentIds = useRef(new Set<string>())
  const [sentCount, setSentCount] = useState(0)
  const clear = useCallback(() => {
    version.current++
    controllers.current.forEach((controller) => controller.abort())
    controllers.current.clear()
    current.current = []
    sentIds.current.clear()
    setSentCount(0)
    setItems([])
    setError('')
  }, [])
  useEffect(
    () => () => {
      version.current++
      controllers.current.forEach((controller) => controller.abort())
    },
    [],
  )

  const refresh = useCallback(async () => {
    if (!threadId) return
    const generation = version.current
    try {
      const files = await api.list(threadId)
      if (generation !== version.current) return
      // Bound files belong to sent messages, never to the removable draft.
      files.forEach((file) => {
        if (file.status === 'failed') sentIds.current.delete(file.id)
        else sentIds.current.add(file.id)
      })
      setSentCount(sentIds.current.size)
    } catch (reason) {
      if (generation === version.current)
        setError(reason instanceof Error ? reason.message : 'Could not load attachments.')
    }
  }, [threadId])

  const consume = () => {
    const submitted = current.current.flatMap((item) =>
      item.status === 'ready' && item.documentId
        ? [{ id: item.documentId, filename: item.filename }]
        : [],
    )
    submitted.forEach((item) => sentIds.current.add(item.id))
    setSentCount(sentIds.current.size)
    current.current = []
    setItems([])
    setError('')
    return submitted
  }

  const add = async (files: FileList | File[]) => {
    setError('')
    const selected = Array.from(files)
    if (sentIds.current.size + current.current.length + selected.length > 5) {
      setError('Attach up to five files per conversation.')
      return
    }
    const invalid = selected.find(
      (file) =>
        file.size === 0 ||
        file.size > 5 * 1024 * 1024 ||
        !/\.(pdf|docx|png|jpe?g)$/i.test(file.name),
    )
    if (invalid) {
      setError('Use PDF, DOCX, PNG or JPEG files, up to 5 MB each.')
      return
    }
    const generation = version.current
    const pending: Attachment[] = selected.map((file) => ({
      key: crypto.randomUUID(),
      filename: file.name,
      status: 'uploading',
    }))
    current.current = [...current.current, ...pending]
    setItems(current.current)
    await Promise.all(
      selected.map(async (file, index) => {
        const key = pending[index].key
        const controller = new AbortController()
        controllers.current.set(key, controller)
        const update = (patch: Partial<Attachment>) => {
          if (generation === version.current)
            setItems((previous) =>
              previous.map((item) => (item.key === key ? { ...item, ...patch } : item)),
            )
        }
        try {
          let document = await api.upload(file, controller.signal)
          update({ documentId: document.id, status: document.status, error: document.error })
          const deadline = Date.now() + 30 * 60 * 1000
          while (document.status === 'processing' && !controller.signal.aborted) {
            if (Date.now() > deadline)
              throw new Error('Processing is taking too long. Remove the file and upload again.')
            await new Promise<void>((resolve, reject) => {
              const stop = () => {
                clearTimeout(timer)
                reject(new DOMException('Aborted', 'AbortError'))
              }
              const timer = setTimeout(() => {
                controller.signal.removeEventListener('abort', stop)
                resolve()
              }, 1500)
              controller.signal.addEventListener('abort', stop, { once: true })
            })
            document = await api.status(document.id, controller.signal)
            update({ status: document.status, error: document.error })
          }
        } catch (reason) {
          if (!controller.signal.aborted)
            update({
              status: 'failed',
              error: reason instanceof Error ? reason.message : 'Upload failed.',
            })
        } finally {
          controllers.current.delete(key)
        }
      }),
    )
  }

  const remove = async (item: Attachment) => {
    if (
      !current.current.some((file) => file.key === item.key) ||
      (item.documentId && sentIds.current.has(item.documentId)) ||
      item.status === 'uploading' ||
      item.status === 'processing'
    )
      return
    try {
      if (item.documentId) await api.remove(item.documentId)
      setItems((previous) => previous.filter((file) => file.key !== item.key))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove the attachment.')
    }
  }

  return {
    items,
    error,
    add,
    remove,
    refresh,
    clear,
    consume,
    atLimit: sentCount + items.length >= 5,
    blocked: items.some((item) => item.status !== 'ready'),
    documentIds: items.flatMap((item) =>
      item.status === 'ready' && item.documentId ? [item.documentId] : [],
    ),
  }
}
