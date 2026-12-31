import cron from 'node-cron'
import { runQueueProcessorWithLock } from './processQueue'
import { processHeldMessages } from './processHeld'
import { cleanupOldMessages } from './cleanupMessages'
import { runOutreachProcessorWithLock, resetDailyLimits } from './processOutreachSequences'
import { runRepliesProcessorWithLock } from './processReplies'
import { runBouncesProcessorWithLock } from './processBounces'
import { runFollowUpsProcessorWithLock } from './processFollowUps'
import { runMaterializerWithLock } from './materializeUnifiedInbox'
import { runInboxCommandsWithLock } from './processInboxCommands'
import { cleanupExpiredAttachments } from '../lib/inbox-attachments'
import { logAutonomousAutomationStatus } from '../lib/inbox-ai-automation-runtime'
import { runOutreachEventDeliveryWithLock } from './deliverOutreachEvents'
import { runOutreachEventReconciliationWithLock } from './reconcileOutreachEvents'
import { runDeliverabilityGuardrailsWithLock } from './enforceDeliverabilityGuardrails'
import { runApprovalExpiryWithLock } from './expireOutreachApprovals'
import { runWarmupMeshWithLock } from './processWarmup'
import { runAmortizeSubscriptionCostsWithLock } from './amortizeSubscriptionCosts'
import { runMeasureProspectingOutcomesWithLock } from './measureProspectingOutcomes'
import { runDailyProspectingWithLock } from './runDailyProspecting'
import { runAlertWatchdog } from './alertWatchdog'
import { runDmarcReportsProcessorWithLock } from './processDmarcReports'
import { runReplyAlertsWithLock } from './replyAlerts'
import { runWithLock } from '../lib/cron-lock'
import { resolveTransactionalConfig } from '../lib/transactional/config'
import { runTransactionalBouncesWithLock, runTransactionalQueueWithLock } from './processTransactional'

import { dailyOutreachDigest } from './dailyOutreachDigest'
import { createLogger } from '../lib/logger'

const log = createLogger('outreach.jobs')

// P0-06: the previous in-memory mutex was removed in plan 14-06. It only protected
// within a single Node process; multi-instance deploys (blue-green overlap, future
// horizontal scale) could still double-send. The DB-level advisory locks now live inside
// runOutreachProcessorWithLock, runRepliesProcessorWithLock, and runBouncesProcessorWithLock.
// See processOutreachSequences.ts, processReplies.ts, processBounces.ts.
// Lock IDs: outreach=4014, bounces=4015, replies=4016.

