/**
 * Delivery status notifications, from what inbound storage keeps: the delivery-status part is
 * inlined into `plain_body` by mailparser (message/global-delivery-status stays an attachment),
 * and the returned original (message/rfc822 or text/rfc822-headers) is an attachment in object
 * storage.
 *
 * The original is identified ONLY by the Message-ID in that returned part. Addresses in the text
 * and the report's own Message-ID are never used.
 */
export interface StoredAttachment {
    contentType?: string
    size?: number
    storageKey?: string
}

const ORIGINAL_TYPES = ['message/rfc822', 'text/rfc822-headers', 'message/global', 'message/global-headers']
const STATUS_TYPES = ['message/delivery-status', 'message/global-delivery-status']

const typeOf = (attachment: StoredAttachment) => attachment.contentType?.split(';')[0].trim().toLowerCase() ?? ''

export const isOriginalPart = (attachment: StoredAttachment) => ORIGINAL_TYPES.includes(typeOf(attachment))
export const isStatusPart = (attachment: StoredAttachment) => STATUS_TYPES.includes(typeOf(attachment))

/** Null unless the report says a delivery failed permanently (`Action: failed` and a 5.x.x status). */
export function parsePermanentFailure(deliveryStatus: string): { noSuchUser: boolean; diagnostic: string | null } | null {
    // One block per recipient, separated by blank lines. We send to one recipient.
    for (const block of deliveryStatus.split(/\r?\n[ \t]*\r?\n/)) {
        if (!/^Action:[ \t]*failed\b/im.test(block)) continue
        const status = block.match(/^Status:[ \t]*(5\.\d{1,3}\.\d{1,3})\b/im)?.[1]
        if (!status) continue
        const diagnostic = block.match(/^Diagnostic-Code:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/im)?.[1] ?? status
        return { noSuchUser: status === '5.1.1', diagnostic: diagnostic.replace(/\s+/g, ' ') }
    }
    return null
}

/** Message-ID header of the returned original (its header block only, never its body). */
export function originalMessageId(part: string): string | null {
    const headers = part.replace(/^\s+/, '').split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ')
    return headers.match(/^Message-ID:[ \t]*(<[^<>\s]+>)/im)?.[1] ?? null
}
