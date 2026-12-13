export function formatXml(source:string) {
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(source)) throw new Error('DTD and entity declarations are disabled.');
  if ((source.match(/</g)?.length ?? 0) > 120_000) throw new Error('Use a document with fewer than 120,000 markup delimiters.');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  const engineErrors = doc.getElementsByTagNameNS('http://www.w3.org/1999/xhtml','parsererror');
  if (doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml','parsererror').length || [...engineErrors].some(node => node.getElementsByTagName('h3').length))
    throw new Error('This XML is not well formed. Check tag names, nesting and escaped characters.');
  function indent(el:Element, depth:number, parentPreserves:boolean) {
    if (depth > 128) throw new Error('Use at most 128 nested XML levels.');
    const space = el.getAttributeNS('http://www.w3.org/XML/1998/namespace','space');
    const preserve = space === 'preserve' || (space !== 'default' && parentPreserves);
    const children = [...el.childNodes];
    for (const child of children) if (child.nodeType === Node.ELEMENT_NODE) indent(child as Element, depth + 1, preserve);
    if (preserve || !children.some(c => c.nodeType === Node.ELEMENT_NODE)) return;
    if (children.some(c => c.nodeType === Node.CDATA_SECTION_NODE || (c.nodeType === Node.TEXT_NODE && /[^\t \r\n]/.test(c.nodeValue || '')))) return;
    // Whitespace-only mixed content (e.g. adjacent inline siblings) may be meaningful.
    if (children.some(c => c.nodeType === Node.TEXT_NODE && c.nodeValue && !/[\r\n]/.test(c.nodeValue))) return;
    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) el.removeChild(child);
      else el.insertBefore(doc.createTextNode('\n' + '  '.repeat(depth)), child);
    }
    el.append(doc.createTextNode('\n' + '  '.repeat(depth-1)));
  }
  indent(doc.documentElement,1,false);
  const declaration = source.trimStart().match(/^<\?xml\s+[^?]*\?>/i);
  // A downloaded text result uses UTF-8, including when the pasted declaration came from another encoding.
  const header = declaration ? declaration[0].replace(/encoding\s*=\s*(['"])[^'"]+\1/i,'encoding="UTF-8"') + '\n' : '';
  return header + new XMLSerializer().serializeToString(doc);
}
