-- Structure of the production database at migration 082 (2026-12-21): tables, types, functions,
-- policies and indexes only, no rows. The numbered migrations cannot rebuild a database from zero
-- (their genesis is archived), so npm run db:dev:setup starts from this file. Development only.
--
-- PostgreSQL database dump
--

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

--
-- Name: campaign_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.campaign_status AS ENUM (
    'draft',
    'active',
    'paused',
    'completed',
    'archived'
);

--
-- Name: credential_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.credential_type AS ENUM (
    'smtp',
    'api'
);

--
-- Name: domain_verification; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.domain_verification AS ENUM (
    'pending',
    'verified',
    'failed'
);

--
-- Name: email_account_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.email_account_status AS ENUM (
    'pending',
    'verified',
    'failed',
    'paused'
);

--
-- Name: email_provider; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.email_provider AS ENUM (
    'smtp',
    'outlook',
    'native'
);

--
-- Name: lead_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.lead_status AS ENUM (
    'new',
    'contacted',
    'replied',
    'interested',
    'not_interested',
    'bounced',
    'unsubscribed'
);

--
-- Name: message_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.message_status AS ENUM (
    'pending',
    'queued',
    'sent',
    'delivered',
    'bounced',
    'held',
    'failed'
);

--
-- Name: outlook_mailbox_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.outlook_mailbox_status AS ENUM (
    'active',
    'expired',
    'revoked'
);

--
-- Name: route_mode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.route_mode AS ENUM (
    'endpoint',
    'hold',
    'reject'
);

--
-- Name: sequence_step_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.sequence_step_type AS ENUM (
    'email',
    'delay',
    'condition'
);

--
-- Name: server_mode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.server_mode AS ENUM (
    'live',
    'development'
);

--
-- Name: server_send_mode; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.server_send_mode AS ENUM (
    'smtp',
    'api',
    'outlook'
);

--
-- Name: user_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_role AS ENUM (
    'admin',
    'member',
    'viewer'
);

--
-- Name: webhook_event; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.webhook_event AS ENUM (
    'message_sent',
    'message_delivered',
    'message_bounced',
    'message_held',
    'message_opened',
    'link_clicked',
    'domain_verified',
    'spam_alert',
    'test'
);

--
-- Name: can_manage_org_member(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.can_manage_org_member(target_organization_id uuid, target_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_users ou
        JOIN public.organizations o ON o.id = ou.organization_id
        WHERE ou.organization_id = target_organization_id
          AND ou.user_id = auth.uid()
          AND ou.role = 'admin'
          AND o.owner_id <> target_user_id
    );
$$;

--
-- Name: is_campaign_lead_org_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_campaign_lead_org_member(target_campaign_lead_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.campaign_leads cl
        JOIN public.campaigns c ON c.id = cl.campaign_id
        JOIN public.organization_users ou ON ou.organization_id = c.organization_id
        WHERE cl.id = target_campaign_lead_id
          AND ou.user_id = auth.uid()
    );
$$;

--
-- Name: is_campaign_org_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_campaign_org_member(target_campaign_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.campaigns c
        JOIN public.organization_users ou ON ou.organization_id = c.organization_id
        WHERE c.id = target_campaign_id
          AND ou.user_id = auth.uid()
    );
$$;

--
-- Name: is_org_admin(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_org_admin(target_organization_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_users
        WHERE organization_id = target_organization_id
          AND user_id = auth.uid()
          AND role = 'admin'
    );
$$;

--
-- Name: is_org_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_org_member(target_organization_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_users
        WHERE organization_id = target_organization_id
          AND user_id = auth.uid()
    );
$$;

--
-- Name: is_platform_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_platform_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.users
        WHERE id = auth.uid()
          AND is_admin = true
    );
$$;

--
-- Name: is_sequence_org_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_sequence_org_member(target_sequence_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.sequences s
        JOIN public.campaigns c ON c.id = s.campaign_id
        JOIN public.organization_users ou ON ou.organization_id = c.organization_id
        WHERE s.id = target_sequence_id
          AND ou.user_id = auth.uid()
    );
$$;

--
-- Name: is_webhook_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_webhook_member(target_webhook_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.webhooks w
        JOIN public.organization_users ou ON ou.organization_id = w.organization_id
        WHERE w.id = target_webhook_id
          AND ou.user_id = auth.uid()
    );
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: address_endpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.address_endpoints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    email_address text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: campaign_leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaign_leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    lead_id uuid NOT NULL,
    assigned_email_account_id uuid,
    current_step_id uuid,
    current_step_order integer DEFAULT 0 NOT NULL,
    status public.lead_status DEFAULT 'new'::public.lead_status NOT NULL,
    next_scheduled_at timestamp without time zone,
    total_opens integer DEFAULT 0 NOT NULL,
    total_clicks integer DEFAULT 0 NOT NULL,
    total_replies integer DEFAULT 0 NOT NULL,
    first_contacted_at timestamp without time zone,
    last_contacted_at timestamp without time zone,
    last_replied_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    next_follow_up_at timestamp without time zone,
    follow_up_count integer DEFAULT 0 NOT NULL,
    last_reply_message_id text,
    last_reply_text text,
    last_reply_at timestamp without time zone
);

--
-- Name: campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    status public.campaign_status DEFAULT 'draft'::public.campaign_status NOT NULL,
    from_name text,
    reply_to_email text,
    timezone text DEFAULT 'UTC'::text NOT NULL,
    send_on_weekends boolean DEFAULT false NOT NULL,
    send_start_time text DEFAULT '09:00'::text NOT NULL,
    send_end_time text DEFAULT '17:00'::text NOT NULL,
    track_opens boolean DEFAULT true NOT NULL,
    track_clicks boolean DEFAULT true NOT NULL,
    total_leads integer DEFAULT 0 NOT NULL,
    leads_contacted integer DEFAULT 0 NOT NULL,
    total_opens integer DEFAULT 0 NOT NULL,
    total_clicks integer DEFAULT 0 NOT NULL,
    total_replies integer DEFAULT 0 NOT NULL,
    total_bounces integer DEFAULT 0 NOT NULL,
    total_unsubscribes integer DEFAULT 0 NOT NULL,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    agentic_followup_enabled boolean DEFAULT false NOT NULL,
    max_follow_ups integer DEFAULT 2 NOT NULL,
    ai_autonomous_enabled boolean DEFAULT false NOT NULL,
    agent_credential_id uuid,
    agent_idempotency_key text,
    activation_approval_id uuid,
    paused_at timestamp without time zone,
    paused_reason text,
    content_language text DEFAULT 'en'::text NOT NULL,
    CONSTRAINT campaigns_content_language_valid CHECK ((content_language ~ '^[a-z]{2}(-[A-Z]{2})?$'::text)),
    CONSTRAINT campaigns_paused_reason_check CHECK (((paused_reason IS NULL) OR (paused_reason = ANY (ARRAY['human'::text, 'agent'::text, 'bounce_rate'::text, 'unsubscribe_rate'::text]))))
);

--
-- Name: contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    email text NOT NULL,
    first_name text,
    last_name text,
    company text,
    emailed_count integer DEFAULT 0 NOT NULL,
    last_emailed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.credentials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    type public.credential_type DEFAULT 'smtp'::public.credential_type NOT NULL,
    key text NOT NULL,
    secret_hash text,
    last_used_at timestamp without time zone,
    expires_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    rcpt_to text NOT NULL,
    status public.message_status DEFAULT 'pending'::public.message_status NOT NULL,
    details text,
    output text,
    sent_with_ssl boolean DEFAULT false,
    sent_at timestamp without time zone,
    delivered_at timestamp without time zone,
    bounced_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: dmarc_report_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dmarc_report_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    report_id uuid NOT NULL,
    source_ip text,
    message_count integer DEFAULT 1 NOT NULL,
    disposition text,
    dkim_result text,
    dkim_domain text,
    spf_result text,
    spf_domain text,
    header_from text,
    policy_dkim_aligned text,
    policy_spf_aligned text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: dmarc_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dmarc_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid,
    domain text NOT NULL,
    reporting_org text NOT NULL,
    report_id text NOT NULL,
    date_range_begin timestamp with time zone NOT NULL,
    date_range_end timestamp with time zone NOT NULL,
    source_message_id uuid,
    record_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.domains (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    verification_token text,
    verification_method text DEFAULT 'dns'::text,
    verification_status public.domain_verification DEFAULT 'pending'::public.domain_verification NOT NULL,
    verified_at timestamp without time zone,
    dkim_private_key text,
    dkim_public_key text,
    dkim_selector text DEFAULT 'skaleclub'::text,
    spf_status text DEFAULT 'pending'::text,
    spf_error text,
    mx_status text DEFAULT 'pending'::text,
    mx_error text,
    return_path_status text DEFAULT 'pending'::text,
    return_path_error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    dkim_status text DEFAULT 'pending'::text,
    dkim_error text,
    dmarc_status text DEFAULT 'pending'::text,
    dmarc_error text,
    organization_id uuid NOT NULL
);

--
-- Name: email_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    email text NOT NULL,
    display_name text,
    smtp_host text,
    smtp_port integer DEFAULT 587,
    smtp_username text,
    smtp_password text,
    smtp_secure boolean DEFAULT true,
    imap_host text,
    imap_port integer DEFAULT 993,
    imap_username text,
    imap_password text,
    imap_secure boolean DEFAULT true,
    daily_send_limit integer DEFAULT 50 NOT NULL,
    current_daily_sent integer DEFAULT 0 NOT NULL,
    min_minutes_between_emails integer DEFAULT 5 NOT NULL,
    max_minutes_between_emails integer DEFAULT 30 NOT NULL,
    warmup_enabled boolean DEFAULT true NOT NULL,
    warmup_days integer DEFAULT 14 NOT NULL,
    warmup_current_day integer DEFAULT 0 NOT NULL,
    status public.email_account_status DEFAULT 'pending'::public.email_account_status NOT NULL,
    last_error text,
    last_sync_at timestamp without time zone,
    verified_at timestamp without time zone,
    total_sent integer DEFAULT 0 NOT NULL,
    total_opens integer DEFAULT 0 NOT NULL,
    total_clicks integer DEFAULT 0 NOT NULL,
    total_replies integer DEFAULT 0 NOT NULL,
    total_bounces integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    provider public.email_provider DEFAULT 'smtp'::public.email_provider NOT NULL,
    outlook_mailbox_id uuid,
    last_sent_at timestamp without time zone,
    mailbox_provider text DEFAULT 'manual'::text NOT NULL,
    provider_ref text,
    warmup_source text DEFAULT 'none'::text NOT NULL,
    warmup_only boolean DEFAULT false NOT NULL,
    warmup_started_at timestamp without time zone,
    warmup_sent_today integer DEFAULT 0 NOT NULL,
    warmup_attested_at timestamp without time zone,
    warmup_attested_by uuid,
    CONSTRAINT email_accounts_warmup_source_check CHECK ((warmup_source = ANY (ARRAY['none'::text, 'internal'::text, 'vendor'::text, 'provider'::text])))
);

--
-- Name: email_accounts_credential_backup_20260815; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_accounts_credential_backup_20260815 (
    account_id uuid NOT NULL,
    email text NOT NULL,
    smtp_password text,
    imap_password text,
    backed_up_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: greylist; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.greylist (
    key text NOT NULL,
    first_seen timestamp with time zone DEFAULT now() NOT NULL,
    last_seen timestamp with time zone DEFAULT now() NOT NULL,
    passed boolean DEFAULT false NOT NULL
);

--
-- Name: http_endpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.http_endpoints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    method text DEFAULT 'POST'::text NOT NULL,
    headers jsonb DEFAULT '{}'::jsonb,
    include_original boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: inbox_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    send_command_id uuid,
    created_by_user_id uuid,
    storage_bucket text DEFAULT 'xmail-inbox-attachments'::text NOT NULL,
    storage_path text NOT NULL,
    filename text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint DEFAULT 0 NOT NULL,
    checksum text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_attachments_path_check CHECK (((length(btrim(storage_path)) > 0) AND (length(btrim(storage_bucket)) > 0))),
    CONSTRAINT inbox_attachments_size_check CHECK (((size_bytes >= 0) AND (size_bytes <= 26214400))),
    CONSTRAINT inbox_attachments_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'failed'::text, 'deleted'::text])))
);

--
-- Name: inbox_conversation_labels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_conversation_labels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    label_id uuid NOT NULL,
    created_by_user_id uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: inbox_labels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_labels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    name text NOT NULL,
    color text,
    created_by_user_id uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_labels_name_check CHECK (((length(btrim(name)) > 0) AND (length(name) <= 80)))
);

--
-- Name: inbox_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_reminders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    remind_at timestamp without time zone NOT NULL,
    note text,
    status text DEFAULT 'scheduled'::text NOT NULL,
    notified_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_reminders_notified_requires_timestamp CHECK (((status <> 'notified'::text) OR (notified_at IS NOT NULL))),
    CONSTRAINT inbox_reminders_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'notified'::text, 'cancelled'::text, 'done'::text])))
);

--
-- Name: inbox_reply_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_reply_alerts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    reply_message_id uuid NOT NULL,
    first_alerted_at timestamp with time zone DEFAULT now() NOT NULL,
    last_alerted_at timestamp with time zone DEFAULT now() NOT NULL,
    alert_count integer DEFAULT 1 NOT NULL,
    last_kind text DEFAULT 'first'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_reply_alerts_count_check CHECK ((alert_count >= 1)),
    CONSTRAINT inbox_reply_alerts_kind_check CHECK ((last_kind = ANY (ARRAY['first'::text, 'reminder'::text, 'summary'::text])))
);

--
-- Name: inbox_send_commands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_send_commands (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    email_account_id uuid NOT NULL,
    source_message_id uuid,
    mode text NOT NULL,
    to_recipients jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_recipients jsonb DEFAULT '[]'::jsonb NOT NULL,
    bcc_recipients jsonb DEFAULT '[]'::jsonb NOT NULL,
    subject text,
    body_text text,
    body_html text,
    in_reply_to text,
    message_references text,
    attachment_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    scheduled_at timestamp without time zone,
    due_at timestamp without time zone DEFAULT now() NOT NULL,
    lease_token uuid,
    lease_expires_at timestamp without time zone,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 8 NOT NULL,
    last_error text,
    last_policy_code text,
    idempotency_key text NOT NULL,
    resulting_conversation_message_id uuid,
    resulting_outreach_email_id uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_send_commands_attempts_check CHECK (((attempts >= 0) AND (max_attempts >= 1) AND (attempts <= max_attempts))),
    CONSTRAINT inbox_send_commands_idempotency_key_check CHECK ((length(btrim(idempotency_key)) > 0)),
    CONSTRAINT inbox_send_commands_lease_check CHECK (((lease_token IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT inbox_send_commands_mode_check CHECK ((mode = ANY (ARRAY['reply'::text, 'reply_all'::text, 'forward'::text]))),
    CONSTRAINT inbox_send_commands_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'scheduled'::text, 'queued'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text, 'held'::text])))
);

--
-- Name: inbox_snippets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inbox_snippets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    created_by_user_id uuid,
    name text NOT NULL,
    body text NOT NULL,
    shortcut text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT inbox_snippets_name_check CHECK (((length(btrim(name)) > 0) AND (length(name) <= 120)))
);

--
-- Name: lead_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lead_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    color text DEFAULT '#3B82F6'::text,
    lead_count integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    email text NOT NULL,
    first_name text,
    last_name text,
    company_name text,
    company_size text,
    industry text,
    title text,
    website text,
    linkedin_url text,
    phone text,
    location text,
    custom_fields jsonb DEFAULT '{}'::jsonb,
    status public.lead_status DEFAULT 'new'::public.lead_status NOT NULL,
    source text,
    lead_list_id uuid,
    total_emails_sent integer DEFAULT 0 NOT NULL,
    total_opens integer DEFAULT 0 NOT NULL,
    total_clicks integer DEFAULT 0 NOT NULL,
    total_replies integer DEFAULT 0 NOT NULL,
    last_contacted_at timestamp without time zone,
    last_replied_at timestamp without time zone,
    unsubscribed_at timestamp without time zone,
    unsubscribed_reason text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    email_verification_status text DEFAULT 'unknown'::text NOT NULL,
    email_verification_provider text,
    email_verified_at timestamp without time zone,
    icp_score integer,
    icp_tier text,
    icp_score_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    enriched_at timestamp without time zone,
    CONSTRAINT leads_email_lowercase CHECK ((email = lower(email))),
    CONSTRAINT leads_email_verification_status_check CHECK ((email_verification_status = ANY (ARRAY['unknown'::text, 'verified'::text, 'likely'::text, 'unavailable'::text, 'invalid'::text]))),
    CONSTRAINT leads_icp_score_check CHECK (((icp_score IS NULL) OR ((icp_score >= 0) AND (icp_score <= 100)))),
    CONSTRAINT leads_icp_tier_check CHECK (((icp_tier IS NULL) OR (icp_tier = ANY (ARRAY['a'::text, 'b'::text, 'c'::text, 'disqualified'::text]))))
);

--
-- Name: mail_filters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_filters (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mailbox_id uuid NOT NULL,
    name text NOT NULL,
    conditions jsonb NOT NULL,
    actions jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: mail_folders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_folders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mailbox_id uuid NOT NULL,
    remote_id text NOT NULL,
    name text NOT NULL,
    type text DEFAULT 'custom'::text,
    unread_count integer DEFAULT 0 NOT NULL,
    total_count integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    uid_validity integer DEFAULT 1 NOT NULL,
    uid_next integer DEFAULT 1 NOT NULL
);

--
-- Name: mail_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mailbox_id uuid NOT NULL,
    folder_id uuid NOT NULL,
    message_id text,
    in_reply_to text,
    "references" text,
    subject text,
    from_address text,
    from_name text,
    to_addresses jsonb DEFAULT '[]'::jsonb,
    cc_addresses jsonb DEFAULT '[]'::jsonb,
    bcc_addresses jsonb DEFAULT '[]'::jsonb,
    plain_body text,
    html_body text,
    headers jsonb DEFAULT '{}'::jsonb,
    attachments jsonb DEFAULT '[]'::jsonb,
    has_attachments boolean DEFAULT false NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    is_starred boolean DEFAULT false NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    is_draft boolean DEFAULT false NOT NULL,
    remote_uid integer,
    remote_date timestamp without time zone,
    size integer DEFAULT 0,
    received_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: mailbox_delegates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mailbox_delegates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mailbox_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: mailboxes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mailboxes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    email text NOT NULL,
    display_name text,
    smtp_host text NOT NULL,
    smtp_port integer DEFAULT 587 NOT NULL,
    smtp_username text NOT NULL,
    smtp_password_encrypted text NOT NULL,
    smtp_secure boolean DEFAULT true NOT NULL,
    imap_host text NOT NULL,
    imap_port integer DEFAULT 993 NOT NULL,
    imap_username text NOT NULL,
    imap_password_encrypted text NOT NULL,
    imap_secure boolean DEFAULT true NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    last_sync_at timestamp without time zone,
    sync_error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_native boolean DEFAULT false NOT NULL,
    skip_tls_verify boolean DEFAULT false NOT NULL
);

