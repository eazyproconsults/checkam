import { strToU8, unzipSync, zipSync } from './vendor/fflate.mjs';

const namespaces = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main'
];

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function readWord(file) {
  let xml;
  try {
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: entry => entry.name === 'word/document.xml'
    });
    xml = archive['word/document.xml'];
  } catch {
    throw new Error('Could not open this Word document. Check that it is a valid, unencrypted .docx file.');
  }
  if (!xml) throw new Error('No readable Word document body was found.');

  const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml');
  const namespace = doc.documentElement.namespaceURI;
  if (doc.documentElement.localName !== 'document' || !namespaces.includes(namespace)) {
    throw new Error('Could not read the text in this Word document.');
  }
  const body = doc.getElementsByTagNameNS(namespace, 'body')[0];
  if (!body) throw new Error('No readable Word document body was found.');

  const parts = [];
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.namespaceURI !== namespace) return NodeFilter.FILTER_SKIP;
      if (['del', 'moveFrom'].includes(node.localName)) return NodeFilter.FILTER_REJECT;
      return ['p', 't', 'tab', 'br', 'cr'].includes(node.localName)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    }
  });
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.localName === 't') parts.push(node.textContent);
    else if (node.localName === 'tab') parts.push('\t');
    else if (node.localName === 'p') parts.push('\n\n');
    else parts.push('\n');
  }
  const text = parts.join('').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('This Word document has no extractable text.');
  return text;
}

function escapeXml(str) {
  return String(str ?? '')
    // Strip illegal XML 1.0 control characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildLineRuns(line) {
  // Split tabs cleanly into <w:tab/> while preserving spaces
  const segments = line.split('\t');
  return segments
    .map((seg, idx) => {
      const tabXml = idx > 0 ? '<w:r><w:tab/></w:r>' : '';
      if (!seg) return tabXml;
      return `${tabXml}<w:r><w:t xml:space="preserve">${escapeXml(seg)}</w:t></w:r>`;
    })
    .join('');
}

function buildParagraphXml(block) {
  const trimmed = block.trim();
  if (!trimmed) return '<w:p/>';

  const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
  if (headingMatch && !trimmed.includes('\n')) {
    const level = headingMatch[1].length;
    const styleId = `Heading${level}`;
    return `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>${buildLineRuns(headingMatch[2].trim())}</w:p>`;
  }

  const lines = trimmed.split('\n');
  const runs = lines
    .map((line, idx) => (idx > 0 ? `<w:r><w:br/></w:r>${buildLineRuns(line)}` : buildLineRuns(line)))
    .join('');
  return `<w:p>${runs}</w:p>`;
}

/**
 * Build a standards-compliant OOXML (.docx) archive Uint8Array locally in-browser or Node.js.
 */
export function createWordBytes(text, options = {}) {
  const cleanText = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!cleanText) throw new Error('There is no text to export.');

  const isAcademic = options.docType === 'dissertation';
  const fontName = isAcademic ? 'Times New Roman' : 'Georgia';
  const bodySizeHalfPt = isAcademic ? 24 : 22; // 12pt for academic dissertations, 11pt for articles
  const lineSpacing = isAcademic ? 360 : 288; // 1.5x academic spacing vs 1.2x editorial

  const blocks = cleanText.split(/\n{2,}/);
  const bodyXml = blocks.map(buildParagraphXml).join('');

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
        <w:rFonts w:ascii="${fontName}" w:hAnsi="${fontName}" w:cs="${fontName}"/>
        <w:sz w:val="${bodySizeHalfPt}"/>
        <w:szCs w:val="${bodySizeHalfPt}"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="160" w:line="${lineSpacing}" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
  </w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypesXml),
      '_rels/.rels': strToU8(rootRelsXml),
      'word/_rels/document.xml.rels': strToU8(docRelsXml),
      'word/styles.xml': strToU8(stylesXml),
      'word/document.xml': strToU8(documentXml)
    },
    { level: 6 }
  );
}

/**
 * Create a browser-downloadable .docx Blob locally with zero server upload.
 */
export function writeWord(text, options = {}) {
  const bytes = createWordBytes(text, options);
  return new Blob([bytes], { type: DOCX_MIME });
}
