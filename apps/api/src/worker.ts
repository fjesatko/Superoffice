import { Worker } from 'bullmq';
import { DOCUMENT_QUEUE_NAME, redisConnection } from './lib/queue.js';
import { pool } from './db/index.js';

console.log('Spouštím SuperOffice Worker (BullMQ + Redis)...');

const worker = new Worker(
  DOCUMENT_QUEUE_NAME,
  async (job) => {
    if (job.name === 'index-document') {
      const { fileId } = job.data as { fileId: string };
      const res = await pool.query(`SELECT id, name, extension, size_bytes FROM files WHERE id = $1`, [
        fileId,
      ]);
      const file = res.rows[0];
      if (!file) return;
      // Připraveno pro Fázi 3: OCR (Tika/Tesseract) + ukládání embeddings do pgvector (document_chunks)
      console.log(`[worker] Dokument zařazen k budoucí OCR/AI indexaci: ${file.name} (${file.id})`);
    }
  },
  {
    connection: redisConnection,
    concurrency: 2,
  }
);

worker.on('failed', (job, err) => {
  console.error(`[worker] Úloha ${job?.id} selhala:`, err.message);
});

const shutdown = async () => {
  await worker.close();
  await redisConnection.quit();
  await pool.end();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
