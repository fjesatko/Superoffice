# SuperOffice – Self-Hosted Company Office Portal (PWA)

Self-hosted business office portal designed to run on **Synology NAS**, **Linux servers**, or locally on **macOS (OrbStack / Docker)**.

> Author: **František Yeshatko** · License: **[MIT License](LICENSE)** (Open Source)

---

## Features & Modules

- **Home Screen (`/`):** Switchable between **Dashboard** (stats, company notice board, AI email summary, Kanban) and **App Launcher** (large icon grid filtered by role permissions).
- **Files & Office (`/files`, `/editor/[fileId]`):**
  - Folder and file manager with color-coded application icons (`.docx`, `.odt`, `.xlsx`, `.ods`, `.pptx`, `.odp`, `.pdf`, images, archives, code, media).
  - **One-click new document creation** (optional filename) that immediately opens in **ONLYOFFICE Docs**.
  - **Automatic NAS folder synchronization** (`/volume1/homes/<folder>`).
  - **Per-user NAS folder isolation** — administrators assign each user their own folder from `/volume1/homes`.
  - Internal sharing between portal users and password-protected public share links with expiration.
- **Design Studio (`/design`, Canva-style):**
  - Print and digital formats (**A3, A4, A5** portrait & landscape, presentation slide, business card, 1:1 social, 9:16 story) and **12 built-in templates**.
  - Multi-page management (*Add*, *Duplicate* with full content & background, *Delete*).
  - **Interactive Crop**, **Freehand Brush**, **Smart Background Erase** (edge flood-fill preserving inner colors), **Layers panel** (ordering ↑/↓, Blend Modes, opacity, **configurable drop shadows for any object**), and filters (*Auto Enhance, Grayscale, Sepia, Contrast, Blur, Invert, Pixelate, Sharpen*).
  - **Online stock photo library** + **connected stock photo accounts** (*Creative Fabrica, Shutterstock, Adobe Stock, Freepik, Pexels, Unsplash, Pixabay*).
  - **Advanced Print & Export dialog:** Print / PDF (current or all pages, crop marks & bleed, persistent print toolbar with *Print / Close*), **PNG / JPG / WebP / SVG**, **72 / 150 / 300 DPI**, compression quality, transparent background.
- **Mail Client (`/mail`):** Modern 3-pane interface supporting multiple IMAP/SMTP accounts (AES-256-GCM encrypted passwords), AI email triage, and saving attachments directly to NAS.
- **Additional Modules:** **Notes & Wiki** (`/notes`), **Team Chat** (`/chat`), **Video Meetings** (`/meet`), **Contacts / CRM with ARES** (`/contacts`), **Calendar** (`/calendar`, Gantt, OpenStreetMap, iCloud/Google/CalDAV), **Tasks & Kanban** (`/tasks`), **Timesheet & Attendance** (`/timesheet`).
- **System Settings (`/settings`):**
  - **Custom dynamic roles & module permissions** (create, rename, delete roles and toggle access per module).
  - **Per-user NAS folder assignment**.
  - **Full `CZ ↔ EN` localization** (system default language + per-user language saved in PostgreSQL).
  - Biometric sign-in (**WebAuthn / Touch ID / Face ID**), audit log, AI assistant config, and open-source licenses overview.

---

## Architecture

| Service | Stack | Default Port |
| --- | --- | --- |
| `web` | Next.js 15, React 19, Tailwind CSS 4, Fabric.js 6 | `6700` |
| `api` | Node.js 22, Fastify, TypeScript | `6701` |
| `worker` | BullMQ worker (document indexing) | internal |
| `onlyoffice` | ONLYOFFICE Document Server CE | `6702` |
| `postgres` | PostgreSQL 16 + pgvector | internal (`5432`) |
| `redis` | Redis 7 | internal (`6379`) |

---

## Default Credentials

When no custom `.env` file is provided, the stack starts with the following default administrator login (defined in `docker-compose.yml`):

| Field | Value |
| --- | --- |
| **Portal URL (local)** | `http://localhost:6700` |
| **Portal URL (Synology NAS)** | `http://<SYNOLOGY-IP>:6700` |
| **Email** | `admin@firma.cz` |
| **Password** | `change_me_admin_password` |

Default internal database credentials (container network `superoffice_net` only):

| Field | Value |
| --- | --- |
| **Database** | `superoffice` |
| **User** | `superoffice` |
| **Password** | `change_me_postgres_password` |

> **Security notice:** Change all default passwords and secrets in `.env` (and update the admin password) immediately after first login.

---

## Installation on Synology NAS

1. **Copy the project** to `/volume1/docker/superoffice`.
2. **Create `.env`** from `.env.example` and replace all default passwords and secrets:
   ```bash
   cd /volume1/docker/superoffice
   cp .env.example .env
   ```
   > **Note:** The web client and ONLYOFFICE editor automatically resolve the API (`:6701`) and Document Server (`:6702`) URLs from the current browser hostname — no hardcoded IP address is required.
3. **Create bind-mount directories** (if not using `./install.sh`):
   ```bash
   mkdir -p data/postgres data/redis data/onlyoffice/data data/onlyoffice/logs data/storage
   ```
4. **Build and start the stack:**
   ```bash
   docker compose build
   docker compose up -d
   ```
   *(Synology metadata folders such as `@eaDir` and `#recycle` are excluded in `.dockerignore`.)*
5. **Open the portal:** `http://<SYNOLOGY-IP>:6700`
   - Default administrator (when no `.env` is provided): `admin@firma.cz` / `change_me_admin_password`
   - **Change the default password immediately after first login.**

---

## Local Development on macOS (OrbStack / Docker)

```bash
docker compose -f docker-compose.yml -f docker-compose.orbstack.yml build
docker compose -f docker-compose.yml -f docker-compose.orbstack.yml up -d
```

- Portal: `http://localhost:6700`
- API: `http://localhost:6701`
- ONLYOFFICE: `http://localhost:6702`

---

## Automated Installer (`install.sh`)

```bash
chmod +x install.sh
./install.sh
```

Unattended mode: `./install.sh --yes`.

---

## Backup (Synology NAS)

All persistent data lives outside containers (`./data/postgres`, `./data/redis`, `./data/onlyoffice`, and user documents under `/volume1/homes`).

Recommended PostgreSQL backup (e.g. via DSM **Task Scheduler**):

```bash
docker exec superoffice-postgres pg_dump -U superoffice superoffice > /volume1/docker/superoffice/backup.sql
```

---

## Open-Source License

Released under the **[MIT License](LICENSE)**. Built with **Next.js, React, Fastify, Fabric.js, Tailwind CSS, Lucide Icons, PostgreSQL, pgvector, Redis**, and **ONLYOFFICE Docs CE** (license links are also listed in **Settings → General**).