--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id text,
    token text NOT NULL,
    direction text NOT NULL,
    from_address text NOT NULL,
    from_name text,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_addresses jsonb DEFAULT '[]'::jsonb,
    bcc_addresses jsonb DEFAULT '[]'::jsonb,
    subject text,
    plain_body text,
    html_body text,
    attachments jsonb DEFAULT '[]'::jsonb,
    headers jsonb DEFAULT '{}'::jsonb,
    status public.message_status DEFAULT 'pending'::public.message_status NOT NULL,
    held boolean DEFAULT false NOT NULL,
    hold_expiry timestamp without time zone,
    held_reason text,
    spam_score integer,
    spam_checks jsonb DEFAULT '[]'::jsonb,
    sent_at timestamp without time zone,
    delivered_at timestamp without time zone,
    bounced_at timestamp without time zone,
    opened_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL,
    clicked_at timestamp without time zone
);

--
-- Name: microsite_mail_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.microsite_mail_domains (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    domain text NOT NULL,
    organization_id uuid NOT NULL,
    domain_id uuid,
    site_ref text NOT NULL,
    mailbox_id uuid,
    mailbox_user_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT microsite_mail_domains_domain_check CHECK (((domain = lower(domain)) AND ((length(domain) >= 3) AND (length(domain) <= 253)))),
    CONSTRAINT microsite_mail_domains_site_ref_check CHECK (((length(site_ref) >= 1) AND (length(site_ref) <= 200)))
);

--
-- Name: microsite_provisioning_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.microsite_provisioning_audit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    action text NOT NULL,
    domain text NOT NULL,
    site_ref text,
    outcome text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT microsite_provisioning_audit_outcome_check CHECK ((outcome = ANY (ARRAY['success'::text, 'denied'::text, 'failed'::text])))
);

--
-- Name: organization_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organization_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role public.user_role DEFAULT 'member'::public.user_role NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: organizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organizations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    timezone text DEFAULT 'UTC'::text NOT NULL,
    owner_id uuid NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    outreach_enabled boolean DEFAULT true NOT NULL
);

--
-- Name: outlook_mailboxes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outlook_mailboxes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    display_name text,
    microsoft_user_id text NOT NULL,
    tenant_id text,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    access_token_encrypted text NOT NULL,
    refresh_token_encrypted text NOT NULL,
    token_expires_at timestamp without time zone NOT NULL,
    status public.outlook_mailbox_status DEFAULT 'active'::public.outlook_mailbox_status NOT NULL,
    last_synced_at timestamp without time zone,
    last_send_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: outreach_action_approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_action_approvals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    requester_agent_credential_id uuid,
    requester_user_id uuid NOT NULL,
    reviewer_user_id uuid,
    action_kind text NOT NULL,
    resource_type text NOT NULL,
    resource_id text NOT NULL,
    idempotency_key text NOT NULL,
    status text DEFAULT 'requested'::text NOT NULL,
    request_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    maximum_credit_cost integer DEFAULT 0 NOT NULL,
    review_note text,
    requested_at timestamp without time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp without time zone,
    execution_started_at timestamp without time zone,
    executed_at timestamp without time zone,
    expires_at timestamp without time zone DEFAULT (now() + '24:00:00'::interval) NOT NULL,
    failure_reason text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_action_approvals_action_check CHECK ((action_kind = ANY (ARRAY['prospect_enrichment'::text, 'campaign_activation'::text, 'campaign_enrollment'::text]))),
    CONSTRAINT outreach_action_approvals_credit_nonnegative CHECK ((maximum_credit_cost >= 0)),
    CONSTRAINT outreach_action_approvals_execution_order CHECK (((executed_at IS NULL) OR (execution_started_at IS NOT NULL))),
    CONSTRAINT outreach_action_approvals_expiry_order CHECK ((expires_at > requested_at)),
    CONSTRAINT outreach_action_approvals_payload_object CHECK ((jsonb_typeof(request_payload) = 'object'::text)),
    CONSTRAINT outreach_action_approvals_resource_check CHECK (((length(btrim(resource_type)) > 0) AND (length(btrim(resource_id)) > 0))),
    CONSTRAINT outreach_action_approvals_review_pair CHECK (((reviewer_user_id IS NULL) = (reviewed_at IS NULL))),
    CONSTRAINT outreach_action_approvals_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'rejected'::text, 'executing'::text, 'executed'::text, 'failed'::text, 'expired'::text, 'cancelled'::text])))
);

--
-- Name: outreach_agent_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_agent_audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    credential_id uuid,
    actor_user_id uuid,
    action text NOT NULL,
    resource_type text,
    resource_id text,
    request_id text,
    outcome text DEFAULT 'success'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_agent_audit_metadata_object CHECK ((jsonb_typeof(metadata) = 'object'::text)),
    CONSTRAINT outreach_agent_audit_outcome_check CHECK ((outcome = ANY (ARRAY['success'::text, 'denied'::text, 'failed'::text])))
);

--
-- Name: outreach_agent_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_agent_credentials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    principal_user_id uuid NOT NULL,
    created_by_user_id uuid NOT NULL,
    name text NOT NULL,
    key_prefix text NOT NULL,
    key_hash text NOT NULL,
    scopes jsonb DEFAULT '[]'::jsonb NOT NULL,
    event_cursor bigint DEFAULT 0 NOT NULL,
    expires_at timestamp without time zone,
    revoked_at timestamp without time zone,
    last_used_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_agent_credentials_event_cursor_non_negative CHECK ((event_cursor >= 0)),
    CONSTRAINT outreach_agent_credentials_scopes_array CHECK ((jsonb_typeof(scopes) = 'array'::text))
);

--
-- Name: outreach_ai_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_ai_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid,
    campaign_id uuid,
    campaign_lead_id uuid,
    trigger_message_id uuid,
    input_message_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    context_hash text,
    run_kind text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    action text,
    prompt_version text,
    provider text,
    model text,
    model_parameters jsonb DEFAULT '{}'::jsonb NOT NULL,
    output_subject text,
    output_body text,
    output_outcome text,
    policy_code text,
    policy_retry_at timestamp without time zone,
    actor_user_id uuid,
    approved_by_user_id uuid,
    approved_at timestamp without time zone,
    send_command_id uuid,
    outreach_email_id uuid,
    lease_token uuid,
    lease_expires_at timestamp without time zone,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 5 NOT NULL,
    idempotency_key text NOT NULL,
    latency_ms integer,
    prompt_tokens integer,
    completion_tokens integer,
    total_tokens integer,
    error_code text,
    error_detail text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_ai_runs_action_check CHECK (((action IS NULL) OR (action = ANY (ARRAY['draft'::text, 'wait'::text, 'complete'::text, 'escalate'::text, 'none'::text])))),
    CONSTRAINT outreach_ai_runs_approval_check CHECK (((approved_by_user_id IS NULL) = (approved_at IS NULL))),
    CONSTRAINT outreach_ai_runs_attempts_check CHECK (((attempts >= 0) AND (max_attempts >= 1) AND (attempts <= max_attempts))),
    CONSTRAINT outreach_ai_runs_idempotency_key_check CHECK ((length(btrim(idempotency_key)) > 0)),
    CONSTRAINT outreach_ai_runs_kind_check CHECK ((run_kind = ANY (ARRAY['draft'::text, 'autonomous'::text]))),
    CONSTRAINT outreach_ai_runs_lease_check CHECK (((lease_token IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT outreach_ai_runs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'running'::text, 'awaiting_approval'::text, 'completed'::text, 'failed'::text, 'deferred'::text, 'cancelled'::text])))
);

--
-- Name: outreach_ai_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_ai_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    draft_assistance_enabled boolean DEFAULT false NOT NULL,
    autonomous_enabled boolean DEFAULT false NOT NULL,
    autonomy_paused_at timestamp without time zone,
    autonomy_paused_reason text,
    model_profile text,
    max_autonomous_follow_ups integer DEFAULT 2 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_ai_settings_max_follow_ups_check CHECK (((max_autonomous_follow_ups >= 0) AND (max_autonomous_follow_ups <= 100))),
    CONSTRAINT outreach_ai_settings_pause_reason_requires_pause CHECK (((autonomy_paused_reason IS NULL) OR (autonomy_paused_at IS NOT NULL)))
);

--
-- Name: outreach_analytics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_analytics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    campaign_id uuid,
    email_account_id uuid,
    date timestamp without time zone NOT NULL,
    emails_sent integer DEFAULT 0 NOT NULL,
    emails_delivered integer DEFAULT 0 NOT NULL,
    emails_bounced integer DEFAULT 0 NOT NULL,
    opens integer DEFAULT 0 NOT NULL,
    clicks integer DEFAULT 0 NOT NULL,
    replies integer DEFAULT 0 NOT NULL,
    unsubscribes integer DEFAULT 0 NOT NULL,
    leads_added integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: outreach_conversation_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_conversation_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    email_account_id uuid NOT NULL,
    outreach_email_id uuid,
    direction text NOT NULL,
    provider text NOT NULL,
    provider_message_id text,
    provider_thread_id text,
    source_key text NOT NULL,
    internet_message_id text,
    in_reply_to text,
    message_references text,
    subject text,
    from_address text,
    from_name text,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    bcc_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    reply_to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    plain_body text,
    html_body text,
    headers jsonb DEFAULT '{}'::jsonb NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    has_attachments boolean DEFAULT false NOT NULL,
    classification text DEFAULT 'other'::text NOT NULL,
    match_strategy text,
    match_confidence text,
    sent_at timestamp without time zone,
    received_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_conversation_messages_classification_check CHECK ((classification = ANY (ARRAY['reply'::text, 'bounce'::text, 'auto_reply'::text, 'other'::text]))),
    CONSTRAINT outreach_conversation_messages_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text]))),
    CONSTRAINT outreach_conversation_messages_match_strategy_check CHECK (((match_strategy IS NULL) OR (match_strategy = ANY (ARRAY['in_reply_to'::text, 'references'::text, 'provider_thread'::text, 'address_heuristic'::text, 'outbound'::text, 'none'::text])))),
    CONSTRAINT outreach_conversation_messages_provider_check CHECK ((provider = ANY (ARRAY['smtp'::text, 'outlook'::text, 'native'::text]))),
    CONSTRAINT outreach_conversation_messages_source_key_check CHECK ((length(btrim(source_key)) > 0))
);

--
-- Name: outreach_conversation_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_conversation_participants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    address text NOT NULL,
    name text,
    role text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_conversation_participants_address_check CHECK ((length(btrim(address)) > 0)),
    CONSTRAINT outreach_conversation_participants_role_check CHECK ((role = ANY (ARRAY['from'::text, 'to'::text, 'cc'::text, 'bcc'::text, 'reply_to'::text])))
);

--
-- Name: outreach_conversation_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_conversation_reads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    user_id uuid NOT NULL,
    last_read_message_id uuid,
    last_read_at timestamp without time zone DEFAULT now() NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: outreach_conversations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_conversations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    email_account_id uuid NOT NULL,
    lead_id uuid,
    campaign_id uuid,
    campaign_lead_id uuid,
    provider_thread_id text,
    thread_key text NOT NULL,
    normalized_subject text,
    status text DEFAULT 'open'::text NOT NULL,
    last_message_id uuid,
    last_message_at timestamp without time zone,
    last_inbound_at timestamp without time zone,
    last_outbound_at timestamp without time zone,
    latest_message_preview text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    archived_at timestamp without time zone,
    archived_by_user_id uuid,
    CONSTRAINT outreach_conversations_campaign_lead_requires_campaign CHECK (((campaign_lead_id IS NULL) OR (campaign_id IS NOT NULL))),
    CONSTRAINT outreach_conversations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text]))),
    CONSTRAINT outreach_conversations_thread_key_check CHECK ((length(btrim(thread_key)) > 0))
);

--
-- Name: outreach_cost_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_cost_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    occurred_at timestamp without time zone DEFAULT now() NOT NULL,
    category text NOT NULL,
    basis text NOT NULL,
    quantity numeric(20,4) NOT NULL,
    unit text NOT NULL,
    unit_cost_micros bigint NOT NULL,
    amount_micros bigint NOT NULL,
    currency text DEFAULT 'usd'::text NOT NULL,
    rate_id uuid,
    provider text,
    model text,
    run_id uuid,
    campaign_id uuid,
    email_account_id uuid,
    ai_run_id uuid,
    assessment_id uuid,
    dedup_key text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_cost_entries_amount_nonnegative CHECK ((amount_micros >= 0)),
    CONSTRAINT outreach_cost_entries_basis_check CHECK ((basis = ANY (ARRAY['actual'::text, 'estimated'::text, 'amortized'::text]))),
    CONSTRAINT outreach_cost_entries_category_check CHECK ((category = ANY (ARRAY['lead_source'::text, 'email_verification'::text, 'llm_tokens'::text, 'inbox_subscription'::text, 'domain'::text, 'infrastructure'::text]))),
    CONSTRAINT outreach_cost_entries_detail_object CHECK ((jsonb_typeof(detail) = 'object'::text)),
    CONSTRAINT outreach_cost_entries_quantity_nonnegative CHECK ((quantity >= (0)::numeric)),
    CONSTRAINT outreach_cost_entries_unit_check CHECK ((unit = ANY (ARRAY['credit'::text, 'token'::text, 'month'::text, 'year'::text, 'result'::text])))
);

--
-- Name: outreach_cost_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_cost_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid,
    category text NOT NULL,
    unit text NOT NULL,
    provider text,
    model text,
    unit_cost_micros bigint NOT NULL,
    currency text DEFAULT 'usd'::text NOT NULL,
    valid_from timestamp without time zone DEFAULT now() NOT NULL,
    valid_to timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_cost_rates_category_check CHECK ((category = ANY (ARRAY['lead_source'::text, 'email_verification'::text, 'llm_tokens'::text, 'inbox_subscription'::text, 'domain'::text, 'infrastructure'::text]))),
    CONSTRAINT outreach_cost_rates_unit_check CHECK ((unit = ANY (ARRAY['credit'::text, 'token'::text, 'month'::text, 'year'::text, 'result'::text]))),
    CONSTRAINT outreach_cost_rates_unit_cost_nonnegative CHECK ((unit_cost_micros >= 0))
);

--
-- Name: outreach_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    campaign_id uuid,
    campaign_lead_id uuid,
    sequence_step_id uuid,
    email_account_id uuid NOT NULL,
    message_id text,
    subject text NOT NULL,
    plain_body text,
    html_body text,
    ab_variant text,
    sent_at timestamp without time zone,
    delivered_at timestamp without time zone,
    opened_at timestamp without time zone,
    opened_count integer DEFAULT 0 NOT NULL,
    clicked_at timestamp without time zone,
    clicked_count integer DEFAULT 0 NOT NULL,
    replied_at timestamp without time zone,
    bounced_at timestamp without time zone,
    bounce_reason text,
    unsubscribed_at timestamp without time zone,
    status public.message_status DEFAULT 'pending'::public.message_status NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    tracking_token text NOT NULL,
    origin text DEFAULT 'campaign'::text NOT NULL,
    idempotency_key text NOT NULL,
    to_address text NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 3 NOT NULL,
    next_attempt_at timestamp without time zone,
    lease_token uuid,
    lease_expires_at timestamp without time zone,
    dispatch_started_at timestamp without time zone,
    last_attempt_at timestamp without time zone,
    last_error_code text,
    in_reply_to text,
    message_references text,
    capacity_reserved_at timestamp without time zone,
    capacity_released_at timestamp without time zone,
    CONSTRAINT outreach_emails_attempts_check CHECK (((attempt_count >= 0) AND (max_attempts >= 1) AND (attempt_count <= max_attempts))),
    CONSTRAINT outreach_emails_capacity_reservation_check CHECK (((capacity_released_at IS NULL) OR (capacity_reserved_at IS NOT NULL))),
    CONSTRAINT outreach_emails_origin_check CHECK ((origin = ANY (ARRAY['campaign'::text, 'manual'::text, 'agentic'::text, 'unified_inbox'::text]))),
    CONSTRAINT outreach_emails_origin_shape_check CHECK ((((origin = 'campaign'::text) AND (campaign_id IS NOT NULL) AND (campaign_lead_id IS NOT NULL) AND (sequence_step_id IS NOT NULL) AND (tracking_token IS NOT NULL)) OR ((origin = 'agentic'::text) AND (campaign_id IS NOT NULL) AND (campaign_lead_id IS NOT NULL) AND (sequence_step_id IS NULL)) OR ((origin = ANY (ARRAY['manual'::text, 'unified_inbox'::text])) AND (campaign_id IS NULL) AND (campaign_lead_id IS NULL) AND (sequence_step_id IS NULL)))),
    CONSTRAINT outreach_emails_recipient_key_check CHECK (((length(btrim(to_address)) > 0) AND (length(btrim(idempotency_key)) > 0)))
);

--
-- Name: outreach_event_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_event_outbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sequence_number bigint NOT NULL,
    organization_id uuid NOT NULL,
    deduplication_key text NOT NULL,
    event_type text NOT NULL,
    schema_version integer DEFAULT 1 NOT NULL,
    aggregate_type text NOT NULL,
    aggregate_id text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    occurred_at timestamp without time zone DEFAULT now() NOT NULL,
    xphere_delivery_enabled boolean DEFAULT true NOT NULL,
    xphere_delivered_at timestamp without time zone,
    xphere_attempts integer DEFAULT 0 NOT NULL,
    xphere_next_attempt_at timestamp without time zone DEFAULT now() NOT NULL,
    xphere_last_error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_event_outbox_attempts_non_negative CHECK ((xphere_attempts >= 0)),
    CONSTRAINT outreach_event_outbox_payload_object CHECK ((jsonb_typeof(payload) = 'object'::text)),
    CONSTRAINT outreach_event_outbox_schema_version_positive CHECK ((schema_version >= 1))
);

--
-- Name: outreach_event_outbox_sequence_number_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.outreach_event_outbox_sequence_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: outreach_event_outbox_sequence_number_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.outreach_event_outbox_sequence_number_seq OWNED BY public.outreach_event_outbox.sequence_number;

--
-- Name: outreach_icp_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_icp_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    is_default boolean DEFAULT false NOT NULL,
    qualification_threshold integer DEFAULT 60 NOT NULL,
    criteria jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_by_user_id uuid NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_icp_profiles_criteria_object CHECK ((jsonb_typeof(criteria) = 'object'::text)),
    CONSTRAINT outreach_icp_profiles_threshold_check CHECK (((qualification_threshold >= 0) AND (qualification_threshold <= 100)))
);

