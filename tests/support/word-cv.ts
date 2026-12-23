import JSZip from "jszip";

export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A real Word file, so the real reader says whose name, number and email are on it. */
export async function wordCvBytes(...lines: string[]): Promise<Buffer> {
  const zip = new JSZip();
  const part = (name: string, type: string) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`;
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${part("word/document.xml", "wordprocessingml.document.main")}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  const text = [...lines, "Education", "Bachelor of Pharmacy, Cairo University, 2019", "Work Experience", "Medical Representative, Stand In Pharma, 2020 - 2024", "Skills", "Communication and planning"];
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text.map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer" });
}
