import { useQuery, useMutation, useQueryClient, useInfiniteQuery, InfiniteData } from '@tanstack/react-query'
import React from 'react'
import { mailApi, Message, SendEmailPayload, SaveDraftPayload, MessageListResponse } from '../lib/mail-api'
import { useMailbox } from './useMailbox'
import { useAuth } from './useAuth'
import { useMailboxEvents, type MailboxChangeBatch } from './useMailboxEvents'
import { toast } from '../components/ui/toaster'

// The API is rate limited per IP (500 requests / 15 min), so polling is deliberately cheap:
//  - the open folder asks for ONLY its first page every 30s and refetches the loaded pages
//    only when that first page actually changed. While the live SSE stream (useMailboxEvents) is
//    connected, a pushed signal runs that same check at once and the interval relaxes to 120s;
//  - folder counters refresh every 90s from a single observer (the sidebar);
//  - focus/visibility checks are throttled so alt-tabbing cannot cause a request storm.
export const MAIL_POLL_INTERVAL_MS = 30_000
/** Poll pace while the live stream is connected: pushes do the real work, polling is only the net. */
export const MAIL_POLL_LIVE_INTERVAL_MS = 120_000
/** Minimum gap between two push-triggered first-page checks for flag/move changes (arrivals ignore it). */
const PUSH_UPDATE_MIN_GAP_MS = 10_000
/** How long an arrival waits before re-checking when the list query was already mid-fetch. */
const PUSH_RECHECK_DELAY_MS = 1_000
export const FOLDER_POLL_INTERVAL_MS = 90_000
const FOCUS_CHECK_MIN_GAP_MS = 20_000

/** Refetch interval that pauses while the tab is hidden, so background tabs stay quiet. */
const pollFoldersWhileVisible = () => (
    typeof document === 'undefined' || document.visibilityState === 'visible'
        ? FOLDER_POLL_INTERVAL_MS
        : false
)

/** What the user can see of a page: ids, read/star state and the folder total. */
export function firstPageSignature(page: MessageListResponse | undefined): string {
    if (!page) return ''
    return `${page.total}|${page.messages.map((m) => `${m.id}:${m.read ? 1 : 0}${m.starred ? 1 : 0}`).join(',')}`
}

type MessageQuerySnapshot = Array<[readonly unknown[], unknown]>

function isMailboxMessagesQuery(queryKey: readonly unknown[], mailboxId: string | undefined) {
    if (!mailboxId || queryKey[0] !== 'messages') return false
    return queryKey.includes(mailboxId)
}

function updateMessageList(
    data: MessageListResponse | InfiniteData<MessageListResponse, unknown> | undefined,
    updater: (message: Message) => Message | null
) {
    if (!data) return data

    if ('pages' in data) {
        return {
            ...data,
            pages: data.pages.map((page) => {
                const messages = page.messages
                    .map(updater)
                    .filter((message): message is Message => message !== null)

                return {
                    ...page,
                    messages,
                    total: Math.max(messages.length, page.total - (page.messages.length - messages.length)),
                }
            }),
        }
    }

    const messages = data.messages
        .map(updater)
        .filter((message): message is Message => message !== null)

    return {
        ...data,
        messages,
        total: Math.max(messages.length, data.total - (data.messages.length - messages.length)),
    }
}

function snapshotMailboxMessageQueries(queryClient: ReturnType<typeof useQueryClient>, mailboxId: string | undefined): MessageQuerySnapshot {
    return queryClient.getQueriesData({
        predicate: (query) => isMailboxMessagesQuery(query.queryKey, mailboxId),
    })
}

function restoreMessageQuerySnapshots(queryClient: ReturnType<typeof useQueryClient>, snapshots: MessageQuerySnapshot) {
    for (const [queryKey, data] of snapshots) {
        queryClient.setQueryData(queryKey, data)
    }
}

function patchMailboxMessageQueries(
    queryClient: ReturnType<typeof useQueryClient>,
    mailboxId: string | undefined,
    updater: (message: Message) => Message | null
) {
    queryClient.setQueriesData(
        {
            predicate: (query) => isMailboxMessagesQuery(query.queryKey, mailboxId),
        },
        (data) => updateMessageList(data as MessageListResponse | InfiniteData<MessageListResponse, unknown> | undefined, updater)
    )
}

/**
 * Shared by every mutation that changes what a message list shows (flags, moves, deletes), so a
 * refetch can tell whether one of them is still on its way to the server.
 */
export const MESSAGE_MUTATION_KEY = ['mail', 'message-mutation'] as const

