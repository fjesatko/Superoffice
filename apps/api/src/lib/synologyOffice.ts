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

function normalizeHex(color: unknown): string | null {
  if (typeof color !== 'string') return null;
  const hex = color.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return hex.toUpperCase();
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return hex
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  return null;
}

// ── Minimal BSON reader for unencrypted Synology Office containers ──────────
function readCString(buf: Buffer, offset: number): [string, number] {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) throw new Error('Neplatný BSON řetězec.');
  return [buf.toString('utf8', offset, end), end + 1];
}

function readBsonValue(buf: Buffer, type: number, offset: number): [unknown, number] {
  switch (type) {
    case 0x01:
      return [buf.readDoubleLE(offset), offset + 8];
    case 0x02: {
      const len = buf.readInt32LE(offset);
      const val = buf.toString('utf8', offset + 4, offset + 4 + Math.max(0, len - 1));
      return [val, offset + 4 + len];
    }
    case 0x03:
    case 0x04:
      return readBsonDocument(buf, offset);
    case 0x05: {
      const len = buf.readInt32LE(offset);
      const raw = buf.subarray(offset + 5, offset + 5 + len);
      return [raw, offset + 5 + len];
    }
    case 0x08:
      return [buf[offset] !== 0, offset + 1];
    case 0x09:
      return [Number(buf.readBigInt64LE(offset)), offset + 8];
    case 0x0a:
      return [null, offset];
    case 0x10:
      return [buf.readInt32LE(offset), offset + 4];
    case 0x11:
    case 0x12:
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
          // ignore non-JSON or uncompressed chunks
        }
      }
    }
  }

  return parts;
}

// ── Shared ProseMirror-like node & mark helpers ─────────────────────────────
interface SynoMark {
  _?: string;
  type?: string;
  value?: unknown;
  attrs?: Record<string, unknown>;
}

interface SynoNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: SynoMark[];
  content?: SynoNode[];
}

function getMarkKind(m: SynoMark): string {
  return String(m._ ?? m.type ?? '').toLowerCase();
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

interface ExtractedStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string | null;
  bgColor: string | null;
  fontSize: number | null;
  fontFamily: string | null;
}

function extractStyleFromMarks(marks: SynoMark[] = []): ExtractedStyle {
  const st: ExtractedStyle = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: null,
    bgColor: null,
    fontSize: null,
    fontFamily: null,
  };
  for (const m of marks) {
    const kind = getMarkKind(m);
    if (kind === 'strong' || kind === 'bold') st.bold = true;
    else if (kind === 'em' || kind === 'italic') st.italic = true;
    else if (kind === 'underline') st.underline = true;
    else if (kind === 'strike' || kind === 'strikethrough' || kind === 'line_through') st.strike = true;
    else if (kind === 'color' || kind === 'text_color') {
      st.color = normalizeHex(m.value ?? m.attrs?.color);
    } else if (kind === 'background' || kind === 'background_color' || kind === 'highlight') {
      st.bgColor = normalizeHex(m.value ?? m.attrs?.color);
    } else if (kind === 'font_size' || kind === 'fontsize') {
      const n = Number(m.value ?? m.attrs?.fontSize);
      if (Number.isFinite(n) && n > 0) st.fontSize = n;
    } else if (kind === 'font_family' || kind === 'fontfamily') {
      const f = m.value ?? m.attrs?.fontFamily;
      if (typeof f === 'string' && f.trim()) st.fontFamily = f.trim();
    } else if (kind === 'textstyle' && m.attrs) {
      if (m.attrs.color) st.color = normalizeHex(m.attrs.color);
      if (typeof m.attrs.fontSize === 'number' && m.attrs.fontSize > 0) st.fontSize = m.attrs.fontSize;
      if (typeof m.attrs.fontFamily === 'string' && m.attrs.fontFamily.trim()) {
        st.fontFamily = m.attrs.fontFamily.trim();
      }
    }
  }
  return st;
}

// ── .odoc -> .docx (with page setup, paragraph alignment/spacing, run styles) ─
function cmToTwips(cm: unknown, fallbackTwips: number): number {
  const n = Number(cm);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 566.929) : fallbackTwips;
}

