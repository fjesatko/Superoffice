# SuperOffice – Firemní kancelářský portál (PWA)

Self-hosted firemní kancelářský portál určený pro běh na **Synology NAS**, **Linux serveru** nebo lokálně na **macOS (OrbStack / Docker)**.

> Autor: **František Yeshatko** · Licence: **[MIT License](LICENSE)** (Open Source)

---

## Hlavní funkce a moduly

- **Úvodní obrazovka (`/`):** přepínač **Dashboard** (statistiky, firemní nástěnka, AI přehled e-mailů, Kanban) nebo **Panel funkcí** (velké ikony modulů dle oprávnění role).
- **Soubory a Office (`/files`, `/editor/[fileId]`):**
  - správa složek a souborů s barevnými ikonami podle typu souboru (`.docx`, `.odt`, `.xlsx`, `.ods`, `.pptx`, `.odp`, `.pdf`, obrázky, archivy…),
  - **1-klik vytvoření nového dokumentu** s okamžitým otevřením v **ONLYOFFICE Docs**,
  - **automatická synchronizace složek z NASu** (`/volume1/homes/<složka>`),
  - **oddělené složky podle uživatele** (administrátor přiděluje každému uživateli jeho složku z `/volume1/homes`),
  - interní sdílení mezi uživateli i veřejné odkazy s heslem a expirací.
- **Grafický editor (`/design`, Canva styl):**
  - tiskové a digitální formáty (**A3, A4, A5** na výšku i šířku, prezentace, vizitka, 1:1, Story) a **12 hotových šablon**,
  - práce se stránkami (*Přidat*, *Duplikovat* včetně celého obsahu, *Smazat*),
  - **Ořez (Crop)**, **Štětec (volná ruka)**, **chytré odstranění pozadí (Background Erase)**, **vrstvy** (pořadí ↑/↓, prolínání / Blend Modes, průhlednost, **stíny pro jakýkoli objekt**), filtry (*Auto vylepšit, ČB, Sépie, Kontrast, Rozmazat, Invertovat, Pixelovat, Doostřit*),
  - **online knihovna obrázků** + podpora **účtů placených i API fotobank** (*Creative Fabrica, Shutterstock, Adobe Stock, Freepik, Pexels, Unsplash, Pixabay*),
  - **pokročilý Tisk & Export** (*Tisk / PDF* všech stránek s ořezovými značkami a horní lištou *Tisknout / Zavřít*, *PNG / JPG / WebP / SVG*, *72 / 150 / 300 DPI*, průhledné pozadí).
- **E-mailový klient (`/mail`):** moderní 3-sloupcové rozhraní pro více IMAP/SMTP účtů (hesla šifrovaná AES-256-GCM), AI třídění zpráv, ukládání příloh přímo na NAS.
- **Další moduly:** **Poznámky a Wiki** (`/notes`), **Týmový chat** (`/chat`), **Videomeeting** (`/meet`), **Kontakty / CRM s ARES** (`/contacts`), **Kalendář** (`/calendar`, Gantt, OpenStreetMap, iCloud/Google/CalDAV), **Úkoly a Kanban** (`/tasks`), **Docházka a výkazy** (`/timesheet`).
- **Nastavení systému (`/settings`):**
  - **vlastní role a oprávnění funkcí** (dynamické vytváření rolí, zapínání/vypínání modulů pro každou roli),
  - **přidělování složek na NASu** jednotlivým uživatelům,
  - **vícejazyčné rozhraní `CZ ↔ EN`** (výchozí jazyk systému + osobní jazyk uložený u každého uživatele v databázi),
  - biometrické přihlašování (**WebAuthn / Touch ID / Face ID**), auditní log, AI asistent a přehled open-source licencí.

---

## Architektura

| Služba | Technologie | Výchozí port |
| --- | --- | --- |
| `web` | Next.js 15, React 19, Tailwind CSS 4, Fabric.js 6 | `6700` |
| `api` | Node.js 22, Fastify, TypeScript | `6701` |
| `worker` | BullMQ worker (indexace dokumentů) | interní |
| `onlyoffice` | ONLYOFFICE Document Server CE | `6702` |
| `postgres` | PostgreSQL 16 + pgvector | interní (`5432`) |
| `redis` | Redis 7 | interní (`6379`) |

---

## Instalace na Synology NAS

1. **Nahraj projekt** do `/volume1/docker/superoffice`.
2. **Připrav `.env`** (zkopíruj `.env.example` do `.env` a změň všechna hesla a tajné klíče):
   ```bash
   cd /volume1/docker/superoffice
   cp .env.example .env
   ```
   > **Tip:** Systém automaticky odvozuje URL pro API (`:6701`) a ONLYOFFICE (`:6702`) z adresy, na které portál otevřeš — není potřeba napevno vypisovat IP adresu.
3. **Vytvoř datové složky** (pokud nepoužiješ `./install.sh`):
   ```bash
   mkdir -p data/postgres data/redis data/onlyoffice/data data/onlyoffice/logs data/storage
   ```
4. **Sestav a spusť stack:**
   ```bash
   docker compose build
   docker compose up -d
   ```
   *(Pozn.: `.dockerignore` automaticky vylučuje Synology složky `@eaDir` a `#recycle`, aby nepadal Next.js build.)*
5. **Otevři portál:** `http://<IP-SYNOLOGY>:6700`
   - Výchozí admin (pokud jsi nezměnil `.env`): `admin@firma.cz` / `change_me_admin_password`
   - **Ihned po prvním přihlášení si heslo změň!**

---

## Instalace lokálně na macOS (OrbStack / Docker)

```bash
docker compose -f docker-compose.yml -f docker-compose.orbstack.yml build
docker compose -f docker-compose.yml -f docker-compose.orbstack.yml up -d
```

Portál poběží na `http://localhost:6700` (API: `http://localhost:6701`, ONLYOFFICE: `http://localhost:6702`).

---

## Automatická instalace (`install.sh`)

```bash
chmod +x install.sh
./install.sh
```

Bezobslužný režim: `./install.sh --yes`.

---

## Zálohování dat (Synology NAS)

Veškerá perzistentní data jsou uložená mimo kontejnery na disku Synology (`./data/postgres`, `./data/redis`, `./data/onlyoffice`, a dokumenty pod `/volume1/homes`).

Doporučený pravidelný dump PostgreSQL (např. přes **Plánovač úloh** v DSM):

```bash
docker exec superoffice-postgres pg_dump -U superoffice superoffice > /volume1/docker/superoffice/backup.sql
```

---

## Open-source licence

Projekt je distribuován pod **[MIT License](LICENSE)**. Využívá mimo jiné: **Next.js, React, Fastify, Fabric.js, Tailwind CSS, Lucide Icons, PostgreSQL, pgvector, Redis** a **ONLYOFFICE Docs CE** (odkazy na licence najdeš i přímo v aplikaci v **Nastavení → Obecné**).
