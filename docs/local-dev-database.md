# Local development database (home lab)

Since 2026-12-21 Xmail develops against a local database on the home lab. No hosted Supabase
project is created for development.

## The stack

One plain PostgreSQL 17 and one GoTrue (the open-source login server that hosted Supabase
runs) per app, in Docker on the owner's home lab, in `/DATA/AppData/dev-databases`:

| Container | What | Address inside the `opencode-browser` network |
|---|---|---|
| `dev-postgres` | PostgreSQL, one role and one database per app | `dev-postgres:5432` |
| `dev-auth` | gateway that adds `/auth/v1` in front of the login servers | `http://dev-auth:8001` (Xmail), `http://dev-auth:8002` (Xkedule) |
| `dev-auth-xmail`, `dev-auth-xkedule` | GoTrue, e-mail and password only, no mail server | through `dev-auth` |

Nothing is published to the internet or to the local network; the ports are bound to the
home lab's loopback only. It holds fictional data only and can be deleted and rebuilt.

## Configuration

Git-ignored `.env` (already written in `/Workspace/Xmail` on the home lab):

```
XMAIL_DEV_SUPABASE_PROJECT_REF=local
XMAIL_DEV_DATABASE_URL=postgresql://xmail_dev:<password>@dev-postgres:5432/xmail_dev
XMAIL_DEV_SUPABASE_URL=http://dev-auth:8001
XMAIL_DEV_SUPABASE_ANON_KEY=<anon key of the local login server>
XMAIL_DEV_SUPABASE_SERVICE_ROLE_KEY=<service key of the local login server>
XMAIL_DEV_OUTLOOK_TOKEN_ENCRYPTION_KEY=<random, development only>
JWT_SECRET=<random, development only>
XMAIL_DEV_SEED_PASSWORD=<password of the sample accounts>
```

`XMAIL_DEV_SUPABASE_PROJECT_REF=local` is the switch (`src/lib/local-development.ts`). In that
mode the guards accept only the host `dev-postgres` or loopback, and only the role and database
`xmail_dev`, so an SSH tunnel to production (`xmail`) is refused. TLS is off, because the traffic
never leaves the machine. The outbound guard opens the two local hosts and nothing else, and the
SMTP/IMAP servers and background jobs stay off. The browser signs in through its own page origin:
the Vite dev server forwards `/auth/v1` to the login server.

## Commands

```
npm run db:dev:setup   # creates the tables, migration ledger and sample data; safe to repeat
npm run db:dev:plan    # pending migrations
npm run db:dev:apply   # apply them
npm run dev:server     # API on 9001
npm run dev:client -- --host 0.0.0.0 --port 3000   # page on the port the home lab preview shows
```

Sample accounts, both with the `XMAIL_DEV_SEED_PASSWORD` value from `.env`: `admin@xmail.test`
(admin) and `member@xmail.test` (regular user).

The numbered migrations cannot rebuild a database from zero (their genesis is archived), so the
setup starts from `supabase/dev-baseline/schema-082.sql`: the structure of production at migration
082, with no rows. Later migrations run on top of it as usual. To start over, drop and recreate
the `public` schema of `xmail_dev`, drop `supabase_migrations`, and run the setup again.

## Limits

- No object storage: attachments that need it do not work in development.
- Google sign-in and password-recovery e-mail are off; use e-mail and password.
- `npm run db:pull` (production snapshot) still accepts only a hosted Supabase project, and is
  not needed for this setup.
