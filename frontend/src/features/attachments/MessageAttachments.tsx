import { FileText } from 'lucide-react'
import { getApiUrl } from '../../api/client'
import { EvidenceLink } from './EvidenceLink'
import type { MessageAttachment } from './model'

export function MessageAttachments({ items }: { items: MessageAttachment[] }) {
  if (!items.length) return null
  return (
    <ul className="message-attachments" aria-label="Message attachments">
      {items.map((item) => (
        <li key={item.id}>
          <EvidenceLink
            href={getApiUrl('/api/documents/' + item.id + '/content')}
            aria-label={'Open ' + item.filename}
          >
            <FileText size={17} aria-hidden="true" />
            <span>{item.filename}</span>
          </EvidenceLink>
        </li>
      ))}
    </ul>
  )
}