--
-- Name: outreach_provider_cursors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_provider_cursors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    email_account_id uuid NOT NULL,
    provider text NOT NULL,
    delta_cursor text,
    uid_validity bigint,
    last_uid bigint,
    last_received_at timestamp without time zone,
    last_provider_message_id text,
    lease_token uuid,
    lease_expires_at timestamp without time zone,
    last_success_at timestamp without time zone,
    last_error text,
    last_error_at timestamp without time zone,
    retry_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT outreach_provider_cursors_lease_check CHECK (((lease_token IS NULL) = (lease_expires_at IS NULL))),
    CONSTRAINT outreach_provider_cursors_provider_check CHECK ((provider = ANY (ARRAY['smtp'::text, 'outlook'::text, 'native'::text]))),
    CONSTRAINT outreach_provider_cursors_uid_state_check CHECK (((last_uid IS NULL) OR (uid_validity IS NOT NULL)))
);

--
-- Name: outreach_provider_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_provider_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    email_account_id uuid NOT NULL,
    provider text NOT NULL,
    provider_message_id text NOT NULL,
    message_id text,
    in_reply_to text,
    message_references text,
    classification text NOT NULL,
    from_address text,
    to_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    cc_addresses jsonb DEFAULT '[]'::jsonb NOT NULL,
    subject text,
    text_body text,
    html_body text,
    headers jsonb DEFAULT '{}'::jsonb NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    received_at timestamp without time zone NOT NULL,
    processed_at timestamp without time zone,
    processing_error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    materialization_status text DEFAULT 'pending'::text NOT NULL,
    materialization_lease_token uuid,
    materialization_lease_expires_at timestamp without time zone,
    materialization_attempts integer DEFAULT 0 NOT NULL,
    materialization_error text,
    materialized_at timestamp without time zone,
    conversation_message_id uuid,
    CONSTRAINT outreach_provider_events_classification_check CHECK ((classification = ANY (ARRAY['reply'::text, 'bounce'::text, 'auto_reply'::text, 'other'::text]))),
    CONSTRAINT outreach_provider_events_materialization_attempts_check CHECK ((materialization_attempts >= 0)),
    CONSTRAINT outreach_provider_events_materialization_lease_check CHECK (((materialization_lease_token IS NULL) = (materialization_lease_expires_at IS NULL))),
    CONSTRAINT outreach_provider_events_materialization_status_check CHECK ((materialization_status = ANY (ARRAY['pending'::text, 'processing'::text, 'materialized'::text, 'failed'::text, 'skipped'::text]))),
    CONSTRAINT outreach_provider_events_materialized_requires_message CHECK (((materialization_status <> 'materialized'::text) OR ((materialized_at IS NOT NULL) AND (conversation_message_id IS NOT NULL)))),
    CONSTRAINT outreach_provider_events_provider_check CHECK ((provider = ANY (ARRAY['smtp'::text, 'outlook'::text, 'native'::text]))),
    CONSTRAINT outreach_provider_events_provider_message_id_check CHECK ((length(btrim(provider_message_id)) > 0))
);

--
-- Name: outreach_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outreach_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    default_timezone text DEFAULT 'UTC'::text NOT NULL,
    default_send_start_time text DEFAULT '09:00'::text NOT NULL,
    default_send_end_time text DEFAULT '17:00'::text NOT NULL,
    send_on_weekends boolean DEFAULT false NOT NULL,
    track_opens boolean DEFAULT true NOT NULL,
    track_clicks boolean DEFAULT true NOT NULL,
    default_daily_limit integer DEFAULT 50 NOT NULL,
    default_min_minutes_between_emails integer DEFAULT 5 NOT NULL,
    warmup_enabled boolean DEFAULT true NOT NULL,
    warmup_days integer DEFAULT 21 NOT NULL,
    notify_on_reply boolean DEFAULT true NOT NULL,
    notify_on_bounce boolean DEFAULT true NOT NULL,
    notify_on_unsubscribe boolean DEFAULT false NOT NULL,
    weekly_report boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deliverability_guard_enabled boolean DEFAULT true NOT NULL,
    bounce_rate_limit_percent integer DEFAULT 5 NOT NULL,
    bounce_rate_min_sample integer DEFAULT 20 NOT NULL,
    unsubscribe_rate_limit_percent integer DEFAULT 2 NOT NULL,
    unsubscribe_rate_min_sample integer DEFAULT 50 NOT NULL,
    CONSTRAINT outreach_settings_bounce_rate_limit_check CHECK (((bounce_rate_limit_percent >= 1) AND (bounce_rate_limit_percent <= 100))),
    CONSTRAINT outreach_settings_bounce_sample_check CHECK (((bounce_rate_min_sample >= 10) AND (bounce_rate_min_sample <= 10000))),
    CONSTRAINT outreach_settings_unsubscribe_rate_limit_check CHECK (((unsubscribe_rate_limit_percent >= 1) AND (unsubscribe_rate_limit_percent <= 100))),
    CONSTRAINT outreach_settings_unsubscribe_sample_check CHECK (((unsubscribe_rate_min_sample >= 10) AND (unsubscribe_rate_min_sample <= 10000)))
);

--
-- Name: prospect_ai_assessments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.prospect_ai_assessments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    candidate_id uuid NOT NULL,
    agent_credential_id uuid NOT NULL,
    idempotency_key text NOT NULL,
    model_provider text NOT NULL,
    model_name text NOT NULL,
    schema_version integer DEFAULT 1 NOT NULL,
    candidate_input_hash text NOT NULL,
    recommendation text NOT NULL,
    confidence integer NOT NULL,
    rationale text NOT NULL,
    personalization jsonb DEFAULT '{}'::jsonb NOT NULL,
    evidence_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    risk_flags jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    prompt_tokens integer,
    completion_tokens integer,
    CONSTRAINT prospect_ai_assessments_confidence_check CHECK (((confidence >= 0) AND (confidence <= 100))),
    CONSTRAINT prospect_ai_assessments_evidence_array CHECK ((jsonb_typeof(evidence_fields) = 'array'::text)),
    CONSTRAINT prospect_ai_assessments_hash_check CHECK ((candidate_input_hash ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT prospect_ai_assessments_personalization_object CHECK ((jsonb_typeof(personalization) = 'object'::text)),
    CONSTRAINT prospect_ai_assessments_rationale_check CHECK (((length(btrim(rationale)) >= 1) AND (length(btrim(rationale)) <= 2000))),
    CONSTRAINT prospect_ai_assessments_recommendation_check CHECK ((recommendation = ANY (ARRAY['qualified'::text, 'review'::text, 'rejected'::text]))),
    CONSTRAINT prospect_ai_assessments_risk_array CHECK ((jsonb_typeof(risk_flags) = 'array'::text)),
    CONSTRAINT prospect_ai_assessments_schema_version_check CHECK ((schema_version >= 1))
);

--
-- Name: prospect_candidates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.prospect_candidates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    run_id uuid NOT NULL,
    provider text NOT NULL,
    external_person_id text NOT NULL,
    first_name text,
    last_name text,
    title text,
    seniority text,
    linkedin_url text,
    location text,
    company_name text,
    company_domain text,
    company_industry text,
    company_employee_count integer,
    email text,
    email_status text DEFAULT 'unknown'::text NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    score_tier text DEFAULT 'disqualified'::text NOT NULL,
    score_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'discovered'::text NOT NULL,
    raw_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    lead_id uuid,
    enriched_at timestamp without time zone,
    imported_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    imported_as text,
    CONSTRAINT prospect_candidates_breakdown_object CHECK ((jsonb_typeof(score_breakdown) = 'object'::text)),
    CONSTRAINT prospect_candidates_email_status_check CHECK ((email_status = ANY (ARRAY['unknown'::text, 'verified'::text, 'likely'::text, 'unavailable'::text, 'invalid'::text]))),
    CONSTRAINT prospect_candidates_employee_count_check CHECK (((company_employee_count IS NULL) OR (company_employee_count >= 0))),
    CONSTRAINT prospect_candidates_imported_as_check CHECK (((imported_as IS NULL) OR (imported_as = ANY (ARRAY['created'::text, 'existing'::text])))),
    CONSTRAINT prospect_candidates_payload_object CHECK ((jsonb_typeof(raw_payload) = 'object'::text)),
    CONSTRAINT prospect_candidates_provider_check CHECK ((provider = ANY (ARRAY['apollo'::text, 'xcraper'::text]))),
    CONSTRAINT prospect_candidates_score_check CHECK (((score >= 0) AND (score <= 100))),
    CONSTRAINT prospect_candidates_score_tier_check CHECK ((score_tier = ANY (ARRAY['a'::text, 'b'::text, 'c'::text, 'disqualified'::text]))),
    CONSTRAINT prospect_candidates_status_check CHECK ((status = ANY (ARRAY['discovered'::text, 'enriched'::text, 'qualified'::text, 'imported'::text, 'rejected'::text, 'failed'::text])))
);

--
-- Name: prospecting_run_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.prospecting_run_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    run_id uuid NOT NULL,
    candidate_id uuid,
    sequence_number bigint NOT NULL,
    phase text NOT NULL,
    level text DEFAULT 'info'::text NOT NULL,
    code text NOT NULL,
    summary text,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    occurred_at timestamp without time zone DEFAULT now() NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT prospecting_run_events_code_check CHECK ((length(btrim(code)) > 0)),
    CONSTRAINT prospecting_run_events_detail_object CHECK ((jsonb_typeof(detail) = 'object'::text)),
    CONSTRAINT prospecting_run_events_level_check CHECK ((level = ANY (ARRAY['info'::text, 'warn'::text, 'error'::text]))),
    CONSTRAINT prospecting_run_events_phase_check CHECK ((phase = ANY (ARRAY['search'::text, 'score'::text, 'enrich'::text, 'assess'::text, 'import'::text, 'outcome'::text, 'verify'::text])))
);

--
-- Name: prospecting_run_events_sequence_number_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.prospecting_run_events_sequence_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: prospecting_run_events_sequence_number_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.prospecting_run_events_sequence_number_seq OWNED BY public.prospecting_run_events.sequence_number;

--
-- Name: prospecting_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.prospecting_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    agent_credential_id uuid,
    actor_user_id uuid NOT NULL,
    icp_profile_id uuid,
    provider text NOT NULL,
    idempotency_key text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    search_filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    scoring_criteria jsonb DEFAULT '{}'::jsonb NOT NULL,
    qualification_threshold integer DEFAULT 60 NOT NULL,
    requested_limit integer DEFAULT 25 NOT NULL,
    provider_page integer DEFAULT 1 NOT NULL,
    discovered_count integer DEFAULT 0 NOT NULL,
    enriched_count integer DEFAULT 0 NOT NULL,
    imported_count integer DEFAULT 0 NOT NULL,
    rejected_count integer DEFAULT 0 NOT NULL,
    approved_credit_ceiling integer DEFAULT 0 NOT NULL,
    consumed_credit_estimate integer DEFAULT 0 NOT NULL,
    last_error text,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    enrichment_approval_id uuid,
    hypothesis jsonb DEFAULT '{}'::jsonb NOT NULL,
    outcome_emailed integer DEFAULT 0 NOT NULL,
    outcome_replied integer DEFAULT 0 NOT NULL,
    outcome_positive_replied integer DEFAULT 0 NOT NULL,
    outcome_bounced integer DEFAULT 0 NOT NULL,
    outcome_unsubscribed integer DEFAULT 0 NOT NULL,
    outcome_last_measured_at timestamp without time zone,
    verified_ok_count integer,
    verified_at timestamp with time zone,
    CONSTRAINT prospecting_runs_counts_check CHECK (((discovered_count >= 0) AND (enriched_count >= 0) AND (imported_count >= 0) AND (rejected_count >= 0) AND (approved_credit_ceiling >= 0) AND (consumed_credit_estimate >= 0))),
    CONSTRAINT prospecting_runs_filters_object CHECK ((jsonb_typeof(search_filters) = 'object'::text)),
    CONSTRAINT prospecting_runs_hypothesis_object CHECK ((jsonb_typeof(hypothesis) = 'object'::text)),
    CONSTRAINT prospecting_runs_limit_check CHECK (((requested_limit >= 1) AND (requested_limit <= 100))),
    CONSTRAINT prospecting_runs_outcome_counts_check CHECK (((outcome_emailed >= 0) AND (outcome_replied >= 0) AND (outcome_positive_replied >= 0) AND (outcome_bounced >= 0) AND (outcome_unsubscribed >= 0))),
    CONSTRAINT prospecting_runs_page_check CHECK ((provider_page >= 1)),
    CONSTRAINT prospecting_runs_provider_check CHECK ((provider = ANY (ARRAY['apollo'::text, 'xcraper'::text]))),
    CONSTRAINT prospecting_runs_scoring_object CHECK ((jsonb_typeof(scoring_criteria) = 'object'::text)),
    CONSTRAINT prospecting_runs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'searching'::text, 'discovered'::text, 'enriching'::text, 'ready'::text, 'imported'::text, 'failed'::text]))),
    CONSTRAINT prospecting_runs_threshold_check CHECK (((qualification_threshold >= 0) AND (qualification_threshold <= 100)))
);

--
-- Name: prospecting_territories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.prospecting_territories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    query text NOT NULL,
    location text NOT NULL,
    template text NOT NULL,
    priority integer DEFAULT 100 NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    max_results integer NOT NULL,
    last_run_id uuid,
    last_external_run_id text,
    last_attempted_at timestamp without time zone,
    notes text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    niche text NOT NULL,
    CONSTRAINT prospecting_territories_max_results_check CHECK ((max_results > 0)),
    CONSTRAINT prospecting_territories_niche_check CHECK ((niche ~ '^[a-z][a-z0-9_]*$'::text)),
    CONSTRAINT prospecting_territories_priority_check CHECK ((priority > 0)),
    CONSTRAINT prospecting_territories_query_location_nonempty CHECK (((length(btrim(query)) > 0) AND (length(btrim(location)) > 0))),
    CONSTRAINT prospecting_territories_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'paused'::text]))),
    CONSTRAINT prospecting_territories_template_check CHECK ((template = ANY (ARRAY['standard'::text, 'enriched'::text])))
);

--
-- Name: routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.routes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    address text NOT NULL,
    mode public.route_mode DEFAULT 'endpoint'::public.route_mode NOT NULL,
    smtp_endpoint_id uuid,
    http_endpoint_id uuid,
    address_endpoint_id uuid,
    spam_mode text DEFAULT 'mark'::text,
    spam_threshold integer DEFAULT 5,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: sequence_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sequence_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sequence_id uuid NOT NULL,
    step_order integer NOT NULL,
    type public.sequence_step_type DEFAULT 'email'::public.sequence_step_type NOT NULL,
    delay_hours integer DEFAULT 0 NOT NULL,
    subject text,
    plain_body text,
    html_body text,
    subject_b text,
    plain_body_b text,
    html_body_b text,
    ab_test_enabled boolean DEFAULT false NOT NULL,
    ab_test_percentage integer DEFAULT 50,
    total_sent integer DEFAULT 0 NOT NULL,
    total_opens integer DEFAULT 0 NOT NULL,
    total_clicks integer DEFAULT 0 NOT NULL,
    total_replies integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    delay_hours_max integer,
    CONSTRAINT sequence_steps_ab_test_percentage_bounds CHECK (((ab_test_percentage IS NULL) OR ((ab_test_percentage >= 0) AND (ab_test_percentage <= 100)))),
    CONSTRAINT sequence_steps_content_valid CHECK ((((type = 'email'::public.sequence_step_type) AND (subject IS NOT NULL) AND ((btrim(subject) <> ''::text) OR (step_order > 1)) AND (((plain_body IS NOT NULL) AND (btrim(plain_body) <> ''::text)) OR ((html_body IS NOT NULL) AND (btrim(html_body) <> ''::text)))) OR ((type <> 'email'::public.sequence_step_type) AND (subject IS NULL) AND (plain_body IS NULL) AND (html_body IS NULL) AND (subject_b IS NULL) AND (plain_body_b IS NULL) AND (html_body_b IS NULL)))),
    CONSTRAINT sequence_steps_delay_hours_max_valid CHECK (((delay_hours_max IS NULL) OR (delay_hours_max >= delay_hours))),
    CONSTRAINT sequence_steps_delay_hours_positive CHECK ((delay_hours >= 0)),
    CONSTRAINT sequence_steps_order_positive CHECK ((step_order >= 1))
);

--
-- Name: sequences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sequences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: signatures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.signatures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    mailbox_id uuid NOT NULL,
    name text NOT NULL,
    content text NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: smtp_endpoints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.smtp_endpoints (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    hostname text NOT NULL,
    port integer DEFAULT 25 NOT NULL,
    ssl_mode text DEFAULT 'auto'::text NOT NULL,
    username text,
    password text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL,
    password_encrypted text
);

--
-- Name: statistics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.statistics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    date timestamp without time zone NOT NULL,
    messages_sent integer DEFAULT 0 NOT NULL,
    messages_delivered integer DEFAULT 0 NOT NULL,
    messages_bounced integer DEFAULT 0 NOT NULL,
    messages_held integer DEFAULT 0 NOT NULL,
    messages_opened integer DEFAULT 0 NOT NULL,
    links_clicked integer DEFAULT 0 NOT NULL,
    messages_incoming integer DEFAULT 0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: suppressions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppressions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email_address text NOT NULL,
    reason text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    CONSTRAINT suppressions_source_check CHECK ((source = ANY (ARRAY['bounce'::text, 'complaint'::text, 'unsubscribe'::text, 'manual'::text])))
);

--
-- Name: system_branding; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_branding (
    id text DEFAULT 'default'::text NOT NULL,
    company_name text DEFAULT ''::text NOT NULL,
    application_name text DEFAULT 'Mail Platform'::text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    logo_storage text,
    favicon_storage text,
    mail_host text
);

--
-- Name: system_integrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_integrations (
    id text DEFAULT 'default'::text NOT NULL,
    telegram_bot_token text,
    telegram_chat_id text,
    telegram_enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    telegram_outreach_chat_id text,
    telegram_outreach_thread_id text
);

--
-- Name: templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    subject text NOT NULL,
    plain_body text,
    html_body text,
    variables jsonb DEFAULT '[]'::jsonb,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: track_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.track_domains (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    domain text NOT NULL,
    verification_token text,
    verification_status public.domain_verification DEFAULT 'pending'::public.domain_verification NOT NULL,
    verified_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: user_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    read boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: user_trusted_image_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_trusted_image_domains (
    user_id uuid NOT NULL,
    domain text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    first_name text,
    last_name text,
    password_hash text,
    avatar_url text,
    is_admin boolean DEFAULT false NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    two_factor_enabled boolean DEFAULT false NOT NULL,
    two_factor_secret text,
    last_login_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: warmup_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warmup_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    from_account_id uuid NOT NULL,
    to_account_id uuid NOT NULL,
    to_address text NOT NULL,
    subject text NOT NULL,
    message_id text NOT NULL,
    thread_root_message_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    sent_at timestamp without time zone,
    detected_at timestamp without time zone,
    detected_folder text,
    rescued_at timestamp without time zone,
    replied_at timestamp without time zone,
    archived_at timestamp without time zone,
    last_error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp without time zone,
    CONSTRAINT warmup_messages_folder_check CHECK (((detected_folder IS NULL) OR (detected_folder = ANY (ARRAY['inbox'::text, 'spam'::text, 'missing'::text])))),
    CONSTRAINT warmup_messages_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'delivered'::text, 'rescued'::text, 'replied'::text, 'archived'::text, 'failed'::text])))
);

