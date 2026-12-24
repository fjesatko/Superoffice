import jwt from 'jsonwebtoken';
import { config } from '../config.js';

const WORD_EXTS = new Set(['doc', 'docx', 'odt', 'rtf', 'txt']);
const CELL_EXTS = new Set(['xls', 'xlsx', 'ods', 'csv']);
const SLIDE_EXTS = new Set(['ppt', 'pptx', 'odp']);
const PDF_EXTS = new Set(['pdf']);

export function getDocumentType(ext: string): 'word' | 'cell' | 'slide' | 'pdf' | null {
  const normalized = ext.toLowerCase();
  if (WORD_EXTS.has(normalized)) return 'word';
  if (CELL_EXTS.has(normalized)) return 'cell';
  if (SLIDE_EXTS.has(normalized)) return 'slide';
  if (PDF_EXTS.has(normalized)) return 'pdf';
  return null;
}

export function isOfficeEditable(ext: string): boolean {
  return getDocumentType(ext) !== null;
}

export function signOnlyOfficeToken(payload: object): string {
  return jwt.sign(payload, config.onlyOfficeJwtSecret, {
    algorithm: 'HS256',
    expiresIn: '4h',
  });
}

export function signFileAccessToken(fileId: string, purpose: 'download' | 'callback'): string {
  return jwt.sign({ fileId, purpose }, config.sessionSecret, {
    algorithm: 'HS256',
    expiresIn: '4h',
  });
}

export function verifyFileAccessToken(token: string, expectedPurpose: 'download' | 'callback'): string | null {
  try {
    const decoded = jwt.verify(token, config.sessionSecret) as { fileId?: string; purpose?: string };
    if (decoded.purpose !== expectedPurpose || !decoded.fileId) return null;
    return decoded.fileId;
  } catch {
    return null;
  }
}
