import path from 'node:path';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://superoffice:change_me_postgres_password@localhost:5432/superoffice',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  storageDir: path.resolve(process.env.STORAGE_DIR ?? './data/storage'),
  publicWebUrl: (process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  publicApiUrl: (process.env.PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, ''),
  publicOnlyOfficeUrl: (process.env.PUBLIC_ONLYOFFICE_URL ?? 'http://localhost:8080').replace(/\/$/, ''),
  internalApiUrl: (process.env.INTERNAL_API_URL ?? 'http://api:4000').replace(/\/$/, ''),
  onlyOfficeJwtSecret: process.env.ONLYOFFICE_JWT_SECRET ?? 'dev_onlyoffice_jwt_secret_change_me',
  sessionSecret: process.env.SESSION_SECRET ?? 'dev_session_secret_change_me',
  encryptionKey: process.env.ENCRYPTION_KEY ?? process.env.SESSION_SECRET ?? 'dev_encryption_key_change_me_32',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@firma.cz',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin1234',
  adminName: process.env.ADMIN_NAME ?? 'Administrátor',
  sessionCookieName: 'so_session',
  sessionTtlDays: 14,
};

if (config.nodeEnv === 'production') {
  const weak: string[] = [];
  if (config.sessionSecret.startsWith('dev_') || config.sessionSecret.startsWith('change_me')) weak.push('SESSION_SECRET');
  if (config.onlyOfficeJwtSecret.startsWith('dev_') || config.onlyOfficeJwtSecret.startsWith('change_me')) weak.push('ONLYOFFICE_JWT_SECRET');
  if (config.encryptionKey.startsWith('dev_') || config.encryptionKey.startsWith('change_me')) weak.push('ENCRYPTION_KEY');
  if (config.adminPassword === 'admin1234' || config.adminPassword.startsWith('change_me')) weak.push('ADMIN_PASSWORD');
  if (weak.length > 0) {
    console.warn(`[SECURITY WARNING] Slabé nebo výchozí tajné hodnoty v produkci: ${weak.join(', ')}. Nastavte silné hodnoty v .env!`);
    if (process.env.STRICT_SECRETS === 'true') {
      throw new Error(`STRICT_SECRETS=true: chybí silné hodnoty pro: ${weak.join(', ')}`);
    }
  }
}