export function startJobs(): void {
    // Copied development rows may still carry real recipients and destinations.
    if (process.env.NODE_ENV === 'development') {
        log.info({ action: 'outreach.jobs.development_disabled' }, 'background jobs disabled in development')
        return
    }
    log.info({ action: 'outreach.jobs.scheduler_start' }, 'starting background job scheduler')

    // Process email queue every minute. Advisory-locked (message-queue-processor) — see
    // runQueueProcessorWithLock in processQueue.ts; the old in-memory `running` flag only ever
    // protected a single Node process, not a blue-green rollout overlap.
    cron.schedule('* * * * *', () => {
        runQueueProcessorWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processQueue_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processQueue failed')
        })
    })

    // Process expired held messages every 5 minutes
    cron.schedule('*/5 * * * *', () => {
        processHeldMessages().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processHeld_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processHeld failed')
        })
    })

    // Cleanup old messages daily at 3 AM
    cron.schedule('0 3 * * *', () => {
        cleanupOldMessages().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.cleanup_failed',
                error: { message: e.message, stack: e.stack },
            }, 'cleanup failed')
        })
    })

    // Process outreach sequences and terminal campaign completion every 5 minutes.
    // Both operations run inside the same advisory-locked tick, including empty due-work ticks.
    cron.schedule('*/5 * * * *', () => {
        runOutreachProcessorWithLock()
            .catch((err) => {
                const e = err instanceof Error ? err : new Error(String(err))
                log.error({
                    action: 'outreach.jobs.processOutreachSequences_failed',
                    error: { message: e.message, stack: e.stack },
                }, 'processOutreachSequences failed')
            })
    })

    // Phase 16 — INBOX-THROTTLE: reset per-account daily send counter at midnight UTC.
    // Explicit timezone option pins the schedule to UTC independently of container TZ env
    // (today alpine defaults to UTC, but pinning here prevents silent breakage if TZ is
    // set by a future ops change). Pair with processOutreachSequences.resetDailyLimits.
    // SEC-04 — advisory-locked directly at this call site (outreach-reset-daily-limits):
    // processOutreachSequences.ts isn't touched by this change, so the lock wraps resetDailyLimits
    // here rather than inside that file. See runWithLock (cron-lock.ts).
    cron.schedule('0 0 * * *', () => {
        runWithLock('outreach-reset-daily-limits', () => resetDailyLimits()).catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.resetDailyLimits_failed',
                error: { message: e.message, stack: e.stack },
            }, 'resetDailyLimits failed')
        })
    }, { timezone: 'UTC' })

    // Phase 17 — Daily outreach digest at 09:00 UTC. Log-only (no email/slack).
    // Timezone pinned to UTC matching the resetDailyLimits cron above; depends on
    // outreach-metrics.ts aggregate helpers (Plan 17-03). The digest is one log
    // line with action='outreach.digest.daily' — grep with:
    //   docker logs xmail 2>&1 | jq 'select(.action=="outreach.digest.daily")'
    cron.schedule('0 9 * * *', () => {
        dailyOutreachDigest().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.dailyOutreachDigest_failed',
                error: { message: e.message, stack: e.stack },
            }, 'dailyOutreachDigest failed')
        })
    }, { timezone: 'UTC' })

    // Process replies every 5 minutes (advisory-locked at the DB layer). Was every 15 until
    // 2026-10-07: the cold-email campaign needs a reply to reach the Telegram alert quickly. Safe
    // to overlap: each tick is skipped by runWithLock while the previous one holds the lock, and
    // the shared 'outreach-inbound-ingest' lock keeps the provider scan single-flight.
    cron.schedule('*/5 * * * *', () => {
        runRepliesProcessorWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processReplies_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processReplies failed')
        })
    })

    // Process bounces every 30 minutes (advisory-locked at the DB layer)
    cron.schedule('*/30 * * * *', () => {
        runBouncesProcessorWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processBounces_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processBounces failed')
        })
    })

    // Process autonomous AI follow-ups every 10 minutes (advisory-locked). Phase 23 (AI-03/04)
    // retired the legacy direct-send path: this cadence now claims audited, leased autonomous runs
    // from outreach_ai_runs and dispatches each ONLY through the single executeInboxSendCommand
    // executor (Phase 18 policy-gated), and drains the inert legacy next_follow_up_at queue. It is
    // inert unless BOTH the organization AND the campaign have opted into autonomy and neither is
    // paused.
    cron.schedule('*/10 * * * *', () => {
        runFollowUpsProcessorWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processFollowUps_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processFollowUps failed')
        })
    })

    // Materialize staged provider events into the Unified Inbox every 5 minutes. Runs AFTER
    // the reply/bounce staging cadence and consumes the same durable events through the
    // dedicated, independent materialization lifecycle (never touches processed_at). The
    // named advisory lock inside runMaterializerWithLock makes overlapping ticks a no-op.
    cron.schedule('*/5 * * * *', () => {
        runMaterializerWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.materializeUnifiedInbox_failed',
                error: { message: e.message, stack: e.stack },
            }, 'materializeUnifiedInbox failed')
        })
    })

    // Phase 22 — claim + dispatch due Unified Inbox send commands and notify due reminders every
    // minute. The advisory lock inside runInboxCommandsWithLock makes overlapping ticks a no-op;
    // leased claims + a stable idempotency key make dispatch restart-safe and at-most-once.
    cron.schedule('* * * * *', () => {
        runInboxCommandsWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.processInboxCommands_failed',
                error: { message: e.message, stack: e.stack },
            }, 'processInboxCommands failed')
        })
    })

    // Phase 29: stop active campaigns when statistically meaningful 24h bounce/unsubscribe
    // rates cross the organization's configured circuit-breaker thresholds.
    cron.schedule('*/10 * * * *', () => {
        runDeliverabilityGuardrailsWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.deliverabilityGuard_failed',
                error: { message: e.message, stack: e.stack },
            }, 'deliverability guard failed')
        })
    })

    cron.schedule('*/5 * * * *', () => {
        runApprovalExpiryWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({ action: 'outreach.jobs.approvalExpiry_failed', error: { message: e.message, stack: e.stack } }, 'approval expiry failed')
        })
    })

    // Migration 051 — warm-up mesh: real mailbox warming between our own registered inboxes
    // (send → detect folder → rescue from spam → threaded reply → archive). 10-minute cadence:
    // the per-sender spacing inside the job decides whether anything is actually due, so most
    // ticks are no-ops; the advisory lock makes overlapping ticks safe.
    cron.schedule('*/10 * * * *', () => {
        runWarmupMeshWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.warmupMesh_failed',
                error: { message: e.message, stack: e.stack },
            }, 'warmup mesh failed')
        })
    })

    cron.schedule('*/5 * * * *', () => {
        runOutreachEventReconciliationWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.reconcileOutreachEvents_failed',
                error: { message: e.message, stack: e.stack },
            }, 'reconcileOutreachEvents failed')
        })
    })

    // Phase 26 — durable Xphere adapter. Domain events are committed to the outbox by their
    // producers; this retrying consumer is independent from Hermes polling.
    cron.schedule('* * * * *', () => {
        runOutreachEventDeliveryWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.deliverOutreachEvents_failed',
                error: { message: e.message, stack: e.stack },
            }, 'deliverOutreachEvents failed')
        })
    })

    // Phase 22 — storage hygiene: prune abandoned Unified Inbox attachment uploads (expired
    // intents AND never-bound `ready` orphans) daily so their objects don't leak in the private
    // bucket. Global reaper (no org scope needed); the isNull(sendCommandId) + 24h TTL guard keeps
    // any in-flight compose→bind window safe.
    cron.schedule('30 3 * * *', () => {
        cleanupExpiredAttachments()
            .then((removed) => {
                if (removed > 0) log.info({ action: 'outreach.jobs.cleanupInboxAttachments_removed', removed }, 'pruned abandoned inbox attachments')
            })
            .catch((err) => {
                const e = err instanceof Error ? err : new Error(String(err))
                log.error({
                    action: 'outreach.jobs.cleanupInboxAttachments_failed',
                    error: { message: e.message, stack: e.stack },
                }, 'cleanupInboxAttachments failed')
            })
    })

    // Phase 31 follow-up: post one inbox_subscription cost entry per email account for the
    // current calendar month, on the 1st at 04:00 UTC. dedupKey (inbox:<accountId>:<YYYY-MM>)
    // makes re-runs within the same month a no-op; see amortizeSubscriptionCosts.ts.
    cron.schedule('0 4 1 * *', () => {
        runAmortizeSubscriptionCostsWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.amortizeSubscriptionCosts_failed',
                error: { message: e.message, stack: e.stack },
            }, 'amortizeSubscriptionCosts failed')
        })
    }, { timezone: 'UTC' })

    // Phase 31 follow-up — recompute prospecting_runs.outcome_* counters from source-of-truth
    // tables (prospect_candidates -> leads -> campaign_leads -> outreach_emails) every 6 hours,
    // so a reply arriving weeks after a prospecting run still gets attributed back to it. See
    // measureProspectingOutcomes.ts for the recompute-not-increment rationale and the
    // imported_as = 'created' attribution rule.
    cron.schedule('0 */6 * * *', () => {
        runMeasureProspectingOutcomesWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.measureProspectingOutcomes_failed',
                error: { message: e.message, stack: e.stack },
            }, 'measureProspectingOutcomes failed')
        })
    }, { timezone: 'UTC' })

    // Fase 36 — daily territory-queue engine: reads today's real lead_source spend from the
    // ledger, picks the highest-priority queued territory and fires at most one Xcraper scrape
    // per organization per tick. 10:00 UTC (06:00 US Eastern, before the business day starts)
    // keeps it well clear of the midnight resetDailyLimits/measureProspectingOutcomes ticks and
    // the 09:00 dailyOutreachDigest, so a same-day scrape's spend is never split across two
    // digest windows. Fails closed (see resolveXcraperConfig) until XCRAPER_SERVICE_URL/
    // XCRAPER_SERVICE_KEY are actually configured — see runDailyProspecting.ts.
    cron.schedule('0 10 * * *', () => {
        runDailyProspectingWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.runDailyProspecting_failed',
                error: { message: e.message, stack: e.stack },
            }, 'runDailyProspecting failed')
        })
    }, { timezone: 'UTC' })

    // Ops alert watchdog — the "alert on silence" half of layer 2. Evaluates
    // states that produce no error of their own (a queue that stops draining,
    // memory climbing toward the OOM killer, a filling disk) and reports each
    // as a transition. Five minutes matches the shortest stall window worth
    // acting on without making the checks themselves a load source.
    cron.schedule('*/5 * * * *', () => {
        runAlertWatchdog().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.warn({
                action: 'ops.watchdog.tick_failed',
                error: { message: e.message, stack: e.stack },
            }, 'alert watchdog failed')
        })
    }, { timezone: 'UTC' })

    // Fase 1 (docs/outbound-authentication-audit.md) — DMARC aggregate report ingestion. Reports
    // arrive roughly daily per reporting org (see DMARC_REPORT_GAP_HOURS in outreach-silence.ts,
    // 48h), so 15 minutes — the same cadence as processReplies, another mailbox-reading job —
    // gives a fresh report a short latency to being queryable without polling the mailbox hard.
    cron.schedule('*/15 * * * *', () => {
        runDmarcReportsProcessorWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.dmarcReports_failed',
                error: { message: e.message, stack: e.stack },
            }, 'DMARC report ingest failed')
        })
    })

    // Telegram reply alerts: reminders every 2h (08:00-20:00 America/New_York), the 08:00 summary,
    // and the safety net for the immediate alert fired from processReplies. The schedule itself is
    // 5 minutes so the summary lands at 08:00 and a missed first alert waits at most one tick; what
    // is actually sent is decided by lib/reply-alerts/plan.ts from the Unified Inbox state.
    cron.schedule('*/5 * * * *', () => {
        runReplyAlertsWithLock().catch((err) => {
            const e = err instanceof Error ? err : new Error(String(err))
            log.error({
                action: 'outreach.jobs.replyAlerts_failed',
                error: { message: e.message, stack: e.stack },
            }, 'replyAlerts failed')
        })
    })

    // Transactional e-mail queue (docs/transactional-mail.md). Scheduled only when its settings
    // are complete.
    const transactional = resolveTransactionalConfig()
    if (transactional) {
        const failed = (action: string) => (err: unknown) => {
            // Code only: a database or SMTP message can carry an address.
            const code = (err as { code?: unknown })?.code
            log.error({ action, code: typeof code === 'string' ? code : 'unknown' }, 'transactional job failed')
        }
        cron.schedule('* * * * *', () => {
            runTransactionalQueueWithLock(transactional).catch(failed('transactional.queue_failed'))
        })
        cron.schedule('*/5 * * * *', () => {
            runTransactionalBouncesWithLock(transactional).catch(failed('transactional.bounces_failed'))
        })
    }

    log.info({
        action: 'outreach.jobs.scheduler_ready',
        schedule: 'processQueue=1min, processHeld=5min, cleanup=daily-3am, outreach=5min, resetLimits=daily-midnight-UTC, dailyDigest=09:00-UTC, replies=5min, bounces=30min, deliverabilityGuard=10min, approvalExpiry=5min, followups=10min, unifiedInbox=5min, inboxCommands=1min, outreachEvents=1min, eventReconciliation=5min, cleanupInboxAttachments=daily-3:30am, amortizeSubscriptionCosts=monthly-1st-04:00-UTC, measureProspectingOutcomes=every-6h-UTC, runDailyProspecting=daily-10:00-UTC, alertWatchdog=5min, dmarcReports=15min, replyAlerts=5min',
    }, 'scheduler ready')

    // Phase 23 (AI-03): log the GLOBAL autonomous-automation kill-control posture once at startup
    // (enabled/disabled/paused org counts only — never any tenant content). Best-effort.
    logAutonomousAutomationStatus().catch(() => { /* status logging is best-effort */ })
}