function messageMutationsInFlight(queryClient: ReturnType<typeof useQueryClient>) {
    return queryClient.isMutating({ mutationKey: MESSAGE_MUTATION_KEY })
}

/**
 * Refetch after a message mutation — but only once the LAST concurrent one settles. A refetch that
 * runs while another is still in flight reads the server before that change lands and puts its
 * message back on screen until the next refetch removes it again: the "deleted, came back, then
 * vanished" flicker when deleting several in a row, or deleting right after opening (mark-as-read).
 * The settling mutation itself still counts here, hence `> 1`.
 */
function settleMessageMutation(queryClient: ReturnType<typeof useQueryClient>) {
    if (messageMutationsInFlight(queryClient) > 1) return
    queryClient.invalidateQueries({ queryKey: ['messages'] })
    queryClient.invalidateQueries({ queryKey: ['search'] })
    queryClient.invalidateQueries({ queryKey: ['folders'] })
}

/** `poll` should be set by exactly one mounted observer (the sidebar), not by every caller. */
export function useFolders(options: { poll?: boolean } = {}) {
    const { selectedMailbox } = useMailbox()

    return useQuery({
        queryKey: ['folders', selectedMailbox?.id],
        queryFn: () => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.getFolders(selectedMailbox.id)
        },
        enabled: !!selectedMailbox,
        staleTime: 30_000,
        refetchInterval: options.poll ? pollFoldersWhileVisible : false,
        refetchOnWindowFocus: false,
    })
}

export interface MessageFilters {
    unread?: boolean
    starred?: boolean
    hasAttachments?: boolean
    search?: string
}

/**
 * How a pushed batch affects the list the user is looking at. `folderId` is the open folder, or
 * undefined for the cross-folder Starred view (which only cares about flag changes, since a message
 * that has just arrived cannot be starred yet).
 *  - 'arrival': new mail (or a reconnect that may have missed some) — check the first page at once;
 *  - 'update':  a flag or folder change — check, but throttled, because the user's own clicks echo back;
 *  - 'none':    nothing the open list shows.
 */
export function pushImpact(batch: MailboxChangeBatch, folderId: string | undefined): 'arrival' | 'update' | 'none' {
    if (batch.resync) return 'arrival'
    if (folderId === undefined) return batch.updatedFolders.size > 0 ? 'update' : 'none'
    // `null` = the signal did not name a folder: assume it concerns this one.
    if (batch.newFolders.has(folderId) || batch.newFolders.has(null)) return 'arrival'
    if (batch.updatedFolders.has(folderId) || batch.updatedFolders.has(null)) return 'update'
    return 'none'
}

/**
 * Infinite, server-filtered message list for a folder page. Pass `folderType`
 * undefined for a mailbox-wide listing across every folder except Trash/Spam
 * (used by the cross-folder "Starred" view) — see mailApi.getMessages().
 */
