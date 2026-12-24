# Návrh řešení: Firemní PWA kancelářský portál (Synology NAS)

Tento dokument popisuje architekturu, funkce, provoz na **Synology NAS** a postup realizace vlastního kancelářského portálu typu **IceWarp** s nadstandardními funkcemi (AI, automatizace, kontext zakázek), plnou podporou **MS Office dokumentů**, **PWA** pro mobilní i desktopové použití a hlubokou integrací systémů **Revizor** a **WorkPro**.

> [!IMPORTANT]
> Portál **nevyžaduje vlastní mailserver**. Připojuje se přímo ke stávajícím e-mailovým účtům (IMAP/SMTP, případně Microsoft 365 / Google Workspace OAuth2 a CalDAV/CardDAV). Odpadá tak složitá správa DNS (MX/SPF/DKIM/DMARC), reputace IP adresy a riziko padání pošty do spamu.

---

## 1. Cílová architektura

```mermaid
flowchart TD
    subgraph Clients["Klienti (HTTPS / PWA)"]
        D["Desktop / Web (Chrome, Edge, Safari)"]
        M["Mobil / Tablet (PWA, Offline, Push)"]
    end

    subgraph Edge["Síť a zabezpečení (Synology)"]
        RP["Reverse Proxy + HTTPS (Caddy / Synology / Cloudflare Tunnel)"]
        SSO["Autentizace & SSO (Keycloak / OIDC, 2FA, Passkeys)"]
    end

    subgraph Core["Jádro portálu (Docker / Container Manager)"]
        FE["Frontend PWA (Next.js / React + Service Worker)"]
        BE["Backend API & BFF (REST, WebSocket, Webhooky)"]
        DB[("PostgreSQL + pgvector")]
        REDIS[("Redis (Cache, fronty, WebSocket)")]
    end

    subgraph Services["Kancelářské služby"]
        OO["ONLYOFFICE Docs (MS Office editace)"]
        FS["Úložiště souborů (Synology Volume / MinIO S3)"]
        OCR["OCR & indexace (PDF, skeny, fulltext)"]
        RTC["Videohovory & sdílení obrazovky (LiveKit / Jitsi)"]
    end

    subgraph External["Stávající systémy a integrace"]
        MAIL["Stávající e-maily (IMAP/SMTP / CalDAV / CardDAV)"]
        REV["Revizor (API / Webhook / SSO)"]
        WP["WorkPro (API / Webhook / SSO)"]
        AI["AI služby (Cloud API nebo lokální LLM)"]
    end

    D --> RP
    M --> RP
    RP --> FE
    RP --> OO
    RP --> SSO
    RP --> RTC
    FE <--> BE
    BE <--> DB
    BE <--> REDIS
    BE <--> OO
    BE <--> FS
    BE <--> OCR
    BE <--> MAIL
    BE <--> REV
    BE <--> WP
    BE <--> AI
```

---

## 2. Funkce: srovnání s IceWarp a služby navíc

| Oblast | Co umí IceWarp | Co nabídne náš portál (vč. funkcí navíc) |
| :--- | :--- | :--- |
| **E-mail (bez vlastního serveru)** | Webmail, filtry, podpisy, sdílené schránky | Jednotný inbox nad stávajícími účty (IMAP/SMTP/OAuth2), sdílené firemní schránky (např. `info@`, `servis@`), **vazba e-mailů přímo na zakázky a zákazníky**, šablony odpovědí, plánované odesílání, AI shrnutí dlouhých vláken a návrhy odpovědí. |
| **MS Office dokumenty** | TeamChat & Documents (online editace) | **ONLYOFFICE Docs** – vysoká věrnost `.docx`, `.xlsx`, `.pptx`, kolaborativní editace více lidí v reálném čase, komentáře, sledování změn, vyplňování PDF formulářů. **Navíc:** generování dokumentů/protokolů ze šablon daty z WorkPro a Revizoru. |
| **Soubory a DMS** | Sdílené složky, odkazy | Přímé ukládání na Synology, verzování, expirace a heslo u sdílených odkazů, **OCR skenů** (fulltextové vyhledávání i uvnitř naskenovaných PDF a fotek revizních zpráv), automatické třídění podle IČO/zákazníka/zakázky. |
| **Kalendář a kontakty** | Sdílený kalendář, adresář | Obousměrná synchronizace (CalDAV/CardDAV), **sjednocený pohled**: firemní akce + termíny revizí z Revizoru + výjezdy techniků z WorkPro. Možnost veřejného rezervačního odkazu pro zákazníky. |
| **Chat a videohovory** | TeamChat, konference | Kanály podle týmů i **automatické kanály k zakázkám**, @zmínky, přílohy, hlasové zprávy, WebRTC hovory a sdílení obrazovky přímo v prohlížeči/PWA bez nutnosti instalace. |
| **Úkoly a schvalování** | Základní úkoly | Kanban tabule, checklisty, **schvalovací workflow** (např. kontrola a podpis revizní zprávy nebo cenové nabídky), auditní stopa kdo co upravil a schválil. |
| **PWA & práce v terénu** | Mobilní aplikace | Plnohodnotná **PWA** (instalace na iOS/Android/Windows/macOS), **Web Push notifikace**, rychlá cache a offline fronta (rozpracované poznámky, fotky a koncepty zpráv se odešlou po obnovení signálu). |
| **AI & chytré vyhledávání (navíc)** | Základní / omezené | **Jednotné sémantické vyhledávání** napříč e-maily, dokumenty, revizemi i zakázkami. Extrakce údajů z PDF faktur/objednávek, shrnutí historie zákazníka (*Customer 360°*). |
| **Automatizace (navíc)** | Minimální | Pravidla typu: *„Přišel e-mail s předmětem revize → vytvoř úkol / upozorni dispečink / ulož přílohu do složky zákazníka.“* |

