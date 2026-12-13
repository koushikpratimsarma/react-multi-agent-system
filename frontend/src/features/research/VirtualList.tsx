import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
function Position({ offset, children }: { offset: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.style.setProperty('transform', 'translateY(' + offset + 'px)')
  }, [offset])
  return (
    <div className="virtual-position" ref={ref}>
      {children}
    </div>
  )
}
export function VirtualList<T>({
  items,
  render,
  itemKey,
  label,
  estimate = 150,
  focusIndex,
  virtualize = false,
}: {
  items: T[]
  render: (item: T) => ReactNode
  itemKey: (item: T) => string
  label: string
  estimate?: number
  focusIndex?: number
  virtualize?: boolean
}) {
  const parent = useRef<HTMLDivElement>(null),
    spacer = useRef<HTMLDivElement>(null)
  const enabled = virtualize || items.length > 100
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => parent.current,
    estimateSize: () => estimate,
    getItemKey: (i) => itemKey(items[i]),
    overscan: 5,
    enabled,
  })
  const total = virtual.getTotalSize()
  useLayoutEffect(() => {
    spacer.current?.style.setProperty('height', total + 'px')
  }, [total])
  useLayoutEffect(() => {
    if (focusIndex !== undefined && focusIndex >= 0 && enabled)
      virtual.scrollToIndex(focusIndex, { align: 'center' })
  }, [focusIndex, enabled, virtual])
  if (!enabled)
    return (
      <div className="item-list" role="list" aria-label={label}>
        {items.map((item) => (
          <div role="listitem" key={itemKey(item)}>
            {render(item)}
          </div>
        ))}
      </div>
    )
  return (
    <div className="virtual-scroll" ref={parent} role="list" aria-label={label} tabIndex={0}>
      <div className="virtual-spacer" ref={spacer}>
        {virtual.getVirtualItems().map((row) => (
          <Position key={row.key} offset={row.start}>
            <div
              ref={virtual.measureElement}
              data-index={row.index}
              role="listitem"
              aria-posinset={row.index + 1}
              aria-setsize={items.length}
            >
              {render(items[row.index])}
            </div>
          </Position>
        ))}
      </div>
    </div>
  )
}
