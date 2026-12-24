import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from '../config.js';

export const redisConnection = new Redis(config.redisUrl, {
  maxRetriesPerRequest: null,
});

export const DOCUMENT_QUEUE_NAME = 'document-processing';

export const documentQueue = new Queue(DOCUMENT_QUEUE_NAME, {
  connection: redisConnection,
});

export async function enqueueDocumentIndex(fileId: string): Promise<void> {
  await documentQueue.add(
    'index-document',
    { fileId },
    {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    }
  );
}