--
-- Name: webhook_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhook_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    webhook_id uuid NOT NULL,
    event public.webhook_event NOT NULL,
    payload jsonb NOT NULL,
    response_code integer,
    response_body text,
    success boolean DEFAULT false NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    error text,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);

--
-- Name: webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.webhooks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    secret text,
    active boolean DEFAULT true NOT NULL,
    events jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    organization_id uuid NOT NULL
);

--
-- Name: xmail_identity_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.xmail_identity_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id text NOT NULL,
    subject text NOT NULL,
    user_id uuid NOT NULL,
    proof_reference text NOT NULL,
    disabled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT xmail_identity_bindings_project_id_check CHECK ((project_id ~ '^[a-z][a-z0-9-]{4,28}[a-z0-9]$'::text)),
    CONSTRAINT xmail_identity_bindings_proof_reference_check CHECK (((length(proof_reference) >= 1) AND (length(proof_reference) <= 255))),
    CONSTRAINT xmail_identity_bindings_subject_check CHECK ((((length(subject) >= 1) AND (length(subject) <= 128)) AND (subject = btrim(subject))))
);

--
-- Name: xmail_identity_browser_challenges; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.xmail_identity_browser_challenges (
    challenge_hash text NOT NULL,
    browser_hash text NOT NULL,
    origin text NOT NULL,
    operation text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT xmail_identity_browser_challenges_browser_hash_check CHECK ((browser_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT xmail_identity_browser_challenges_challenge_hash_check CHECK ((challenge_hash ~ '^[a-f0-9]{64}$'::text)),
    CONSTRAINT xmail_identity_browser_challenges_operation_check CHECK (((length(operation) >= 1) AND (length(operation) <= 1024)))
);

--
-- Name: xmail_identity_owned_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.xmail_identity_owned_sessions (
    token_hash text NOT NULL,
    binding_id uuid NOT NULL,
    authenticated_at bigint NOT NULL,
    created_at timestamp with time zone NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT xmail_identity_owned_sessions_authenticated_at_check CHECK ((authenticated_at > 0)),
    CONSTRAINT xmail_identity_owned_sessions_expires_at_check CHECK (((expires_at > created_at) AND (expires_at <= (created_at + '30 days'::interval)))),
    CONSTRAINT xmail_identity_owned_sessions_token_hash_check CHECK ((token_hash ~ '^[a-f0-9]{64}$'::text))
);

--
-- Name: xmail_identity_user_controls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.xmail_identity_user_controls (
    user_id uuid NOT NULL,
    disabled_at timestamp with time zone,
    sessions_valid_after timestamp with time zone DEFAULT '1970-01-01 00:00:00+00'::timestamp with time zone NOT NULL,
    review_source text NOT NULL,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT xmail_identity_user_controls_review_source_check CHECK (((length(review_source) >= 1) AND (length(review_source) <= 255)))
);

--
-- Name: outreach_event_outbox sequence_number; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_event_outbox ALTER COLUMN sequence_number SET DEFAULT nextval('public.outreach_event_outbox_sequence_number_seq'::regclass);

--
-- Name: prospecting_run_events sequence_number; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events ALTER COLUMN sequence_number SET DEFAULT nextval('public.prospecting_run_events_sequence_number_seq'::regclass);

--
-- Name: address_endpoints address_endpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.address_endpoints
    ADD CONSTRAINT address_endpoints_pkey PRIMARY KEY (id);

--
-- Name: campaign_leads campaign_leads_id_campaign_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_id_campaign_unique UNIQUE (id, campaign_id);

--
-- Name: campaign_leads campaign_leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_pkey PRIMARY KEY (id);

--
-- Name: campaigns campaigns_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: campaigns campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_pkey PRIMARY KEY (id);

--
-- Name: contacts contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_pkey PRIMARY KEY (id);

--
-- Name: credentials credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credentials
    ADD CONSTRAINT credentials_pkey PRIMARY KEY (id);

--
-- Name: deliveries deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_pkey PRIMARY KEY (id);

--
-- Name: dmarc_report_records dmarc_report_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dmarc_report_records
    ADD CONSTRAINT dmarc_report_records_pkey PRIMARY KEY (id);

--
-- Name: dmarc_reports dmarc_reports_org_report_domain_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dmarc_reports
    ADD CONSTRAINT dmarc_reports_org_report_domain_unique UNIQUE (reporting_org, report_id, domain);

--
-- Name: dmarc_reports dmarc_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dmarc_reports
    ADD CONSTRAINT dmarc_reports_pkey PRIMARY KEY (id);

--
-- Name: domains domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domains
    ADD CONSTRAINT domains_pkey PRIMARY KEY (id);

--
-- Name: email_accounts_credential_backup_20260815 email_accounts_credential_backup_20260815_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts_credential_backup_20260815
    ADD CONSTRAINT email_accounts_credential_backup_20260815_pkey PRIMARY KEY (account_id);

--
-- Name: email_accounts email_accounts_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts
    ADD CONSTRAINT email_accounts_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: email_accounts email_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts
    ADD CONSTRAINT email_accounts_pkey PRIMARY KEY (id);

--
-- Name: greylist greylist_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.greylist
    ADD CONSTRAINT greylist_pkey PRIMARY KEY (key);

--
-- Name: http_endpoints http_endpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.http_endpoints
    ADD CONSTRAINT http_endpoints_pkey PRIMARY KEY (id);

--
-- Name: inbox_attachments inbox_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_attachments
    ADD CONSTRAINT inbox_attachments_pkey PRIMARY KEY (id);

--
-- Name: inbox_conversation_labels inbox_conversation_labels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_conversation_labels
    ADD CONSTRAINT inbox_conversation_labels_pkey PRIMARY KEY (id);

--
-- Name: inbox_labels inbox_labels_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_labels
    ADD CONSTRAINT inbox_labels_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: inbox_labels inbox_labels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_labels
    ADD CONSTRAINT inbox_labels_pkey PRIMARY KEY (id);

--
-- Name: inbox_reminders inbox_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reminders
    ADD CONSTRAINT inbox_reminders_pkey PRIMARY KEY (id);

--
-- Name: inbox_reply_alerts inbox_reply_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reply_alerts
    ADD CONSTRAINT inbox_reply_alerts_pkey PRIMARY KEY (id);

--
-- Name: inbox_send_commands inbox_send_commands_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: inbox_send_commands inbox_send_commands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_pkey PRIMARY KEY (id);

--
-- Name: inbox_snippets inbox_snippets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_snippets
    ADD CONSTRAINT inbox_snippets_pkey PRIMARY KEY (id);

--
-- Name: lead_lists lead_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lead_lists
    ADD CONSTRAINT lead_lists_pkey PRIMARY KEY (id);

--
-- Name: leads leads_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: leads leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_pkey PRIMARY KEY (id);

--
-- Name: mail_filters mail_filters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_filters
    ADD CONSTRAINT mail_filters_pkey PRIMARY KEY (id);

--
-- Name: mail_folders mail_folders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_folders
    ADD CONSTRAINT mail_folders_pkey PRIMARY KEY (id);

--
-- Name: mail_messages mail_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_pkey PRIMARY KEY (id);

--
-- Name: mailbox_delegates mailbox_delegates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailbox_delegates
    ADD CONSTRAINT mailbox_delegates_pkey PRIMARY KEY (id);

--
-- Name: mailboxes mailboxes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailboxes
    ADD CONSTRAINT mailboxes_pkey PRIMARY KEY (id);

--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

--
-- Name: microsite_mail_domains microsite_mail_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_mail_domains
    ADD CONSTRAINT microsite_mail_domains_pkey PRIMARY KEY (id);

--
-- Name: microsite_provisioning_audit microsite_provisioning_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_provisioning_audit
    ADD CONSTRAINT microsite_provisioning_audit_pkey PRIMARY KEY (id);

--
-- Name: organization_users organization_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization_users
    ADD CONSTRAINT organization_users_pkey PRIMARY KEY (id);

--
-- Name: organizations organizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);

--
-- Name: organizations organizations_slug_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_slug_unique UNIQUE (slug);

--
-- Name: outlook_mailboxes outlook_mailboxes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outlook_mailboxes
    ADD CONSTRAINT outlook_mailboxes_pkey PRIMARY KEY (id);

--
-- Name: outreach_action_approvals outreach_action_approvals_org_idempotency_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_org_idempotency_unique UNIQUE (organization_id, requester_agent_credential_id, action_kind, idempotency_key);

--
-- Name: outreach_action_approvals outreach_action_approvals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_pkey PRIMARY KEY (id);

--
-- Name: outreach_agent_audit_log outreach_agent_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_audit_log
    ADD CONSTRAINT outreach_agent_audit_log_pkey PRIMARY KEY (id);

--
-- Name: outreach_agent_credentials outreach_agent_credentials_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: outreach_agent_credentials outreach_agent_credentials_key_hash_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_key_hash_unique UNIQUE (key_hash);

--
-- Name: outreach_agent_credentials outreach_agent_credentials_key_prefix_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_key_prefix_unique UNIQUE (key_prefix);

--
-- Name: outreach_agent_credentials outreach_agent_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_pkey PRIMARY KEY (id);

--
-- Name: outreach_ai_runs outreach_ai_runs_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: outreach_ai_runs outreach_ai_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_pkey PRIMARY KEY (id);

--
-- Name: outreach_ai_settings outreach_ai_settings_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_settings
    ADD CONSTRAINT outreach_ai_settings_organization_unique UNIQUE (organization_id);

--
-- Name: outreach_ai_settings outreach_ai_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_settings
    ADD CONSTRAINT outreach_ai_settings_pkey PRIMARY KEY (id);

--
-- Name: outreach_analytics outreach_analytics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_analytics
    ADD CONSTRAINT outreach_analytics_pkey PRIMARY KEY (id);

--
-- Name: outreach_conversation_messages outreach_conversation_messages_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: outreach_conversation_messages outreach_conversation_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_pkey PRIMARY KEY (id);

--
-- Name: outreach_conversation_participants outreach_conversation_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_participants
    ADD CONSTRAINT outreach_conversation_participants_pkey PRIMARY KEY (id);

--
-- Name: outreach_conversation_reads outreach_conversation_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_reads
    ADD CONSTRAINT outreach_conversation_reads_pkey PRIMARY KEY (id);

--
-- Name: outreach_conversations outreach_conversations_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: outreach_conversations outreach_conversations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_pkey PRIMARY KEY (id);

--
-- Name: outreach_cost_entries outreach_cost_entries_org_dedup_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_org_dedup_unique UNIQUE (organization_id, dedup_key);

--
-- Name: outreach_cost_entries outreach_cost_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_pkey PRIMARY KEY (id);

--
-- Name: outreach_cost_rates outreach_cost_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_rates
    ADD CONSTRAINT outreach_cost_rates_pkey PRIMARY KEY (id);

--
-- Name: outreach_emails outreach_emails_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: outreach_emails outreach_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_pkey PRIMARY KEY (id);

--
-- Name: outreach_event_outbox outreach_event_outbox_deduplication_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_event_outbox
    ADD CONSTRAINT outreach_event_outbox_deduplication_unique UNIQUE (organization_id, deduplication_key);

--
-- Name: outreach_event_outbox outreach_event_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_event_outbox
    ADD CONSTRAINT outreach_event_outbox_pkey PRIMARY KEY (id);

--
-- Name: outreach_event_outbox outreach_event_outbox_sequence_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_event_outbox
    ADD CONSTRAINT outreach_event_outbox_sequence_unique UNIQUE (sequence_number);

--
-- Name: outreach_icp_profiles outreach_icp_profiles_id_org_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_icp_profiles
    ADD CONSTRAINT outreach_icp_profiles_id_org_unique UNIQUE (id, organization_id);

--
-- Name: outreach_icp_profiles outreach_icp_profiles_org_name_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_icp_profiles
    ADD CONSTRAINT outreach_icp_profiles_org_name_unique UNIQUE (organization_id, name);

--
-- Name: outreach_icp_profiles outreach_icp_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_icp_profiles
    ADD CONSTRAINT outreach_icp_profiles_pkey PRIMARY KEY (id);

--
-- Name: outreach_provider_cursors outreach_provider_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_cursors
    ADD CONSTRAINT outreach_provider_cursors_pkey PRIMARY KEY (id);

--
-- Name: outreach_provider_events outreach_provider_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_events
    ADD CONSTRAINT outreach_provider_events_pkey PRIMARY KEY (id);

--
-- Name: outreach_settings outreach_settings_organization_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_settings
    ADD CONSTRAINT outreach_settings_organization_id_key UNIQUE (organization_id);

--
-- Name: outreach_settings outreach_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_settings
    ADD CONSTRAINT outreach_settings_pkey PRIMARY KEY (id);

--
-- Name: prospect_ai_assessments prospect_ai_assessments_idempotency_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_ai_assessments
    ADD CONSTRAINT prospect_ai_assessments_idempotency_unique UNIQUE (organization_id, agent_credential_id, candidate_id, idempotency_key);

--
-- Name: prospect_ai_assessments prospect_ai_assessments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_ai_assessments
    ADD CONSTRAINT prospect_ai_assessments_pkey PRIMARY KEY (id);

--
-- Name: prospect_candidates prospect_candidates_id_organization_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_id_organization_unique UNIQUE (id, organization_id);

--
-- Name: prospect_candidates prospect_candidates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_pkey PRIMARY KEY (id);

--
-- Name: prospect_candidates prospect_candidates_run_external_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_run_external_unique UNIQUE (run_id, provider, external_person_id);

--
-- Name: prospecting_run_events prospecting_run_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events
    ADD CONSTRAINT prospecting_run_events_pkey PRIMARY KEY (id);

--
-- Name: prospecting_run_events prospecting_run_events_sequence_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events
    ADD CONSTRAINT prospecting_run_events_sequence_unique UNIQUE (sequence_number);

--
-- Name: prospecting_runs prospecting_runs_id_org_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_id_org_unique UNIQUE (id, organization_id);

--
-- Name: prospecting_runs prospecting_runs_org_idempotency_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_org_idempotency_unique UNIQUE (organization_id, provider, idempotency_key);

--
-- Name: prospecting_runs prospecting_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_pkey PRIMARY KEY (id);

--
-- Name: prospecting_territories prospecting_territories_org_query_location_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_territories
    ADD CONSTRAINT prospecting_territories_org_query_location_unique UNIQUE (organization_id, query, location);

--
-- Name: prospecting_territories prospecting_territories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_territories
    ADD CONSTRAINT prospecting_territories_pkey PRIMARY KEY (id);

--
-- Name: routes routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_pkey PRIMARY KEY (id);

--
-- Name: sequence_steps sequence_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sequence_steps
    ADD CONSTRAINT sequence_steps_pkey PRIMARY KEY (id);

--
-- Name: sequences sequences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sequences
    ADD CONSTRAINT sequences_pkey PRIMARY KEY (id);

--
-- Name: signatures signatures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signatures
    ADD CONSTRAINT signatures_pkey PRIMARY KEY (id);

--
-- Name: smtp_endpoints smtp_endpoints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smtp_endpoints
    ADD CONSTRAINT smtp_endpoints_pkey PRIMARY KEY (id);

--
-- Name: statistics statistics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statistics
    ADD CONSTRAINT statistics_pkey PRIMARY KEY (id);

--
-- Name: suppressions suppressions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppressions
    ADD CONSTRAINT suppressions_pkey PRIMARY KEY (id);

--
-- Name: system_branding system_branding_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_branding
    ADD CONSTRAINT system_branding_pkey PRIMARY KEY (id);

--
-- Name: system_integrations system_integrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_integrations
    ADD CONSTRAINT system_integrations_pkey PRIMARY KEY (id);

--
-- Name: templates templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.templates
    ADD CONSTRAINT templates_pkey PRIMARY KEY (id);

--
-- Name: track_domains track_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.track_domains
    ADD CONSTRAINT track_domains_pkey PRIMARY KEY (id);

--
-- Name: user_notifications user_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notifications
    ADD CONSTRAINT user_notifications_pkey PRIMARY KEY (id);

--
-- Name: user_trusted_image_domains user_trusted_image_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_trusted_image_domains
    ADD CONSTRAINT user_trusted_image_domains_pkey PRIMARY KEY (user_id, domain);

--
-- Name: users users_email_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_unique UNIQUE (email);

--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

--
-- Name: warmup_messages warmup_messages_message_id_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warmup_messages
    ADD CONSTRAINT warmup_messages_message_id_unique UNIQUE (message_id);

--
-- Name: warmup_messages warmup_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warmup_messages
    ADD CONSTRAINT warmup_messages_pkey PRIMARY KEY (id);

--
-- Name: webhook_requests webhook_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_requests
    ADD CONSTRAINT webhook_requests_pkey PRIMARY KEY (id);

--
-- Name: webhooks webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_pkey PRIMARY KEY (id);

--
-- Name: xmail_identity_bindings xmail_identity_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_bindings
    ADD CONSTRAINT xmail_identity_bindings_pkey PRIMARY KEY (id);

--
-- Name: xmail_identity_browser_challenges xmail_identity_browser_challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_browser_challenges
    ADD CONSTRAINT xmail_identity_browser_challenges_pkey PRIMARY KEY (challenge_hash);

--
-- Name: xmail_identity_owned_sessions xmail_identity_owned_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_owned_sessions
    ADD CONSTRAINT xmail_identity_owned_sessions_pkey PRIMARY KEY (token_hash);

--
-- Name: xmail_identity_user_controls xmail_identity_user_controls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_user_controls
    ADD CONSTRAINT xmail_identity_user_controls_pkey PRIMARY KEY (user_id);

--
-- Name: campaign_lead_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX campaign_lead_unique ON public.campaign_leads USING btree (campaign_id, lead_id);

--
-- Name: campaigns_agent_draft_idempotency_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX campaigns_agent_draft_idempotency_unique ON public.campaigns USING btree (organization_id, agent_credential_id, agent_idempotency_key);

--
-- Name: contact_user_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX contact_user_email_unique ON public.contacts USING btree (user_id, email);

--
-- Name: email_account_org_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX email_account_org_email_unique ON public.email_accounts USING btree (organization_id, lower(email));

--
-- Name: email_accounts_last_sent_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX email_accounts_last_sent_at_idx ON public.email_accounts USING btree (last_sent_at) WHERE (status = 'verified'::public.email_account_status);

--
-- Name: idx_address_endpoints_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_address_endpoints_organization_id ON public.address_endpoints USING btree (organization_id);

--
-- Name: idx_campaign_leads_assigned_email_account_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_assigned_email_account_id ON public.campaign_leads USING btree (assigned_email_account_id);

--
-- Name: idx_campaign_leads_campaign_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_campaign_id ON public.campaign_leads USING btree (campaign_id);

--
-- Name: idx_campaign_leads_campaign_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_campaign_status ON public.campaign_leads USING btree (campaign_id, status);

--
-- Name: idx_campaign_leads_current_step_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_current_step_id ON public.campaign_leads USING btree (current_step_id);

--
-- Name: idx_campaign_leads_lead_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_lead_id ON public.campaign_leads USING btree (lead_id);

--
-- Name: idx_campaign_leads_next_follow_up; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_next_follow_up ON public.campaign_leads USING btree (next_follow_up_at) WHERE (next_follow_up_at IS NOT NULL);

--
-- Name: idx_campaign_leads_next_scheduled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaign_leads_next_scheduled ON public.campaign_leads USING btree (next_scheduled_at);

--
-- Name: idx_campaigns_activation_approval; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_activation_approval ON public.campaigns USING btree (activation_approval_id) WHERE (activation_approval_id IS NOT NULL);

--
-- Name: idx_campaigns_active_partial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_active_partial ON public.campaigns USING btree (organization_id) WHERE (status = 'active'::public.campaign_status);

--
-- Name: idx_campaigns_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_organization_id ON public.campaigns USING btree (organization_id);

--
-- Name: idx_campaigns_paused_reason; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_paused_reason ON public.campaigns USING btree (organization_id, paused_reason, paused_at DESC) WHERE (paused_reason IS NOT NULL);

--
-- Name: idx_campaigns_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_campaigns_status ON public.campaigns USING btree (status);

--
-- Name: idx_contacts_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_contacts_user_id ON public.contacts USING btree (user_id);

--
-- Name: idx_contacts_user_last_emailed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_contacts_user_last_emailed_at ON public.contacts USING btree (user_id, last_emailed_at DESC);

--
-- Name: idx_credentials_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_credentials_organization_id ON public.credentials USING btree (organization_id);

--
-- Name: idx_deliveries_message_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deliveries_message_id ON public.deliveries USING btree (message_id);

--
-- Name: idx_deliveries_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deliveries_organization_id ON public.deliveries USING btree (organization_id);

--
-- Name: idx_deliveries_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deliveries_status ON public.deliveries USING btree (status);

--
-- Name: idx_dmarc_report_records_header_from; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dmarc_report_records_header_from ON public.dmarc_report_records USING btree (header_from);

--
-- Name: idx_dmarc_report_records_report_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dmarc_report_records_report_id ON public.dmarc_report_records USING btree (report_id);

--
-- Name: idx_dmarc_reports_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dmarc_reports_created_at ON public.dmarc_reports USING btree (created_at);

--
-- Name: idx_dmarc_reports_domain_range; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dmarc_reports_domain_range ON public.dmarc_reports USING btree (domain, date_range_begin);

--
-- Name: idx_domains_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domains_organization_id ON public.domains USING btree (organization_id);

--
-- Name: idx_domains_verification_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_domains_verification_status ON public.domains USING btree (verification_status);

--
-- Name: idx_email_accounts_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_accounts_email ON public.email_accounts USING btree (email);

--
-- Name: idx_email_accounts_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_accounts_organization_id ON public.email_accounts USING btree (organization_id);

--
-- Name: idx_email_accounts_outlook_mailbox_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_accounts_outlook_mailbox_id ON public.email_accounts USING btree (outlook_mailbox_id);

--
-- Name: idx_email_accounts_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_accounts_status ON public.email_accounts USING btree (status);

--
-- Name: idx_email_accounts_warmup_mesh; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_accounts_warmup_mesh ON public.email_accounts USING btree (warmup_source, status) WHERE (warmup_source = 'internal'::text);

--
-- Name: idx_greylist_last_seen; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_greylist_last_seen ON public.greylist USING btree (last_seen);

--
-- Name: idx_http_endpoints_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_http_endpoints_organization_id ON public.http_endpoints USING btree (organization_id);

--
-- Name: idx_inbox_attachments_command; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_attachments_command ON public.inbox_attachments USING btree (organization_id, send_command_id);

--
-- Name: idx_inbox_attachments_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_attachments_status ON public.inbox_attachments USING btree (status, created_at);

--
-- Name: idx_inbox_conversation_labels_label; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_conversation_labels_label ON public.inbox_conversation_labels USING btree (organization_id, label_id);

--
-- Name: idx_inbox_reminders_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_reminders_conversation ON public.inbox_reminders USING btree (organization_id, conversation_id);

--
-- Name: idx_inbox_reminders_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_reminders_due ON public.inbox_reminders USING btree (remind_at) WHERE (status = 'scheduled'::text);

--
-- Name: idx_inbox_reminders_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_reminders_user ON public.inbox_reminders USING btree (organization_id, user_id, status);

--
-- Name: idx_inbox_send_commands_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_send_commands_conversation ON public.inbox_send_commands USING btree (organization_id, conversation_id, status);

--
-- Name: idx_inbox_send_commands_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_send_commands_due ON public.inbox_send_commands USING btree (due_at) WHERE (status = ANY (ARRAY['scheduled'::text, 'queued'::text, 'sending'::text]));

--
-- Name: idx_inbox_snippets_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inbox_snippets_org ON public.inbox_snippets USING btree (organization_id, name);

--
-- Name: idx_lead_lists_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lead_lists_organization_id ON public.lead_lists USING btree (organization_id);

--
-- Name: idx_leads_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leads_email ON public.leads USING btree (email);

--
-- Name: idx_leads_lead_list_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leads_lead_list_id ON public.leads USING btree (lead_list_id);

--
-- Name: idx_leads_org_icp_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leads_org_icp_score ON public.leads USING btree (organization_id, icp_score DESC) WHERE (icp_score IS NOT NULL);

--
-- Name: idx_leads_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leads_organization_id ON public.leads USING btree (organization_id);

--
-- Name: idx_leads_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leads_status ON public.leads USING btree (status);

--
-- Name: idx_mail_filters_mailbox_active_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_filters_mailbox_active_priority ON public.mail_filters USING btree (mailbox_id, is_active, priority DESC);

--
-- Name: idx_mail_filters_mailbox_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_filters_mailbox_id ON public.mail_filters USING btree (mailbox_id);

--
-- Name: idx_mail_folders_mailbox_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_folders_mailbox_id ON public.mail_folders USING btree (mailbox_id);

--
-- Name: idx_mail_messages_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_created_at ON public.mail_messages USING btree (created_at DESC);

--
-- Name: idx_mail_messages_folder_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_folder_id ON public.mail_messages USING btree (folder_id);

--
-- Name: idx_mail_messages_from_address_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_from_address_trgm ON public.mail_messages USING gin (from_address public.gin_trgm_ops);

--
-- Name: idx_mail_messages_from_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_from_name_trgm ON public.mail_messages USING gin (from_name public.gin_trgm_ops);

--
-- Name: idx_mail_messages_is_read; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_is_read ON public.mail_messages USING btree (is_read);

--
-- Name: idx_mail_messages_is_starred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_is_starred ON public.mail_messages USING btree (is_starred);

--
-- Name: idx_mail_messages_mailbox_folder; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_mailbox_folder ON public.mail_messages USING btree (mailbox_id, folder_id);

--
-- Name: idx_mail_messages_mailbox_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_mailbox_id ON public.mail_messages USING btree (mailbox_id);

--
-- Name: idx_mail_messages_subject_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_messages_subject_trgm ON public.mail_messages USING gin (subject public.gin_trgm_ops);

--
-- Name: idx_mailboxes_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mailboxes_is_active ON public.mailboxes USING btree (is_active);

--
-- Name: idx_mailboxes_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mailboxes_user_id ON public.mailboxes USING btree (user_id);

--
-- Name: idx_messages_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_created_at ON public.messages USING btree (created_at DESC);

--
-- Name: idx_messages_org_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_org_status ON public.messages USING btree (organization_id, status);

--
-- Name: idx_messages_org_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_org_status_created ON public.messages USING btree (organization_id, status, created_at DESC);

--
-- Name: idx_messages_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_organization_id ON public.messages USING btree (organization_id);

--
-- Name: idx_messages_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_status ON public.messages USING btree (status);

--
-- Name: idx_messages_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_messages_token ON public.messages USING btree (token);

--
-- Name: idx_organization_users_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_organization_users_organization_id ON public.organization_users USING btree (organization_id);

--
-- Name: idx_organization_users_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_organization_users_user_id ON public.organization_users USING btree (user_id);

--
-- Name: idx_outlook_mailboxes_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outlook_mailboxes_organization_id ON public.outlook_mailboxes USING btree (organization_id);

--
-- Name: idx_outreach_action_approvals_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_action_approvals_expiry ON public.outreach_action_approvals USING btree (status, expires_at) WHERE (status = ANY (ARRAY['requested'::text, 'approved'::text]));

--
-- Name: idx_outreach_action_approvals_org_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_action_approvals_org_status ON public.outreach_action_approvals USING btree (organization_id, status, requested_at DESC);

--
-- Name: idx_outreach_action_approvals_resource; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_action_approvals_resource ON public.outreach_action_approvals USING btree (organization_id, action_kind, resource_id, requested_at DESC);

--
-- Name: idx_outreach_agent_audit_credential_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_agent_audit_credential_created ON public.outreach_agent_audit_log USING btree (credential_id, created_at DESC);

--
-- Name: idx_outreach_agent_audit_org_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_agent_audit_org_created ON public.outreach_agent_audit_log USING btree (organization_id, created_at DESC);

--
-- Name: idx_outreach_agent_credentials_organization; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_agent_credentials_organization ON public.outreach_agent_credentials USING btree (organization_id, created_at DESC);

--
-- Name: idx_outreach_ai_runs_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_campaign ON public.outreach_ai_runs USING btree (organization_id, campaign_id, created_at DESC);

--
-- Name: idx_outreach_ai_runs_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_claim ON public.outreach_ai_runs USING btree (created_at) WHERE (status = ANY (ARRAY['pending'::text, 'deferred'::text]));

--
-- Name: idx_outreach_ai_runs_conversation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_conversation ON public.outreach_ai_runs USING btree (organization_id, conversation_id, created_at DESC);

--
-- Name: idx_outreach_ai_runs_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_lease ON public.outreach_ai_runs USING btree (lease_expires_at) WHERE (lease_token IS NOT NULL);

--
-- Name: idx_outreach_ai_runs_org_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_org_created ON public.outreach_ai_runs USING btree (organization_id, created_at DESC);

--
-- Name: idx_outreach_ai_runs_send_command; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_ai_runs_send_command ON public.outreach_ai_runs USING btree (organization_id, send_command_id);

--
-- Name: idx_outreach_analytics_campaign_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_analytics_campaign_id ON public.outreach_analytics USING btree (campaign_id);

--
-- Name: idx_outreach_analytics_email_account_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_analytics_email_account_id ON public.outreach_analytics USING btree (email_account_id);

--
-- Name: idx_outreach_analytics_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_analytics_organization_id ON public.outreach_analytics USING btree (organization_id);

--
-- Name: idx_outreach_conversation_messages_in_reply_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_messages_in_reply_to ON public.outreach_conversation_messages USING btree (organization_id, in_reply_to) WHERE (in_reply_to IS NOT NULL);

--
-- Name: idx_outreach_conversation_messages_internet_message_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_messages_internet_message_id ON public.outreach_conversation_messages USING btree (organization_id, internet_message_id) WHERE (internet_message_id IS NOT NULL);

--
-- Name: idx_outreach_conversation_messages_outreach_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_messages_outreach_email ON public.outreach_conversation_messages USING btree (organization_id, outreach_email_id) WHERE (outreach_email_id IS NOT NULL);

--
-- Name: idx_outreach_conversation_messages_thread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_messages_thread ON public.outreach_conversation_messages USING btree (organization_id, conversation_id, COALESCE(received_at, sent_at, created_at), id);

--
-- Name: idx_outreach_conversation_participants_address; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_participants_address ON public.outreach_conversation_participants USING btree (organization_id, address);

--
-- Name: idx_outreach_conversation_participants_address_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_participants_address_trgm ON public.outreach_conversation_participants USING gin (address public.gin_trgm_ops);

--
-- Name: idx_outreach_conversation_participants_name_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_participants_name_trgm ON public.outreach_conversation_participants USING gin (name public.gin_trgm_ops);

--
-- Name: idx_outreach_conversation_reads_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversation_reads_user ON public.outreach_conversation_reads USING btree (organization_id, user_id);

--
-- Name: idx_outreach_conversations_account; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_account ON public.outreach_conversations USING btree (organization_id, email_account_id, last_message_at DESC);

--
-- Name: idx_outreach_conversations_activity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_activity ON public.outreach_conversations USING btree (organization_id, COALESCE(last_message_at, created_at) DESC, id DESC);

--
-- Name: idx_outreach_conversations_archived; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_archived ON public.outreach_conversations USING btree (organization_id, archived_at DESC) WHERE (archived_at IS NOT NULL);

--
-- Name: idx_outreach_conversations_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_campaign ON public.outreach_conversations USING btree (organization_id, campaign_id) WHERE (campaign_id IS NOT NULL);

--
-- Name: idx_outreach_conversations_lead; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_lead ON public.outreach_conversations USING btree (organization_id, lead_id) WHERE (lead_id IS NOT NULL);

--
-- Name: idx_outreach_conversations_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_list ON public.outreach_conversations USING btree (organization_id, last_message_at DESC, id DESC);

--
-- Name: idx_outreach_conversations_preview_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_preview_trgm ON public.outreach_conversations USING gin (latest_message_preview public.gin_trgm_ops);

--
-- Name: idx_outreach_conversations_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_status ON public.outreach_conversations USING btree (organization_id, status, last_message_at DESC);

--
-- Name: idx_outreach_conversations_subject_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_subject_trgm ON public.outreach_conversations USING gin (normalized_subject public.gin_trgm_ops);

--
-- Name: idx_outreach_conversations_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_conversations_unread ON public.outreach_conversations USING btree (organization_id, last_inbound_at DESC) WHERE (last_inbound_at IS NOT NULL);

--
-- Name: idx_outreach_cost_entries_org_category_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_cost_entries_org_category_occurred ON public.outreach_cost_entries USING btree (organization_id, category, occurred_at);

--
-- Name: idx_outreach_cost_entries_org_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_cost_entries_org_occurred ON public.outreach_cost_entries USING btree (organization_id, occurred_at);

--
-- Name: idx_outreach_cost_entries_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_cost_entries_run ON public.outreach_cost_entries USING btree (run_id) WHERE (run_id IS NOT NULL);

--
-- Name: idx_outreach_cost_rates_category_provider_model_valid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_cost_rates_category_provider_model_valid ON public.outreach_cost_rates USING btree (category, provider, model, valid_from);

--
-- Name: idx_outreach_emails_campaign_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_campaign_id ON public.outreach_emails USING btree (campaign_id);

--
-- Name: idx_outreach_emails_campaign_lead_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_campaign_lead_id ON public.outreach_emails USING btree (campaign_lead_id);

--
-- Name: idx_outreach_emails_campaign_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_campaign_sent ON public.outreach_emails USING btree (campaign_id, sent_at DESC) WHERE (sent_at IS NOT NULL);

--
-- Name: idx_outreach_emails_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_created_at ON public.outreach_emails USING btree (created_at DESC);

--
-- Name: idx_outreach_emails_dispatch_eligibility; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_dispatch_eligibility ON public.outreach_emails USING btree (status, next_attempt_at, lease_expires_at, created_at) WHERE (status = ANY (ARRAY['queued'::public.message_status, 'failed'::public.message_status]));

--
-- Name: idx_outreach_emails_email_account_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_email_account_id ON public.outreach_emails USING btree (email_account_id);

--
-- Name: idx_outreach_emails_message_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_message_id ON public.outreach_emails USING btree (message_id);

--
-- Name: idx_outreach_emails_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_organization_id ON public.outreach_emails USING btree (organization_id);

--
-- Name: idx_outreach_emails_sent_at_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_sent_at_status ON public.outreach_emails USING btree (sent_at, status);

--
-- Name: idx_outreach_emails_sequence_step_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_sequence_step_id ON public.outreach_emails USING btree (sequence_step_id);

--
-- Name: idx_outreach_emails_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_emails_status ON public.outreach_emails USING btree (status);

--
-- Name: idx_outreach_event_outbox_org_sequence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_event_outbox_org_sequence ON public.outreach_event_outbox USING btree (organization_id, sequence_number);

--
-- Name: idx_outreach_event_outbox_xphere_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_event_outbox_xphere_pending ON public.outreach_event_outbox USING btree (xphere_next_attempt_at, sequence_number) WHERE ((xphere_delivery_enabled = true) AND (xphere_delivered_at IS NULL) AND (xphere_attempts < 10));

--
-- Name: idx_outreach_provider_cursors_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_cursors_due ON public.outreach_provider_cursors USING btree (retry_at) WHERE (retry_at IS NOT NULL);

--
-- Name: idx_outreach_provider_events_account_received; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_events_account_received ON public.outreach_provider_events USING btree (email_account_id, received_at DESC);

--
-- Name: idx_outreach_provider_events_materialization_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_events_materialization_claim ON public.outreach_provider_events USING btree (materialization_status, received_at) WHERE (materialization_status = ANY (ARRAY['pending'::text, 'processing'::text]));

--
-- Name: idx_outreach_provider_events_message_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_events_message_id ON public.outreach_provider_events USING btree (organization_id, message_id) WHERE (message_id IS NOT NULL);

--
-- Name: idx_outreach_provider_events_org_received; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_events_org_received ON public.outreach_provider_events USING btree (organization_id, received_at DESC);

--
-- Name: idx_outreach_provider_events_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outreach_provider_events_pending ON public.outreach_provider_events USING btree (classification, received_at) WHERE (processed_at IS NULL);

--
-- Name: idx_prospect_ai_assessments_candidate_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospect_ai_assessments_candidate_created ON public.prospect_ai_assessments USING btree (candidate_id, created_at DESC);

--
-- Name: idx_prospect_ai_assessments_org_recommendation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospect_ai_assessments_org_recommendation ON public.prospect_ai_assessments USING btree (organization_id, recommendation, confidence DESC, created_at DESC);

--
-- Name: idx_prospect_candidates_org_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospect_candidates_org_email ON public.prospect_candidates USING btree (organization_id, lower(email)) WHERE (email IS NOT NULL);

--
-- Name: idx_prospect_candidates_run_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospect_candidates_run_score ON public.prospect_candidates USING btree (run_id, score DESC, created_at);

--
-- Name: idx_prospect_candidates_run_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospect_candidates_run_status ON public.prospect_candidates USING btree (run_id, status, score DESC);

--
-- Name: idx_prospecting_run_events_org_code_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_run_events_org_code_occurred ON public.prospecting_run_events USING btree (organization_id, code, occurred_at);

--
-- Name: idx_prospecting_run_events_org_run_phase; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_run_events_org_run_phase ON public.prospecting_run_events USING btree (organization_id, run_id, phase);

--
-- Name: idx_prospecting_run_events_run_sequence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_run_events_run_sequence ON public.prospecting_run_events USING btree (run_id, sequence_number);

--
-- Name: idx_prospecting_runs_enrichment_approval; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_runs_enrichment_approval ON public.prospecting_runs USING btree (enrichment_approval_id) WHERE (enrichment_approval_id IS NOT NULL);

--
-- Name: idx_prospecting_runs_org_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_runs_org_created ON public.prospecting_runs USING btree (organization_id, created_at DESC);

--
-- Name: idx_prospecting_runs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_runs_status ON public.prospecting_runs USING btree (status, updated_at);

--
-- Name: idx_prospecting_territories_last_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_territories_last_run ON public.prospecting_territories USING btree (last_run_id) WHERE (last_run_id IS NOT NULL);

--
-- Name: idx_prospecting_territories_org_status_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_territories_org_status_priority ON public.prospecting_territories USING btree (organization_id, status, priority);

--
-- Name: idx_prospecting_territories_running_external; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prospecting_territories_running_external ON public.prospecting_territories USING btree (organization_id, last_external_run_id) WHERE ((status = 'running'::text) AND (last_external_run_id IS NOT NULL));

--
-- Name: idx_routes_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routes_organization_id ON public.routes USING btree (organization_id);

--
-- Name: idx_sequence_steps_sequence_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sequence_steps_sequence_id ON public.sequence_steps USING btree (sequence_id);

--
-- Name: idx_sequences_campaign_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sequences_campaign_id ON public.sequences USING btree (campaign_id);

--
-- Name: idx_signatures_mailbox_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_signatures_mailbox_id ON public.signatures USING btree (mailbox_id);

--
-- Name: idx_smtp_endpoints_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_smtp_endpoints_organization_id ON public.smtp_endpoints USING btree (organization_id);

--
-- Name: idx_statistics_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_statistics_organization_id ON public.statistics USING btree (organization_id);

--
-- Name: idx_suppressions_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppressions_email ON public.suppressions USING btree (email_address);

--
-- Name: idx_suppressions_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suppressions_organization_id ON public.suppressions USING btree (organization_id);

--
-- Name: idx_templates_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_templates_organization_id ON public.templates USING btree (organization_id);

--
-- Name: idx_track_domains_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_track_domains_organization_id ON public.track_domains USING btree (organization_id);

--
-- Name: idx_user_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_notifications_user_id ON public.user_notifications USING btree (user_id);

--
-- Name: idx_warmup_messages_awaiting_groom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warmup_messages_awaiting_groom ON public.warmup_messages USING btree (to_account_id, sent_at) WHERE (status = ANY (ARRAY['sent'::text, 'rescued'::text, 'delivered'::text, 'replied'::text]));

--
-- Name: idx_warmup_messages_from_account_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warmup_messages_from_account_sent ON public.warmup_messages USING btree (from_account_id, sent_at DESC);

--
-- Name: idx_warmup_messages_org_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warmup_messages_org_sent ON public.warmup_messages USING btree (organization_id, sent_at DESC);

--
-- Name: idx_warmup_messages_retry_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warmup_messages_retry_due ON public.warmup_messages USING btree (next_attempt_at) WHERE ((status = 'pending'::text) AND (attempts > 0));

--
-- Name: idx_webhook_requests_webhook_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhook_requests_webhook_id ON public.webhook_requests USING btree (webhook_id);

--
-- Name: idx_webhooks_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_active ON public.webhooks USING btree (active);

--
-- Name: idx_webhooks_active_partial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_active_partial ON public.webhooks USING btree (organization_id) WHERE (active = true);

--
-- Name: idx_webhooks_organization_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_organization_id ON public.webhooks USING btree (organization_id);

--
-- Name: inbox_attachments_object_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_attachments_object_unique ON public.inbox_attachments USING btree (storage_bucket, storage_path);

--
-- Name: inbox_conversation_labels_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_conversation_labels_unique ON public.inbox_conversation_labels USING btree (organization_id, conversation_id, label_id);

--
-- Name: inbox_labels_org_name_ci_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_labels_org_name_ci_unique ON public.inbox_labels USING btree (organization_id, lower(name));

--
-- Name: inbox_reply_alerts_conversation_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_reply_alerts_conversation_unique ON public.inbox_reply_alerts USING btree (organization_id, conversation_id);

--
-- Name: inbox_send_commands_org_idempotency_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_send_commands_org_idempotency_unique ON public.inbox_send_commands USING btree (organization_id, idempotency_key);

--
-- Name: inbox_snippets_org_name_ci_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX inbox_snippets_org_name_ci_unique ON public.inbox_snippets USING btree (organization_id, lower(name));

--
-- Name: lead_org_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX lead_org_email_unique ON public.leads USING btree (organization_id, email);

--
-- Name: mail_folder_mailbox_remote_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_folder_mailbox_remote_unique ON public.mail_folders USING btree (mailbox_id, remote_id);

--
-- Name: mail_message_folder_uid_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_message_folder_uid_unique ON public.mail_messages USING btree (folder_id, remote_uid);

--
-- Name: mailbox_delegates_mailbox_user_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mailbox_delegates_mailbox_user_unique ON public.mailbox_delegates USING btree (mailbox_id, user_id);

--
-- Name: mailbox_delegates_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mailbox_delegates_user_idx ON public.mailbox_delegates USING btree (user_id);

--
-- Name: mailboxes_native_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mailboxes_native_email_unique ON public.mailboxes USING btree (lower(email)) WHERE (is_native = true);

--
-- Name: microsite_mail_domains_domain_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX microsite_mail_domains_domain_unique ON public.microsite_mail_domains USING btree (domain);

--
-- Name: microsite_mail_domains_org_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX microsite_mail_domains_org_idx ON public.microsite_mail_domains USING btree (organization_id);

--
-- Name: microsite_provisioning_audit_domain_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX microsite_provisioning_audit_domain_idx ON public.microsite_provisioning_audit USING btree (domain, created_at DESC);

--
-- Name: org_user_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX org_user_unique ON public.organization_users USING btree (organization_id, user_id);

--
-- Name: outlook_mailboxes_microsoft_user_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outlook_mailboxes_microsoft_user_unique ON public.outlook_mailboxes USING btree (microsoft_user_id);

--
-- Name: outlook_mailboxes_org_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outlook_mailboxes_org_email_unique ON public.outlook_mailboxes USING btree (organization_id, email);

--
-- Name: outreach_ai_runs_org_idempotency_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_ai_runs_org_idempotency_unique ON public.outreach_ai_runs USING btree (organization_id, idempotency_key);

--
-- Name: outreach_analytics_org_date_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_analytics_org_date_unique ON public.outreach_analytics USING btree (organization_id, date, campaign_id, email_account_id);

--
-- Name: outreach_conversation_messages_source_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_conversation_messages_source_key_unique ON public.outreach_conversation_messages USING btree (organization_id, email_account_id, source_key);

--
-- Name: outreach_conversation_participants_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_conversation_participants_unique ON public.outreach_conversation_participants USING btree (organization_id, conversation_id, address, role);

--
-- Name: outreach_conversation_reads_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_conversation_reads_unique ON public.outreach_conversation_reads USING btree (organization_id, conversation_id, user_id);

--
-- Name: outreach_conversations_thread_key_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_conversations_thread_key_unique ON public.outreach_conversations USING btree (organization_id, email_account_id, thread_key);

--
-- Name: outreach_emails_campaign_lead_step_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_emails_campaign_lead_step_unique ON public.outreach_emails USING btree (campaign_lead_id, sequence_step_id);

--
-- Name: outreach_emails_org_idempotency_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_emails_org_idempotency_unique ON public.outreach_emails USING btree (organization_id, idempotency_key);

--
-- Name: outreach_emails_tracking_token_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_emails_tracking_token_unique ON public.outreach_emails USING btree (tracking_token);

--
-- Name: outreach_icp_profiles_one_default_per_org; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_icp_profiles_one_default_per_org ON public.outreach_icp_profiles USING btree (organization_id) WHERE (is_default = true);

--
-- Name: outreach_provider_cursors_account_provider_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_provider_cursors_account_provider_unique ON public.outreach_provider_cursors USING btree (organization_id, email_account_id, provider);

--
-- Name: outreach_provider_events_materialized_message_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_provider_events_materialized_message_unique ON public.outreach_provider_events USING btree (conversation_message_id) WHERE (conversation_message_id IS NOT NULL);

--
-- Name: outreach_provider_events_provider_message_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX outreach_provider_events_provider_message_unique ON public.outreach_provider_events USING btree (organization_id, email_account_id, provider, provider_message_id);

--
-- Name: sequence_step_order_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sequence_step_order_unique ON public.sequence_steps USING btree (sequence_id, step_order);

--
-- Name: sequences_campaign_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sequences_campaign_id_unique ON public.sequences USING btree (campaign_id);

--
-- Name: signatures_default_per_mailbox_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX signatures_default_per_mailbox_unique ON public.signatures USING btree (mailbox_id) WHERE (is_default = true);

--
-- Name: stats_org_date_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX stats_org_date_unique ON public.statistics USING btree (organization_id, date);

--
-- Name: suppression_org_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX suppression_org_email_unique ON public.suppressions USING btree (organization_id, email_address);

--
-- Name: template_org_slug_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX template_org_slug_unique ON public.templates USING btree (organization_id, slug);

--
-- Name: user_notifications_created_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_notifications_created_at_idx ON public.user_notifications USING btree (created_at DESC);

--
-- Name: user_notifications_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_notifications_user_id_idx ON public.user_notifications USING btree (user_id);

--
-- Name: user_notifications_user_id_read_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX user_notifications_user_id_read_idx ON public.user_notifications USING btree (user_id, read) WHERE (read = false);

--
-- Name: xmail_identity_bindings_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX xmail_identity_bindings_user_idx ON public.xmail_identity_bindings USING btree (user_id);

--
-- Name: xmail_identity_browser_challenges_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX xmail_identity_browser_challenges_expiry_idx ON public.xmail_identity_browser_challenges USING btree (expires_at);

--
-- Name: xmail_identity_project_subject_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX xmail_identity_project_subject_unique ON public.xmail_identity_bindings USING btree (project_id, subject);

--
-- Name: xmail_identity_sessions_binding_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX xmail_identity_sessions_binding_idx ON public.xmail_identity_owned_sessions USING btree (binding_id);

--
-- Name: address_endpoints address_endpoints_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.address_endpoints
    ADD CONSTRAINT address_endpoints_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: campaign_leads campaign_leads_assigned_email_account_id_email_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_assigned_email_account_id_email_accounts_id_fk FOREIGN KEY (assigned_email_account_id) REFERENCES public.email_accounts(id);

--
-- Name: campaign_leads campaign_leads_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id) ON DELETE CASCADE;