---

## 3. Integrace Revizor a WorkPro

Cílem je, aby uživatel nemusel překlikávat mezi třemi různými systémy se třemi hesly.

### Úrovně propojení
1. **Jednotné přihlášení (SSO / OIDC):**
   Uživatel se přihlásí jednou do portálu (vč. 2FA nebo Passkeys) a má rovnou přístup do WorkPro i Revizoru.
2. **Jednotná navigace a vložení:**
   Přímý přístup do modulů **Revizor** a **WorkPro** z bočního menu portálu (buď nativní API obrazovky v designu portálu, nebo zabezpečené vložení přes reverzní proxy).
3. **Sdílený kalendář a notifikace:**
   - Blížící se expirace revizí (Revizor) → notifikace v portálu, push na mobil, e-mailová šablona zákazníkovi.
   - Nová/přeplánovaná zakázka (WorkPro) → zápis do sjednoceného kalendáře technika + vlákno v týmovém chatu.
4. **Automatická archivace dokumentů:**
   Vygenerované **revizní zprávy** a **servisní protokoly** se automaticky ukládají do složky příslušného zákazníka/objektu v úložišti portálu a jsou okamžitě vyhledatelné i editovatelné/sdílené.
5. **Propojení na e-maily:**
   Z konkrétního e-mailu lze jedním kliknutím:
   - založit zakázku ve WorkPro,
   - připojit e-mail nebo přílohu k existující revizi v Revizoru,
   - zobrazit historii daného zákazníka (všechny e-maily, soubory, revize a zakázky na jednom místě).

---

## 4. Provoz na Synology NAS

### Hardwarové požadavky
> [!WARNING]
> **ONLYOFFICE Docs**, databáze a OCR vyžadují **x86_64 architekturu** (Intel/AMD Synology modely řady `+`, např. DS923+, DS1522+, DS1621+, RS1221+ apod.). Na ARM modelech (řada `j` / `play`) tento stack nebude spolehlivě fungovat.

| Parametr | Minimum (pro 5–10 uživatelů) | Doporučeno (pro 10–30+ uživatelů) |
| :--- | :--- | :--- |
| **CPU** | x86_64 (2–4 jádra) | x86_64 (4+ jádra, např. Ryzen / Xeon) |
| **RAM** | 8–12 GB (těsné s ONLYOFFICE) | **16–32 GB** |
| **Úložiště** | Btrfs volume + záloha | SSD / NVMe volume pro Docker & PostgreSQL + HDD RAID pro soubory |
| **AI modely** | Cloud API (nulová zátěž NAS) | Cloud API (nebo externí GPU server pro lokální LLM) |

### Přehled kontejnerů (`docker-compose.yml` v Synology Container Manager)
- `portal-web` – Frontend PWA (Next.js / React)
- `portal-api` – Backend API, synchronizace e-mailů (IMAP/SMTP), konektory na Revizor a WorkPro, WebSocket
- `portal-worker` – Asynchronní úlohy (stahování pošty, OCR, indexace dokumentů, push notifikace, plánovač)
- `onlyoffice` – `onlyoffice/documentserver` (online editace MS Office dokumentů, JWT zabezpečení)
- `postgres` – `pgvector/pgvector:pg16` (data portálu + vektorový index pro AI vyhledávání)
- `redis` – `redis:7-alpine` (cache, fronty úloh, realtime stavy)
- `gotenberg` / `tika` (volitelně) – konverze dokumentů do PDF a extrakce textu/OCR
- `keycloak` (volitelně) – pokud chcete centrální SSO server pro více firemních aplikací
- `livekit` (volitelně) – self-hosted videohovory a sdílení obrazovky (jinak stačí napojení na externí Jitsi/LiveKit)

