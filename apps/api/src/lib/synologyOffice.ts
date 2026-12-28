import zlib from 'node:zlib';
import JSZip from 'jszip';

export type SynologyExt = 'odoc' | 'osheet' | 'oslides';
export type ConvertedTargetExt = 'docx' | 'xlsx' | 'pptx';

const SYNOLOGY_MAP: Record<SynologyExt, ConvertedTargetExt> = {
  odoc: 'docx',
  osheet: 'xlsx',
  oslides: 'pptx',
};

export function isSynologyOfficeExt(ext: string): ext is SynologyExt {
  return ext.toLowerCase() in SYNOLOGY_MAP;
}

export function getConvertedTargetExt(ext: string): ConvertedTargetExt | null {
  const key = ext.toLowerCase() as SynologyExt;
  return SYNOLOGY_MAP[key] ?? null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

// ── Minimal BSON reader for unencrypted Synology Office containers ──────────
function readCString(buf: Buffer, offset: number): [string, number] {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) throw new Error('Neplatný BSON řetězec.');
  return [buf.toString('utf8', offset, end), end + 1];
}

function readBsonValue(buf: Buffer, type: number, offset: number): [unknown, number] {
  switch (type) {
    case 0x01: // double
      return [buf.readDoubleLE(offset), offset + 8];
    case 0x02: { // string
      const len = buf.readInt32LE(offset);
      const val = buf.toString('utf8', offset + 4, offset + 4 + Math.max(0, len - 1));
      return [val, offset + 4 + len];
    }
    case 0x03: // embedded document
    case 0x04: // array
      return readBsonDocument(buf, offset);
    case 0x05: { // binary
      const len = buf.readInt32LE(offset);
      const raw = buf.subarray(offset + 5, offset + 5 + len);
      return [raw, offset + 5 + len];
    }
    case 0x08: // boolean
      return [buf[offset] !== 0, offset + 1];
    case 0x09: // UTC datetime
      return [Number(buf.readBigInt64LE(offset)), offset + 8];
    case 0x0a: // null
      return [null, offset];
    case 0x10: // int32
      return [buf.readInt32LE(offset), offset + 4];
    case 0x11: // timestamp
    case 0x12: // int64
      return [Number(buf.readBigInt64LE(offset)), offset + 8];
    default:
      throw new Error(`Nepodporovaný BSON typ 0x${type.toString(16)}.`);
  }
}

function readBsonDocument(buf: Buffer, offset: number): [Record<string, unknown>, number] {
  if (offset + 4 > buf.length) throw new Error('Neočekávaný konec BSON dokumentu.');
  const size = buf.readInt32LE(offset);
  const end = offset + size;
  if (size < 5 || end > buf.length) throw new Error('Poškozená hlavička BSON dokumentu.');

  const doc: Record<string, unknown> = {};
  let pos = offset + 4;
  while (pos < end - 1) {
    const type = buf[pos++];
    if (type === 0x00) break;
    const [key, afterKey] = readCString(buf, pos);
    const [value, afterValue] = readBsonValue(buf, type, afterKey);
    doc[key] = value;
    pos = afterValue;
  }
  return [doc, end];
}

export function parseSynologyContainer(buffer: Buffer): Record<string, unknown> {
  const parts: Record<string, unknown> = {};
  let offset = 0;

  while (offset < buffer.length) {
    const [doc, nextOffset] = readBsonDocument(buffer, offset);
    offset = nextOffset;

    if (doc.enc === true) {
      throw new Error('Tento soubor Synology Office je šifrovaný a nelze ho automaticky převést.');
    }
    if (doc.end === true) break;

    for (const [key, val] of Object.entries(doc)) {
      if (Buffer.isBuffer(val)) {
        try {
          const inflated = zlib.inflateSync(val).toString('utf8');
          parts[key] = JSON.parse(inflated);
        } catch {
          // keep non-JSON or uncompressed chunks ignored safely
        }
      }
    }
  }

  return parts;
}

// ── Shared text extractor for ProseMirror-like Synology JSON nodes ───────────
interface SynoNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
  content?: SynoNode[];
}

function findNodesByType(node: SynoNode | undefined, type: string, out: SynoNode[] = []): SynoNode[] {
  if (!node || typeof node !== 'object') return out;
  if (node.type === type) out.push(node);
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      findNodesByType(child, type, out);
    }
  }
  return out;
}