export function useInfiniteMessages(folderType: string | undefined, limit = 30, filters: MessageFilters = {}) {
    const { selectedMailbox } = useMailbox()
    const foldersQuery = useFolders()
    const { unread, starred, hasAttachments, search } = filters

    const folderId = React.useMemo(() => {
        if (!folderType || !foldersQuery.data?.folders) return undefined
        const folder = foldersQuery.data.folders.find(
            (f: { remoteId?: string; type?: string; id: string }) =>
                f.type === folderType || f.remoteId?.toLowerCase() === folderType.toLowerCase()
        )
        return folder?.id
    }, [foldersQuery.data, folderType])

    const queryClient = useQueryClient()
    const mailboxId = selectedMailbox?.id
    const queryKey = React.useMemo(
        () => ['messages', 'infinite', mailboxId, folderType ?? null, folderId, { unread, starred, hasAttachments, search }] as const,
        [mailboxId, folderType, folderId, unread, starred, hasAttachments, search],
    )

    const fetchPage = React.useCallback((page: number) => {
        if (!mailboxId) throw new Error('No mailbox selected')
        const params = { page, limit, unread, starred, hasAttachments, search }
        if (!folderType) return mailApi.getMessages(mailboxId, undefined, params)
        if (folderId) return mailApi.getMessages(mailboxId, folderId, params)
        return mailApi.getMessages(mailboxId, folderType, { ...params, isType: true })
    }, [mailboxId, folderType, folderId, limit, unread, starred, hasAttachments, search])

    const messagesQuery = useInfiniteQuery({
        queryKey,
        queryFn: ({ pageParam = 1 }) => fetchPage(pageParam),
        getNextPageParam: (lastPage, allPages) => {
            if (!lastPage.hasMore) return undefined
            return allPages.length + 1
        },
        initialPageParam: 1,
        enabled: !!selectedMailbox,
        staleTime: 30000,
        // Polling is done by the effect below (first page only); the built-in interval and
        // focus refetch would reload EVERY loaded page.
        refetchOnWindowFocus: false,
    })

    // New mail has to show up without a manual refresh. Two triggers share ONE check (the first
    // page only, compared by signature): a pushed signal from the live stream, which runs it at
    // once, and a timer that stays underneath as the safety net (30s, or 120s while live).
    const lastCheckRef = React.useRef(0)
    const checkingRef = React.useRef(false)
    // A signal that lands while a check is in flight may postdate what that check read: run again.
    const recheckRef = React.useRef(false)
    // A signal that landed while the tab was hidden: the next wake-up must not be throttled away.
    const dirtyRef = React.useRef(false)
    // An arrival that finds the list query mid-fetch must not be dropped: that fetch may predate it.
    const recheckTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
    const checkRef = React.useRef<((minGapMs: number) => Promise<void>) | null>(null)
    const pollEnabled = !!mailboxId && (!folderType || !!folderId)

    const handleBatch = React.useCallback((batch: MailboxChangeBatch) => {
        const impact = pushImpact(batch, folderType ? folderId : undefined)
        if (impact === 'none') return
        void checkRef.current?.(impact === 'arrival' ? 0 : PUSH_UPDATE_MIN_GAP_MS)
    }, [folderType, folderId])
    const { status: realtimeStatus } = useMailboxEvents(mailboxId, handleBatch)
    const pollIntervalMs = realtimeStatus === 'live' ? MAIL_POLL_LIVE_INTERVAL_MS : MAIL_POLL_INTERVAL_MS

    React.useEffect(() => {
        if (!pollEnabled) return

        const check = async (minGapMs: number): Promise<void> => {
            if (document.visibilityState !== 'visible') {
                if (minGapMs === 0) dirtyRef.current = true
                return
            }
            if (checkingRef.current) {
                if (minGapMs === 0) recheckRef.current = true
                return
            }
            if (Date.now() - lastCheckRef.current < minGapMs) return
            // A pending delete/move/flag change refetches when it settles; checking now would read
            // the server before it lands and bring its message back. This fetch is ours, not the
            // query's, so the mutation's cancelQueries cannot stop it either.
            if (messageMutationsInFlight(queryClient) > 0) return
            const state = queryClient.getQueryState(queryKey)
            if (!state) return
            if (state.fetchStatus === 'fetching') {
                if (minGapMs === 0 && !recheckTimerRef.current) {
                    recheckTimerRef.current = setTimeout(() => {
                        recheckTimerRef.current = null
                        void check(0)
                    }, PUSH_RECHECK_DELAY_MS)
                }
                return
            }
            checkingRef.current = true
            dirtyRef.current = false
            lastCheckRef.current = Date.now()
            try {
                const fresh = await fetchPage(1)
                const cached = queryClient.getQueryData<InfiniteData<MessageListResponse>>(queryKey)
                // A mutation that started while this fetch was out made `fresh` stale already.
                if (messageMutationsInFlight(queryClient) > 0) return
                if (cached && firstPageSignature(fresh) !== firstPageSignature(cached.pages[0])) {
                    await queryClient.invalidateQueries({ queryKey, exact: true })
                }
            } catch {
                // A failed poll is silent; the next one (or a manual refresh) tries again.
            } finally {
                checkingRef.current = false
                if (recheckRef.current) {
                    recheckRef.current = false
                    void check(0)
                }
            }
        }
        checkRef.current = check

        const interval = window.setInterval(() => { void check(pollIntervalMs - 1000) }, pollIntervalMs)
        const onWake = () => { void check(dirtyRef.current ? 0 : FOCUS_CHECK_MIN_GAP_MS) }
        window.addEventListener('focus', onWake)
        document.addEventListener('visibilitychange', onWake)
        return () => {
            checkRef.current = null
            if (recheckTimerRef.current) {
                clearTimeout(recheckTimerRef.current)
                recheckTimerRef.current = null
            }
            window.clearInterval(interval)
            window.removeEventListener('focus', onWake)
            document.removeEventListener('visibilitychange', onWake)
        }
    }, [pollEnabled, queryClient, queryKey, fetchPage, pollIntervalMs])

    return {
        ...messagesQuery,
        isLoading: messagesQuery.isLoading || (!!folderType && foldersQuery.isLoading),
        /** State of the live push stream for this mailbox (shown next to the refresh button). */
        realtimeStatus,
    }
}

