import { z } from 'zod'

export const messageAttachmentSchema = z.object({ id: z.string().uuid(), filename: z.string() })
export type MessageAttachment = z.infer<typeof messageAttachmentSchema>