function renderDocxRun(node: SynoNode): string {
  const text = node.text ?? '';
  if (!text) return '';
  const st = extractStyleFromMarks(node.marks);
  const rPr: string[] = [];
  if (st.fontFamily) {
    const f = escapeXml(st.fontFamily);
    rPr.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`);
  }
  if (st.bold) rPr.push('<w:b/>');
  if (st.italic) rPr.push('<w:i/>');
  if (st.underline) rPr.push('<w:u w:val="single"/>');
  if (st.strike) rPr.push('<w:strike/>');
  if (st.color) rPr.push(`<w:color w:val="${st.color}"/>`);
  if (st.bgColor) rPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${st.bgColor}"/>`);
  if (st.fontSize) {
    const halfPts = Math.round(st.fontSize * 2);
    rPr.push(`<w:sz w:val="${halfPts}"/><w:szCs w:val="${halfPts}"/>`);
  }
  const rPrXml = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return `<w:r>${rPrXml}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function renderDocxParagraph(node: SynoNode): string {
  const attrs = node.attrs ?? {};
  const headingLevel =
    typeof attrs.headingLevel === 'number' && attrs.headingLevel > 0
      ? Math.min(6, Math.round(attrs.headingLevel))
      : 0;

  const pPr: string[] = [];
  if (headingLevel > 0) pPr.push(`<w:pStyle w:val="Heading${headingLevel}"/>`);

  const align = String(attrs.textAlign ?? attrs.align ?? '').toLowerCase();
  if (align === 'center' || align === 'right' || align === 'left') {
    pPr.push(`<w:jc w:val="${align}"/>`);
  } else if (align === 'justify') {
    pPr.push('<w:jc w:val="both"/>');
  }

  const lineHeight = Number(attrs.lineHeight);
  if (Number.isFinite(lineHeight) && lineHeight > 0 && lineHeight <= 4) {
    pPr.push(`<w:spacing w:line="${Math.round(lineHeight * 240)}" w:lineRule="auto"/>`);
  }

  const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';

  const runs: string[] = [];
  const walkInline = (n: SynoNode) => {
    if (n.type === 'text') {
      runs.push(renderDocxRun(n));
    } else if (n.type === 'hard_break') {
      runs.push('<w:r><w:br/></w:r>');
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
  const pageSetup = (contentRoot?.attrs?.page_setup ?? {}) as Record<string, unknown>;
  const isLandscape = String(pageSetup.orientation ?? '').toLowerCase() === 'landscape';
  const pgW = isLandscape ? 16838 : 11906;
  const pgH = isLandscape ? 11906 : 16838;
  const mTop = cmToTwips(pageSetup.top, 1440);
  const mBottom = cmToTwips(pageSetup.bottom, 1440);
  const mLeft = cmToTwips(pageSetup.left, 1440);
  const mRight = cmToTwips(pageSetup.right, 1440);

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
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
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
      <w:pgSz w:w="${pgW}" w:h="${pgH}"${isLandscape ? ' w:orient="landscape"' : ''}/>
      <w:pgMar w:top="${mTop}" w:right="${mRight}" w:bottom="${mBottom}" w:left="${mLeft}"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ── .osheet -> .xlsx (with xl/styles.xml, fonts, fills, borders, alignments, col widths, merges)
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

interface SynoSheetStyleTable {
  styles?: number[][];
  fonts?: Array<{ n?: string; sz?: number; b?: boolean; i?: boolean; u?: boolean; s?: boolean; c?: string }>;
  fills?: Array<{ c?: string; bg?: string }>;
  borders?: Array<Record<string, { c?: string; s?: string }>>;
  alignments?: Array<{ h?: string; v?: string; w?: string }>;
  numberFormats?: Array<string | { f?: string; format?: string }>;
}

function buildXlsxStylesXml(styleTable: SynoSheetStyleTable | undefined): {
  xml: string;
  styleIndexMap: Map<number, number>;
} {
  const fontsRaw = styleTable?.fonts ?? [];
  const fillsRaw = styleTable?.fills ?? [];
  const bordersRaw = styleTable?.borders ?? [];
  const alignsRaw = styleTable?.alignments ?? [];
  const numFmtsRaw = styleTable?.numberFormats ?? [];
  const stylesRaw = styleTable?.styles ?? [];

  // Default font index 0
  const fontXmls: string[] = [
    '<font><sz val="10"/><name val="Calibri"/></font>',
    ...fontsRaw.map((f) => {
      const sz = typeof f.sz === 'number' && f.sz > 0 ? f.sz : 10;
      const name = escapeXml(f.n || 'Calibri');
      const colorHex = normalizeHex(f.c);
      return `<font>${f.b ? '<b/>' : ''}${f.i ? '<i/>' : ''}${f.u ? '<u/>' : ''}${f.s ? '<strike/>' : ''}<sz val="${sz}"/>${colorHex ? `<color rgb="FF${colorHex}"/>` : ''}<name val="${name}"/></font>`;
    }),
  ];

  // Fills 0 (none) and 1 (gray125) are mandatory in OOXML
  const fillXmls: string[] = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    ...fillsRaw.map((fill) => {
      const hex = normalizeHex(fill.bg ?? fill.c);
      return hex
        ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex}"/><bgColor indexed="64"/></patternFill></fill>`
        : '<fill><patternFill patternType="none"/></fill>';
    }),
  ];

  // Border 0 (empty) is mandatory
  const mapBorderSide = (tag: string, side?: { c?: string; s?: string }) => {
    if (!side || !side.s) return `<${tag}/>`;
    const color = normalizeHex(side.c) ?? '000000';
    const style = side.s === 'double' ? 'double' : side.s === 'thick' ? 'medium' : 'thin';
    return `<${tag} style="${style}"><color rgb="FF${color}"/></${tag}>`;
  };
  const borderXmls: string[] = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    ...bordersRaw.map((b) => {
      return `<border>${mapBorderSide('left', b.l)}${mapBorderSide('right', b.r)}${mapBorderSide('top', b.t)}${mapBorderSide('bottom', b.b)}<diagonal/></border>`;
    }),
  ];

  // Custom number formats start at id 164
  const numFmtXmls: string[] = [];
  numFmtsRaw.forEach((nf, i) => {
    const code = typeof nf === 'string' ? nf : nf.f ?? nf.format ?? '';
    if (code) numFmtXmls.push(`<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`);
  });

  // cellXfs: index 0 is default
  const cellXfXmls: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const styleIndexMap = new Map<number, number>();

  stylesRaw.forEach((tuple, idx) => {
    const numFmtIdx = Number(tuple?.[0] ?? 0);
    const fontIdx = Number(tuple?.[1] ?? 0);
    const fillIdx = Number(tuple?.[2] ?? 0);
    const alignIdx = Number(tuple?.[3] ?? 0);
    const borderIdx = Number(tuple?.[4] ?? 0);

    const numFmtId = numFmtIdx > 0 && numFmtIdx <= numFmtsRaw.length ? 164 + numFmtIdx - 1 : 0;
    const fontId = fontIdx > 0 && fontIdx <= fontsRaw.length ? fontIdx : 0;
    const fillId = fillIdx > 0 && fillIdx <= fillsRaw.length ? fillIdx + 1 : 0;
    const borderId = borderIdx > 0 && borderIdx <= bordersRaw.length ? borderIdx : 0;

    const align = alignIdx > 0 && alignIdx <= alignsRaw.length ? alignsRaw[alignIdx - 1] : null;
    const alignAttrs: string[] = [];
    if (align?.h && ['left', 'center', 'right', 'justify'].includes(align.h)) {
      alignAttrs.push(`horizontal="${align.h}"`);
    }
    if (align?.v && ['top', 'center', 'bottom'].includes(align.v)) {
      alignAttrs.push(`vertical="${align.v}"`);
    }
    if (align?.w === 'wrap') {
      alignAttrs.push('wrapText="1"');
    }

    const xfInner = alignAttrs.length > 0 ? `<alignment ${alignAttrs.join(' ')}/>` : '';
    const applyAttrs =
      `${numFmtId > 0 ? ' applyNumberFormat="1"' : ''}` +
      `${fontId > 0 ? ' applyFont="1"' : ''}` +
      `${fillId > 0 ? ' applyFill="1"' : ''}` +
      `${borderId > 0 ? ' applyBorder="1"' : ''}` +
      `${alignAttrs.length > 0 ? ' applyAlignment="1"' : ''}`;

    const xfIndex = cellXfXmls.length;
    cellXfXmls.push(
      xfInner
        ? `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${applyAttrs}>${xfInner}</xf>`
        : `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${applyAttrs}/>`
    );
    // Synology cell.s is 1-based into styles[]
    styleIndexMap.set(idx + 1, xfIndex);
  });

  const numFmtsSection =
    numFmtXmls.length > 0 ? `<numFmts count="${numFmtXmls.length}">${numFmtXmls.join('')}</numFmts>` : '';

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${numFmtsSection}
  <fonts count="${fontXmls.length}">${fontXmls.join('')}</fonts>
  <fills count="${fillXmls.length}">${fillXmls.join('')}</fills>
  <borders count="${borderXmls.length}">${borderXmls.join('')}</borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${cellXfXmls.length}">${cellXfXmls.join('')}</cellXfs>
