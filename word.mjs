import { unzipSync } from './vendor/fflate.mjs';

const namespaces = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main'
];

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
