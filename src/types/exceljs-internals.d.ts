// The pieces of exceljs 4.4 that src/lib/export/unhurried-xlsx.ts drives itself. exceljs ships no types for its lib/ folder.
declare module "exceljs/lib/utils/stream-buf.js" {
  export default class StreamBuf {
    read(): Buffer;
  }
}
declare module "exceljs/lib/utils/xml-stream.js" {
  export default class XmlStream {
    readonly xml: string;
    writeXml(xml: string): void;
  }
}
declare module "exceljs/lib/utils/zip-stream.js" {
  import type StreamBuf from "exceljs/lib/utils/stream-buf.js";
  export class ZipWriter {
    constructor(options?: object);
    append(data: string, options: { name: string }): void;
    pipe(stream: StreamBuf): void;
  }
}
declare module "exceljs/lib/xlsx/xform/book/workbook-xform.js" {
  export default class WorkbookXform {
    prepare(model: unknown): void;
  }
}
declare module "exceljs/lib/xlsx/xform/comment/comments-xform.js" {
  import type XmlStream from "exceljs/lib/utils/xml-stream.js";
  export default class CommentsXform {
    render(xmlStream: XmlStream, model: unknown): void;
  }
}
declare module "exceljs/lib/xlsx/xform/comment/vml-notes-xform.js" {
  import type XmlStream from "exceljs/lib/utils/xml-stream.js";
  export default class VmlNotesXform {
    render(xmlStream: XmlStream, model: unknown): void;
  }
}
declare module "exceljs/lib/xlsx/xform/core/relationships-xform.js" {
  import type XmlStream from "exceljs/lib/utils/xml-stream.js";
  export default class RelationshipsXform {
    render(xmlStream: XmlStream, model: unknown): void;
  }
}
declare module "exceljs/lib/xlsx/xform/sheet/merges.js" {
  export default class Merges {
    readonly mergeCells: string[];
  }
}
declare module "exceljs/lib/xlsx/xform/sheet/worksheet-xform.js" {
  import type XmlStream from "exceljs/lib/utils/xml-stream.js";
  type RowXform = {
    prepare(row: unknown, options: object): void;
    render(xmlStream: XmlStream, row: unknown, index: number): void;
  };
  export default class WorksheetXform {
    readonly map: {
      cols: { prepare(cols: unknown, options: object): void };
      sheetData: {
        readonly childXform: RowXform;
        prepare(rows: unknown, options: object): void;
        render(xmlStream: XmlStream, rows: unknown): void;
      };
    };
    prepare(model: unknown, options: object): void;
    render(xmlStream: XmlStream, model: unknown): void;
  }
}
declare module "exceljs/lib/xlsx/xform/strings/shared-strings-xform.js" {
  export default class SharedStringsXform {
    add(value: unknown): number;
  }
}
declare module "exceljs/lib/xlsx/xform/style/styles-xform.js" {
  export default class StylesXform {
    constructor(initialise?: boolean);
    addStyleModel(model: object | null | undefined, cellType?: number): number;
  }
}