### Síť, HTTPS a vzdálený přístup
PWA (Service Worker, offline režim, Web Push) i ONLYOFFICE **vyžadují platné HTTPS**.
Doporučené varianty vystavení portálu na Synology:
1. **Cloudflare Tunnel (nejbezpečnější bez otevírání portů):** Šifrovaný tunel ze Synology bez veřejné IP a bez nutnosti otevírat porty 80/443 na routeru.
2. **Synology Reverse Proxy + Let's Encrypt:** Klasická varianta s vlastní doménou (např. `portal.vasedomena.cz`, `office.vasedomena.cz`).
3. **Tailscale / WireGuard VPN:** Pokud má být portál dostupný pouze pro interní zaměstnance a techniky (bez vystavení do veřejného internetu).

### Zálohování
- **PostgreSQL:** Denní automatický `pg_dump` do sdílené složky Synology.
- **Soubory a konfigurace Dockeru:** **Btrfs Snapshots** (každou hodinu/den pro rychlý návrat po chybě nebo ransomwaru).
- **Off-site záloha:** **Synology Hyper Backup** (šifrovaná záloha na externí disk / jiné NAS / S3/B2 cloud).

---

## 5. Doporučený technologický stack

- **Frontend (PWA):** Next.js (App Router), React, TypeScript, Tailwind CSS, `Serwist` / Workbox (offline cache, Web Push).
- **Backend:** TypeScript (NestJS nebo Fastify) — snadná údržba a sdílené typy s frontendem.
- **E-mail & Kalendář engine:** `imapflow` + `nodemailer` (IMAP/SMTP klient, šifrované uložení přístupových údajů v DB pomocí AES-256), `tsdav` (CalDAV/CardDAV).
- **Databáze a vyhledávání:** PostgreSQL + `pgvector` (fulltext + sémantické vyhledávání).
- **Fronty a realtime:** Redis + BullMQ + WebSocket (Socket.IO).
- **MS Office:** ONLYOFFICE Docs (Community Edition je zdarma pro nekomerční/malé týmy do limitu souběžných připojení, případně placená licence pro větší nasazení).

---

## 6. Bezpečnostní zásady

- **2FA a Passkeys (WebAuthn)** pro přihlášení do portálu.
- **RBAC (role a oprávnění):** např. *Admin*, *Dispečink*, *Technik*, *Účetní*, *Externí uživatel*.
- **Šifrování hesel/tokenů** pro připojené IMAP/SMTP schránky v databázi.
- **JWT podpis** mezi portálem a ONLYOFFICE Document Serverem (nikdo cizí nemůže dokument otevřít ani upravit).
- **Auditní log** stažení souborů, sdílených odkazů a změn práv.

---

## 7. Plán realizace po fázích

### Fáze 1 – Jádro a PWA základ (MVP)
- Projektová kostra + `docker-compose.yml` pro Synology Container Manager.
- Přihlášení, role uživatelů, základní PWA (instalace, Web Push, responzivní UI pro mobil i desktop).
- Správa souborů (složky zákazníků/zakázek, nahrávání, náhledy, sdílené odkazy).
- Plná integrace **ONLYOFFICE Docs** (otevření, editace a ukládání `.docx`, `.xlsx`, `.pptx`).

### Fáze 2 – E-mail, kalendář a integrace Revizor / WorkPro
- Připojení stávajících e-mailových schránek (IMAP/SMTP/OAuth2) + sjednocený inbox + vazba e-mailu na zakázku.
- Sjednocený kalendář a kontakty (CalDAV/CardDAV).
- Napojení na **Revizor** a **WorkPro** (SSO, API synchronizace zakázek/termínů/protokolů, automatické ukládání PDF výstupů do DMS).

### Fáze 3 – Týmová spolupráce a funkce navíc („lepší než IceWarp“)
- Týmový chat s kanály k zakázkám + videohovory.
- OCR indexace naskenovaných dokumentů a fulltextové vyhledávání napříč všemi daty.
- AI asistent (shrnutí e-mailů, návrhy odpovědí, extrakce dat z PDF, jednotné dotazování nad firmou).
- Offline režim pro práci techniků v terénu (fronta změn a fotek).

---

## 8. Otevřené otázky k rozhodnutí

1. **Model Synology NAS a RAM:** Jaký přesně model používáte (a kolik má RAM)?
2. **E-maily:** Jaký e-mailový poskytovatel/server aktuálně používáte (klasický IMAP/SMTP hosting, Google Workspace, Microsoft 365, vlastní IceWarp)?
3. **Revizor a WorkPro:** Mají oba systémy dostupné REST API / webhooky, nebo jsou to vaše vlastní aplikace se přístupem ke zdrojovému kódu / databázi?
4. **ONLYOFFICE vs. M365:** Máte aktuálně placené licence Microsoft 365, nebo chcete být nezávislí na licencích s **ONLYOFFICE Docs**?
5. **AI vrstva:** Preferujete rychlé cloudové AI API (např. Gemini / OpenAI s ohledem na cenu a kvalitu), nebo striktně lokální zpracování bez odchodu dat mimo firmu?