--
-- Name: campaign_leads campaign_leads_current_step_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_current_step_id_fkey FOREIGN KEY (current_step_id) REFERENCES public.sequence_steps(id) ON DELETE SET NULL;

--
-- Name: campaign_leads campaign_leads_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaign_leads
    ADD CONSTRAINT campaign_leads_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE CASCADE;

--
-- Name: campaigns campaigns_activation_approval_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_activation_approval_fk FOREIGN KEY (activation_approval_id) REFERENCES public.outreach_action_approvals(id) ON DELETE RESTRICT;

--
-- Name: campaigns campaigns_agent_credential_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_agent_credential_fk FOREIGN KEY (agent_credential_id) REFERENCES public.outreach_agent_credentials(id) ON DELETE SET NULL;

--
-- Name: campaigns campaigns_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: contacts contacts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: credentials credentials_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credentials
    ADD CONSTRAINT credentials_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: deliveries deliveries_message_id_messages_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_message_id_messages_id_fk FOREIGN KEY (message_id) REFERENCES public.messages(id);

--
-- Name: deliveries deliveries_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: dmarc_report_records dmarc_report_records_report_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dmarc_report_records
    ADD CONSTRAINT dmarc_report_records_report_id_fkey FOREIGN KEY (report_id) REFERENCES public.dmarc_reports(id) ON DELETE CASCADE;

