FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN npm install --workspace=@superoffice/shared --workspace=@superoffice/api --include-workspace-root=false

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN npm run build --workspace=@superoffice/shared && npm run build --workspace=@superoffice/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/src/db/init.sql ./apps/api/dist/db/init.sql

RUN mkdir -p /data/storage

EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
