/**
 * Client-side multi-format document builder & exporter for TutorMina AI Insights.
 *
 * Generates genuine, standards-compliant files right in the browser without external dependencies:
 *  - Word (.docx): OpenXML WordprocessingML ZIP package (opens natively in MS Word, Google Docs, Pages, LibreOffice)
 *  - PDF  (.pdf) : Multi-page PDF 1.4 document with Helvetica/Helvetica-Bold, WinAnsi encoding, word-wrap & pagination
 *  - JPEG (.jpg) : High-resolution (2x Retina) rendered document sheet via HTML5 Canvas
 */

export type ExportFormat = 'docx' | 'pdf' | 'jpeg';

export interface EditableDocumentPayload {
  title: string;
  sourceLabel?: string;
  summary?: string | null;
  keyPoints?: string[];
  insights?: string[];
  keyTopics?: string[];
  content?: string | null;
  includeAiSections?: boolean;
}

export const EXPORT_FORMAT_META: Record<
  ExportFormat,
  { label: string; shortLabel: string; ext: string; mime: string }
> = {
  docx: {
    label: 'Word (.docx)',
    shortLabel: 'Word',
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  pdf: {
    label: 'PDF (.pdf)',
    shortLabel: 'PDF',
    ext: '.pdf',
    mime: 'application/pdf',
  },
  jpeg: {
    label: 'JPEG (.jpg)',
    shortLabel: 'JPEG',
    ext: '.jpg',
    mime: 'image/jpeg',
  },
};

function sanitiseFilename(raw: string): string {
  const cleaned = raw.trim().replace(/[/\\?%*:|"<>]+/g, '-').replace(/\s+/g, ' ');
  return cleaned || 'TutorMina-AI-Document';
}

// ============================================================================
// Structured section model shared across DOCX, PDF, and JPEG builders
// ============================================================================

interface DocBlock {
  kind: 'heading' | 'paragraph' | 'bullet' | 'numbered';
  text: string;
  index?: number;
}

function buildDocumentBlocks(doc: EditableDocumentPayload): {
  title: string;
  subtitle: string;
  blocks: DocBlock[];
} {
  const title = doc.title.trim() || 'TutorMina AI Document';
  const dateStr = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const subtitleParts = ['TutorMina AI Insights', doc.sourceLabel?.trim(), dateStr].filter(Boolean);
  const subtitle = subtitleParts.join('  •  ');

  const includeAi = doc.includeAiSections !== false;
  const blocks: DocBlock[] = [];

  if (includeAi && doc.summary?.trim()) {
    blocks.push({ kind: 'heading', text: 'Summary' });
    for (const para of doc.summary.trim().split(/\n+/)) {
      if (para.trim()) blocks.push({ kind: 'paragraph', text: para.trim() });
    }
  }

  if (includeAi && doc.keyPoints && doc.keyPoints.some((p) => p.trim())) {
    blocks.push({ kind: 'heading', text: 'Key Points' });
    for (const pt of doc.keyPoints) {
      if (pt.trim()) blocks.push({ kind: 'bullet', text: pt.trim() });
    }
  }

  if (includeAi && doc.insights && doc.insights.some((i) => i.trim())) {
    blocks.push({ kind: 'heading', text: 'AI Insights' });
    let idx = 1;
    for (const ins of doc.insights) {
      if (ins.trim()) {
        blocks.push({ kind: 'numbered', text: ins.trim(), index: idx });
        idx += 1;
      }
    }
  }

  if (includeAi && doc.keyTopics && doc.keyTopics.some((t) => t.trim())) {
    blocks.push({ kind: 'heading', text: 'Key Topics' });
    blocks.push({
      kind: 'paragraph',
      text: doc.keyTopics.map((t) => t.trim()).filter(Boolean).join('  •  '),
    });
  }

  if (doc.content?.trim()) {
    if (blocks.length > 0) {
      blocks.push({ kind: 'heading', text: 'Document Content' });
    }
    const lines = doc.content.replace(/\r\n/g, '\n').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^#{1,3}\s+/.test(trimmed)) {
        blocks.push({ kind: 'heading', text: trimmed.replace(/^#{1,3}\s+/, '') });
      } else if (/^[-*•]\s+/.test(trimmed)) {
        blocks.push({ kind: 'bullet', text: trimmed.replace(/^[-*•]\s+/, '') });
      } else {
        blocks.push({ kind: 'paragraph', text: line });
      }
    }
  }

  if (blocks.length === 0) {
    blocks.push({ kind: 'paragraph', text: '(Empty document)' });
  }

  return { title, subtitle, blocks };
}

// ============================================================================
// 1. WORD (.docx) — Genuine OpenXML ZIP Builder (PKZIP STORE + CRC32)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: { name: string; data: Uint8Array }[]): Blob {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true);         // Version needed (2.0)
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // Compression: 0 (STORE)
    lv.setUint16(10, 0, true);         // Mod time
    lv.setUint16(12, 0x5921, true);    // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, data);

    // Central directory file header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);         // Version made by
    cv.setUint16(6, 20, true);         // Version needed
    cv.setUint16(8, 0x0800, true);     // UTF-8 filename flag
    cv.setUint16(10, 0, true);         // Compression: 0 (STORE)
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5921, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, eocd] as BlobPart[], {
    type: EXPORT_FORMAT_META.docx.mime,
  });
}

function escapeXml(str: string): string {
  // Strip XML-illegal control characters (except \t, \n, \r)
  // eslint-disable-next-line no-control-regex
  const safe = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildDocxBlob(doc: EditableDocumentPayload): Blob {
  const { title, subtitle, blocks } = buildDocumentBlocks(doc);
  const enc = new TextEncoder();

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:color w:val="151E17"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:pPr><w:spacing w:before="0" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1F3F28"/><w:sz w:val="40"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:pPr>
      <w:pBdr><w:bottom w:val="single" w:sz="6" w:space="8" w:color="D5D2C8"/></w:pBdr>
      <w:spacing w:after="240"/>
    </w:pPr>
    <w:rPr><w:color w:val="454E46"/><w:sz w:val="18"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:keepNext/><w:spacing w:before="260" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="265336"/><w:sz w:val="28"/></w:rPr>
  </w:style>
</w:styles>`;

  const paragraphsXml: string[] = [
    `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(title)}</w:t></w:r></w:p>`,
    `<w:p><w:pPr><w:pStyle w:val="Subtitle"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(subtitle)}</w:t></w:r></w:p>`,
  ];

  for (const b of blocks) {
    if (b.kind === 'heading') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(b.text)}</w:t></w:r></w:p>`
      );
    } else if (b.kind === 'bullet') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="265336"/></w:rPr><w:t xml:space="preserve">•  </w:t></w:r><w:r><w:t xml:space="preserve">${escapeXml(b.text)}</w:t></w:r></w:p>`
      );
    } else if (b.kind === 'numbered') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="C03B0E"/></w:rPr><w:t xml:space="preserve">${b.index ?? 1}.  </w:t></w:r><w:r><w:t xml:space="preserve">${escapeXml(b.text)}</w:t></w:r></w:p>`
      );
    } else {
      paragraphsXml.push(
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(b.text)}</w:t></w:r></w:p>`
      );
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1296" w:right="1296" w:bottom="1296" w:left="1296"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildStoreZip([
    { name: '[Content_Types].xml', data: enc.encode(contentTypesXml) },
    { name: '_rels/.rels', data: enc.encode(rootRelsXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRelsXml) },
    { name: 'word/styles.xml', data: enc.encode(stylesXml) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
  ]);
}

// ============================================================================
// 2. PDF (.pdf) — Multi-Page PDF 1.4 Generator (Helvetica + WinAnsiEncoding)
// ============================================================================

const WIN_ANSI_EXTRA: Record<number, number> = {
  0x20ac: 128, // €
  0x201a: 130, // ‚
  0x0192: 131, // ƒ
  0x201e: 132, // „
  0x2026: 133, // …
  0x2020: 134, // †
  0x2021: 135, // ‡
  0x02c6: 136, // ˆ
  0x2030: 137, // ‰
  0x0160: 138, // Š
  0x2039: 139, // ‹
  0x0152: 140, // Œ
  0x017d: 142, // Ž
  0x2018: 145, // ‘
  0x2019: 146, // ’
  0x201c: 147, // “
  0x201d: 148, // ”
  0x2022: 149, // •
  0x2013: 150, // –
  0x2014: 151, // —
  0x02dc: 152, // ˜
  0x2122: 153, // ™
  0x0161: 154, // š
  0x203a: 155, // ›
  0x0153: 156, // œ
  0x017e: 158, // ž
  0x0178: 159, // Ÿ
};

function toPdfLiteral(text: string): string {
  // Normalize common Unicode arrows/math symbols into WinAnsi-compatible text
  const normalized = text
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≠/g, '!=')
    .replace(/\t/g, '    ');

  let out = '(';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    let byte = 63; // '?'
    if (code >= 32 && code <= 126) {
      byte = code;
    } else if (code >= 160 && code <= 255) {
      byte = code;
    } else if (WIN_ANSI_EXTRA[code] !== undefined) {
      byte = WIN_ANSI_EXTRA[code];
    }

    if (byte === 40 || byte === 41 || byte === 92) {
      // Escape '(', ')', '\'
      out += '\\' + String.fromCharCode(byte);
    } else if (byte >= 32 && byte <= 126) {
      out += String.fromCharCode(byte);
    } else {
      out += '\\' + byte.toString(8).padStart(3, '0');
    }
  }
  out += ')';
  return out;
}

function estimateCharWidth(ch: string, bold: boolean): number {
  if ('ilI.,:;\'!| '.includes(ch)) return bold ? 0.31 : 0.28;
  if ('mwMW@%'.includes(ch)) return bold ? 0.84 : 0.8;
  if (ch >= 'A' && ch <= 'Z') return bold ? 0.68 : 0.64;
  return bold ? 0.56 : 0.52;
}

function wrapPdfLines(text: string, fontSize: number, maxWidthPt: number, bold = false): string[] {
  const words = text.split(/(\s+)/);
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;

  const measure = (s: string) => {
    let total = 0;
    for (let i = 0; i < s.length; i++) total += estimateCharWidth(s[i], bold) * fontSize;
    return total;
  };

  for (const token of words) {
    if (!token) continue;
    const w = measure(token);
    if (current && currentWidth + w > maxWidthPt) {
      lines.push(current.trimEnd());
      const trimmedToken = token.trimStart();
      if (measure(trimmedToken) > maxWidthPt) {
        // Hard-break very long unbroken strings (e.g. URLs)
        let chunk = '';
        for (const ch of trimmedToken) {
          if (measure(chunk + ch) > maxWidthPt && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
        currentWidth = measure(chunk);
      } else {
        current = trimmedToken;
        currentWidth = measure(trimmedToken);
      }
    } else {
      current += token;
      currentWidth += w;
    }
  }
  if (current.trimEnd()) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [''];
}

function buildPdfBlob(doc: EditableDocumentPayload): Blob {
  const { title, subtitle, blocks } = buildDocumentBlocks(doc);

  const PAGE_W = 595.28; // A4 width (pt)
  const PAGE_H = 841.89; // A4 height (pt)
  const MARGIN_X = 52;
  const TOP_Y = PAGE_H - 56;
  const BOTTOM_Y = 56;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const pageStreams: string[][] = [[]];
  let y = TOP_Y;

  const ensureSpace = (neededPt: number) => {
    if (y - neededPt < BOTTOM_Y) {
      pageStreams.push([]);
      y = TOP_Y;
    }
  };

  const currentStream = () => pageStreams[pageStreams.length - 1];

  // Top TutorMina Forest Green Accent Bar on Page 1
  currentStream().push('0.149 0.325 0.212 rg');
  currentStream().push(`${MARGIN_X} ${y - 4} ${CONTENT_W.toFixed(2)} 4 re f`);
  y -= 24;

  // Title
  const titleLines = wrapPdfLines(title, 20, CONTENT_W, true);
  for (const line of titleLines) {
    ensureSpace(26);
    currentStream().push(
      `BT /F2 20 Tf 0.122 0.247 0.157 rg ${MARGIN_X} ${y.toFixed(2)} Td ${toPdfLiteral(line)} Tj ET`
    );
    y -= 25;
  }

  // Subtitle
  y -= 2;
  const subLines = wrapPdfLines(subtitle, 9.5, CONTENT_W, false);
  for (const line of subLines) {
    ensureSpace(14);
    currentStream().push(
      `BT /F1 9.5 Tf 0.271 0.306 0.275 rg ${MARGIN_X} ${y.toFixed(2)} Td ${toPdfLiteral(line)} Tj ET`
    );
    y -= 14;
  }

  // Divider rule
  y -= 4;
  currentStream().push('0.835 0.824 0.784 RG 0.75 w');
  currentStream().push(`${MARGIN_X} ${y.toFixed(2)} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${y.toFixed(2)} l S`);
  y -= 18;

  // Body blocks
  for (const b of blocks) {
    if (b.kind === 'heading') {
      y -= 6;
      const lines = wrapPdfLines(b.text, 13, CONTENT_W, true);
      ensureSpace(lines.length * 18 + 14);
      for (const line of lines) {
        currentStream().push(
          `BT /F2 13 Tf 0.149 0.325 0.212 rg ${MARGIN_X} ${y.toFixed(2)} Td ${toPdfLiteral(line)} Tj ET`
        );
        y -= 17;
      }
      y -= 3;
    } else if (b.kind === 'bullet' || b.kind === 'numbered') {
      const prefix = b.kind === 'bullet' ? '• ' : `${b.index ?? 1}. `;
      const indent = 16;
      const lines = wrapPdfLines(b.text, 10.5, CONTENT_W - indent, false);
      for (let i = 0; i < lines.length; i++) {
        ensureSpace(15);
        if (i === 0) {
          const rColor = b.kind === 'numbered' ? '0.753 0.231 0.055' : '0.149 0.325 0.212';
          currentStream().push(
            `BT /F2 10.5 Tf ${rColor} rg ${MARGIN_X} ${y.toFixed(2)} Td ${toPdfLiteral(prefix)} Tj ET`
          );
        }
        currentStream().push(
          `BT /F1 10.5 Tf 0.082 0.118 0.090 rg ${MARGIN_X + indent} ${y.toFixed(2)} Td ${toPdfLiteral(lines[i])} Tj ET`
        );
        y -= 15;
      }
      y -= 4;
    } else {
      const lines = wrapPdfLines(b.text, 10.5, CONTENT_W, false);
      for (const line of lines) {
        ensureSpace(15);
        currentStream().push(
          `BT /F1 10.5 Tf 0.082 0.118 0.090 rg ${MARGIN_X} ${y.toFixed(2)} Td ${toPdfLiteral(line)} Tj ET`
        );
        y -= 15;
      }
      y -= 6;
    }
  }

  // Page footers ("TutorMina • Page i of N")
  const totalPages = pageStreams.length;
  for (let p = 0; p < totalPages; p++) {
    const footer = `TutorMina  •  Page ${p + 1} of ${totalPages}`;
    pageStreams[p].push(
      `BT /F1 8.5 Tf 0.443 0.475 0.443 rg ${MARGIN_X} 28 Td ${toPdfLiteral(footer)} Tj ET`
    );
  }

  // Assemble PDF objects:
  // 1: Catalog, 2: Pages, 3: Font Helvetica (/F1), 4: Font Helvetica-Bold (/F2)
  // Then for each page p: Page object (5 + 2*p) and Contents stream (6 + 2*p)
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  objects.push('<< /Type /Catalog /Pages 2 0 R >>'); // obj 1
  objects.push(''); // placeholder for obj 2 (Pages)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // obj 3
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // obj 4

  for (let p = 0; p < totalPages; p++) {
    const pageObjNum = 5 + p * 2;
    const contentObjNum = pageObjNum + 1;
    pageObjNums.push(pageObjNum);

    const streamBody = pageStreams[p].join('\n');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    );
    objects.push(`<< /Length ${streamBody.length} >>\nstream\n${streamBody}\nendstream`);
  }

  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${totalPages} >>`;

  // Encode using single-byte Latin1 so byte offsets in xref are 100% exact
  let pdfText = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdfText.length);
    pdfText += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = pdfText.length;
  pdfText += `xref\n0 ${objects.length + 1}\n`;
  pdfText += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfText += `${offsets[i].toString().padStart(10, '0')} 00000 n \n`;
  }
  pdfText += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdfText.length);
  for (let i = 0; i < pdfText.length; i++) {
    bytes[i] = pdfText.charCodeAt(i) & 0xff;
  }

  return new Blob([bytes], { type: EXPORT_FORMAT_META.pdf.mime });
}