/**
 * Loads one full message. `mailboxIdOverride` pins the mailbox that owns the message
 * (compose uses it so reply/forward/draft keep reading from the original mailbox even
 * after the sidebar selection moves elsewhere); otherwise the selected mailbox is used.
 */
export function useMessage(messageId: string | null, mailboxIdOverride?: string | null) {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()
    const mailboxId = mailboxIdOverride ?? selectedMailbox?.id

    const query = useQuery({
        queryKey: ['message', mailboxId, messageId],
        queryFn: () => {
            if (!mailboxId || !messageId) throw new Error('Missing required params')
            return mailApi.getMessage(mailboxId, messageId)
        },
        enabled: !!mailboxId && !!messageId,
    })

    React.useEffect(() => {
        if (!query.data?.message?.id) return

        patchMailboxMessageQueries(queryClient, mailboxId, (message) => {
            if (message.id !== query.data.message.id) return message
            return {
                ...message,
                read: true,
            }
        })
    }, [query.data?.message?.id, queryClient, mailboxId])

    return query
}

export function useUpdateMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: ({
            messageId,
            data
        }: {
            messageId: string
            data: { read?: boolean; starred?: boolean; labels?: string[] }
        }) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.updateMessage(selectedMailbox.id, messageId, data)
        },
        onMutate: async ({ messageId, data }) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) => {
                if (message.id !== messageId) return message

                return {
                    ...message,
                    read: data.read ?? message.read,
                    starred: data.starred ?? message.starred,
                    labels: data.labels ?? message.labels,
                }
            })

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

/**
 * Message changes are applied on screen before the server answers. When the server refuses, the
 * snapshot is restored, and this says so: without it the email silently came back (after the
 * "moved to trash" toast had already shown), which read as a delete button that does nothing.
 * The one-toast-at-a-time toaster makes this replace the optimistic success toast.
 */
function reportMessageMutationError(error: unknown) {
    const reason = error instanceof Error && error.message ? error.message : undefined
    toast({ title: 'The change did not go through', description: reason, variant: 'destructive' })
}

export function useDeleteMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: (messageId: string) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.deleteMessage(selectedMailbox.id, messageId)
        },
        onMutate: async (messageId: string) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) =>
                message.id === messageId ? null : message
            )

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useArchiveMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: (messageId: string) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.archiveMessage(selectedMailbox.id, messageId)
        },
        onMutate: async (messageId: string) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) =>
                message.id === messageId ? null : message
            )

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useSpamMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: ({
            messageId,
            isSpam
        }: {
            messageId: string
            isSpam: boolean
        }) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.spamMessage(selectedMailbox.id, messageId, isSpam)
        },
        onMutate: async ({ messageId, isSpam }) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) => {
                if (message.id !== messageId) return message
                return isSpam ? null : message
            })

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useRestoreMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: (messageId: string) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.restoreMessage(selectedMailbox.id, messageId)
        },
        onMutate: async (messageId: string) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) =>
                message.id === messageId ? null : message
            )

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useMoveMessage() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: ({
            messageId,
            folderId
        }: {
            messageId: string
            folderId: string
        }) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.moveMessage(selectedMailbox.id, messageId, folderId)
        },
        onMutate: async ({ messageId }) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) =>
                message.id === messageId ? null : message
            )

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useBatchUpdate() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: ({
            messageIds,
            action,
            folderId
        }: {
            messageIds: string[]
            action: 'read' | 'unread' | 'star' | 'unstar' | 'delete' | 'archive' | 'move' | 'spam' | 'unspam' | 'restore'
            folderId?: string
        }) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.batchUpdate(selectedMailbox.id, messageIds, action, folderId)
        },
        onMutate: async ({ messageIds, action }) => {
            await queryClient.cancelQueries({
                predicate: (query) => isMailboxMessagesQuery(query.queryKey, selectedMailbox?.id),
            })

            const snapshots = snapshotMailboxMessageQueries(queryClient, selectedMailbox?.id)
            const messageIdSet = new Set(messageIds)

            patchMailboxMessageQueries(queryClient, selectedMailbox?.id, (message) => {
                if (!messageIdSet.has(message.id)) return message

                switch (action) {
                    case 'read':
                        return { ...message, read: true }
                    case 'unread':
                        return { ...message, read: false }
                    case 'star':
                        return { ...message, starred: true }
                    case 'unstar':
                        return { ...message, starred: false }
                    case 'delete':
                    case 'archive':
                    case 'move':
                    case 'spam':
                    case 'unspam':
                    case 'restore':
                        return null
                    default:
                        return message
                }
            })

            return { snapshots }
        },
        onError: (error, _variables, context) => {
            reportMessageMutationError(error)
            if (context?.snapshots) {
                restoreMessageQuerySnapshots(queryClient, context.snapshots)
            }
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

/**
 * Sends from an EXPLICIT mailbox. The sender is chosen in the compose window and fixed
 * when it opens; it must never follow whatever mailbox the sidebar has selected at the
 * moment "Send" is pressed.
 */
export function useSendEmail() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: ({ mailboxId, payload }: { mailboxId: string; payload: SendEmailPayload }) =>
            mailApi.sendEmail(mailboxId, payload),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['messages'] })
            queryClient.invalidateQueries({ queryKey: ['folders'] })
        },
    })
}