</styleSheet>`;

  return { xml, styleIndexMap };
}

export async function convertOsheetToXlsx(buffer: Buffer): Promise<Buffer> {
  const parts = parseSynologyContainer(buffer);
  const styleTable = parts['@C_text/style'] as SynoSheetStyleTable | undefined;
  const { xml: stylesXml, styleIndexMap } = buildXlsxStylesXml(styleTable);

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
        cells?: Record<string, Record<string, { v?: unknown; f?: string; s?: number }>>;
        colSpans?: Array<{ start?: number; end?: number; w?: number }>;
        rowSpans?: Array<{ start?: number; end?: number; h?: number }>;
        mergeCells?: Array<{ r1?: number; c1?: number; r2?: number; c2?: number }>;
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
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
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
  <Relationship Id="rId${activeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file('xl/styles.xml', stylesXml);

  activeSheets.forEach((sheet, i) => {
    // Column widths from colSpans
    const colSpans = Array.isArray(sheet.data.colSpans) ? sheet.data.colSpans : [];
    const colsXml = colSpans
      .filter((cs) => typeof cs.start === 'number' && typeof cs.end === 'number' && typeof cs.w === 'number' && cs.w > 0)
      .map((cs) => {
        const widthChars = Math.min(255, Math.max(4, Math.round((cs.w! / 7.5) * 100) / 100));
        return `    <col min="${cs.start!}" max="${cs.end!}" width="${widthChars}" customWidth="1"/>`;
      });

    // Optional row heights from rowSpans
    const rowHeightMap = new Map<number, number>();
    const rowSpans = Array.isArray(sheet.data.rowSpans) ? sheet.data.rowSpans : [];
    for (const rs of rowSpans) {
      if (typeof rs.start === 'number' && typeof rs.end === 'number' && typeof rs.h === 'number' && rs.h > 0) {
        const pt = Math.round(rs.h * 0.75 * 10) / 10;
        for (let r = rs.start; r <= rs.end; r++) rowHeightMap.set(r, pt);
      }
    }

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
        const xfIdx = typeof cell.s === 'number' ? styleIndexMap.get(cell.s) : undefined;
        if (!hasFormula && !hasValue && !xfIdx) continue;

        const ref = `${colIndexToLetter(cIdx)}${rIdx + 1}`;
        const sAttr = xfIdx !== undefined ? ` s="${xfIdx}"` : '';
        const fTag = hasFormula ? `<f>${escapeXml(cell.f!.replace(/^=/, ''))}</f>` : '';

        if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
          cellXml.push(`<c r="${ref}"${sAttr}>${fTag}<v>${cell.v}</v></c>`);
        } else if (typeof cell.v === 'boolean') {
          cellXml.push(`<c r="${ref}"${sAttr} t="b">${fTag}<v>${cell.v ? 1 : 0}</v></c>`);
        } else if (hasValue) {
          cellXml.push(
            `<c r="${ref}"${sAttr} t="inlineStr">${fTag}<is><t xml:space="preserve">${escapeXml(String(cell.v))}</t></is></c>`
          );
        } else if (hasFormula) {
          cellXml.push(`<c r="${ref}"${sAttr}>${fTag}</c>`);
        } else if (xfIdx !== undefined) {
          cellXml.push(`<c r="${ref}"${sAttr}/>`);
        }
      }
      if (cellXml.length > 0) {
        const ht = rowHeightMap.get(rIdx + 1);
        const htAttr = ht ? ` ht="${ht}" customHeight="1"` : '';
        rowsXml.push(`    <row r="${rIdx + 1}"${htAttr}>${cellXml.join('')}</row>`);
      }
    }

    const merges = Array.isArray(sheet.data.mergeCells) ? sheet.data.mergeCells : [];
    const mergeXmls = merges
      .filter((m) => [m.r1, m.c1, m.r2, m.c2].every((v) => typeof v === 'number'))
      .map((m) => `    <mergeCell ref="${colIndexToLetter(m.c1!)}${m.r1! + 1}:${colIndexToLetter(m.c2!)}${m.r2! + 1}"/>`);

    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${colsXml.length ? `  <cols>\n${colsXml.join('\n')}\n  </cols>\n` : ''}  <sheetData>
${rowsXml.join('\n')}
  </sheetData>
${mergeXmls.length ? `  <mergeCells count="${mergeXmls.length}">\n${mergeXmls.join('\n')}\n  </mergeCells>\n` : ''}</worksheet>`
    );
  });

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ── .oslides -> .pptx (with rich text runs, fonts, colors, sizes, alignment) ─
function buildPptxParagraph(p: SynoNode, defaultFontSizePt: number): string {
  const attrs = p.attrs ?? {};
  const alignRaw = String(attrs.textAlign ?? '').toLowerCase();
  const algnAttr =
    alignRaw === 'center'
      ? ' algn="ctr"'
      : alignRaw === 'right'
      ? ' algn="r"'
      : alignRaw === 'justify'
      ? ' algn="just"'
      : ' algn="l"';
  const lvl =
    typeof attrs.listLevel === 'number' && attrs.listLevel > 0
      ? Math.min(8, Math.round(attrs.listLevel) - 1)
      : 0;
  const lvlAttr = lvl > 0 ? ` lvl="${lvl}"` : '';

  const fallbackStyle = extractStyleFromMarks(Array.isArray(attrs.textMarks) ? (attrs.textMarks as SynoMark[]) : []);

  const runs: string[] = [];
  const walkRuns = (n: SynoNode) => {
    if (n.type === 'text' && typeof n.text === 'string' && n.text.length > 0) {
      const own = extractStyleFromMarks(n.marks);
      const bold = own.bold || fallbackStyle.bold;
      const italic = own.italic || fallbackStyle.italic;
      const underline = own.underline || fallbackStyle.underline;
      const strike = own.strike || fallbackStyle.strike;
      const szPt = own.fontSize ?? fallbackStyle.fontSize ?? defaultFontSizePt;
      const color = own.color ?? fallbackStyle.color;
      const fontFamily = own.fontFamily ?? fallbackStyle.fontFamily;

      const rPrAttrs =
        `lang="cs-CZ" sz="${Math.round(szPt * 100)}"` +
        `${bold ? ' b="1"' : ''}` +
        `${italic ? ' i="1"' : ''}` +
        `${underline ? ' u="sng"' : ''}` +
        `${strike ? ' strike="sngStrike"' : ''}`;

      const rPrChildren =
        `${color ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` : ''}` +
        `${fontFamily ? `<a:latin typeface="${escapeXml(fontFamily)}"/>` : ''}`;

      runs.push(
        `            <a:r>
              <a:rPr ${rPrAttrs}>${rPrChildren}</a:rPr>
              <a:t>${escapeXml(n.text)}</a:t>
            </a:r>`
      );
    } else if (Array.isArray(n.content)) {
      for (const child of n.content) walkRuns(child);
    }
  };
  walkRuns(p);

  if (runs.length === 0) return '';
  return `          <a:p>
            <a:pPr${algnAttr}${lvlAttr}/>
${runs.join('\n')}
          </a:p>`;
}

function buildPptxTextShape(
  id: number,
  x: number,
  y: number,
  cx: number,
  cy: number,
  paragraphs: SynoNode[],
  defaultFontSizePt: number
): string {
  const parasXml = paragraphs.map((p) => buildPptxParagraph(p, defaultFontSizePt)).filter(Boolean);
  if (parasXml.length === 0) return '';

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
${parasXml.join('\n')}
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
        if (paras.length > 0) {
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
          const defaultFontSize =
            node.type === 'title_slide_holder' ? 32 : node.type === 'sub_title_slide_holder' ? 20 : 16;
          const shapeXml = buildPptxTextShape(shapeId, x, y, cx, cy, paras, defaultFontSize);
          if (shapeXml) {
            shapes.push(shapeXml);
            shapeId++;
          }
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
