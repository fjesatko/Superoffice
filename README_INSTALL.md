# Instalace nové instance SuperOffice

Instalátor [`install.sh`](install.sh) automaticky zkontroluje prostředí, vygeneruje `.env` se silnými náhodnými klíči a **stáhne chybějící databázové a serverové kontejnery** (`pgvector/pgvector:pg16`, `redis:7-alpine`, `onlyoffice/documentserver:latest`), pokud na cílovém serveru ještě nejsou.

## Rychlá instalace (interaktivní)

```bash
chmod +x install.sh
./install.sh
```

## Bezobslužná instalace (CI / nový server)

```bash
chmod +x install.sh
./install.sh --yes
```

## Co instalátor udělá automaticky

1. Ověří **Docker** a **Docker Compose v2**.
2. Rozpozná prostředí:
   - **macOS / OrbStack** → použije `docker-compose.orbstack.yml` (rychlé pojmenované Docker volumes).
   - **Linux / Synology NAS** → použije `docker-compose.yml` a založí datové složky v `./data/`.
3. Pokud chybí `.env`, vygeneruje náhodná hesla a klíče (`POSTGRES_PASSWORD`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `ONLYOFFICE_JWT_SECRET`, `ADMIN_PASSWORD`).
4. Zkontroluje lokální Docker images:
   - `pgvector/pgvector:pg16` (PostgreSQL + pgvector)
   - `redis:7-alpine` (Redis + BullMQ fronta)
   - `onlyoffice/documentserver:latest` (SuperOffice dokumentový server)
   - Pokud některý image na serveru chybí, **automaticky ho stáhne (`docker pull`)**.
5. Spustí databázové a serverové kontejnery (`postgres`, `redis`, `onlyoffice`), sestaví a spustí `api`, `worker`, `web` a ověří `GET /health`.

Po spuštění lze stav celé instance kdykoliv ověřit v portálu na stránce **`/install`**.
