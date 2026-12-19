-- Extend owned identity session lifetime from 12 hours to 30 days.
-- Finds the existing expires_at CHECK constraint dynamically since migration 079
-- created it as an unnamed inline constraint.
DO $$
DECLARE
    constraint_name text;
BEGIN
    SELECT c.conname INTO constraint_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'xmail_identity_owned_sessions'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%expires_at%'
      AND pg_get_constraintdef(c.oid) LIKE '%12 hours%';

    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.xmail_identity_owned_sessions DROP CONSTRAINT %I', constraint_name);
    END IF;
END $$;

ALTER TABLE public.xmail_identity_owned_sessions
    ADD CONSTRAINT xmail_identity_owned_sessions_expires_at_check
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days');