export function useSaveDraft() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: ({ mailboxId, payload }: { mailboxId: string; payload: SaveDraftPayload }) =>
            mailApi.saveDraft(mailboxId, payload),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['messages'] })
            queryClient.invalidateQueries({ queryKey: ['folders'] })
        },
    })
}

export function useEmptyFolder() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationKey: MESSAGE_MUTATION_KEY,
        mutationFn: (folderType: 'trash' | 'spam') => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.emptyFolder(selectedMailbox.id, folderType)
        },
        onSettled: () => settleMessageMutation(queryClient),
    })
}

export function useSyncMailbox() {
    const queryClient = useQueryClient()
    const { selectedMailbox } = useMailbox()

    return useMutation({
        mutationFn: () => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.syncMailbox(selectedMailbox.id)
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['messages'] })
            queryClient.invalidateQueries({ queryKey: ['folders'] })
        },
    })
}

/**
 * Paged search. The query string may carry operators (from:, to:, subject:, has:attachment,
 * before:, after:, is:, in:) — they are parsed and applied on the server.
 */
export function useInfiniteSearch(query: string, folderId?: string, limit = 30) {
    const { selectedMailbox } = useMailbox()
    const trimmed = query.trim()

    return useInfiniteQuery({
        queryKey: ['search', selectedMailbox?.id, trimmed, folderId ?? null],
        queryFn: ({ pageParam = 1 }) => {
            if (!selectedMailbox) throw new Error('No mailbox selected')
            return mailApi.searchMessages(selectedMailbox.id, trimmed, { folderId, page: pageParam, limit })
        },
        getNextPageParam: (lastPage, allPages) => (lastPage.hasMore ? allPages.length + 1 : undefined),
        initialPageParam: 1,
        enabled: !!selectedMailbox && trimmed.length >= 2,
    })
}

export function mapMessageToEmailItem(message: Message): import('../components/mail/EmailList').EmailItem {
    return {
        id: message.id,
        subject: message.subject || '(No subject)',
        snippet: message.snippet || message.bodyText?.slice(0, 150) || '',
        from: message.from,
        to: message.to,
        date: new Date(message.date),
        read: message.read,
        starred: message.starred,
        hasAttachments: !!(message.attachments && message.attachments.length > 0),
        labels: message.labels,
    }
}

// Contacts hooks (user-scoped, not mailbox-scoped — see mailApi.getContacts).
// Query keys carry the user id so switching accounts can't briefly render (or
// act on) another user's contacts — see useMultiSession's queryClient.clear().
export function useContacts(search?: string, page = 1, limit = 50) {
    const { user } = useAuth()

    return useQuery({
        queryKey: ['contacts', user?.id, search, page, limit],
        queryFn: () => mailApi.getContacts({ search, page, limit }),
        enabled: !!user,
        staleTime: 30000,
    })
}

export function useSearchContacts(query: string) {
    const { user } = useAuth()

    return useQuery({
        queryKey: ['contacts', user?.id, 'search', query],
        queryFn: () => mailApi.searchContacts(query),
        enabled: !!user && query.length >= 1,
        staleTime: 10000,
    })
}

export function useCreateContact() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: (data: { email: string; firstName?: string; lastName?: string; company?: string }) =>
            mailApi.createContact(data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['contacts'] })
        },
    })
}

export function useUpdateContact() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: ({ id, data }: { id: string; data: { email?: string; firstName?: string; lastName?: string; company?: string } }) =>
            mailApi.updateContact(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['contacts'] })
        },
    })
}

export function useDeleteContact() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: (id: string) => mailApi.deleteContact(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['contacts'] })
        },
    })
}

export function useImportContactsCsv() {
    const queryClient = useQueryClient()

    return useMutation({
        mutationFn: (csvContent: string) => mailApi.importContactsCsv(csvContent),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['contacts'] })
        },
    })
}
