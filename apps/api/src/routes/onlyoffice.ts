import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { pool, logAudit } from '../db/index.js';
import { hasPermission, requireAuth } from '../lib/auth.js';
import {
  getDocumentType,
  signFileAccessToken,
  signOnlyOfficeToken,
  verifyFileAccessToken,
} from '../lib/onlyoffice.js';
import { generateStorageKey, readBuffer, saveBuffer } from '../lib/storage.js';

export async function onlyOfficeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/onlyoffice/config/:fileId', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;

    const { fileId } = req.params as { fileId: string };
    const res = await pool.query(
      `SELECT id, name, extension, version, onlyoffice_key FROM files WHERE id = $1 LIMIT 1`,
      [fileId]
    );
    const file = res.rows[0];
    if (!file) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const docType = getDocumentType(file.extension);
    if (!docType) {
      return reply.code(400).send({ error: 'Tento typ souboru nelze otevřít v editoru SuperOffice.' });
    }

    const dlToken = signFileAccessToken(file.id, 'download');
    const cbToken = signFileAccessToken(file.id, 'callback');
    const canEdit = hasPermission(user, 'files_edit');

    const payload = {
      documentType: docType,
      document: {
        fileType: file.extension,
        key: `${file.onlyoffice_key}-v${file.version}`,
        title: file.name,
        url: `${config.internalApiUrl}/onlyoffice/file/${file.id}?token=${encodeURIComponent(dlToken)}`,
        permissions: {
          edit: canEdit,
          fillForms: canEdit,
          comment: canEdit,
          review: canEdit,
          modifyContentControl: canEdit,
          modifyFilter: canEdit,
          copy: true,
          download: true,
          print: true,
          protect: false,
        },
      },
      editorConfig: {
        callbackUrl: `${config.internalApiUrl}/onlyoffice/callback/${file.id}?token=${encodeURIComponent(cbToken)}`,
        lang: 'cs',
        mode: canEdit ? 'edit' : 'view',
        user: {
          id: user.id,
          name: user.fullName,
        },
        customization: {
          about: false,
          help: false,
          feedback: false,
          compactHeader: true,
          logo: {
            image: `${config.publicWebUrl}/icon.svg`,
            imageDark: `${config.publicWebUrl}/icon.svg`,
            url: config.publicWebUrl,
            visible: false,
          },
          customer: {
            name: 'SuperOffice',
            info: 'Firemní kancelářský portál',
            www: config.publicWebUrl,
          },
        },
      },
    };

    return reply.send({
      documentServerUrl: config.publicOnlyOfficeUrl,
      config: {
        ...payload,
        token: signOnlyOfficeToken(payload),
      },
    });
  });

  // Interní stažení dokumentu přímo pro kontejner ONLYOFFICE
  app.get('/onlyoffice/file/:fileId', async (req, reply) => {
    const { fileId } = req.params as { fileId: string };
    const { token } = req.query as { token?: string };
    if (!token || verifyFileAccessToken(token, 'download') !== fileId) {
      return reply.code(403).send({ error: 'Neplatný token.' });
    }

    const res = await pool.query(`SELECT name, mime_type, storage_key FROM files WHERE id = $1 LIMIT 1`, [
      fileId,
    ]);
    const file = res.rows[0];
    if (!file) return reply.code(404).send({ error: 'Soubor nenalezen.' });

    const buf = await readBuffer(file.storage_key);
    reply.header('Content-Type', file.mime_type);
    reply.header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    return reply.send(buf);
  });

  // Callback, na který ONLYOFFICE ukládá novou verzi dokumentu
  app.post('/onlyoffice/callback/:fileId', async (req, reply) => {
    const { fileId } = req.params as { fileId: string };
    const { token } = req.query as { token?: string };
    if (!token || verifyFileAccessToken(token, 'callback') !== fileId) {
      return reply.code(403).send({ error: 1 });
    }

    const body = req.body as { status?: number; url?: string };
    // Status 2 = připraven k uložení, 6 = vynucené uložení
    if ((body?.status === 2 || body?.status === 6) && body.url) {
      let targetUrl: URL;
      try {
        targetUrl = new URL(body.url);
      } catch {
        return reply.code(400).send({ error: 1 });
      }
      const allowedHosts = new Set<string>(['onlyoffice', 'localhost', '127.0.0.1']);
      try {
        allowedHosts.add(new URL(config.publicOnlyOfficeUrl).hostname);
      } catch {
        // ignore invalid config URL
      }
      if ((targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') || !allowedHosts.has(targetUrl.hostname)) {
        return reply.code(400).send({ error: 1 });
      }

      const response = await fetch(targetUrl.toString());
      if (!response.ok) {
        return reply.code(502).send({ error: 1 });
      }
      const data = Buffer.from(await response.arrayBuffer());

      const currentRes = await pool.query(
        `SELECT extension, version, storage_key, nas_root FROM files WHERE id = $1 LIMIT 1`,
        [fileId]
      );
      const current = currentRes.rows[0];
      if (!current) return reply.code(404).send({ error: 1 });

      const nextVersion = Number(current.version) + 1;
      // U souborů navázaných na složku NASu přepisujeme přímo originál, aby nezmizel ze složky uživatele
      const targetStorageKey = current.nas_root ? current.storage_key : generateStorageKey(current.extension);
      const newOnlyOfficeKey = crypto.randomUUID();
      await saveBuffer(targetStorageKey, data);

      await pool.query(
        `UPDATE files
         SET storage_key = $1, size_bytes = $2, version = $3, onlyoffice_key = $4, updated_at = NOW()
         WHERE id = $5`,
        [targetStorageKey, data.length, nextVersion, newOnlyOfficeKey, fileId]
      );
      await pool.query(
        `INSERT INTO file_versions (file_id, version, storage_key, size_bytes)
         VALUES ($1, $2, $3, $4)`,
        [fileId, nextVersion, targetStorageKey, data.length]
      );
      await logAudit(null, 'onlyoffice.save', 'file', fileId, {
        version: nextVersion,
        sizeBytes: data.length,
      });
    }

    return reply.send({ error: 0 });
  });
}
