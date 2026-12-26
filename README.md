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
