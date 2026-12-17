import { useState } from 'react'
import { BellRing, Smartphone } from 'lucide-react'
import type { PushStatus, SendTestResult } from '../../hooks/usePushNotifications'

interface PushNotificationsSectionProps {
    status: PushStatus
    busy: boolean
    error: string | null
    onEnable: () => void
    onDisable: () => void
    onSendTest: () => Promise<SendTestResult | null>
}

/** Footer of the bell menu: turn new-mail phone notifications on or off for this device. */
export function PushNotificationsSection({ status, busy, error, onEnable, onDisable, onSendTest }: PushNotificationsSectionProps) {
    const [testMessage, setTestMessage] = useState<string | null>(null)

    // Nothing to offer: the browser cannot do it, or the server has push off.
    if (status === 'loading' || status === 'unsupported' || status === 'unavailable') return null

    const handleTest = async () => {
        setTestMessage(null)
        const result = await onSendTest()
        if (!result) return
        setTestMessage(result.sent > 0 ? 'Test sent. It should arrive in a few seconds.' : 'No device received it. Turn notifications off and on again.')
    }

    return (
        <div className="border-t border-border p-3 text-xs" data-testid="push-notifications">
            <div className="mb-1.5 flex items-center gap-2 font-medium text-foreground">
                <BellRing className="h-3.5 w-3.5 flex-shrink-0" />
                New mail notifications
            </div>

            {status === 'needs-install' && (
                <p className="flex gap-2 text-muted-foreground">
                    <Smartphone className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
                    <span>On iPhone, tap Share, then Add to Home Screen, and open the app from there to turn on notifications.</span>
                </p>
            )}

            {status === 'denied' && (
                <p className="text-muted-foreground">
                    Notifications are blocked for this app. Allow them in your phone or browser settings, then reopen the app.
                </p>
            )}

            {status === 'off' && (
                <div className="space-y-2">
                    <p className="text-muted-foreground">Get a notification on this device when new mail arrives.</p>
                    <button
                        type="button"
                        onClick={onEnable}
                        disabled={busy}
                        className="w-full rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                    >
                        {busy ? 'Turning on…' : 'Turn on notifications'}
                    </button>
                </div>
            )}

            {status === 'on' && (
                <div className="space-y-2">
                    <p className="text-muted-foreground">On for this device.</p>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => { void handleTest() }}
                            disabled={busy}
                            className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                        >
                            Send test
                        </button>
                        <button
                            type="button"
                            onClick={onDisable}
                            disabled={busy}
                            className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
                        >
                            Turn off
                        </button>
                    </div>
                    {testMessage && <p className="text-muted-foreground">{testMessage}</p>}
                </div>
            )}

            {error && <p className="mt-2 text-destructive">{error}</p>}
        </div>
    )
}