--
-- Name: dmarc_reports dmarc_reports_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dmarc_reports
    ADD CONSTRAINT dmarc_reports_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: domains domains_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.domains
    ADD CONSTRAINT domains_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: email_accounts email_accounts_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts
    ADD CONSTRAINT email_accounts_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: email_accounts email_accounts_outlook_mailbox_id_outlook_mailboxes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts
    ADD CONSTRAINT email_accounts_outlook_mailbox_id_outlook_mailboxes_id_fk FOREIGN KEY (outlook_mailbox_id) REFERENCES public.outlook_mailboxes(id);

--
-- Name: email_accounts email_accounts_warmup_attested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_accounts
    ADD CONSTRAINT email_accounts_warmup_attested_by_fkey FOREIGN KEY (warmup_attested_by) REFERENCES public.users(id);

--
-- Name: http_endpoints http_endpoints_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.http_endpoints
    ADD CONSTRAINT http_endpoints_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: inbox_attachments inbox_attachments_created_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_attachments
    ADD CONSTRAINT inbox_attachments_created_by_user_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: inbox_attachments inbox_attachments_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_attachments
    ADD CONSTRAINT inbox_attachments_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_attachments inbox_attachments_send_command_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_attachments
    ADD CONSTRAINT inbox_attachments_send_command_org_fkey FOREIGN KEY (send_command_id, organization_id) REFERENCES public.inbox_send_commands(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_conversation_labels inbox_conversation_labels_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_conversation_labels
    ADD CONSTRAINT inbox_conversation_labels_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_conversation_labels inbox_conversation_labels_label_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_conversation_labels
    ADD CONSTRAINT inbox_conversation_labels_label_org_fkey FOREIGN KEY (label_id, organization_id) REFERENCES public.inbox_labels(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_conversation_labels inbox_conversation_labels_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_conversation_labels
    ADD CONSTRAINT inbox_conversation_labels_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_labels inbox_labels_created_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_labels
    ADD CONSTRAINT inbox_labels_created_by_user_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: inbox_labels inbox_labels_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_labels
    ADD CONSTRAINT inbox_labels_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_reminders inbox_reminders_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reminders
    ADD CONSTRAINT inbox_reminders_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_reminders inbox_reminders_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reminders
    ADD CONSTRAINT inbox_reminders_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_reminders inbox_reminders_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reminders
    ADD CONSTRAINT inbox_reminders_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: inbox_reply_alerts inbox_reply_alerts_conversation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reply_alerts
    ADD CONSTRAINT inbox_reply_alerts_conversation_id_fkey FOREIGN KEY (conversation_id) REFERENCES public.outreach_conversations(id) ON DELETE CASCADE;

--
-- Name: inbox_reply_alerts inbox_reply_alerts_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_reply_alerts
    ADD CONSTRAINT inbox_reply_alerts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_send_commands inbox_send_commands_account_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_account_org_fkey FOREIGN KEY (email_account_id, organization_id) REFERENCES public.email_accounts(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_send_commands inbox_send_commands_actor_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_actor_user_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: inbox_send_commands inbox_send_commands_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: inbox_send_commands inbox_send_commands_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: inbox_send_commands inbox_send_commands_result_email_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_result_email_org_fkey FOREIGN KEY (resulting_outreach_email_id, organization_id) REFERENCES public.outreach_emails(id, organization_id) ON DELETE SET NULL (resulting_outreach_email_id);

--
-- Name: inbox_send_commands inbox_send_commands_result_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_result_message_org_fkey FOREIGN KEY (resulting_conversation_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL (resulting_conversation_message_id);

--
-- Name: inbox_send_commands inbox_send_commands_source_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_send_commands
    ADD CONSTRAINT inbox_send_commands_source_message_org_fkey FOREIGN KEY (source_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL (source_message_id);

--
-- Name: inbox_snippets inbox_snippets_created_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_snippets
    ADD CONSTRAINT inbox_snippets_created_by_user_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: inbox_snippets inbox_snippets_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inbox_snippets
    ADD CONSTRAINT inbox_snippets_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: lead_lists lead_lists_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lead_lists
    ADD CONSTRAINT lead_lists_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: leads leads_lead_list_id_lead_lists_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_lead_list_id_lead_lists_id_fk FOREIGN KEY (lead_list_id) REFERENCES public.lead_lists(id);

--
-- Name: leads leads_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: mail_filters mail_filters_mailbox_id_mailboxes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_filters
    ADD CONSTRAINT mail_filters_mailbox_id_mailboxes_id_fk FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id);

--
-- Name: mail_folders mail_folders_mailbox_id_mailboxes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_folders
    ADD CONSTRAINT mail_folders_mailbox_id_mailboxes_id_fk FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id);

--
-- Name: mail_messages mail_messages_folder_id_mail_folders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_folder_id_mail_folders_id_fk FOREIGN KEY (folder_id) REFERENCES public.mail_folders(id);

--
-- Name: mail_messages mail_messages_mailbox_id_mailboxes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_mailbox_id_mailboxes_id_fk FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id);

--
-- Name: mailbox_delegates mailbox_delegates_mailbox_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailbox_delegates
    ADD CONSTRAINT mailbox_delegates_mailbox_id_fkey FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id) ON DELETE CASCADE;

--
-- Name: mailbox_delegates mailbox_delegates_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailbox_delegates
    ADD CONSTRAINT mailbox_delegates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: mailboxes mailboxes_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mailboxes
    ADD CONSTRAINT mailboxes_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id);

--
-- Name: messages messages_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: microsite_mail_domains microsite_mail_domains_domain_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_mail_domains
    ADD CONSTRAINT microsite_mail_domains_domain_id_fkey FOREIGN KEY (domain_id) REFERENCES public.domains(id) ON DELETE SET NULL;

--
-- Name: microsite_mail_domains microsite_mail_domains_mailbox_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_mail_domains
    ADD CONSTRAINT microsite_mail_domains_mailbox_id_fkey FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id) ON DELETE SET NULL;

--
-- Name: microsite_mail_domains microsite_mail_domains_mailbox_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_mail_domains
    ADD CONSTRAINT microsite_mail_domains_mailbox_user_id_fkey FOREIGN KEY (mailbox_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: microsite_mail_domains microsite_mail_domains_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.microsite_mail_domains
    ADD CONSTRAINT microsite_mail_domains_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: organization_users organization_users_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization_users
    ADD CONSTRAINT organization_users_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: organization_users organization_users_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organization_users
    ADD CONSTRAINT organization_users_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id);

--
-- Name: organizations organizations_owner_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_owner_id_users_id_fk FOREIGN KEY (owner_id) REFERENCES public.users(id);

--
-- Name: outlook_mailboxes outlook_mailboxes_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outlook_mailboxes
    ADD CONSTRAINT outlook_mailboxes_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: outreach_action_approvals outreach_action_approvals_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_action_approvals outreach_action_approvals_requester_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_requester_org_fk FOREIGN KEY (requester_agent_credential_id, organization_id) REFERENCES public.outreach_agent_credentials(id, organization_id) ON DELETE RESTRICT;

