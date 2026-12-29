import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { config } from './config.js';
import { runMigrations } from './db/index.js';
import { ensureAdminUser, ensureDefaultRoles } from './lib/auth.js';
import { ensureStorageDir } from './lib/storage.js';
import { startNasAutoSync } from './lib/nasSync.js';
import { healthRoutes } from './routes/health.js';
import { authRoutes } from './routes/auth.js';
import { rolesRoutes } from './routes/roles.js';
import { filesRoutes } from './routes/files.js';
import { onlyOfficeRoutes } from './routes/onlyoffice.js';
import { settingsRoutes } from './routes/settings.js';
import { mailRoutes } from './routes/mail.js';
import { calendarRoutes } from './routes/calendar.js';
import { contactsRoutes } from './routes/contacts.js';
import { tasksRoutes } from './routes/tasks.js';
import { chatRoutes } from './routes/chat.js';
import { setupRoutes } from './routes/setup.js';
import { passkeysRoutes } from './routes/passkeys.js';
import { notificationsRoutes } from './routes/notifications.js';
import { workspaceRoutes } from './routes/workspace.js';
import { searchRoutes } from './routes/search.js';
import { startMailAutoSync } from './lib/mailAutoSync.js';

async function bootstrap() {
  await ensureStorageDir();
  await runMigrations();
  await ensureDefaultRoles();
  await ensureAdminUser();
  startNasAutoSync();

  const app = Fastify({ logger: true });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    return payload;
  });

  const allowedCorsOrigins = new Set<string>([
    config.publicWebUrl,
    'http://localhost:6700',
    'http://127.0.0.1:6700',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    ...(process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
  ]);

  function isTrustedOrigin(origin: string): boolean {
    const clean = origin.replace(/\/$/, '');
    if (allowedCorsOrigins.has(clean)) return true;
    try {
      const host = new URL(clean).hostname.toLowerCase();
      // Allow private LAN IPs and Synology/local hostnames so LAN/NAS access always works
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.local') ||
        host.endsWith('.synology.me') ||
        host.endsWith('.ts.net') ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
      ) {
        return true;
      }
      // Also allow matching hostname against PUBLIC_WEB_URL regardless of port/protocol
      try {
        if (host === new URL(config.publicWebUrl).hostname.toLowerCase()) return true;
      } catch {
        // ignore invalid PUBLIC_WEB_URL
      }
    } catch {
      return false;
    }
    return false;
  }

  await app.register(cors, {
    origin(origin, cb) {
      if (!origin || isTrustedOrigin(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fileSize: 100 * 1024 * 1024, // 100 MB
    },
  });

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(rolesRoutes);
  await app.register(filesRoutes);
  await app.register(onlyOfficeRoutes);
  await app.register(settingsRoutes);
  await app.register(mailRoutes);
  await app.register(calendarRoutes);
  await app.register(contactsRoutes);
  await app.register(tasksRoutes);
  await app.register(chatRoutes);
  await app.register(setupRoutes);
  await app.register(passkeysRoutes);
  await app.register(notificationsRoutes);
  await app.register(workspaceRoutes);
  await app.register(searchRoutes);

  await app.listen({ port: config.port, host: '0.0.0.0' });
  startMailAutoSync();
  console.log(`SuperOffice API běží na portu ${config.port}`);
}

bootstrap().catch((err) => {
  console.error('Nepodařilo se spustit SuperOffice API:', err);
  process.exit(1);
});
