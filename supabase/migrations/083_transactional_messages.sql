-- Transactional e-mail queue (POST /api/transactional/messages). See docs/transactional-mail.md.
-- Additive and idempotent. Two server-only tables and one sequence:
--   transactional_messages      one row per accepted message (idempotency, queue state, outcome)
--   transactional_queue_state   circuit breaker (pause / resume) per organization
--   transactional_event_seq     cursor of GET /api/transactional/events
-- The application role bypasses RLS; RLS is enabled with no client policy and anon/authenticated
-- are revoked, so these tables are unreachable from any Supabase client key.

CREATE SEQUENCE IF NOT EXISTS public.transactional_event_seq AS bigint;

CREATE TABLE IF NOT EXISTS public.transactional_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
    content_hash text NOT NULL,
    from_email text NOT NULL,
    recipient text NOT NULL,
    subject text NOT NULL,
    html text,
    text text,
    unsubscribe_url text NOT NULL,
    message_id text NOT NULL,
    status text NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'sending', 'delivered_to_server', 'retry', 'failed', 'uncertain')),
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    locked_at timestamptz,
    expires_at timestamptz,
    last_code text,
    last_response text,
    delivered_at timestamptz,
    bounced_at timestamptz,
    suppressed boolean NOT NULL DEFAULT false,
    event_seq bigint,
    event_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS transactional_messages_org_key_unique
    ON public.transactional_messages (organization_id, idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS transactional_messages_message_id_unique
    ON public.transactional_messages (message_id);
CREATE UNIQUE INDEX IF NOT EXISTS transactional_messages_event_seq_unique
    ON public.transactional_messages (event_seq);
-- Daily limit and 90-day cleanup.
CREATE INDEX IF NOT EXISTS transactional_messages_org_created_idx
    ON public.transactional_messages (organization_id, created_at);
-- Due work.
CREATE INDEX IF NOT EXISTS transactional_messages_due_idx
    ON public.transactional_messages (organization_id, next_attempt_at)
    WHERE status IN ('queued', 'retry');
-- Stuck sends.
CREATE INDEX IF NOT EXISTS transactional_messages_sending_idx
    ON public.transactional_messages (organization_id, locked_at)
    WHERE status = 'sending';

CREATE TABLE IF NOT EXISTS public.transactional_queue_state (
    organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    paused_at timestamptz,
    pause_reason text,
    resumed_at timestamptz
);

DO $$
DECLARE
    tbl text;
    client_role text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['transactional_messages', 'transactional_queue_state'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', tbl);
        FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
                EXECUTE format('REVOKE ALL ON public.%I FROM %I', tbl, client_role);
            END IF;
        END LOOP;
        -- Owned database roles (absent elsewhere): same grants the maintenance guards require.
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'xmail_runtime') THEN
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO xmail_runtime', tbl);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'xmail_staging_reader') THEN
            EXECUTE format('GRANT SELECT ON public.%I TO xmail_staging_reader', tbl);
        END IF;
    END LOOP;

    REVOKE ALL ON SEQUENCE public.transactional_event_seq FROM PUBLIC;
    FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
            EXECUTE format('REVOKE ALL ON SEQUENCE public.transactional_event_seq FROM %I', client_role);
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'xmail_runtime') THEN
        GRANT USAGE, SELECT ON SEQUENCE public.transactional_event_seq TO xmail_runtime;
    END IF;
END $$;