function collectPlainText(node: SynoNode | undefined): string {
  if (!node || typeof node !== 'object') return '';
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  return node.content.map((c) => collectPlainText(c)).join('');
}

// ── .odoc -> .docx ───────────────────────────────────────────────────────────
function renderDocxRun(node: SynoNode): string {
  const text = node.text ?? '';
  if (!text) return '';
  const marks = node.marks ?? [];
  const rPr: string[] = [];
  for (const m of marks) {
    if (m.type === 'strong' || m.type === 'bold') rPr.push('<w:b/>');
    else if (m.type === 'em' || m.type === 'italic') rPr.push('<w:i/>');
    else if (m.type === 'underline') rPr.push('<w:u w:val="single"/>');
    else if (m.type === 'strike' || m.type === 'strikethrough') rPr.push('<w:strike/>');
    else if (m.type === 'textStyle' && m.attrs) {
      if (typeof m.attrs.color === 'string') {
        const hex = m.attrs.color.replace(/^#/, '');
        if (/^[0-9a-fA-F]{6}$/.test(hex)) rPr.push(`<w:color w:val="${hex}"/>`);
      }
      if (typeof m.attrs.fontSize === 'number' && m.attrs.fontSize > 0) {
        rPr.push(`<w:sz w:val="${Math.round(m.attrs.fontSize * 2)}"/>`);
      }
    }
  }
  const rPrXml = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return `<w:r>${rPrXml}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function renderDocxParagraph(node: SynoNode): string {
  const headingLevel =
    typeof node.attrs?.headingLevel === 'number' && node.attrs.headingLevel > 0
      ? Math.min(6, Math.round(node.attrs.headingLevel))
      : 0;
  const pPr: string[] = [];
  if (headingLevel > 0) pPr.push(`<w:pStyle w:val="Heading${headingLevel}"/>`);
  const align = typeof node.attrs?.align === 'string' ? node.attrs.align : null;
  if (align === 'center' || align === 'right' || align === 'left') {
    pPr.push(`<w:jc w:val="${align}"/>`);
  } else if (align === 'justify') {
    pPr.push('<w:jc w:val="both"/>');
  }
  const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';

  const runs: string[] = [];
  const walkInline = (n: SynoNode) => {
    if (n.type === 'text') {
      runs.push(renderDocxRun(n));
    } else if (Array.isArray(n.content)) {
      for (const child of n.content) walkInline(child);
    }
  };
  walkInline(node);

  return `<w:p>${pPrXml}${runs.length ? runs.join('') : '<w:r><w:t></w:t></w:r>'}</w:p>`;
}

export async function convertOdocToDocx(buffer: Buffer): Promise<Buffer> {
  const parts = parseSynologyContainer(buffer);
  const contentRoot = (parts['@C_text/content'] as { data?: SynoNode } | undefined)?.data;
  const editAreas = findNodesByType(contentRoot, 'edit_area');
  const paragraphs = editAreas.length
    ? editAreas.flatMap((ea) => findNodesByType(ea, 'paragraph'))
    : findNodesByType(contentRoot, 'paragraph');

  const bodyXml =
    paragraphs.length > 0
      ? paragraphs.map(renderDocxParagraph).join('\n    ')
      : '<w:p><w:r><w:t></w:t></w:r></w:p>';

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
</w:styles>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ── .osheet -> .xlsx ─────────────────────────────────────────────────────────
function colIndexToLetter(index: number): string {
  let col = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

export async function convertOsheetToXlsx(buffer: Buffer): Promise<Buffer> {
  const parts = parseSynologyContainer(buffer);
  const index = (parts['@C_text/index'] ?? {}) as {
    order?: string[];
    sheets?: Record<string, { title?: string; deleted?: boolean }>;
  };

  const order = Array.isArray(index.order) && index.order.length > 0 ? index.order : ['sh_1'];
  const activeSheets = order
    .filter((id) => !index.sheets?.[id]?.deleted)
    .map((id, idx) => ({
      id,
      name: (index.sheets?.[id]?.title || `List${idx + 1}`).slice(0, 31).replace(/[\\/?*\[\]:]/g, '_'),
      data: (parts[`@C_text/${id}`] ?? {}) as {
        cells?: Record<string, Record<string, { v?: unknown; f?: string }>>;
      },
    }));

  if (activeSheets.length === 0) {
    activeSheets.push({ id: 'sh_1', name: 'List1', data: {} });
  }

  const zip = new JSZip();

  const sheetOverrides = activeSheets
    .map(
      (_, i) =>
        `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheetOverrides}
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const sheetTags = activeSheets
    .map((s, i) => `    <sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('\n');
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${sheetTags}
  </sheets>
</workbook>`
  );

  const relTags = activeSheets
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n');
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${relTags}
</Relationships>`
  );

  activeSheets.forEach((sheet, i) => {
    const cells = sheet.data.cells ?? {};
    const rowIndices = Object.keys(cells)
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);

    const rowsXml: string[] = [];
    for (const rIdx of rowIndices) {
      const rowObj = cells[String(rIdx)] ?? {};
      const colIndices = Object.keys(rowObj)
        .map(Number)
        .filter((n) => Number.isFinite(n))
        .sort((a, b) => a - b);

      const cellXml: string[] = [];
      for (const cIdx of colIndices) {
        const cell = rowObj[String(cIdx)];
        if (!cell) continue;
        const hasFormula = typeof cell.f === 'string' && cell.f.trim().length > 0;
        const hasValue = cell.v !== undefined && cell.v !== null && cell.v !== '';
        if (!hasFormula && !hasValue) continue;

        const ref = `${colIndexToLetter(cIdx)}${rIdx + 1}`;
        const fTag = hasFormula ? `<f>${escapeXml(cell.f!.replace(/^=/, ''))}</f>` : '';

        if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
          cellXml.push(`<c r="${ref}">${fTag}<v>${cell.v}</v></c>`);
        } else if (typeof cell.v === 'boolean') {
          cellXml.push(`<c r="${ref}" t="b">${fTag}<v>${cell.v ? 1 : 0}</v></c>`);
        } else if (hasValue) {
          cellXml.push(
            `<c r="${ref}" t="inlineStr">${fTag}<is><t xml:space="preserve">${escapeXml(String(cell.v))}</t></is></c>`
          );
        } else if (hasFormula) {
          cellXml.push(`<c r="${ref}">${fTag}</c>`);
        }
      }
      if (cellXml.length > 0) {
        rowsXml.push(`    <row r="${rIdx + 1}">${cellXml.join('')}</row>`);
      }
    }

    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
${rowsXml.join('\n')}
  </sheetData>
</worksheet>`
    );
  });

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ── .oslides -> .pptx ────────────────────────────────────────────────────────
function buildPptxTextShape(id: number, x: number, y: number, cx: number, cy: number, lines: string[], fontSizePt: number): string {
  const paras = (lines.length ? lines : [''])
    .map(
      (line) => `          <a:p>
            <a:r>
              <a:rPr lang="cs-CZ" sz="${Math.round(fontSizePt * 100)}"/>
              <a:t>${escapeXml(line)}</a:t>
            </a:r>
          </a:p>`
    )
    .join('\n');

  return `      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="${id}" name="Text ${id}"/>
          <p:cNvSpPr txBox="1"/>
          <p:nvPr/>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="${x}" y="${y}"/>
            <a:ext cx="${cx}" cy="${cy}"/>
          </a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:noFill/>
        </p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square"/>
          <a:lstStyle/>
${paras}
        </p:txBody>
      </p:sp>`;
}