--
-- Name: outreach_action_approvals outreach_action_approvals_requester_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_requester_user_id_fkey FOREIGN KEY (requester_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: outreach_action_approvals outreach_action_approvals_reviewer_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_action_approvals
    ADD CONSTRAINT outreach_action_approvals_reviewer_user_id_fkey FOREIGN KEY (reviewer_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: outreach_agent_audit_log outreach_agent_audit_log_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_audit_log
    ADD CONSTRAINT outreach_agent_audit_log_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: outreach_agent_audit_log outreach_agent_audit_log_credential_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_audit_log
    ADD CONSTRAINT outreach_agent_audit_log_credential_id_fkey FOREIGN KEY (credential_id) REFERENCES public.outreach_agent_credentials(id) ON DELETE SET NULL;

--
-- Name: outreach_agent_audit_log outreach_agent_audit_log_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_audit_log
    ADD CONSTRAINT outreach_agent_audit_log_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_agent_credentials outreach_agent_credentials_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: outreach_agent_credentials outreach_agent_credentials_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_agent_credentials outreach_agent_credentials_principal_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_agent_credentials
    ADD CONSTRAINT outreach_agent_credentials_principal_user_id_fkey FOREIGN KEY (principal_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: outreach_ai_runs outreach_ai_runs_actor_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_actor_user_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: outreach_ai_runs outreach_ai_runs_approved_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_approved_by_user_fkey FOREIGN KEY (approved_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: outreach_ai_runs outreach_ai_runs_campaign_lead_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_campaign_lead_fkey FOREIGN KEY (campaign_lead_id) REFERENCES public.campaign_leads(id) ON DELETE SET NULL;

--
-- Name: outreach_ai_runs outreach_ai_runs_campaign_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_campaign_org_fkey FOREIGN KEY (campaign_id, organization_id) REFERENCES public.campaigns(id, organization_id) ON DELETE SET NULL (campaign_id);

--
-- Name: outreach_ai_runs outreach_ai_runs_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE SET NULL (conversation_id);

--
-- Name: outreach_ai_runs outreach_ai_runs_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_ai_runs outreach_ai_runs_outreach_email_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_outreach_email_org_fkey FOREIGN KEY (outreach_email_id, organization_id) REFERENCES public.outreach_emails(id, organization_id) ON DELETE SET NULL (outreach_email_id);

--
-- Name: outreach_ai_runs outreach_ai_runs_send_command_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_send_command_org_fkey FOREIGN KEY (send_command_id, organization_id) REFERENCES public.inbox_send_commands(id, organization_id) ON DELETE SET NULL (send_command_id);

--
-- Name: outreach_ai_runs outreach_ai_runs_trigger_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_runs
    ADD CONSTRAINT outreach_ai_runs_trigger_message_org_fkey FOREIGN KEY (trigger_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL (trigger_message_id);

--
-- Name: outreach_ai_settings outreach_ai_settings_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_ai_settings
    ADD CONSTRAINT outreach_ai_settings_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_analytics outreach_analytics_campaign_id_campaigns_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_analytics
    ADD CONSTRAINT outreach_analytics_campaign_id_campaigns_id_fk FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id);

--
-- Name: outreach_analytics outreach_analytics_email_account_id_email_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_analytics
    ADD CONSTRAINT outreach_analytics_email_account_id_email_accounts_id_fk FOREIGN KEY (email_account_id) REFERENCES public.email_accounts(id);

--
-- Name: outreach_analytics outreach_analytics_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_analytics
    ADD CONSTRAINT outreach_analytics_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: outreach_conversation_messages outreach_conversation_messages_account_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_account_org_fkey FOREIGN KEY (email_account_id, organization_id) REFERENCES public.email_accounts(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_messages outreach_conversation_messages_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_messages outreach_conversation_messages_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_messages outreach_conversation_messages_outreach_email_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_messages
    ADD CONSTRAINT outreach_conversation_messages_outreach_email_org_fkey FOREIGN KEY (outreach_email_id, organization_id) REFERENCES public.outreach_emails(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_conversation_participants outreach_conversation_participants_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_participants
    ADD CONSTRAINT outreach_conversation_participants_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_participants outreach_conversation_participants_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_participants
    ADD CONSTRAINT outreach_conversation_participants_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_reads outreach_conversation_reads_conversation_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_reads
    ADD CONSTRAINT outreach_conversation_reads_conversation_org_fkey FOREIGN KEY (conversation_id, organization_id) REFERENCES public.outreach_conversations(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_reads outreach_conversation_reads_last_read_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_reads
    ADD CONSTRAINT outreach_conversation_reads_last_read_message_org_fkey FOREIGN KEY (last_read_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_conversation_reads outreach_conversation_reads_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_reads
    ADD CONSTRAINT outreach_conversation_reads_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_conversation_reads outreach_conversation_reads_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversation_reads
    ADD CONSTRAINT outreach_conversation_reads_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: outreach_conversations outreach_conversations_account_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_account_org_fkey FOREIGN KEY (email_account_id, organization_id) REFERENCES public.email_accounts(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_conversations outreach_conversations_archived_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_archived_by_user_fkey FOREIGN KEY (archived_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: outreach_conversations outreach_conversations_campaign_lead_campaign_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_campaign_lead_campaign_fkey FOREIGN KEY (campaign_lead_id, campaign_id) REFERENCES public.campaign_leads(id, campaign_id) ON DELETE SET NULL;

--
-- Name: outreach_conversations outreach_conversations_campaign_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_campaign_org_fkey FOREIGN KEY (campaign_id, organization_id) REFERENCES public.campaigns(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_conversations outreach_conversations_last_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_last_message_org_fkey FOREIGN KEY (last_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_conversations outreach_conversations_lead_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_lead_org_fkey FOREIGN KEY (lead_id, organization_id) REFERENCES public.leads(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_conversations outreach_conversations_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_conversations
    ADD CONSTRAINT outreach_conversations_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_cost_entries outreach_cost_entries_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id) ON DELETE SET NULL;

--
-- Name: outreach_cost_entries outreach_cost_entries_email_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_email_account_id_fkey FOREIGN KEY (email_account_id) REFERENCES public.email_accounts(id) ON DELETE SET NULL;

--
-- Name: outreach_cost_entries outreach_cost_entries_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_cost_entries outreach_cost_entries_rate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_rate_id_fkey FOREIGN KEY (rate_id) REFERENCES public.outreach_cost_rates(id) ON DELETE SET NULL;

--
-- Name: outreach_cost_entries outreach_cost_entries_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_entries
    ADD CONSTRAINT outreach_cost_entries_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.prospecting_runs(id) ON DELETE SET NULL;

--
-- Name: outreach_cost_rates outreach_cost_rates_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_cost_rates
    ADD CONSTRAINT outreach_cost_rates_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_emails outreach_emails_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id) ON DELETE CASCADE;

--
-- Name: outreach_emails outreach_emails_campaign_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_campaign_lead_id_fkey FOREIGN KEY (campaign_lead_id) REFERENCES public.campaign_leads(id) ON DELETE CASCADE;

--
-- Name: outreach_emails outreach_emails_email_account_id_email_accounts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_email_account_id_email_accounts_id_fk FOREIGN KEY (email_account_id) REFERENCES public.email_accounts(id);

--
-- Name: outreach_emails outreach_emails_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: outreach_emails outreach_emails_sequence_step_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_emails
    ADD CONSTRAINT outreach_emails_sequence_step_id_fkey FOREIGN KEY (sequence_step_id) REFERENCES public.sequence_steps(id) ON DELETE CASCADE;

--
-- Name: outreach_event_outbox outreach_event_outbox_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_event_outbox
    ADD CONSTRAINT outreach_event_outbox_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_icp_profiles outreach_icp_profiles_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_icp_profiles
    ADD CONSTRAINT outreach_icp_profiles_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: outreach_icp_profiles outreach_icp_profiles_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_icp_profiles
    ADD CONSTRAINT outreach_icp_profiles_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_provider_cursors outreach_provider_cursors_account_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_cursors
    ADD CONSTRAINT outreach_provider_cursors_account_org_fkey FOREIGN KEY (email_account_id, organization_id) REFERENCES public.email_accounts(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_provider_cursors outreach_provider_cursors_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_cursors
    ADD CONSTRAINT outreach_provider_cursors_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_provider_events outreach_provider_events_account_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_events
    ADD CONSTRAINT outreach_provider_events_account_org_fkey FOREIGN KEY (email_account_id, organization_id) REFERENCES public.email_accounts(id, organization_id) ON DELETE CASCADE;

--
-- Name: outreach_provider_events outreach_provider_events_conversation_message_org_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_events
    ADD CONSTRAINT outreach_provider_events_conversation_message_org_fkey FOREIGN KEY (conversation_message_id, organization_id) REFERENCES public.outreach_conversation_messages(id, organization_id) ON DELETE SET NULL;

--
-- Name: outreach_provider_events outreach_provider_events_organization_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_provider_events
    ADD CONSTRAINT outreach_provider_events_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: outreach_settings outreach_settings_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outreach_settings
    ADD CONSTRAINT outreach_settings_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: prospect_ai_assessments prospect_ai_assessments_agent_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_ai_assessments
    ADD CONSTRAINT prospect_ai_assessments_agent_org_fk FOREIGN KEY (agent_credential_id, organization_id) REFERENCES public.outreach_agent_credentials(id, organization_id) ON DELETE RESTRICT;

--
-- Name: prospect_ai_assessments prospect_ai_assessments_candidate_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_ai_assessments
    ADD CONSTRAINT prospect_ai_assessments_candidate_org_fk FOREIGN KEY (candidate_id, organization_id) REFERENCES public.prospect_candidates(id, organization_id) ON DELETE CASCADE;

--
-- Name: prospect_ai_assessments prospect_ai_assessments_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_ai_assessments
    ADD CONSTRAINT prospect_ai_assessments_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: prospect_candidates prospect_candidates_lead_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_lead_org_fk FOREIGN KEY (lead_id, organization_id) REFERENCES public.leads(id, organization_id) ON DELETE RESTRICT;

--
-- Name: prospect_candidates prospect_candidates_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: prospect_candidates prospect_candidates_run_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospect_candidates
    ADD CONSTRAINT prospect_candidates_run_org_fk FOREIGN KEY (run_id, organization_id) REFERENCES public.prospecting_runs(id, organization_id) ON DELETE CASCADE;

--
-- Name: prospecting_run_events prospecting_run_events_candidate_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events
    ADD CONSTRAINT prospecting_run_events_candidate_id_fkey FOREIGN KEY (candidate_id) REFERENCES public.prospect_candidates(id) ON DELETE CASCADE;

--
-- Name: prospecting_run_events prospecting_run_events_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events
    ADD CONSTRAINT prospecting_run_events_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: prospecting_run_events prospecting_run_events_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_run_events
    ADD CONSTRAINT prospecting_run_events_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.prospecting_runs(id) ON DELETE CASCADE;

--
-- Name: prospecting_runs prospecting_runs_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;

--
-- Name: prospecting_runs prospecting_runs_agent_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_agent_org_fk FOREIGN KEY (agent_credential_id, organization_id) REFERENCES public.outreach_agent_credentials(id, organization_id) ON DELETE RESTRICT;

--
-- Name: prospecting_runs prospecting_runs_enrichment_approval_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_enrichment_approval_fk FOREIGN KEY (enrichment_approval_id) REFERENCES public.outreach_action_approvals(id) ON DELETE RESTRICT;

--
-- Name: prospecting_runs prospecting_runs_icp_org_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_icp_org_fk FOREIGN KEY (icp_profile_id, organization_id) REFERENCES public.outreach_icp_profiles(id, organization_id) ON DELETE RESTRICT;

--
-- Name: prospecting_runs prospecting_runs_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_runs
    ADD CONSTRAINT prospecting_runs_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: prospecting_territories prospecting_territories_last_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_territories
    ADD CONSTRAINT prospecting_territories_last_run_id_fkey FOREIGN KEY (last_run_id) REFERENCES public.prospecting_runs(id) ON DELETE SET NULL;

--
-- Name: prospecting_territories prospecting_territories_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.prospecting_territories
    ADD CONSTRAINT prospecting_territories_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: routes routes_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: sequence_steps sequence_steps_sequence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sequence_steps
    ADD CONSTRAINT sequence_steps_sequence_id_fkey FOREIGN KEY (sequence_id) REFERENCES public.sequences(id) ON DELETE CASCADE;

--
-- Name: sequences sequences_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sequences
    ADD CONSTRAINT sequences_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.campaigns(id) ON DELETE CASCADE;

--
-- Name: signatures signatures_mailbox_id_mailboxes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signatures
    ADD CONSTRAINT signatures_mailbox_id_mailboxes_id_fk FOREIGN KEY (mailbox_id) REFERENCES public.mailboxes(id);

--
-- Name: smtp_endpoints smtp_endpoints_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smtp_endpoints
    ADD CONSTRAINT smtp_endpoints_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: statistics statistics_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.statistics
    ADD CONSTRAINT statistics_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: suppressions suppressions_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suppressions
    ADD CONSTRAINT suppressions_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: templates templates_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.templates
    ADD CONSTRAINT templates_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: track_domains track_domains_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.track_domains
    ADD CONSTRAINT track_domains_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: user_notifications user_notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_notifications
    ADD CONSTRAINT user_notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: user_trusted_image_domains user_trusted_image_domains_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_trusted_image_domains
    ADD CONSTRAINT user_trusted_image_domains_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: warmup_messages warmup_messages_from_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warmup_messages
    ADD CONSTRAINT warmup_messages_from_account_id_fkey FOREIGN KEY (from_account_id) REFERENCES public.email_accounts(id) ON DELETE CASCADE;

--
-- Name: warmup_messages warmup_messages_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warmup_messages
    ADD CONSTRAINT warmup_messages_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: warmup_messages warmup_messages_to_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warmup_messages
    ADD CONSTRAINT warmup_messages_to_account_id_fkey FOREIGN KEY (to_account_id) REFERENCES public.email_accounts(id) ON DELETE CASCADE;

--
-- Name: webhook_requests webhook_requests_webhook_id_webhooks_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhook_requests
    ADD CONSTRAINT webhook_requests_webhook_id_webhooks_id_fk FOREIGN KEY (webhook_id) REFERENCES public.webhooks(id);

--
-- Name: webhooks webhooks_organization_id_organizations_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.webhooks
    ADD CONSTRAINT webhooks_organization_id_organizations_id_fk FOREIGN KEY (organization_id) REFERENCES public.organizations(id);

--
-- Name: xmail_identity_bindings xmail_identity_bindings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_bindings
    ADD CONSTRAINT xmail_identity_bindings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: xmail_identity_owned_sessions xmail_identity_owned_sessions_binding_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_owned_sessions
    ADD CONSTRAINT xmail_identity_owned_sessions_binding_id_fkey FOREIGN KEY (binding_id) REFERENCES public.xmail_identity_bindings(id) ON DELETE CASCADE;

--
-- Name: xmail_identity_user_controls xmail_identity_user_controls_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.xmail_identity_user_controls
    ADD CONSTRAINT xmail_identity_user_controls_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: system_branding Allow admin write access to system_branding; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow admin write access to system_branding" ON public.system_branding USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.is_admin = true)))));

--
-- Name: system_branding Allow public read access to system_branding; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow public read access to system_branding" ON public.system_branding FOR SELECT USING (true);

--
-- Name: user_notifications Users can delete own notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete own notifications" ON public.user_notifications FOR DELETE USING ((auth.uid() = user_id));

--
-- Name: user_notifications Users can update own notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update own notifications" ON public.user_notifications FOR UPDATE USING ((auth.uid() = user_id));

--
-- Name: user_notifications Users can view own notifications; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view own notifications" ON public.user_notifications FOR SELECT USING ((auth.uid() = user_id));

--
-- Name: address_endpoints; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.address_endpoints ENABLE ROW LEVEL SECURITY;

--
-- Name: address_endpoints address_endpoints_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY address_endpoints_delete_admin ON public.address_endpoints FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: address_endpoints address_endpoints_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY address_endpoints_insert_admin ON public.address_endpoints FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: address_endpoints address_endpoints_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY address_endpoints_select_member ON public.address_endpoints FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: address_endpoints address_endpoints_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY address_endpoints_update_admin ON public.address_endpoints FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: campaign_leads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.campaign_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: campaign_leads campaign_leads_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaign_leads_delete ON public.campaign_leads FOR DELETE TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: campaign_leads campaign_leads_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaign_leads_insert ON public.campaign_leads FOR INSERT TO authenticated WITH CHECK ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: campaign_leads campaign_leads_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaign_leads_select ON public.campaign_leads FOR SELECT TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: campaign_leads campaign_leads_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaign_leads_update ON public.campaign_leads FOR UPDATE TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin())) WITH CHECK ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: campaigns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: campaigns campaigns_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaigns_delete ON public.campaigns FOR DELETE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: campaigns campaigns_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaigns_insert ON public.campaigns FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: campaigns campaigns_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaigns_select ON public.campaigns FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: campaigns campaigns_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY campaigns_update ON public.campaigns FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: contacts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: contacts contacts_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contacts_delete_owner ON public.contacts FOR DELETE TO authenticated USING ((user_id = auth.uid()));

--
-- Name: contacts contacts_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contacts_insert_owner ON public.contacts FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));

--
-- Name: contacts contacts_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contacts_select_owner ON public.contacts FOR SELECT TO authenticated USING ((user_id = auth.uid()));

--
-- Name: contacts contacts_update_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contacts_update_owner ON public.contacts FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

--
-- Name: credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: credentials credentials_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_delete_admin ON public.credentials FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: credentials credentials_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_insert_admin ON public.credentials FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: credentials credentials_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_select_member ON public.credentials FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: credentials credentials_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_update_admin ON public.credentials FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: deliveries deliveries_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY deliveries_select_member ON public.deliveries FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: dmarc_report_records; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dmarc_report_records ENABLE ROW LEVEL SECURITY;

--
-- Name: dmarc_report_records dmarc_report_records_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dmarc_report_records_select ON public.dmarc_report_records FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.dmarc_reports r
  WHERE ((r.id = dmarc_report_records.report_id) AND (public.is_platform_admin() OR ((r.organization_id IS NOT NULL) AND public.is_org_member(r.organization_id)))))));

--
-- Name: dmarc_reports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dmarc_reports ENABLE ROW LEVEL SECURITY;

--
-- Name: dmarc_reports dmarc_reports_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dmarc_reports_select ON public.dmarc_reports FOR SELECT TO authenticated USING ((public.is_platform_admin() OR ((organization_id IS NOT NULL) AND public.is_org_member(organization_id))));

--
-- Name: domains; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.domains ENABLE ROW LEVEL SECURITY;

--
-- Name: domains domains_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY domains_delete_admin ON public.domains FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: domains domains_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY domains_insert_admin ON public.domains FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: domains domains_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY domains_select_member ON public.domains FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: domains domains_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY domains_update_admin ON public.domains FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: email_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.email_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: email_accounts email_accounts_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_accounts_delete ON public.email_accounts FOR DELETE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: email_accounts email_accounts_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_accounts_insert ON public.email_accounts FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: email_accounts email_accounts_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_accounts_select ON public.email_accounts FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: email_accounts email_accounts_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY email_accounts_update ON public.email_accounts FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: greylist; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.greylist ENABLE ROW LEVEL SECURITY;

--
-- Name: http_endpoints; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.http_endpoints ENABLE ROW LEVEL SECURITY;

--
-- Name: http_endpoints http_endpoints_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY http_endpoints_delete_admin ON public.http_endpoints FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: http_endpoints http_endpoints_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY http_endpoints_insert_admin ON public.http_endpoints FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: http_endpoints http_endpoints_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY http_endpoints_select_member ON public.http_endpoints FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: http_endpoints http_endpoints_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY http_endpoints_update_admin ON public.http_endpoints FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_attachments inbox_attachments_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_attachments_select ON public.inbox_attachments FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_conversation_labels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_conversation_labels ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_conversation_labels inbox_conversation_labels_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_conversation_labels_select ON public.inbox_conversation_labels FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_labels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_labels ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_labels inbox_labels_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_labels_select ON public.inbox_labels FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_reminders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_reminders ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_reminders inbox_reminders_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_reminders_select ON public.inbox_reminders FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_reply_alerts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_reply_alerts ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_reply_alerts inbox_reply_alerts_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_reply_alerts_select ON public.inbox_reply_alerts FOR SELECT TO authenticated USING ((public.is_platform_admin() OR public.is_org_member(organization_id)));

--
-- Name: inbox_send_commands; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_send_commands ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_send_commands inbox_send_commands_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_send_commands_select ON public.inbox_send_commands FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: inbox_snippets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.inbox_snippets ENABLE ROW LEVEL SECURITY;

--
-- Name: inbox_snippets inbox_snippets_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY inbox_snippets_select ON public.inbox_snippets FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: lead_lists; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lead_lists ENABLE ROW LEVEL SECURITY;

--
-- Name: lead_lists lead_lists_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lead_lists_delete ON public.lead_lists FOR DELETE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: lead_lists lead_lists_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lead_lists_insert ON public.lead_lists FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: lead_lists lead_lists_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lead_lists_select ON public.lead_lists FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: lead_lists lead_lists_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lead_lists_update ON public.lead_lists FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: leads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

--
-- Name: leads leads_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leads_delete ON public.leads FOR DELETE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: leads leads_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leads_insert ON public.leads FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: leads leads_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leads_select ON public.leads FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: leads leads_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leads_update ON public.leads FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: mail_filters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_filters ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_filters mail_filters_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_filters_delete_owner ON public.mail_filters FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_filters.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_filters mail_filters_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_filters_insert_owner ON public.mail_filters FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_filters.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_filters mail_filters_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_filters_select_owner ON public.mail_filters FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_filters.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_filters mail_filters_update_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_filters_update_owner ON public.mail_filters FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_filters.mailbox_id) AND (mailboxes.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_filters.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_folders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_folders ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_folders mail_folders_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_folders_delete_owner ON public.mail_folders FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_folders.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_folders mail_folders_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_folders_insert_owner ON public.mail_folders FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_folders.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_folders mail_folders_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_folders_select_owner ON public.mail_folders FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_folders.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_messages mail_messages_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_messages_delete_owner ON public.mail_messages FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_messages.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_messages mail_messages_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_messages_insert_owner ON public.mail_messages FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_messages.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_messages mail_messages_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_messages_select_owner ON public.mail_messages FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_messages.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mail_messages mail_messages_update_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mail_messages_update_owner ON public.mail_messages FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_messages.mailbox_id) AND (mailboxes.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = mail_messages.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: mailbox_delegates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mailbox_delegates ENABLE ROW LEVEL SECURITY;

--
-- Name: mailboxes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mailboxes ENABLE ROW LEVEL SECURITY;

--
-- Name: mailboxes mailboxes_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mailboxes_delete_owner ON public.mailboxes FOR DELETE TO authenticated USING ((user_id = auth.uid()));

--
-- Name: mailboxes mailboxes_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mailboxes_insert_owner ON public.mailboxes FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));

--
-- Name: mailboxes mailboxes_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mailboxes_select_owner ON public.mailboxes FOR SELECT TO authenticated USING ((user_id = auth.uid()));

--
-- Name: mailboxes mailboxes_update_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY mailboxes_update_owner ON public.mailboxes FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

--
-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

--
-- Name: messages messages_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_delete_admin ON public.messages FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: messages messages_insert_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_insert_member ON public.messages FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: messages messages_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_select_member ON public.messages FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: messages messages_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY messages_update_admin ON public.messages FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: microsite_mail_domains; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.microsite_mail_domains ENABLE ROW LEVEL SECURITY;

--
-- Name: microsite_provisioning_audit; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.microsite_provisioning_audit ENABLE ROW LEVEL SECURITY;

--
-- Name: organization_users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.organization_users ENABLE ROW LEVEL SECURITY;

--
-- Name: organization_users organization_users_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organization_users_delete_admin ON public.organization_users FOR DELETE TO authenticated USING ((public.can_manage_org_member(organization_id, user_id) OR public.is_platform_admin()));

--
-- Name: organization_users organization_users_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organization_users_insert_admin ON public.organization_users FOR INSERT TO authenticated WITH CHECK ((public.is_platform_admin() OR public.is_org_admin(organization_id) OR ((user_id = auth.uid()) AND (role = 'admin'::public.user_role) AND (EXISTS ( SELECT 1
   FROM public.organizations o
  WHERE ((o.id = organization_users.organization_id) AND (o.owner_id = auth.uid())))))));

--
-- Name: organization_users organization_users_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organization_users_select_member ON public.organization_users FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: organization_users organization_users_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organization_users_update_admin ON public.organization_users FOR UPDATE TO authenticated USING ((public.can_manage_org_member(organization_id, user_id) OR public.is_platform_admin())) WITH CHECK ((public.can_manage_org_member(organization_id, user_id) OR public.is_platform_admin()));

--
-- Name: organizations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

--
-- Name: organizations organizations_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organizations_delete_owner ON public.organizations FOR DELETE TO authenticated USING (((owner_id = auth.uid()) OR public.is_platform_admin()));

--
-- Name: organizations organizations_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organizations_insert_owner ON public.organizations FOR INSERT TO authenticated WITH CHECK (((owner_id = auth.uid()) OR public.is_platform_admin()));

--
-- Name: organizations organizations_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organizations_select_member ON public.organizations FOR SELECT TO authenticated USING ((public.is_org_member(id) OR (owner_id = auth.uid()) OR public.is_platform_admin()));

--
-- Name: organizations organizations_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY organizations_update_admin ON public.organizations FOR UPDATE TO authenticated USING ((public.is_org_admin(id) OR (owner_id = auth.uid()) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(id) OR (owner_id = auth.uid()) OR public.is_platform_admin()));

--
-- Name: outlook_mailboxes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outlook_mailboxes ENABLE ROW LEVEL SECURITY;

--
-- Name: outlook_mailboxes outlook_mailboxes_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outlook_mailboxes_delete ON public.outlook_mailboxes FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: outlook_mailboxes outlook_mailboxes_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outlook_mailboxes_insert ON public.outlook_mailboxes FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: outlook_mailboxes outlook_mailboxes_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outlook_mailboxes_select ON public.outlook_mailboxes FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outlook_mailboxes outlook_mailboxes_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outlook_mailboxes_update ON public.outlook_mailboxes FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_action_approvals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_action_approvals ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_action_approvals outreach_action_approvals_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_action_approvals_select ON public.outreach_action_approvals FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_agent_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_agent_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_agent_audit_log outreach_agent_audit_log_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_agent_audit_log_select ON public.outreach_agent_audit_log FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_agent_credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_agent_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_agent_credentials outreach_agent_credentials_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_agent_credentials_select ON public.outreach_agent_credentials FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_ai_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_ai_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_ai_runs outreach_ai_runs_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_ai_runs_select ON public.outreach_ai_runs FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_ai_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_ai_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_ai_settings outreach_ai_settings_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_ai_settings_select ON public.outreach_ai_settings FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_analytics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_analytics ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_analytics outreach_analytics_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_analytics_insert ON public.outreach_analytics FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_analytics outreach_analytics_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_analytics_select ON public.outreach_analytics FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_analytics outreach_analytics_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_analytics_update ON public.outreach_analytics FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_conversation_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_conversation_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_conversation_messages outreach_conversation_messages_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_conversation_messages_select ON public.outreach_conversation_messages FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_conversation_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_conversation_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_conversation_participants outreach_conversation_participants_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_conversation_participants_select ON public.outreach_conversation_participants FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_conversation_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_conversation_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_conversation_reads outreach_conversation_reads_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_conversation_reads_select ON public.outreach_conversation_reads FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_conversations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_conversations ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_conversations outreach_conversations_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_conversations_select ON public.outreach_conversations FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_cost_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_cost_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_cost_entries outreach_cost_entries_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_cost_entries_select ON public.outreach_cost_entries FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_cost_rates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_cost_rates ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_cost_rates outreach_cost_rates_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_cost_rates_select ON public.outreach_cost_rates FOR SELECT TO authenticated USING (((organization_id IS NULL) OR public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_emails; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_emails ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_emails outreach_emails_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_emails_insert ON public.outreach_emails FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_emails outreach_emails_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_emails_select ON public.outreach_emails FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_emails outreach_emails_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_emails_update ON public.outreach_emails FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_event_outbox; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_event_outbox ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_event_outbox outreach_event_outbox_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_event_outbox_select ON public.outreach_event_outbox FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_icp_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_icp_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_icp_profiles outreach_icp_profiles_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_icp_profiles_select ON public.outreach_icp_profiles FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_provider_cursors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_provider_cursors ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_provider_cursors outreach_provider_cursors_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_provider_cursors_select ON public.outreach_provider_cursors FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_provider_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_provider_events ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_provider_events outreach_provider_events_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_provider_events_select ON public.outreach_provider_events FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.outreach_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: outreach_settings outreach_settings_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_settings_delete ON public.outreach_settings FOR DELETE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_settings outreach_settings_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_settings_insert ON public.outreach_settings FOR INSERT TO authenticated WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_settings outreach_settings_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_settings_select ON public.outreach_settings FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: outreach_settings outreach_settings_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY outreach_settings_update ON public.outreach_settings FOR UPDATE TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: prospect_ai_assessments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.prospect_ai_assessments ENABLE ROW LEVEL SECURITY;

--
-- Name: prospect_ai_assessments prospect_ai_assessments_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY prospect_ai_assessments_select ON public.prospect_ai_assessments FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: prospect_candidates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.prospect_candidates ENABLE ROW LEVEL SECURITY;

--
-- Name: prospect_candidates prospect_candidates_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY prospect_candidates_select ON public.prospect_candidates FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: prospecting_run_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.prospecting_run_events ENABLE ROW LEVEL SECURITY;

--
-- Name: prospecting_run_events prospecting_run_events_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY prospecting_run_events_select ON public.prospecting_run_events FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: prospecting_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.prospecting_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: prospecting_runs prospecting_runs_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY prospecting_runs_select ON public.prospecting_runs FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: prospecting_territories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.prospecting_territories ENABLE ROW LEVEL SECURITY;

--
-- Name: prospecting_territories prospecting_territories_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY prospecting_territories_select ON public.prospecting_territories FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: routes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;

--
-- Name: routes routes_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY routes_delete_admin ON public.routes FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: routes routes_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY routes_insert_admin ON public.routes FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: routes routes_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY routes_select_member ON public.routes FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: routes routes_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY routes_update_admin ON public.routes FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: sequence_steps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sequence_steps ENABLE ROW LEVEL SECURITY;

--
-- Name: sequence_steps sequence_steps_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequence_steps_delete ON public.sequence_steps FOR DELETE TO authenticated USING ((public.is_sequence_org_member(sequence_id) OR public.is_platform_admin()));

--
-- Name: sequence_steps sequence_steps_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequence_steps_insert ON public.sequence_steps FOR INSERT TO authenticated WITH CHECK ((public.is_sequence_org_member(sequence_id) OR public.is_platform_admin()));

--
-- Name: sequence_steps sequence_steps_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequence_steps_select ON public.sequence_steps FOR SELECT TO authenticated USING ((public.is_sequence_org_member(sequence_id) OR public.is_platform_admin()));

--
-- Name: sequence_steps sequence_steps_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequence_steps_update ON public.sequence_steps FOR UPDATE TO authenticated USING ((public.is_sequence_org_member(sequence_id) OR public.is_platform_admin())) WITH CHECK ((public.is_sequence_org_member(sequence_id) OR public.is_platform_admin()));

--
-- Name: sequences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sequences ENABLE ROW LEVEL SECURITY;

--
-- Name: sequences sequences_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequences_delete ON public.sequences FOR DELETE TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: sequences sequences_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequences_insert ON public.sequences FOR INSERT TO authenticated WITH CHECK ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: sequences sequences_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequences_select ON public.sequences FOR SELECT TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: sequences sequences_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sequences_update ON public.sequences FOR UPDATE TO authenticated USING ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin())) WITH CHECK ((public.is_campaign_org_member(campaign_id) OR public.is_platform_admin()));

--
-- Name: signatures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.signatures ENABLE ROW LEVEL SECURITY;

--
-- Name: signatures signatures_delete_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY signatures_delete_owner ON public.signatures FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = signatures.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: signatures signatures_insert_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY signatures_insert_owner ON public.signatures FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = signatures.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: signatures signatures_select_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY signatures_select_owner ON public.signatures FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = signatures.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: signatures signatures_update_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY signatures_update_owner ON public.signatures FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = signatures.mailbox_id) AND (mailboxes.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.mailboxes
  WHERE ((mailboxes.id = signatures.mailbox_id) AND (mailboxes.user_id = auth.uid())))));

