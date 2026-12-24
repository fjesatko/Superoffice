import type { FastifyInstance } from 'fastify';
import { pool } from '../db/index.js';
import { redisConnection } from '../lib/queue.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_req, reply) => {
    let dbOk = false;
    let redisOk = false;
    try {
      await pool.query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }
    try {
      const pong = await redisConnection.ping();
      redisOk = pong === 'PONG';
    } catch {
      redisOk = false;
    }

    const ok = dbOk && redisOk;
    return reply.code(ok ? 200 : 503).send({
      status: ok ? 'ok' : 'degraded',
      db: dbOk ? 'ok' : 'error',
      redis: redisOk ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
    });
  });
}
