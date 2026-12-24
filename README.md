# SuperOffice – Firemní PWA kancelářský portál (Fáze 1 – plný stack)

Monorepo postavené podle návrhu v [docs/kancelarsky_portal_navrh.md](docs/kancelarsky_portal_navrh.md).

## Co je součástí plného stacku (Fáze 1 MVP)

- **PostgreSQL 16 + `pgvector`** (`postgres`) – databáze uživatelů, rolí, sessions, složek, souborů, verzí, sdílených odkazů, auditního logu a připravené tabulky `document_chunks` pro AI/OCR.
- **Redis 7** (`redis`) – cache a fronta asynchronních úloh pro BullMQ.
- **ONLYOFFICE Docs** (`onlyoffice`) – online kolaborativní editace `.docx`, `.xlsx`, `.pptx` a prohlížení `.pdf` s JWT zabezpečením.
- **API & Worker** (`api`, `worker`) – Fastify + TypeScript, session autentizace (HttpOnly cookie), scrypt hesla, správa složek/souborů/sdílených odkazů, JWT podpis a callback pro ONLYOFFICE, BullMQ worker.
- **Web PWA** (`web`) – Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, `manifest.json` a Service Worker (`sw.js`), responzivní rozhraní pro desktop i mobil.

## Rychlé spuštění přes Docker Compose (lokálně i na Synology)

1. Zkopíruj konfiguraci a změň všechna hesla a tajné klíče:
   ```bash
   cp .env.example .env
   ```
2. Spusť celý stack:
   ```bash
   docker compose up -d --build
   ```
3. Otevři portál:
   - Web PWA: `http://localhost:3000`
   - API healthcheck: `http://localhost:4000/health`
   - ONLYOFFICE Docs: `http://localhost:8080`

Výchozí administrátor se vytvoří automaticky při prvním startu podle `ADMIN_EMAIL` a `ADMIN_PASSWORD` v `.env`.

## Nasazení na Synology NAS

1. Vyžaduje **x86_64 Synology (řada `+`)**, doporučeno **16–32 GB RAM**.
2. V `.env` nastav reálné HTTPS domény (např. přes **Cloudflare Tunnel** nebo **Synology Reverse Proxy + Let's Encrypt**):
   - `PUBLIC_WEB_URL=https://portal.vasedomena.cz`
   - `PUBLIC_API_URL=https://api.vasedomena.cz`
   - `PUBLIC_ONLYOFFICE_URL=https://office.vasedomena.cz`
3. V **Container Manager → Project** vytvoř projekt ze složky `/volume1/docker/superoffice` a spusť stack.
4. Nezapomeň na **Btrfs snapshoty** pro `data/` a pravidelný `pg_dump` / **Hyper Backup**.
