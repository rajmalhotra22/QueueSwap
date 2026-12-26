# QueueSwap

QueueSwap is a digital queue and appointment manager for businesses with multiple services, counters and branches. Visitors can follow a ticket remotely, plan their arrival and request a change of position. A staffed counter can process reservations and walk-ins in the same live queue.

## Roles and workflows

| Role | Dashboard | Typical actions |
|---|---|---|
| Super Admin | `/admin/dashboard` | Approve businesses, manage accounts and plans, review complaints, audit activity and platform metrics |
| Business Owner | `/owner/dashboard` | Configure branches, schedules, services, counters, staff, rewards and billing |
| Staff | `/staff/dashboard` | Issue walk-ins, check arrivals, call visitors, transfer tickets and complete service |
| Customer | `/customer/dashboard` | Find businesses, book appointments, join queues, exchange positions, view receipts and leave feedback |

Customers can exchange positions by mutual agreement. The server records each decision and broadcasts queue updates through Socket.IO. The interface supports English and Hindi.

## Technology stack

| Layer | Technology |
|---|---|
| Interface | React, React Router, Tailwind CSS, Lucide, Recharts, Vite |
| Server | Node.js 22, Express, Socket.IO, PDFKit, node-cron |
| Storage | MySQL Community, mysql2 |
| Verification | Node test runner, Playwright, Chrome |

## Docker on localhost

Use Docker Desktop with Linux containers or Docker Engine with Compose 2.24.4+ (including Compose v5), a POSIX shell and OpenSSL. Native Apple Silicon builds work without a platform override. Docker downloads Node 22, MySQL 8.4 and npm dependencies on the first build. Run these commands from the repository root.

```sh
sh docker-init.sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

Run the initializer only once. It generates independent passwords in the ignored root `.env` with owner-only access and refuses to overwrite an existing file. Compose reads it automatically. If you already have a root `.env`, merge the keys from [.env.docker.example](.env.docker.example) manually using unique random hex passwords. Leave `backend/.env` for npm. Keep the root file private and avoid sharing expanded Compose configuration or container environment dumps.

Once both services are healthy, open [QueueSwap](http://127.0.0.1:5077/) and sign in as `admin@queueswap.local` using `QS_ADMIN_PASSWORD` from the root file. Change it after first login. Express serves the UI, API and Socket.IO on one loopback port. This configuration uses development mode for local HTTP cookies. Keep the production HTTPS, database TLS and migration requirements below for deployment.

| Task | Command |
|---|---|
| Start or apply configuration changes | `docker compose up -d` |
| Rebuild after source changes | `docker compose up -d --build` |
| Stop | `docker compose stop` |
| Restart running services | `docker compose restart` |
| Inspect health | `docker compose ps` |
| Follow recent logs | `docker compose logs --tail=50 -f` |
| Check the API | `curl -fsS http://127.0.0.1:5077/healthz` |

MySQL is reachable only on the internal database network. The project’s `mysql-data` volume retains the `queueswap` database across stops and container replacement. Keep the volume and its matching credentials together. The server initializes the schema and replays migrations through 013 on startup. Existing npm databases and backups stay separate.

If port 5077 is busy, set `QS_HTTP_PORT=5090` in the root file, run `docker compose up -d` and use port 5090 in the URLs. If startup stalls, inspect `docker compose logs --tail=50 queueswap-mysql queueswap-app`. Allow time for first initialization. MySQL applies passwords only to an empty data directory. Restore the original credentials if they changed. Editing the bootstrap password also leaves existing administrator accounts unchanged.

### Optional Docker demo

