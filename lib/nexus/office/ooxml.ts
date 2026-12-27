import { deflateRawSync } from "node:zlib";

/**
 * A small writer for Word (.docx) and Excel (.xlsx) files: headings, paragraphs, bullet lists and
 * bordered tables for Word; sheets of text and numbers with a bold header row for Excel.
 * Both formats are zip files of XML, so no extra package is needed.
 */

// ---------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  path: string;
  content: string | Buffer;
}

/** Packs files into a zip archive (deflate). */
export function zip(entries: ZipEntry[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  // A fixed timestamp (1 Jan 2026) keeps the output the same for the same input.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, "utf8");
    const raw = typeof entry.content === "string" ? Buffer.from(entry.content, "utf8") : entry.content;
    const data = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4); // version made by
    dir.writeUInt16LE(20, 6); // version needed
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt16LE(dosTime, 12);
    dir.writeUInt16LE(dosDate, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += local.length + name.length + data.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}

/** Text made safe for XML: special characters escaped, characters XML does not allow removed. */
export function xml(text: unknown): string {
  return String(text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

// ---------------------------------------------------------------- Word

export type DocBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "text"; text: string; bold?: boolean; small?: boolean; color?: string }
  | { type: "bullets"; items: string[] }
  | { type: "space" }
  /** A PNG picture, `cm` wide (height keeps the image's shape). */
  | { type: "image"; png: Buffer; widthPx: number; heightPx: number; cm: number; align?: "left" | "center" }
  /** `widths` are relative (any numbers); `fills` gives a background colour (hex, no #) per cell. */
  | { type: "table"; header?: string[]; rows: string[][]; widths?: number[]; fills?: Array<Array<string | null>> };

export interface DocOptions {
  landscape?: boolean;
  /** A small grey line at the bottom of the document. */
  footer?: string;
}

const A4 = { w: 11906, h: 16838 }; // twentieths of a point
const MARGIN = 850;

function run(text: string, opts: { bold?: boolean; size?: number; color?: string } = {}): string {
  const props = `${opts.bold ? "<w:b/>" : ""}${opts.color ? `<w:color w:val="${opts.color}"/>` : ""}<w:sz w:val="${opts.size ?? 20}"/>`;
  // Line breaks inside a cell or paragraph become Word line breaks.
  const parts = String(text ?? "").split(/\r?\n/);
  const body = parts.map((p, i) => `${i ? "<w:br/>" : ""}<w:t xml:space="preserve">${xml(p)}</w:t>`).join("");
  return `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${props}</w:rPr>${body}</w:r>`;
}

function para(inner: string, opts: { after?: number; before?: number; indent?: number } = {}): string {
  const ind = opts.indent ? `<w:ind w:left="${opts.indent}" w:hanging="240"/>` : "";
  return `<w:p><w:pPr><w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 80}"/>${ind}</w:pPr>${inner}</w:p>`;
}

function table(block: Extract<DocBlock, { type: "table" }>, pageWidth: number): string {
  const columns = Math.max(block.header?.length ?? 0, ...block.rows.map((r) => r.length), 1);
  const rel = Array.from({ length: columns }, (_, i) => block.widths?.[i] ?? 1);
  const total = rel.reduce((a, b) => a + b, 0);
  const widths = rel.map((r) => Math.floor((r / total) * pageWidth));
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`;
  const cell = (text: string, i: number, opts: { bold?: boolean; fill?: string | null }) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/>${opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : ""}</w:tcPr>${para(run(text, { bold: opts.bold, size: 18 }), { after: 40, before: 40 })}</w:tc>`;
  const row = (cells: string[], opts: { bold?: boolean; fill?: string | null; fills?: Array<string | null> }, header = false) =>
    `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${Array.from({ length: columns }, (_, i) => cell(cells[i] ?? "", i, { bold: opts.bold, fill: opts.fills?.[i] ?? opts.fill })).join("")}</w:tr>`;
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${pageWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("")}</w:tblBorders>` +
    `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
    (block.header ? row(block.header, { bold: true, fill: "D9E2F3" }, true) : "") +
    block.rows.map((r, i) => row(r, { fills: block.fills?.[i] })).join("") +
    `</w:tbl>${para("", { after: 120 })}`
  );
}

const EMU_PER_CM = 360000;

/** An inline picture paragraph pointing at relationship `rid`. */
function picture(rid: string, n: number, b: Extract<DocBlock, { type: "image" }>): string {
  const cx = Math.round(b.cm * EMU_PER_CM);
  const cy = Math.round((cx * b.heightPx) / Math.max(1, b.widthPx));
  const pic =
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  const drawing =
    `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${pic}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  return `<w:p><w:pPr><w:spacing w:before="80" w:after="80"/>${b.align === "center" ? '<w:jc w:val="center"/>' : ""}</w:pPr><w:r>${drawing}</w:r></w:p>`;
}

/** Builds a Word document. */
export function docx(blocks: DocBlock[], options: DocOptions = {}): Buffer {
  const page = options.landscape ? { w: A4.h, h: A4.w } : A4;
  const width = page.w - 2 * MARGIN;
  const images: Buffer[] = [];
  const body = blocks
    .map((b) => {
      switch (b.type) {
        case "title":
          return para(run(b.text, { bold: true, size: 32 }), { after: 160 });
        case "heading":
          return para(run(b.text, { bold: true, size: 24, color: "1F3864" }), { before: 200, after: 100 });
        case "text":
          return para(run(b.text, { bold: b.bold, size: b.small ? 16 : 20, color: b.color }));
        case "bullets":
          return b.items.map((item) => para(run(`•  ${item}`), { indent: 360, after: 40 })).join("");
        case "space":
          return para("", { after: 120 });
        case "table":
          return table(b, width);
        case "image": {
          images.push(b.png);
          return picture(`rIdImg${images.length}`, images.length, b);
        }
      }
    })
    .join("");
  const footer = options.footer ? para(run(options.footer, { size: 16, color: "666666" }), { before: 240 }) : "";
  const section = `<w:sectPr><w:pgSz w:w="${page.w}" w:h="${page.h}"${options.landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const ns =
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
    (images.length
      ? ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
      : "");
  const document = `${XML_HEAD}<w:document ${ns}><w:body>${body}${footer}${section}</w:body></w:document>`;
  const imageParts: ZipEntry[] = images.length
    ? [
        {
          path: "word/_rels/document.xml.rels",
          content: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${images
            .map((_, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.png"/>`)
            .join("")}</Relationships>`,
        },
        ...images.map((png, i) => ({ path: `word/media/image${i + 1}.png`, content: png })),
      ]
    : [];
  return zip([
    {
      path: "[Content_Types].xml",
      content: `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${images.length ? '<Default Extension="png" ContentType="image/png"/>' : ""}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    },
    {
      path: "_rels/.rels",
      content: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    },
    { path: "word/document.xml", content: document },
    ...imageParts,
  ]);
}

// ---------------------------------------------------------------- Excel

export type Cell = string | number | null | undefined;

export interface Sheet {
  /** Shown on the tab; Excel allows up to 31 characters and none of : \ / ? * [ ] */
  name: string;
  /** The first row is the header (bold, frozen). */
  rows: Cell[][];
  /** Column widths in characters. */
  widths?: number[];
}

function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export function sheetName(name: string): string {
  return name.replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || "Sheet";
}

function sheetXml(sheet: Sheet): string {
  const columns = Math.max(...sheet.rows.map((r) => r.length), 1);
  const cols = `<cols>${Array.from({ length: columns }, (_, i) => `<col min="${i + 1}" max="${i + 1}" width="${sheet.widths?.[i] ?? 18}" customWidth="1"/>`).join("")}</cols>`;
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          const ref = `${columnName(c)}${r + 1}`;
          const style = r === 0 ? 1 : 2;
          if (value === null || value === undefined || value === "") return `<c r="${ref}" s="${style}"/>`;
          if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
          return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  const freeze = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  return `${XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

/** Builds an Excel workbook. */
export function xlsx(sheets: Sheet[]): Buffer {
  const used = new Set<string>();
  const named = sheets.map((s, i) => {
    let name = sheetName(s.name);
    if (used.has(name.toLowerCase())) name = sheetName(`${name.slice(0, 28)} ${i + 1}`);
    used.add(name.toLowerCase());
    return { ...s, name };
  });
  const styles =
    `${XML_HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/><bgColor indexed="64"/></patternFill></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>` +
    `</styleSheet>`;
  return zip([
    {
      path: "[Content_Types].xml",
      content:
        `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        `</Types>`,
    },
    {
      path: "_rels/.rels",
      content: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      path: "xl/workbook.xml",
      content: `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${named.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    },
    {
      path: "xl/_rels/workbook.xml.rels",
      content: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${named.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${named.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { path: "xl/styles.xml", content: styles },
    ...named.map((s, i) => ({ path: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(s) })),
  ]);
}
