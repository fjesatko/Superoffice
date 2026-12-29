# Changelog

All notable changes to **SuperOffice** are documented in this file.

## [2026-12-29]

### Security
- **File Authorization (IDOR):** added `assertFileAccess(user, fileId, 'view' | 'edit' | 'manage')` to file `download`, `delete`, `move`, `convert`, `share`, `shares` (GET), and `shares/user` (POST/DELETE).
- **Safe Inline Downloads:** restricted `?inline=1` to safe MIME types (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `text/plain`) and added `X-Content-Type-Options: nosniff`.
- **CORS & WebAuthn Origin Hardening:** replaced `origin: true` with an explicit whitelist (`PUBLIC_WEB_URL`, local dev origins, optional `ALLOWED_ORIGINS`) and stopped trusting arbitrary `Origin` headers in WebAuthn registration/login.
- **Rate Limiting:** added sliding-window rate limits (`rateLimit.ts`) to `POST /auth/login` and WebAuthn login endpoints.
- **IMAP TLS & HTML Sanitization:** restored TLS certificate verification in `mailAutoSync.ts` (opt-in `IMAP_ALLOW_SELF_SIGNED=true` only) and sanitized quoted HTML emails before inserting into the `contentEditable` composer.
- **ONLYOFFICE Callback SSRF Check:** validated `body.url` protocol and hostname against `config.publicOnlyOfficeUrl` / `onlyoffice` before fetching.
- **Security Headers & Secret Check:** added `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy` headers on API responses, plus production warnings (and optional `STRICT_SECRETS=true` fail-fast) for weak default secrets.

### Added
- **AI Document Assistant in ONLYOFFICE Editor**
  - Added an **AI Assistant** button and slide-over panel directly inside `/editor/[fileId]` with quick templates (**Business proposal**, **Contract**, **Meeting minutes**, **Official letter**), editable generated preview, **Copy**, and direct **Insert into document** (for `.docx` and `.txt`).
  - Added `POST /ai/generate-document` (using configured OpenAI-compatible AI API) and permission-checked `POST /files/:id/append-text` (appends headings, bullets, and paragraphs into `word/document.xml` or `.txt`, bumps version, regenerates `onlyoffice_key`, and reloads the editor).
  - Added English translations in `autoTranslate.ts`.
- **Mobile Navigation & App Shell**
  - Added a sticky mobile top header with hamburger menu, logo, quick search, and notifications bell with unread badge.
  - Added a slide-over mobile navigation drawer containing all permitted modules, user profile card, language switcher, theme controls, biometric login, and sign-out.
  - Added iOS safe-area support (`viewportFit: 'cover'`, `env(safe-area-inset-bottom)`).
  - Added a **customizable mobile bottom bar** allowing users to pick 1–5 shortcuts from their permitted modules (saved in `localStorage`).
- **iOS Mail-Style Mobile Email Client**
  - Added single-pane stack navigation on mobile (`Mailboxes` ↔ `Message List` ↔ `Reading Pane`) with clean `< Back` / `< Mailboxes` headers.
  - Added 2-line iOS Mail message rows, horizontal filter pills, floating compose button, and full-screen mobile composer dialog.
- **Email Attachments from NAS**
  - Added an **Attach from NAS** file browser dialog (with folder navigation and search) alongside local computer uploads in the email composer.
- **Automatic Email Polling & Auto-Reply Rules**
  - Added background IMAP polling every 2 minutes (`mailAutoSync.ts`) with RFC 3834 loop protection (`Auto-Submitted: auto-replied`, ignores `noreply` and own address) and automatic table creation (`mail_auto_reply_rules`, `mail_auto_reply_log`).
  - Added CRUD endpoints under `/mail/accounts/:id/auto-replies` and manual sync endpoint `POST /mail/accounts/:id/auto-replies/run`.
  - Added rules configuration dialog with one-click presets (**Invoice**, **Order**, **Business email**), keyword/field matching, template variables (`{{subject}}`, `{{from}}`, `{{date}}`), **Check mail now** action, and recent sent acknowledgments log.
- **Appearance & Theme Switcher**
  - Added **Light / Dark / System** mode switching (`theme.tsx`, Tailwind v4 `@custom-variant dark`, zero-flash inline initialization script in `layout.tsx`).
  - Added **5 color accent themes** (Blue, Emerald, Violet, Rose, Amber) remapping `--color-blue-*` tokens across the entire UI.
- **Customizable Dashboard & Launcher Panel**
  - Added **Customize dashboard** dialog to toggle stats, announcements, AI mail overview, Kanban board, and quick links.
  - Added **Customize launcher** dialog to toggle visible icons in the launcher panel.
- **Files & Office Folder Tree & File Moving**
  - Added `GET /folders?all=1` to load the user's full folder hierarchy in a single request.
  - Added expandable desktop **Folder Tree sidebar** with position switcher (**Left / Right / Hidden**).
  - Replaced top folder cards with a compact **Folder combobox** next to the search bar, synced with the folder tree.
  - Added **drag-and-drop** file moving (onto tree folders and root) and a **Move file** modal action in the Actions column, backed by `PATCH /files/:id/move` (updates DB and physically moves files on NAS storage).
- **English Translations**
  - Added English translations in `autoTranslate.ts` for all newly introduced features and dynamic status/tooltip strings, removing duplicate keys.

### Changed
- **Strict Per-User Dashboard File Counts**
  - `GET /files/overview` now strictly counts folders, files, active share links, and storage usage from the user's assigned folder (`user.nasFolder`), returning `0` when no folder is assigned (no global storage fallback).

### Fixed
- **Email Splitter on Desktop / Laptop**
  - Fixed mobile `flex-1` overriding inline desktop `width`, added `lg:flex-none lg:shrink-0 lg:w-auto`, widened the resize handle, added `pointercancel`, and added a full-screen drag shield so HTML email `<iframe>` content never swallows pointer events.

## [2026-12-28]

### Added
- **Synology Office Converter (`.odoc`, `.osheet`, `.oslides` → `.docx`, `.xlsx`, `.pptx`)**
  - Built-in BSON + `zlib` parser (`synologyOffice.ts`) and `POST /files/:id/convert` endpoint preserving formatting (page setup, paragraph styles, marks, Excel `xl/styles.xml`, column widths, row heights, merges, and slide rich-text runs).
  - Converted files remain permanently in ONLYOFFICE-editable formats alongside the originals.
- **File Print Action**
  - Added **Print** button in the Files Actions column and `?inline=1` support on `GET /files/:id/download`.
- **Launcher Icon Badges**
  - Added `GET /notifications/badges` and cached `GET /mail/unread-count` to display unread email and action count badges on launcher icons.
- **Full Mailbox Fetch & Sent Mail Saving**
  - Removed the 50-message cap (`1:*`) on `GET /mail/accounts/:id/messages`.
  - Saved sent emails to the server's IMAP `Sent` folder via `APPEND`.
- **WebAuthn Diagnostics & Compatibility**
  - Added exact diagnostics when WebAuthn is blocked (`origin`, `secure`, `pkc`, `creds`, IP check) and relaxed authenticator constraints in `passkeys.ts`.

### Changed
- Removed `{{role}}` from default email signature templates and placeholders.
- Scoped dashboard task and contact counts to the logged-in user.
