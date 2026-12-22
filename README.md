# Grimoire

A personal video game journal. Track your backlog, write markdown notes, and annotate game maps with pins — all in one self-hosted app.

![License](https://img.shields.io/badge/license-MIT-blue)
![Next.js](https://img.shields.io/badge/Next.js-14-black)
![Chakra UI](https://img.shields.io/badge/Chakra_UI-2-teal)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-blue)

---

## Features

- **Backlog** — Add games via IGDB search or manually. Filter by status: Backlog, Playing, Completed, Dropped.
- **Suggest order** — In Examine Backlog, answer a short questionnaire (length, ratings, platform, release, genres) and preview the suggested order side by side with the current one. Nothing is saved until you Apply.
- **Notes** — Per-game markdown editor with live inline preview and auto-save.
- **Maps** — Upload a game map image and place annotated pins with labels, descriptions, and colors.

---

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/install/) installed
- A Twitch / IGDB developer account for game search (free) — [get credentials here](https://dev.twitch.tv/console)

---

## Deployment Modes

Grimoire supports two deployment modes using Docker Compose override files.

### Production (Unraid, home server)

Uses **pre-built images** published to GitHub Container Registry (GHCR). No local build required.

`docker-compose.yml` is the production config. Before the first upgrade to Node 22, apply the following settings on the server.

- Update the server's `docker-compose.yml` from this repository. It now waits for PostgreSQL to accept connections before starting the backend and no longer publishes the database port. Image pulls alone cannot change Compose.
- For Nginx Proxy Manager, set `TRUSTED_PROXY_IP` as described below before restarting. Set `NODE_ENV=production` for HTTPS.
- The backend adds session versioning on startup. Existing browser cookies expire on upgrade. Sign in again once. Changing a password or role revokes existing browser sessions. A self-service password change issues a fresh cookie in that browser. API tokens remain separate.

After merging the settings, pull and run as usual.

```bash
docker compose pull
docker compose up -d
```

To run **strictly production** locally (ignoring the override file):

```bash
docker compose -f docker-compose.yml up -d
```

### Local Development

A `docker-compose.override.yml` file is automatically merged by Docker Compose when present. It overrides the production images with local builds so you can develop and test changes without touching the production config.

```bash
docker compose up --build -d
```

> Development uses the 'docker-compose.override.yml' file, which builds images from the local `backend` and `frontend` directories.
> Docker Compose automatically detects and merges `docker-compose.override.yml` — no extra flags needed.

---

## First-Time Setup

### 1. Clone the repository

```bash
git clone git@github.com:kaiserdrake/grimoire.git
cd grimoire
```

### 2. Create your environment file

Copy the example and fill in your values:

```bash
cp .env.example .env
```

Open `.env` and set each value:

```env
# Database — change these to something secure
POSTGRES_USER=grimoire_user
POSTGRES_PASSWORD=a_strong_password_here
POSTGRES_DB=grimoire_db
DB_HOST=grimoire-db

# Auth — use a long random string (e.g. run: openssl rand -hex 32)
JWT_SECRET=replace_with_a_long_random_secret

# Admin account — created automatically on first run
ADMIN_NAME=admin
ADMIN_PASSWORD=your_admin_password

# Data path
GRIMOIRE_DATA_PATH=./appdata

NODE_ENV=production

# Optional: set this when behind a reverse proxy like Nginx Proxy Manager
# If unset, the backend will auto-detect its public URL from the request
# API_PUBLIC_URL=https://grimoire.yourdomain.com
```

> **Tip:** Generate a secure JWT secret with:
> ```bash
> openssl rand -hex 32
> ```

### 3. Start the containers

**Production** (uses pre-built images from GHCR):
```bash
docker compose pull
docker compose up -d
```

**Local development** (builds from source):
```bash
docker compose up --build -d
```

### 4. Initialize the database

Run this **once** after the first start to create all tables and the admin user:

```bash
docker compose exec grimoire-backend npm run db:init
```

You should see:
```
INIT: Database connection established.
INIT: Schema created successfully.
INIT: Admin user 'admin' created.
INIT: Database initialization complete!
```

### 5. Open the app

| Service  | URL                    |
|----------|------------------------|
| Frontend | http://localhost:8087  |
| Backend  | http://localhost:3002  |

Sign in with the `ADMIN_NAME` and `ADMIN_PASSWORD` you set in `.env`.

---

## Updating the App

### Production

```bash
git pull origin main
docker compose pull
docker compose up -d
```

Docker will pull only the images that have changed. Your database data is stored in `./appdata/postgres` and is **not affected** by updates.

### Local Development

```bash
git pull origin main
docker compose up --build -d
```

### Re-initialize the database (only if schema changed)

> ⚠️ **Warning:** Running `db:init` drops and recreates all tables. Only do this if there are breaking schema changes and you are okay losing existing data, or if you are setting up from scratch.

```bash
docker compose exec grimoire-backend npm run db:init
```

For non-destructive schema changes (e.g. adding a column), write a migration manually instead — see [Adding Migrations](#adding-migrations) below.

---

## Reverse Proxy Setup (Nginx Proxy Manager)

When running behind a reverse proxy, set `API_PUBLIC_URL` in your `.env` to the public-facing URL of the backend. This ensures the frontend receives the correct URL at runtime.

```env
API_PUBLIC_URL=https://grimoire.yourdomain.com
```

> **How it works:** The frontend fetches its backend URL at runtime via `/api/config` — nothing is baked into the Docker image at build time. This makes the same image portable across environments (local, Unraid, reverse proxy, etc.).

For login throttling, set `TRUSTED_PROXY_IP` to the fixed source IP of Nginx Proxy Manager as seen by the backend. Restrict backend ingress to that proxy in production. Use a dedicated address, never a shared NAT gateway. Configure NPM to overwrite `X-Forwarded-For` with `$remote_addr` or append the actual client IP as the last entry. Only the rightmost address from that one peer is trusted. Leave the variable unset for direct development access. With a missing or incorrect proxy address, all proxied clients share the proxy's limit.

Each backend process allows 30 failed attempts per IP (IPv6 /56) and 10 per account from that IP in 15 minutes. Username and email share an account limit. Excess attempts from that IP return HTTP 429. After 10 failures across all IPs, further attempts on that account incur a delay of up to three seconds. Other IPs can still sign in. Counters reset on restart.

If `API_PUBLIC_URL` is not set, the backend will auto-detect the URL from the incoming request headers, which works correctly for direct access but may return wrong results behind a proxy.

---

## Publishing Images to GitHub Container Registry

Docker images are automatically built and pushed to GHCR on every push to `main` via GitHub Actions (`.github/workflows/docker-publish.yml`).

Both npm test suites must pass on Node 22 before publishing. Each image also receives a `sha-<full commit SHA>` tag. To roll back the application, pin both images to the same earlier tag and recreate the services. Image rollback leaves database migrations in place.

The workflow builds:
- `ghcr.io/kaiserdrake/grimoire-backend:latest`
- `ghcr.io/kaiserdrake/grimoire-frontend:latest`

To pull images manually on your server:

```bash
# Log in to GHCR (one-time setup)
echo <your_github_token> | docker login ghcr.io -u kaiserdrake --password-stdin

# Pull latest images
docker compose pull
```

---

## Common Commands

```bash
# Start all services (detached)
docker compose up -d

# Stop all services
docker compose down

# View logs for all services
docker compose logs -f

# View logs for a specific service
docker compose logs -f grimoire-backend
docker compose logs -f grimoire-frontend

# Restart a single service
docker compose up -d grimoire-backend

# Open a PostgreSQL shell
docker exec -it grimoire-db psql -U grimoire_user -d grimoire_db

# Check service health
curl http://localhost:3001/api/health

# Check runtime config (API URL as seen by frontend)
curl http://localhost:3001/api/config
```

---

## Exporting Data

You can export all game and playthrough data as JSON directly from the backend container.

```bash
# Export all users' data to stdout
docker compose exec grimoire-backend npm run export

# Export a single user's data
docker compose exec grimoire-backend npm run export -- --user alice

# Save the output to a file on the host
docker compose exec grimoire-backend npm run export > games-export.json
```

The output is a JSON array — one entry per user — each containing a `user` object and a `games` array with nested `playthroughs` and `sessions`.

---

## Local Development (without Docker)

If you want to run the app locally for development without Docker:

### Backend

```bash
cd backend
npm install
# Make sure a local PostgreSQL instance is running and .env is configured
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

The frontend dev server runs on `http://localhost:3000` and the backend on `http://localhost:3001`.

---

## IGDB / Twitch API Setup

Grimoire uses the [IGDB API](https://api-docs.igdb.com/) (powered by Twitch) to search for games.
IGDB credentials are configured **per user** via the app's Settings, not via environment variables.

1. Go to [https://dev.twitch.tv/console](https://dev.twitch.tv/console) and log in or create a free account.
2. Click **Register Your Application**.
3. Give it any name, set the OAuth Redirect URL to `http://localhost`, and choose **Category: Other**.
4. After creating the app, copy the **Client ID**.
5. Click **New Secret** to generate a **Client Secret**.
6. Log in to Grimoire, open **Settings → IGDB Integration**, and paste both values.

Each user configures their own credentials. Game search will not work until credentials are set.

---

## Adding Migrations

If you need to add a column or table without resetting the database:

```bash
# Open a psql shell
docker exec -it grimoire-db psql -U grimoire_user -d grimoire_db

# Run your migration manually, e.g.:
ALTER TABLE games ADD COLUMN playtime_hours INTEGER;

# Exit
\q
```

For larger projects, consider adding a migration tool like [node-pg-migrate](https://github.com/salsita/node-pg-migrate).

---

## User Management

The first admin account is created by `db:init` using the `ADMIN_NAME` and `ADMIN_PASSWORD` values from `.env`.

As an admin you can:
- Create additional user accounts (a one-time password is generated and shown once)
- Reset any user's password
- Delete users

Access user management via the **navbar menu → Manage Users** (visible to admins only).

---

## API Tokens

Other services and scripts can call Grimoire with a per-user API token instead of the browser session cookie. Tokens are for server-to-server use, such as a cron job, a script or another backend.

### Create a token

1. Sign in and open **Settings**.
2. Find the **API Tokens** section (below **IGDB Integration**).
3. Enter a name, choose a scope and an expiry, then click **Create**.
4. Copy the token right away. It is shown **once**. Grimoire stores only a hash, so it cannot be shown again. If you lose it, revoke it and create a new one.

Tokens start with `grim_`. The list shows the first characters of each token (for example `grim_q3V8xZa…`) so you can match a token to the service that uses it.

Each user can have up to 25 tokens. You can only see and revoke your own tokens.

### Use a token

Send the token in the `Authorization` header as a Bearer token:

```bash
curl -H "Authorization: Bearer grim_<your-token>" \
  https://grimoire.example.com/api/games
```

Replace `https://grimoire.example.com` with your Grimoire backend URL. Do not use the browser cookie and the Bearer header in the same request. If the `Authorization` header is present, Grimoire uses the token and ignores the cookie. An invalid or expired token returns `401`, even when a valid cookie is also sent.

### Scopes

| Scope | What it allows |
|---|---|
| `read` (default) | `GET` and `HEAD` requests only. Any write request returns `403`. |
| `write` | All methods, on the same routes as your signed-in account. |

### Expiry

When you create a token, pick one of these:

- **30 days**
- **90 days** (default)
- **365 days**
- **Never**

Expired tokens stay in the list, marked as expired, but they no longer work. Choose **Never** only for services you trust and rotate regularly.

### Session-only routes

Some routes accept only the signed-in session cookie. A token gets `403` on these, whatever its scope:

- Admin routes, including user management (`/api/users...`). Admin power is never used through a token.
- API token management (`/api/tokens...`). A token cannot create or revoke tokens.
- Password changes.
- Retrieving and resetting share links (`/api/note-files/:fileId/share` and `/api/focus/readme/share`, with `POST` to the corresponding `/reset` suffix).
- IGDB credentials (`/api/igdb/credentials`).

On the bulletin board, a token can delete only its own posts. The admin override needs a session.

### Bearer on uploads and raw notes

These GET routes also accept a read-only Bearer token:

- `/uploads/...` (game images and maps). Sending a valid token is optional. Without a header, `/uploads` works exactly as before, with no login required. Use a token only if you want a request to fail when the token is revoked or expired.
- `/api/note-files/:fileId/raw` returns the owner's note. For external access, use **Copy raw markdown URL** in presentation mode on the notes page. The link includes `?token=<note-token>`.
- `/api/focus/readme/raw` returns the owner's focused README. Use **Settings → Copy focus README URL** for a stable link with `?user=<name>&key=<share-key>`. It follows future focus changes.

Owners can read both raw routes with a session cookie or API bearer token alone. Old external links without the secret no longer work. Treat copied links as secrets. Anyone with a link can read the corresponding content without signing in. Use **Reset link** next to the copy button to revoke that link immediately, then copy the new URL.

### Password changes, revoking and deletion

- **Tokens survive a password change.** Changing your password does not revoke your tokens. If you think a token has leaked, revoke it in Settings. If you think your account is compromised, change your password and revoke your tokens too.
- **Revoking** deletes the token. It stops working on the next request.
- **Deleting a user** deletes that user's tokens.

### Security

Treat a token like a password. Anyone who has it can read your games and notes, and can write too if the scope is `write`. Keep tokens in a secret store or environment variable, not in code or in shared logs. Use the `read` scope unless a service needs to write, and set a short expiry.

Tokens are for server-side callers. Browser-only apps on other sites are not supported in this version. Call Grimoire from your own backend, so the token stays out of browser JavaScript.

---

## Interactive Maps

Upload a game map image, then place pins on it. Open a game, expand a playthrough under **Maps** in the sidebar, and pick a map. The viewer uses [Leaflet](https://leafletjs.com/) 1.9.4 with [leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) 1.5.3.

### Moving around

- Drag to pan. Zoom with the mouse wheel, the **+** / **−** buttons, or a pinch on a phone. Double-click zooms in while no tool is active.
- When you zoom out, nearby markers group into a count bubble. Click a bubble to zoom into it. The marker settings popover has the marker size, **Scale with the map**, and **Group crowded markers** (on by default).
- The address bar tracks the map, the selected pin and the camera, as `?map=<id>&pin=<id>#x,y,scale`. The centre is in percent of the image, and `scale` 1 is 100%. Paste the link into a note or open it on another device to return to the same spot.

### Floors and map names

A map can be a **floor** of a base map in the same playthrough, for example the levels of a dungeon. Floors go one level deep: a floor can't have floors, and a map that has floors can't become a floor. A base can have up to 50 floors. The sidebar lists floors under their base.

On the open map's row, the **…** menu (unlocked only) has:

- On a base map: **Rename…**, **Add floor…**, and **Make floor of…** (greyed out while the map has floors).
- On a floor: **Rename…**, **Move up** / **Move down**, **Move to another base…** and **Make separate map**.

Pins stay with their map when a map becomes a floor, moves or is detached. Deleting a base keeps its floors as separate maps. Only the base's own pins are deleted.

The floor switcher sits at the right edge of the map whenever the open map's region has two or more maps. Each floor shows its count of unfound pins for trackable types. On phones it is a small pill at the bottom right that opens a menu of the floors. Press `[` / `]` (or PageUp / PageDown) to go to the previous or next floor. The view stays on the same spot when both floor images have the same shape (aspect ratio within 1%). Otherwise the map fits the view.

Search and the top bar show floors as **Base › Floor**.

### Legend and filters

The legend lists every pin type, grouped by its **group** name. Pins without a type are listed last, under **Uncategorised**. The types come from **Map pin types** in the game's Settings. On desktop the legend sits in the sidebar (toggle it with `L`). On phones it opens from the **Filters** button.

- Click a type to hide or show it. Click a group header to hide or show the whole group.
- **only** (or Alt-click a type) shows just that type. Click it again to restore what was shown before.
- **Show all** and **Hide all** set every type at once.
- **Hide found** (`H`) hides the markers you have marked as found.
- The search box filters the list. **Map**, **Region** or **Playthrough** chooses which counts the legend shows. **Region** counts the base map and its floors together. It appears only on a map with floors, or on one of its floors.
- Types with **Track** turned on show `found/total` on each row, and a progress bar sits at the top of the legend.
- Tracking is per pin type. Switch it on from an unlocked pin's popup (the **…** menu, **Track progress for this type**), or in Settings → Map pin types. The legend's **Manage pin types** link goes there.

### Pin types in Settings

Open a game's **Settings** and find **Map pin types** (the `#map-defaults` section). Each type has:

- **Label**, **Group**, **Color** and **Icon**. The icon is a built-in one or an image (see below).
- **From zoom**: a percent. The type's pins stay hidden until the map is zoomed in that far. Leave it empty to always show them.
- **Track**: counts found/total for the type.
- **Up** / **Down** arrows to set the order, and a **Remove** button. Removing a type doesn't delete its pins. They become **Uncategorised** and keep their colour.

A game can have up to 200 types. Types are shared by all of the game's playthroughs.

**Custom icons:** a type can use an image from the game's `icons` set, either **Upload**ed or fetched with **From URL**. Images must be PNG, JPEG, GIF or WebP, at most 2 MB and 2048 px per side. SVG and other formats are rejected. An image that a type uses can't be deleted from the icon picker until the type uses a different icon.

**Uncategorised:** below the list, Settings shows the pins that have no type, one row per style. Each row has either **Add to "<type>"** (if a type with that colour and icon exists, it links those pins to it) or **Create type** (it makes a new type from that style).

**Upgrading:** on the first start after an upgrade, the old Map Defaults are converted to pin types. Pins are linked to a type when their colour and icon match exactly. Any other pins stay Uncategorised. The old settings are kept, so the previous version still works.

### Pin popups

- On desktop, click a pin to open its popup. It shows the label, the description (markdown), **Mark found** for tracked types, **Copy link**, **Edit** and a hold-to-delete button.
- On a phone, the same content opens as a bottom sheet.
- **Track progress for this type** (in the popup's **…** menu): if the pin has a type, it turns tracking on or off for that type. If the pin is Uncategorised, it links it to the type with the same colour and icon (or creates one), then turns tracking on.
- Phones open the map **locked**: you can view pins, mark them found and copy links, but adding, editing, moving and deleting are off. Edit and Delete are hidden, and so is note editing. Use the lock button in the toolbar to unlock for this visit. The lock is not saved.

### Adding and moving pins

Adding and moving need the map unlocked. Click **Add Pin** in the toolbar to enter pin mode. A bar of chips appears, one per pin type, with **None (ask)** first.

- **Quick-add:** pick a type chip, then click the map. The pin is created at once, with that type's label. A 5-second **Undo** toast follows.
- **Full dialog:** pick **None (ask)**, or hold Shift and click with a chip selected. The pin dialog opens for the label, description, pin type and colour. The **Pin type** picker lists the types, and **Custom** gives a free colour and icon.
- **Right-click** the map, or **long-press** on a phone, to add a pin at that spot. This opens the pin dialog and works outside pin mode.
- In pin mode, click an existing pin to edit it.
- **Drag a pin** to move it. This works in pin mode, and for the pin whose popup is open.

### Keyboard shortcuts

Press `?` on the map page to see this list in the app. Shortcuts are ignored while you type in a field or a dialog is open. `Ctrl+K` (or `Cmd+K`) works anywhere on the page.

| Key | Action |
|---|---|
| `W` `A` `S` `D` or arrow keys | Pan the map (hold Shift for bigger steps) |
| `+` / `-` (also `=` / `_`) | Zoom in / out |
| `1` | Zoom to 100% (outside pin mode) |
| `F` | Fit the map to the view |
| `C` | Frame all visible pins |
| `[` / `]` or PageUp / PageDown | Previous / next floor |
| `N` / `P` | Next / previous pin |
| `U` | Jump to the next unfound pin |
| `H` | Hide / show found pins |
| `/` or `Ctrl+K` | Find a pin |
| `Q` | Pin mode (toggle) |
| `1` to `9` | Pick a quick-add pin type, in the chip bar's order (in pin mode; the digits don't zoom there) |
| `0` | Pick **None (ask)** (in pin mode) |
| Shift + click | Add a pin and open its details (in pin mode) |
| Right-click / long-press | Add a pin here (unlocked only) |
| `L` | Show / hide the sidebar |
| `Esc` | Leave pin mode, or else close the open pin popup |
| `?` | Show the shortcut help |

### Running the map tests

The map's pure helpers have unit tests in `frontend/test/`. From the `frontend` folder:

```bash
cd frontend
npm test
```

This runs `node --test test/*.test.mjs`. The backend has its own tests for pin type validation, the upgrade backfill and icon checks in `backend/test/`, run with `cd backend && npm test` (`node --test test/*.test.js`).

---

## Tech Stack

| Layer     | Technology                              |
|-----------|-----------------------------------------|
| Frontend  | Next.js 14, Chakra UI v2, React 18, Leaflet 1.9 (maps) |
| Backend   | Express.js (Node 22, ESM)              |
| Database  | PostgreSQL 15                           |
| Auth      | JWT via HttpOnly cookies, per-user Bearer API tokens |
| Theming   | CSS custom properties (`globals.css`)  |
| Deploy    | Docker Compose                          |


---

## Environment Variables Reference

| Variable | Required | Description |
|---|---|---|
| `POSTGRES_USER` | ✅ | Database username |
| `POSTGRES_PASSWORD` | ✅ | Database password |
| `POSTGRES_DB` | ✅ | Database name |
| `DB_HOST` | ✅ | Database host (use `grimoire-db` in Docker) |
| `JWT_SECRET` | ✅ | Secret for signing JWT tokens — keep this long and random |
| `ADMIN_NAME` | ✅ | Username for the first admin account |
| `ADMIN_PASSWORD` | ✅ | Password for the first admin account |
| `GRIMOIRE_DATA_PATH` | ✅ | Host path where PostgreSQL data and uploads are persisted |
| `NODE_ENV` | ✅ | `development` or `production` |
| `TRUSTED_PROXY_IP` | Behind NPM | Exact IP of the single trusted reverse proxy. Leave unset for direct access. |
| `API_PUBLIC_URL` | ❌ | Public URL of the backend. Set this when behind a reverse proxy. Auto-detected if unset. |
| `CORS_ORIGINS` | ❌ | Extra frontend origins the backend accepts, comma-separated (e.g. `http://<tailscale-host>:8087` to use the dev stack from a phone). Adds to the built-in list. |

---

## License

MIT — free to use, modify, and build upon.