export async function convertOslidesToPptx(buffer: Buffer): Promise<Buffer> {
  const parts = parseSynologyContainer(buffer);
  const contentRoot = (parts['@C_text/content'] as { data?: SynoNode } | undefined)?.data;
  const slideW = Number(contentRoot?.attrs?.cx ?? 960) || 960;
  const slideH = Number(contentRoot?.attrs?.cy ?? 540) || 540;
  const outCx = 12192000;
  const outCy = 6858000;
  const scaleX = outCx / slideW;
  const scaleY = outCy / slideH;

  const slides = findNodesByType(contentRoot, 'slide');
  const slideList = slides.length > 0 ? slides : [{ type: 'slide', content: [] }];

  const zip = new JSZip();

  const slideOverrides = slideList
    .map(
      (_, i) =>
        `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
${slideOverrides}
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  const sldIds = slideList
    .map((_, i) => `    <p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
    .join('\n');
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
                saveSubsetFonts="1">
  <p:sldMasterIdLst>
    <p:sldMasterId id="2147483648" r:id="rId1"/>
  </p:sldMasterIdLst>
  <p:sldIdLst>
${sldIds}
  </p:sldIdLst>
  <p:sldSz cx="${outCx}" cy="${outCy}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
  <p:defaultTextStyle/>
</p:presentation>`
  );

  const slideRels = slideList
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n');
  const nextRid = slideList.length + 2;
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${slideRels}
  <Relationship Id="rId${nextRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>
  <Relationship Id="rId${nextRid + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>
  <Relationship Id="rId${nextRid + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
  <Relationship Id="rId${nextRid + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>
</Relationships>`
  );

  zip.file(
    'ppt/presProps.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                  xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`
  );
  zip.file(
    'ppt/viewProps.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
          xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr>
  <p:slideViewPr><p:cSldViewPr><p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><a:origin x="0" y="0"/></p:cViewPr></p:cSldViewPr></p:slideViewPr>
</p:viewPr>`
  );
  zip.file(
    'ppt/tableStyles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`
  );
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst>
    <p:sldLayoutId id="2147483649" r:id="rId1"/>
  </p:sldLayoutIdLst>
  <p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>
</p:sldMaster>`
  );
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`
  );
  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
             type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`
  );
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`
  );
  zip.file(
    'ppt/theme/theme1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="SuperOffice">
  <a:themeElements>
    <a:clrScheme name="Office">
      <a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
      <a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1F2937"/></a:dk2>
      <a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>
      <a:accent1><a:srgbClr val="2563EB"/></a:accent1>
      <a:accent2><a:srgbClr val="4F46E5"/></a:accent2>
      <a:accent3><a:srgbClr val="10B981"/></a:accent3>
      <a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
      <a:accent5><a:srgbClr val="EF4444"/></a:accent5>
      <a:accent6><a:srgbClr val="6366F1"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink>
      <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Office">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Office">
      <a:fillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
      </a:effectStyleLst>
      <a:bgFillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
  <a:objectDefaults/>
  <a:extraClrSchemeLst/>
</a:theme>`
  );

  const shapeTypes = new Set([
    'title_slide_holder',
    'sub_title_slide_holder',
    'body_slide_holder',
    'text_box',
    'shape_box',
    'shape',
  ]);

  slideList.forEach((slide, sIdx) => {
    const shapes: string[] = [];
    let shapeId = 2;

    const walkSlide = (node: SynoNode | undefined) => {
      if (!node || typeof node !== 'object') return;
      if (node.type && shapeTypes.has(node.type)) {
        const paras = findNodesByType(node, 'paragraph').concat(findNodesByType(node, 'holder_paragraph'));
        const lines = paras.map((p) => collectPlainText(p)).filter((l) => l.length > 0);
        if (lines.length > 0) {
          const tf = (node.attrs?.transform ?? {}) as {
            left?: number;
            top?: number;
            width?: number;
            height?: number;
          };
          const x = Math.round(Math.max(0, Number(tf.left ?? 40)) * scaleX);
          const y = Math.round(Math.max(0, Number(tf.top ?? 60 + (shapeId - 2) * 90)) * scaleY);
          const cx = Math.round(Math.max(100, Number(tf.width ?? slideW - 80)) * scaleX);
          const cy = Math.round(Math.max(60, Number(tf.height ?? 120)) * scaleY);
          const fontSize = node.type === 'title_slide_holder' ? 32 : node.type === 'sub_title_slide_holder' ? 20 : 16;
          shapes.push(buildPptxTextShape(shapeId++, x, y, cx, cy, lines, fontSize));
        }
        return;
      }
      if (Array.isArray(node.content)) {
        for (const child of node.content) walkSlide(child);
      }
    };
    walkSlide(slide);

    zip.file(
      `ppt/slides/slide${sIdx + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
${shapes.join('\n')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`
    );
    zip.file(
      `ppt/slides/_rels/slide${sIdx + 1}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`
    );
  });

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function convertSynologyOfficeFile(
  buffer: Buffer,
  ext: SynologyExt
): Promise<{ buffer: Buffer; targetExt: ConvertedTargetExt }> {
  if (ext === 'odoc') {
    return { buffer: await convertOdocToDocx(buffer), targetExt: 'docx' };
  }
  if (ext === 'osheet') {
    return { buffer: await convertOsheetToXlsx(buffer), targetExt: 'xlsx' };
  }
  return { buffer: await convertOslidesToPptx(buffer), targetExt: 'pptx' };
}
