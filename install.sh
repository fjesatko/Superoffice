#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SuperOffice – Automatický instalátor nové instance
# - Zkontroluje Docker a Docker Compose v2
# - Vygeneruje .env se silnými náhodnými klíči (pokud neexistuje)
# - Zkontroluje, zda na serveru existují potřebné DB/server kontejnery (images)
#   a pokud některý chybí, automaticky ho stáhne (docker pull)
# - Sestaví a spustí celý stack a ověří /health
# ==============================================================================

NON_INTERACTIVE=0
if [[ "${1:-}" == "--yes" || "${1:-}" == "-y" ]]; then
  NON_INTERACTIVE=1
fi

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

info()  { echo -e "${BLUE}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}   $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
fail()  { echo -e "${RED}[ERR]${NC}  $*"; exit 1; }

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo ""
echo "=================================================="
echo "  SuperOffice – Instalátor nové instance"
echo "=================================================="
echo ""

# 1. Kontrola Dockeru a Compose v2
command -v docker >/dev/null 2>&1 || fail "Docker není nainstalován. Nainstaluj Docker Engine / OrbStack / Synology Container Manager."
docker info >/dev/null 2>&1 || fail "Docker daemon neběží. Spusť Docker / OrbStack a zkus to znovu."
docker compose version >/dev/null 2>&1 || fail "Chybí Docker Compose v2 (příkaz 'docker compose')."
ok "Docker a Docker Compose v2 jsou připraveny."

# 2. Detekce prostředí (OrbStack / macOS vs. Linux / Synology NAS)
COMPOSE_ARGS=(-f docker-compose.yml)
OS_NAME="$(uname -s)"
if [[ "$OS_NAME" == "Darwin" && -f docker-compose.orbstack.yml ]]; then
  info "Detekován macOS / OrbStack → použiji docker-compose.orbstack.yml (pojmenované Docker volumes)."
  COMPOSE_ARGS+=(-f docker-compose.orbstack.yml)
else
  info "Detekován Linux / NAS → použiji docker-compose.yml."
  mkdir -p data/postgres data/redis data/storage data/onlyoffice/data data/onlyoffice/logs
fi

# 3. Příprava .env souboru
if [[ ! -f .env ]]; then
  info "Soubor .env nebyl nalezen – generuji novou konfiguraci se silnými klíči…"
  WEB_URL="http://localhost:6700"
  API_URL="http://localhost:6701"
  OO_PORT="6702"
  OO_URL="http://localhost:${OO_PORT}"
  ADMIN_EMAIL="admin@firma.cz"

  if [[ "$NON_INTERACTIVE" -eq 0 && -t 0 ]]; then
    read -r -p "Veřejná URL webu [$WEB_URL]: " INPUT_WEB || true
    [[ -n "${INPUT_WEB:-}" ]] && WEB_URL="$INPUT_WEB"
    read -r -p "Veřejná URL API [$API_URL]: " INPUT_API || true
    [[ -n "${INPUT_API:-}" ]] && API_URL="$INPUT_API"
    read -r -p "Veřejná URL Office serveru [$OO_URL]: " INPUT_OO || true
    [[ -n "${INPUT_OO:-}" ]] && OO_URL="$INPUT_OO"
    read -r -p "E-mail administrátora [$ADMIN_EMAIL]: " INPUT_ADMIN || true
    [[ -n "${INPUT_ADMIN:-}" ]] && ADMIN_EMAIL="$INPUT_ADMIN"
  fi

  PG_PASS="$(rand_hex 16)"
  JWT_SECRET="$(rand_hex 24)"
  SESSION_SECRET="$(rand_hex 32)"
  ENC_KEY="$(rand_hex 32)"
  ADMIN_PASS="$(rand_hex 10)"

  cat > .env <<EOF
POSTGRES_DB=superoffice
POSTGRES_USER=superoffice
POSTGRES_PASSWORD=${PG_PASS}

DATABASE_URL=postgresql://superoffice:${PG_PASS}@postgres:5432/superoffice
REDIS_URL=redis://redis:6379

PUBLIC_WEB_URL=${WEB_URL}
PUBLIC_API_URL=${API_URL}
PUBLIC_ONLYOFFICE_URL=${OO_URL}
NEXT_PUBLIC_API_URL=${API_URL}
NEXT_PUBLIC_ONLYOFFICE_URL=${OO_URL}

INTERNAL_ONLYOFFICE_URL=http://onlyoffice
INTERNAL_API_URL=http://api:4000
ONLYOFFICE_JWT_SECRET=${JWT_SECRET}

SESSION_SECRET=${SESSION_SECRET}
ENCRYPTION_KEY=${ENC_KEY}

ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASS}
ADMIN_NAME=Administrátor
EOF
  chmod 600 .env
  ok "Vygenerován .env (práva 600)."
  SAVED_ADMIN_INFO=1
