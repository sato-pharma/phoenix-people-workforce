// AI evals — a made-up CV as a real Word file, so the eval reads it down the same road an emailed CV
// takes (extractCvFieldsFromBytes: the isolated text reader, the rule pass, then the model). Built in
// memory with jszip (already a dependency); nothing is written to disk.

import JSZip from "jszip";

export const DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

export function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** One paragraph per line of the text; an Arabic line is marked right-to-left, as Word writes it. */
export function documentXml(text) {
  const paragraphs = String(text)
    .split(/\r?\n/)
    .map((line) => {
      const rtl = /[\u0600-\u06FF]/.test(line);
      const props = rtl ? "<w:pPr><w:bidi/></w:pPr>" : "";
      const runProps = rtl ? "<w:rPr><w:rtl/></w:rPr>" : "";
      return line.trim() ? `<w:p>${props}<w:r>${runProps}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>` : "<w:p/>";
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`;
}

/** The CV text as the bytes of a .docx file. */
export async function cvTextToDocx(text) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", ROOT_RELS);
  zip.file("word/document.xml", documentXml(text));
  return zip.generateAsync({ compression: "DEFLATE", type: "nodebuffer" });
}