--
-- Name: smtp_endpoints; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.smtp_endpoints ENABLE ROW LEVEL SECURITY;

--
-- Name: smtp_endpoints smtp_endpoints_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY smtp_endpoints_delete_admin ON public.smtp_endpoints FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: smtp_endpoints smtp_endpoints_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY smtp_endpoints_insert_admin ON public.smtp_endpoints FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: smtp_endpoints smtp_endpoints_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY smtp_endpoints_select_member ON public.smtp_endpoints FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: smtp_endpoints smtp_endpoints_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY smtp_endpoints_update_admin ON public.smtp_endpoints FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: statistics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.statistics ENABLE ROW LEVEL SECURITY;

--
-- Name: statistics statistics_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY statistics_select_member ON public.statistics FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: suppressions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.suppressions ENABLE ROW LEVEL SECURITY;

--
-- Name: suppressions suppressions_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY suppressions_delete_admin ON public.suppressions FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: suppressions suppressions_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY suppressions_insert_admin ON public.suppressions FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: suppressions suppressions_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY suppressions_select_member ON public.suppressions FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: suppressions suppressions_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY suppressions_update_admin ON public.suppressions FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: system_branding; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_branding ENABLE ROW LEVEL SECURITY;

--
-- Name: system_integrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_integrations ENABLE ROW LEVEL SECURITY;

--
-- Name: system_integrations system_integrations_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY system_integrations_admin_all ON public.system_integrations TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

--
-- Name: templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.templates ENABLE ROW LEVEL SECURITY;

--
-- Name: templates templates_delete_editor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_delete_editor ON public.templates FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: templates templates_insert_editor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_insert_editor ON public.templates FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: templates templates_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_select_member ON public.templates FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: templates templates_update_editor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY templates_update_editor ON public.templates FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: track_domains; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.track_domains ENABLE ROW LEVEL SECURITY;

--
-- Name: track_domains track_domains_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY track_domains_delete_admin ON public.track_domains FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: track_domains track_domains_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY track_domains_insert_admin ON public.track_domains FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: track_domains track_domains_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY track_domains_select_member ON public.track_domains FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: track_domains track_domains_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY track_domains_update_admin ON public.track_domains FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: user_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: user_trusted_image_domains; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.user_trusted_image_domains ENABLE ROW LEVEL SECURITY;

--
-- Name: user_trusted_image_domains user_trusted_image_domains_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY user_trusted_image_domains_own ON public.user_trusted_image_domains TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: users users_delete_admin_only; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_delete_admin_only ON public.users FOR DELETE TO authenticated USING ((public.is_platform_admin() AND (auth.uid() <> id)));

--
-- Name: users users_insert_self_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_insert_self_or_admin ON public.users FOR INSERT TO authenticated WITH CHECK (((auth.uid() = id) OR public.is_platform_admin()));

--
-- Name: users users_select_self_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_select_self_or_admin ON public.users FOR SELECT TO authenticated USING (((auth.uid() = id) OR public.is_platform_admin()));

--
-- Name: users users_update_self_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_update_self_or_admin ON public.users FOR UPDATE TO authenticated USING (((auth.uid() = id) OR public.is_platform_admin())) WITH CHECK (((auth.uid() = id) OR public.is_platform_admin()));

--
-- Name: warmup_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.warmup_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: warmup_messages warmup_messages_org_members; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY warmup_messages_org_members ON public.warmup_messages USING ((organization_id IN ( SELECT organization_users.organization_id
   FROM public.organization_users
  WHERE (organization_users.user_id = auth.uid()))));

--
-- Name: webhook_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhook_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: webhook_requests webhook_requests_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY webhook_requests_select_member ON public.webhook_requests FOR SELECT TO authenticated USING ((public.is_webhook_member(webhook_id) OR public.is_platform_admin()));

--
-- Name: webhooks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.webhooks ENABLE ROW LEVEL SECURITY;

--
-- Name: webhooks webhooks_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY webhooks_delete_admin ON public.webhooks FOR DELETE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: webhooks webhooks_insert_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY webhooks_insert_admin ON public.webhooks FOR INSERT TO authenticated WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: webhooks webhooks_select_member; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY webhooks_select_member ON public.webhooks FOR SELECT TO authenticated USING ((public.is_org_member(organization_id) OR public.is_platform_admin()));

--
-- Name: webhooks webhooks_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY webhooks_update_admin ON public.webhooks FOR UPDATE TO authenticated USING ((public.is_org_admin(organization_id) OR public.is_platform_admin())) WITH CHECK ((public.is_org_admin(organization_id) OR public.is_platform_admin()));

--
-- Name: xmail_identity_bindings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.xmail_identity_bindings ENABLE ROW LEVEL SECURITY;

--
-- Name: xmail_identity_browser_challenges; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.xmail_identity_browser_challenges ENABLE ROW LEVEL SECURITY;

--
-- Name: xmail_identity_owned_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.xmail_identity_owned_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: xmail_identity_user_controls; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.xmail_identity_user_controls ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

