-- Extend owned identity session lifetime from 12 hours to 30 days.
-- Migration 079 created the expires_at rule as an unnamed inline CHECK. PostgreSQL stores
-- its interval as '12:00:00'::interval, never as the source text '12 hours', so the old
-- rule is found by the column it guards. Re-running drops and recreates the same rule.
DO $$
DECLARE
    rule record;
BEGIN
    FOR rule IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = 'public.xmail_identity_owned_sessions'::regclass
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) LIKE '%expires_at%'
    LOOP
        EXECUTE format('ALTER TABLE public.xmail_identity_owned_sessions DROP CONSTRAINT %I', rule.conname);
    END LOOP;
END $$;

ALTER TABLE public.xmail_identity_owned_sessions
    ADD CONSTRAINT xmail_identity_owned_sessions_expires_at_check
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days');