else
  ok "Používám existující soubor .env."
  SAVED_ADMIN_INFO=0
fi

# 4. Kontrola a automatické stažení potřebných DB / server kontejnerů (images)
REQUIRED_IMAGES=(
  "pgvector/pgvector:pg16"
  "redis:7-alpine"
  "onlyoffice/documentserver:latest"
)

echo ""
info "Kontroluji potřebné serverové a databázové kontejnery (Docker images)…"
for img in "${REQUIRED_IMAGES[@]}"; do
  if docker image inspect "$img" >/dev/null 2>&1; then
    ok "Image nalezen lokálně: $img"
  else
    warn "Image nenalezen lokálně → stahuji: $img"
    docker pull "$img"
    ok "Úspěšně staženo: $img"
  fi
done

# 5. Spuštění databáze a podpůrných serverových služeb (pokud ještě neběží)
echo ""
info "Spouštím serverové kontejnery (postgres, redis, onlyoffice)…"
docker compose "${COMPOSE_ARGS[@]}" up -d postgres redis onlyoffice

# 6. Sestavení a spuštění aplikačních služeb (api, worker, web)
echo ""
info "Sestavuji a spouštím SuperOffice (api, worker, web)…"
docker compose "${COMPOSE_ARGS[@]}" up -d --build api worker web

# 7. Ověření připravenosti API / DB / Redis
echo ""
info "Čekám na připravenost API, PostgreSQL a Redis…"
API_PORT="$(grep -E '^PUBLIC_API_URL=' .env | head -n1 | sed -E 's#.*:([0-9]+).*#\1#' || true)"
[[ -z "${API_PORT:-}" || ! "$API_PORT" =~ ^[0-9]+$ ]] && API_PORT=6701

HEALTH_OK=0
for i in $(seq 1 30); do
  if curl -sf "http://localhost:${API_PORT}/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done

echo ""
if [[ "$HEALTH_OK" -eq 1 ]]; then
  HEALTH_JSON="$(curl -sf "http://localhost:${API_PORT}/health")"
  ok "SuperOffice běží a je připraven: $HEALTH_JSON"
else
  warn "Healthcheck zatím neodpověděl (zkontroluj: docker compose ${COMPOSE_ARGS[*]} logs api)."
fi

WEB_SHOW="$(grep -E '^PUBLIC_WEB_URL=' .env | head -n1 | cut -d= -f2-)"
OO_SHOW="$(grep -E '^PUBLIC_ONLYOFFICE_URL=' .env | head -n1 | cut -d= -f2-)"
ADMIN_SHOW="$(grep -E '^ADMIN_EMAIL=' .env | head -n1 | cut -d= -f2-)"

echo ""
echo "=================================================="
echo "  Instalace dokončena!"
echo "=================================================="
echo "  Web portál:    ${WEB_SHOW}"
echo "  API server:    http://localhost:${API_PORT}/health"
echo "  Office server: ${OO_SHOW}"
echo "  Admin e-mail:  ${ADMIN_SHOW}"
if [[ "$SAVED_ADMIN_INFO" -eq 1 ]]; then
  ADMIN_PASS_SHOW="$(grep -E '^ADMIN_PASSWORD=' .env | head -n1 | cut -d= -f2-)"
  echo "  Admin heslo:   ${ADMIN_PASS_SHOW}  (ulož si ho, je i v .env)"
fi
echo "=================================================="