For synthetic data and passwordless role selection, use this development-only project on [port 5078](http://127.0.0.1:5078/). It has its own volume. Keep it on loopback and use synthetic information only.

```sh
docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.demo.yml stop
```

## Local setup

The bundled launcher was verified on macOS with Node.js 22 and npm. Install Chrome for browser tests. The first local launch needs network access and disk space for MySQL Community 8.4.9. Use the project directory for all commands.

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix frontend run build
```

The launcher initializes MySQL from [the schema](backend/schema.sql) and applies [migrations](backend/database/). Local defaults work without an environment file. For overrides, copy [backend/.env.example](backend/.env.example) to `backend/.env`. Keep credentials out of Git. Check the ports below before starting another checkout. Back up any existing installation first. Use a separate terminal for each server.

```sh
npm --prefix backend start
```

Open [the main application](http://127.0.0.1:5077/). For a fresh installation the local launcher creates an administrator and stores the generated bootstrap secret in the protected credentials file under backend/.local. Keep that file private. Change the administrator password after signing in and store the recovery code securely.

```sh
npm --prefix backend run demo
```

Open [the local demo](http://127.0.0.1:5078/) and select a role. Use synthetic information only. Stop each launcher with Ctrl+C. A matching pre-existing MySQL process remains running.

| Mode | Web port | Database port | Data |
|---|---:|---:|---|
| Main | 5077 | 33571 | backend/.local |
| Demo | 5078 | 33572 | backend/.demo |
| Integration | 5088 | 33573 | Disposable |
| QA main and demo | 5077, 5078 | 33574, 33575 | Disposable |

To configure a business, register its owner, create a branch and approve it as administrator. In Manage, add a service and default desk. Invite a registered customer by email and assign a counter. Configure weekly hours and approval rules before taking bookings.

## Testing

Run the following sequentially after installing both dependency trees.

```sh
npm --prefix frontend run build
npm --prefix backend test
npm --prefix backend run test:browser
node frontend/update.cjs
```

For cross-dashboard testing, stop any normal web launchers first. Start each temporary server in its own terminal and wait for both web ports.

```sh
npm --prefix backend start -- --qa-web
npm --prefix backend run demo -- --qa-web
```

Use a third terminal for the following commands. They change synthetic demo records. Never point them at a personal demo.

```sh
node frontend/browser.cjs
node frontend/dashboards.cjs
node frontend/audit.cjs
```

Stop both QA launchers before the optional bounded reliability drill.

```sh
npm --prefix backend run demo -- --qa-web --measure
```

## TiDB Cloud Starter and Render

Use Node 22 and the installed backend dependencies. Keep cloud credentials only in
`backend/.env.cloud` (mode 600), separate from the root Docker configuration.
The cloud commands explicitly parse this file. They never fall back to local MySQL.
Use the Singapore endpoint and the full username from the TiDB Connect panel.
URL-encode the username and password individually once with `encodeURIComponent`.
Set MYSQL_URL to the private MySQL URI using port 4000 and database queueswap.
Omit template brackets and URL query options.

```dotenv
MYSQL_URL=
MYSQL_TLS=1
QS_MIGRATIONS=manual
PORT=5090
ADMIN_EMAIL=bootstrap@example.invalid
ADMIN_PASSWORD=
```

Replace the example fields privately. For the initial migration, set a unique
administrator password (at least 12 characters, at most 72 UTF-8 bytes).
Use a database account with schema-wide SELECT, CREATE, INSERT and REFERENCES
grants for initialization. Run one migration process with no other writers.

```sh
npm --prefix backend run cloud:check
npm --prefix backend run cloud:migrate
npm --prefix backend run cloud:check
```

The check verifies the TLS session, TiDB version, database, FK checks, a read
and rollback, direct grants and existing schema. The migration only initializes
an empty database. It creates the 51 tables, runs migrations 002–013 and
bootstraps the administrator. A complete schema is checked without changes.
Partial or unexpected schemas require manual inspection, including after an
interrupted run because DDL commits independently. Never clear a database to retry.
Remove bootstrap credentials after success. Use a runtime account with SELECT,
INSERT, UPDATE and DELETE. To serve locally against the cloud after building
the frontend, run `npm --prefix backend run cloud:start`. This starts live
queue tasks against the cloud. Use the isolated local test runner for QA.

For a future Render Docker service use the root Dockerfile, its default command
and health path `/healthz`. Set `NODE_ENV=production`, `HOST=0.0.0.0`,
`QS_CLOUD=1`, `MYSQL_TLS=1`, `QS_MIGRATIONS=manual`, `SECURE_COOKIE=1`,
the private runtime `MYSQL_URL` and `TRUST_PROXY_HOPS=1` for one trusted
reverse proxy. Verify the proxy path before launch. Let Render supply `PORT`.
No administrator secrets or cloud file belong in the image or runtime service.
Keep the spending limit at zero. The pool caps connections, but normal
health probes, sessions and scheduled reminders still consume database quota.
