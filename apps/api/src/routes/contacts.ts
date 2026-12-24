import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool, logAudit } from '../db/index.js';
import { requireAuth } from '../lib/auth.js';

const contactSchema = z.object({
  kind: z.enum(['company', 'person']).default('company'),
  name: z.string().min(1).max(200),
  companyName: z.string().max(200).nullable().optional(),
  ico: z.string().max(32).nullable().optional(),
  dic: z.string().max(32).nullable().optional(),
  email: z.string().email().max(200).or(z.literal('')).nullable().optional(),
  phone: z.string().max(64).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  website: z.string().max(300).nullable().optional(),
  category: z.enum(['customer', 'supplier', 'partner', 'lead', 'other']).default('customer'),
  notes: z.string().max(4000).nullable().optional(),
});

const patchContactSchema = contactSchema.partial();

function mapContact(r: Record<string, unknown>) {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    companyName: r.company_name ?? null,
    ico: r.ico ?? null,
    dic: r.dic ?? null,
    email: r.email ?? null,
    phone: r.phone ?? null,
    address: r.address ?? null,
    website: r.website ?? null,
    category: r.category,
    notes: r.notes ?? null,
    ownerId: r.owner_id ?? null,
    ownerName: r.owner_name ?? null,
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

export async function contactsRoutes(app: FastifyInstance) {
  app.get('/contacts/ares/:ico', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const rawIco = ((req.params as { ico?: string }).ico ?? '').replace(/\D/g, '');
    if (rawIco.length < 7 || rawIco.length > 8) {
      return reply.code(400).send({ error: 'Zadej platné 8místné IČO.' });
    }
    const ico = rawIco.padStart(8, '0');

    try {
      const aresRes = await fetch(
        `https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${encodeURIComponent(ico)}`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        }
      );

      if (aresRes.status === 404) {
        return reply.code(404).send({ error: `Subjekt s IČO ${ico} nebyl v registru ARES nalezen.` });
      }
      if (!aresRes.ok) {
        return reply.code(502).send({ error: `ARES vrátil chybu HTTP ${aresRes.status}.` });
      }

      const data = (await aresRes.json()) as {
        ico?: string;
        dic?: string;
        obchodniJmeno?: string;
        pravniForma?: string;
        datumVzniku?: string;
        sidlo?: { textovaAdresa?: string };
        seznamRegistraci?: Record<string, string>;
      };

      const regs = data.seznamRegistraci ?? {};
      const statusLabel = (val?: string) => {
        if (!val) return 'unknown';
        const u = val.toUpperCase();
        if (u === 'AKTIVNI') return 'active';
        if (u === 'NEEXISTUJICI') return 'none';
        return 'other';
      };

      // Best-effort check of unreliable VAT payer status via ADIS MFČR
      let vatUnreliable: boolean | null = null;
      if (data.dic && /^CZ\d+/i.test(data.dic)) {
        try {
          const dicNum = data.dic.replace(/^CZ/i, '');
          const soapBody = `<?xml version="1.0" encoding="utf-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:roz="http://adis.mfcr.cz/rozhraniCRPDPH/">
  <soapenv:Body>
    <roz:StatusNespolehlivyPlatceRequest>
      <roz:dic>${dicNum}</roz:dic>
    </roz:StatusNespolehlivyPlatceRequest>
  </soapenv:Body>
</soapenv:Envelope>`;
          const adisRes = await fetch('https://adisrws.mfcr.cz/dpr/axis2/services/rozhraniCRPDPH.rozhraniCRPDPHSOAP', {
            method: 'POST',
            headers: {
              'Content-Type': 'text/xml; charset=utf-8',
              SOAPAction: 'http://adis.mfcr.cz/rozhraniCRPDPH/getStatusNespolehlivyPlatce',
            },
            body: soapBody,
            signal: AbortSignal.timeout(5000),
          });
          if (adisRes.ok) {
            const xml = await adisRes.text();
            if (/nespolehlivyPlatce="ANO"/i.test(xml)) vatUnreliable = true;
            else if (/nespolehlivyPlatce="NE"/i.test(xml)) vatUnreliable = false;
          }
        } catch {
          // ADIS optional enrichment failed, keep null
        }
      }

      const registries = [
        {
          code: 'VR',
          name: 'Obchodní / Veřejný rejstřík (OR)',
          state: statusLabel(regs.stavZdrojeVr),
          raw: regs.stavZdrojeVr ?? null,
          url: `https://or.justice.cz/ias/ui/rejstrik-$firma?ico=${ico}`,
        },
        {
          code: 'RZP',
          name: 'Živnostenský rejstřík (RŽP)',
          state: statusLabel(regs.stavZdrojeRzp),
          raw: regs.stavZdrojeRzp ?? null,
          url: `https://www.rzp.cz/verejne-udaje/cs/udaje/vyber-subjektu;ico=${ico}`,
        },
        {
          code: 'RES',
          name: 'Registr ekonomických subjektů (RES)',
          state: statusLabel(regs.stavZdrojeRes),
          raw: regs.stavZdrojeRes ?? null,
          url: `https://ares.gov.cz/ekonomicke-subjekty?ico=${ico}`,
        },
        {
          code: 'DPH',
          name:
            vatUnreliable === true
              ? 'Plátce DPH (NESPOLEHLIVÝ!)'
              : vatUnreliable === false
              ? 'Plátce DPH (spolehlivý)'
              : 'Registr plátců DPH',
          state: vatUnreliable === true ? 'warning' : statusLabel(regs.stavZdrojeDph),
          raw: regs.stavZdrojeDph ?? null,
          url: `https://adisreg.mfcr.cz/adistc/DphReg?ZPRAC=RDP&poc_dic=2&id_dp=${encodeURIComponent(
            (data.dic ?? ico).replace(/^CZ/i, '')
          )}`,
        },
        {
          code: 'IR',
          name: 'Insolvenční rejstřík (ISIR)',
          state: statusLabel(regs.stavZdrojeIr) === 'active' ? 'warning' : statusLabel(regs.stavZdrojeIr),
          raw: regs.stavZdrojeIr ?? null,
          url: `https://isir.justice.cz/isir/ueu/vysledek_lustrace.do?ic=${ico}`,
        },
        {
          code: 'ROS',
          name: 'Registr osob (ROS)',
          state: statusLabel(regs.stavZdrojeRos),
          raw: regs.stavZdrojeRos ?? null,
          url: `https://ares.gov.cz/ekonomicke-subjekty?ico=${ico}`,
        },
      ];

      return {
        subject: {
          ico: data.ico ?? ico,
          dic: data.dic ?? null,
          name: data.obchodniJmeno ?? '',
          address: data.sidlo?.textovaAdresa ?? null,
          legalForm: data.pravniForma ?? null,
          createdDate: data.datumVzniku ?? null,
          vatUnreliable,
          aresUrl: `https://ares.gov.cz/ekonomicke-subjekty?ico=${ico}`,
          registries,
        },
      };
    } catch (err) {
      return reply.code(502).send({
        error: err instanceof Error ? `Nepodařilo se spojit s ARES: ${err.message}` : 'Chyba komunikace s ARES.',
      });
    }
  });

  app.get('/contacts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { q, category } = req.query as { q?: string; category?: string };
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (category && ['customer', 'supplier', 'partner', 'lead', 'other'].includes(category)) {
      params.push(category);
      clauses.push(`c.category = $${params.length}`);
    }
    if (q && q.trim()) {
      params.push(`%${q.trim().toLowerCase()}%`);
      const idx = params.length;
      clauses.push(
        `(LOWER(c.name) LIKE $${idx} OR LOWER(COALESCE(c.company_name,'')) LIKE $${idx} OR LOWER(COALESCE(c.ico,'')) LIKE $${idx} OR LOWER(COALESCE(c.email,'')) LIKE $${idx} OR LOWER(COALESCE(c.phone,'')) LIKE $${idx})`
      );
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT c.*, u.full_name AS owner_name
       FROM contacts c
       LEFT JOIN users u ON u.id = c.owner_id
       ${where}
       ORDER BY LOWER(c.name) ASC`,
      params
    );

    return { contacts: rows.map(mapContact) };
  });

  app.post('/contacts', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná data kontaktu.', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const { rows } = await pool.query(
      `INSERT INTO contacts (
         kind, name, company_name, ico, dic, email, phone, address, website, category, notes, owner_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        d.kind,
        d.name.trim(),
        d.companyName?.trim() || null,
        d.ico?.trim() || null,
        d.dic?.trim() || null,
        d.email?.trim() || null,
        d.phone?.trim() || null,
        d.address?.trim() || null,
        d.website?.trim() || null,
        d.category,
        d.notes?.trim() || null,
        user.id,
      ]
    );
    await logAudit(user.id, 'contact.create', 'contact', rows[0].id, { name: d.name, category: d.category });
    return reply.code(201).send({ contact: mapContact({ ...rows[0], owner_name: user.fullName }) });
  });

  app.patch('/contacts/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const parsed = patchContactSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Neplatná data kontaktu.', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const fieldMap: Array<[keyof typeof d, string]> = [
      ['kind', 'kind'],
      ['name', 'name'],
      ['companyName', 'company_name'],
      ['ico', 'ico'],
      ['dic', 'dic'],
      ['email', 'email'],
      ['phone', 'phone'],
      ['address', 'address'],
      ['website', 'website'],
      ['category', 'category'],
      ['notes', 'notes'],
    ];

    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [jsKey, col] of fieldMap) {
      if (jsKey in d) {
        const val = d[jsKey];
        params.push(typeof val === 'string' ? val.trim() || null : val ?? null);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0) {
      return reply.code(400).send({ error: 'Žádné pole ke změně.' });
    }
    params.push(id);
    sets.push('updated_at = NOW()');

    const { rows } = await pool.query(
      `UPDATE contacts SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (rows.length === 0) {
      return reply.code(404).send({ error: 'Kontakt nenalezen.' });
    }
    await logAudit(user.id, 'contact.update', 'contact', id, { name: rows[0].name });
    return { contact: mapContact(rows[0]) };
  });

  app.delete('/contacts/:id', async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const { rows } = await pool.query('DELETE FROM contacts WHERE id = $1 RETURNING id, name', [id]);
    if (rows.length === 0) {
      return reply.code(404).send({ error: 'Kontakt nenalezen.' });
    }
    await logAudit(user.id, 'contact.delete', 'contact', id, { name: rows[0].name });
    return { ok: true };
  });
}