// ============================================================================
// 3. JPEG (.jpg) — High-Resolution Rendered Document Sheet via HTML5 Canvas
// ============================================================================

function wrapCanvasLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const tokens = text.split(/(\s+)/);
  const lines: string[] = [];
  let current = '';

  for (const token of tokens) {
    if (!token) continue;
    const candidate = current + token;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current.trimEnd());
      const trimmed = token.trimStart();
      if (ctx.measureText(trimmed).width > maxWidth) {
        let chunk = '';
        for (const ch of trimmed) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = trimmed;
      }
    } else {
      current = candidate;
    }
  }
  if (current.trimEnd()) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [''];
}

async function buildJpegBlob(doc: EditableDocumentPayload): Promise<Blob> {
  const { title, subtitle, blocks } = buildDocumentBlocks(doc);

  const LOGICAL_W = 920;
  const PAD_X = 64;
  const CONTENT_W = LOGICAL_W - PAD_X * 2;
  const MAX_CANVAS_H = 14000; // Safe across Chrome, Edge, Safari, Firefox

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context is not available in this browser.');

  interface DrawOp {
    type: 'title' | 'subtitle' | 'rule' | 'heading' | 'line' | 'truncated';
    text?: string;
    prefix?: string;
    prefixColor?: string;
    indent?: number;
    y: number;
  }

  const ops: DrawOp[] = [];
  let y = 110; // Space after top header banner

  mctx.font = '700 30px "Wix Madefor Display", "Segoe UI", Arial, sans-serif';
  for (const line of wrapCanvasLines(mctx, title, CONTENT_W)) {
    ops.push({ type: 'title', text: line, y });
    y += 38;
  }

  y += 4;
  mctx.font = '500 14px "Instrument Sans", "Segoe UI", Arial, sans-serif';
  for (const line of wrapCanvasLines(mctx, subtitle, CONTENT_W)) {
    ops.push({ type: 'subtitle', text: line, y });
    y += 22;
  }

  y += 10;
  ops.push({ type: 'rule', y });
  y += 26;

  let truncated = false;
  for (const b of blocks) {
    if (y > MAX_CANVAS_H - 140) {
      truncated = true;
      break;
    }
    if (b.kind === 'heading') {
      y += 10;
      mctx.font = '700 20px "Wix Madefor Display", "Segoe UI", Arial, sans-serif';
      for (const line of wrapCanvasLines(mctx, b.text, CONTENT_W)) {
        ops.push({ type: 'heading', text: line, y });
        y += 28;
      }
      y += 4;
    } else if (b.kind === 'bullet' || b.kind === 'numbered') {
      const indent = 24;
      const prefix = b.kind === 'bullet' ? '•' : `${b.index ?? 1}.`;
      const prefixColor = b.kind === 'numbered' ? '#C03B0E' : '#265336';
      mctx.font = '400 16px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      const lines = wrapCanvasLines(mctx, b.text, CONTENT_W - indent);
      lines.forEach((line, idx) => {
        ops.push({
          type: 'line',
          text: line,
          prefix: idx === 0 ? prefix : undefined,
          prefixColor,
          indent,
          y,
        });
        y += 24;
      });
      y += 6;
    } else {
      mctx.font = '400 16px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      for (const line of wrapCanvasLines(mctx, b.text, CONTENT_W)) {
        if (y > MAX_CANVAS_H - 120) {
          truncated = true;
          break;
        }
        ops.push({ type: 'line', text: line, indent: 0, y });
        y += 24;
      }
      y += 10;
    }
  }

  if (truncated) {
    ops.push({
      type: 'truncated',
      text: '[Document preview image reached maximum height — export as Word or PDF for full multi-page length]',
      y,
    });
    y += 30;
  }

  const totalHeight = Math.min(MAX_CANVAS_H, Math.max(540, y + 64));
  const scale = totalHeight * 2 <= 16384 ? 2 : 1.25;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(LOGICAL_W * scale);
  canvas.height = Math.round(totalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas for JPEG export.');

  ctx.scale(scale, scale);

  // Outer warm parchment frame + crisp white document sheet
  ctx.fillStyle = '#F4F1EA';
  ctx.fillRect(0, 0, LOGICAL_W, totalHeight);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(24, 24, LOGICAL_W - 48, totalHeight - 48);
  ctx.strokeStyle = '#D5D2C8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 24, LOGICAL_W - 48, totalHeight - 48);

  // Top TutorMina Forest Green header strip
  ctx.fillStyle = '#1F3F28';
  ctx.fillRect(24, 24, LOGICAL_W - 48, 44);
  ctx.fillStyle = '#E75526';
  ctx.fillRect(24, 64, LOGICAL_W - 48, 4);

  ctx.font = '700 14px "Wix Madefor Display", "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.fillText('TutorMina  •  AI Insights Document', PAD_X, 46);

  ctx.textBaseline = 'top';
  for (const op of ops) {
    if (op.type === 'title' && op.text) {
      ctx.font = '700 30px "Wix Madefor Display", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#151E17';
      ctx.fillText(op.text, PAD_X, op.y);
    } else if (op.type === 'subtitle' && op.text) {
      ctx.font = '500 14px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#454E46';
      ctx.fillText(op.text, PAD_X, op.y);
    } else if (op.type === 'rule') {
      ctx.strokeStyle = '#D5D2C8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD_X, op.y);
      ctx.lineTo(LOGICAL_W - PAD_X, op.y);
      ctx.stroke();
    } else if (op.type === 'heading' && op.text) {
      ctx.font = '700 20px "Wix Madefor Display", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#265336';
      ctx.fillText(op.text, PAD_X, op.y);
    } else if (op.type === 'line' && op.text !== undefined) {
      if (op.prefix) {
        ctx.font = '700 16px "Instrument Sans", "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = op.prefixColor || '#265336';
        ctx.fillText(op.prefix, PAD_X, op.y);
      }
      ctx.font = '400 16px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#151E17';
      ctx.fillText(op.text, PAD_X + (op.indent ?? 0), op.y);
    } else if (op.type === 'truncated' && op.text) {
      ctx.font = 'italic 14px "Instrument Sans", "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = '#C03B0E';
      ctx.fillText(op.text, PAD_X, op.y);
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode JPEG image.'));
      },
      EXPORT_FORMAT_META.jpeg.mime,
      0.94
    );
  });
}

// ============================================================================
// Public Export Helpers
// ============================================================================

export async function buildExportBlob(
  doc: EditableDocumentPayload,
  format: ExportFormat
): Promise<Blob> {
  if (format === 'docx') return buildDocxBlob(doc);
  if (format === 'pdf') return buildPdfBlob(doc);
  return buildJpegBlob(doc);
}

export async function buildExportFile(
  doc: EditableDocumentPayload,
  format: ExportFormat
): Promise<File> {
  const meta = EXPORT_FORMAT_META[format];
  const blob = await buildExportBlob(doc, format);
  const safeBase = sanitiseFilename(doc.title).replace(/\.(docx|pdf|jpe?g|txt)$/i, '');
  return new File([blob], `${safeBase}${meta.ext}`, { type: meta.mime });
}

export async function downloadExportedDocument(
  doc: EditableDocumentPayload,
  format: ExportFormat
): Promise<void> {
  const file = await buildExportFile(doc, format);
  const objectUrl = URL.createObjectURL(file);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = file.name;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  }
}
