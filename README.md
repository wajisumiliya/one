# Hasani Digital Workspace — Enterprise Edition

Hasani's approved **borderless 4×2 launcher** stays in `index.html`, with the original company-background photograph, app screenshots, clickable login links, hover effects, full-screen mobile layout and no page scrolling.

## Features

- **Installable PWA:** `manifest.webmanifest`, `sw.js`, `assets/app-icon.svg`. Install button appears on browsers supporting `beforeinstallprompt`. iOS users can use Safari **Share → Add to Home Screen**. The shell is cached, but the linked applications still require a network connection.
- **Application availability:** an optional Render Node API checks configured HTTPS domains every 5 minutes and stores online/unavailable results in PostgreSQL. A reachable login page is not proof that every application feature works.
- **Super Admin:** `admin.html` signs in against a protected backend. Add/edit/hide/delete/reorder app links and create/edit/publish/delete announcements. Upload a new screenshot separately to `assets/` before selecting its path.
- **Launch reports:** counts application-link clicks/taps, by app and date, without identifying employees or claiming activity inside the linked apps.
- **Announcements:** published announcements become available through a small bell icon when the API is configured. Existing dashboard cards remain visually unchanged.

## Deployment architecture

Your existing Render **Static Site** remains as-is. Add **a separate Render Web Service** for the `api/` folder and a PostgreSQL database (e.g. Render Postgres or Neon). The static site is still usable before the API is configured. Do **not** convert it to a Node Web Service or replace its root entry point.

### A. Frontend — existing Render Static Site

- Repository: `wajisumiliya/one`
- Branch: `main`
- Root Directory: leave blank
- Build Command: `echo "Static workspace ready"`
- Publish Directory: `.`

The frontend always contains the original eight fallback apps. Leave `window.HASANI_API_BASE = ""` in `config.js` until the API is deployed.

### B. Backend — new Render Web Service

Create a **new** Render Web Service using the same repository:

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Branch | main |
| Root Directory | `api` |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

Configure these environment variables on the **backend service only**:

| Variable | Required value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string from your database provider |
| `FRONTEND_ORIGIN` | The full deployed Static Site origin, e.g. `https://YOUR-SITE.onrender.com` (no trailing slash) |
| `ADMIN_PASSWORD` | Strong, unique secret at least 12 characters; do not commit it |
| `JWT_SECRET` | Random secret at least 32 characters; do not commit it |
| `APP_ALLOWED_HOSTS` | Optional comma-separated approved hosting suffixes; default is `pages.dev,onrender.com` |

The backend creates tables and seeds the eight existing apps at first startup. **Do not use a shared secret from any existing Payroll system.** Only this backend needs the database connection and admin credentials.

Neon and most production providers require TLS. `PG_SSL=false` is intended only for an explicitly configured local development database. Do not disable TLS certificate verification in production.

### C. Connect the frontend

1. Once the backend works at `https://YOUR-API.onrender.com/api/health` and returns `{"ok":true}`, edit **`config.js`** in this repository.
2. Set `window.HASANI_API_BASE = "https://YOUR-API.onrender.com";`.
3. Commit. Redeploy/refresh the existing frontend Static Site.
4. Open `https://YOUR-SITE.onrender.com/admin.html` and enter the admin password.

**Security:** Super Admin API routes verify a backend-issued JWT. Frontend-only hiding of a menu is not an access-control boundary. The `admin.html` page may be visible publicly, but it cannot change data without a valid admin session.

**Usage privacy:** Launch counts are aggregate taps, not login attempts, employee attendance, or usage time. No user identity or IP address is stored in the launches table.

### D. Test checklist

- Open the original workspace: eight clickable screenshots, same-tab navigation, borderless 4×2 on desktop and 2×4 on phone.
- Verify the app's manifest loads and installation is offered by supported browsers.
- Confirm `/api/health` returns `{"ok":true}`.
- Log in at `/admin.html`, edit an announcement and confirm the bell shows it on the dashboard.
- Edit an app's display order and confirm the change after refresh.
- Tap one app, then verify the launch count increases in Super Admin reports.
- Use **Check application status now**, refresh the portal and check the displayed availability. Note that status checks are periodic and may be temporarily unknown.
- Verify the dashboard still opens the original eight links if the API service is temporarily unavailable.

### Notes and limitations

- Deploying the **frontend alone** does not enable PostgreSQL-backed admin, reports, announcements or uptime checks.
- App launch counts are recorded asynchronously and are best-effort when navigating away; occasional missed events are possible.
- App installation is browser-dependent. Web app installation does not install or provide offline access to the eight external applications.
- All managed app images must already exist in the static site's `assets/` folder.
- Apps beyond the first eight can be viewed using the next/previous application controls, preserving the no-scroll layout.
- The API intentionally permits only known external HTTPS hosting domains for app links and monitoring. Extend `APP_ALLOWED_HOSTS` only for approved public domains.


## Global maintenance control

A review-only Cloudflare controller, safe gateway adapter and protected Super Admin maintenance panel are provided in `maintenance/`. See [the controlled rollout guide](maintenance/README.md). The feature remains disabled until the actual gateway and direct application origins are integrated and verified; no existing application database changes are required.
