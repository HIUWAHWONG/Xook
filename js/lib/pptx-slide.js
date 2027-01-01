/* Xook slide writer: one widescreen slide as an editable .pptx file, built in the browser with no dependency.
 * The slide carries an editable title, one picture (the figure as PNG), an editable caption and an optional native table.
 * A .pptx file is a ZIP of XML parts; the ZIP here is "stored" (no compression), which every reader accepts.
 * Research Use Only. */
(function (root) {
  "use strict";
  const XK = root.XK = root.XK || {};
  const EMU = 914400, W_IN = 13.333, H_IN = 7.5;
  const emu = (inch) => Math.round(inch * EMU);

  // ---------------------------------------------------------------- ZIP (stored)
  let CRC = null;
  function crc32(bytes) {
    if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  const utf8 = (s) => new TextEncoder().encode(s);
  /** files: [{name, data: string | Uint8Array}] in the order they should appear. Returns a Uint8Array ZIP. */
  function zipStore(files) {
    const parts = [], central = [];
    let offset = 0;
    const u16 = (v) => [v & 255, (v >> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    files.forEach((f) => {
      const name = utf8(f.name), data = typeof f.data === "string" ? utf8(f.data) : f.data, crc = crc32(data);
      const head = new Uint8Array([0x50, 0x4B, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
      parts.push(head, name, data);
      central.push(new Uint8Array([0x50, 0x4B, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
      offset += head.length + name.length + data.length;
    });
    const cdSize = central.reduce((n, a) => n + a.length, 0);
    const end = new Uint8Array([0x50, 0x4B, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), 0, 0]);
    const all = parts.concat(central, [end]), out = new Uint8Array(offset + cdSize + end.length);
    let p = 0; all.forEach((a) => { out.set(a, p); p += a.length; });
    return out;
  }

  // ---------------------------------------------------------------- XML parts
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS_A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"', NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', NS_P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  const contentTypes = () => XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
  const rels = (list) => XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + list.map(([id, type, target]) => '<Relationship Id="' + id + '" Type="' + type + '" Target="' + target + '"/>').join("") + "</Relationships>";
  const rootRels = () => rels([["rId1", REL + "/officeDocument", "ppt/presentation.xml"], ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"], ["rId3", REL + "/extended-properties", "docProps/app.xml"]]);
  const presentation = () => XML + "<p:presentation " + NS_A + " " + NS_R + " " + NS_P + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="' + emu(W_IN) + '" cy="' + emu(H_IN) + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
  const presRels = () => rels([["rId1", REL + "/slideMaster", "slideMasters/slideMaster1.xml"], ["rId2", REL + "/slide", "slides/slide1.xml"], ["rId3", REL + "/theme", "theme/theme1.xml"]]);
  const emptyTree = '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>';
  const master = () => XML + "<p:sldMaster " + NS_A + " " + NS_R + " " + NS_P + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>' + emptyTree + '</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';
  const masterRels = () => rels([["rId1", REL + "/slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", REL + "/theme", "../theme/theme1.xml"]]);
  const layout = () => XML + "<p:sldLayout " + NS_A + " " + NS_R + " " + NS_P + ' type="blank" preserve="1"><p:cSld name="Blank">' + emptyTree + "</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>";
  const layoutRels = () => rels([["rId1", REL + "/slideMaster", "../slideMasters/slideMaster1.xml"]]);
  const fillStyles = '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>';
  const lineStyles = '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>';
  const theme = () => XML + "<a:theme " + NS_A + ' name="Xook"><a:themeElements><a:clrScheme name="Xook"><a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="0D9488"/></a:accent2><a:accent3><a:srgbClr val="D97706"/></a:accent3><a:accent4><a:srgbClr val="334155"/></a:accent4><a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="DC2626"/></a:accent6><a:hlink><a:srgbClr val="1D4ED8"/></a:hlink><a:folHlink><a:srgbClr val="6D28D9"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="Xook"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="Xook">' + fillStyles + lineStyles + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' + '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  const core = (title) => XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + esc(title) + '</dc:title><dc:creator>Xook (xook.uk)</dc:creator></cp:coreProperties>';
  const app = () => XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Xook</Application><Slides>1</Slides></Properties>';

  // ---------------------------------------------------------------- slide
  const run = (text, sz, bold, colour) => '<a:r><a:rPr lang="en-US" sz="' + Math.round(sz * 100) + '"' + (bold ? ' b="1"' : "") + ' dirty="0"><a:solidFill><a:srgbClr val="' + (colour || "0F172A") + '"/></a:solidFill></a:rPr><a:t>' + esc(text) + "</a:t></a:r>";
  function textBox(id, name, x, y, w, h, paras, sz, bold, colour) {
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + esc(name) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + emu(x) + '" y="' + emu(y) + '"/><a:ext cx="' + emu(w) + '" cy="' + emu(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
      + '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras.map((t) => "<a:p>" + run(t, sz, bold, colour) + "</a:p>").join("") + "</p:txBody></p:sp>";
  }
  function picture(id, x, y, w, h, alt) {
    return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="Figure" descr="' + esc(alt) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + emu(x) + '" y="' + emu(y) + '"/><a:ext cx="' + emu(w) + '" cy="' + emu(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  }
  /** A native table: rows is an array of arrays of strings, the first row is the header. */
  function table(id, x, y, w, rows, sz) {
    const cols = Math.max(1, Math.max.apply(null, rows.map((r) => r.length))), cw = Math.floor(emu(w) / cols), rh = emu(sz / 72 * 1.9);
    const cell = (t, head) => '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>' + run(t, sz, head, head ? "FFFFFF" : "0F172A") + '</a:p></a:txBody><a:tcPr marL="45720" marR="45720" marT="22860" marB="22860"><a:lnL w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:lnL><a:lnR w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:lnR><a:lnT w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:lnT><a:lnB w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:lnB><a:solidFill><a:srgbClr val="' + (head ? "334155" : "FFFFFF") + '"/></a:solidFill></a:tcPr></a:tc>';
    const body = rows.map((r, i) => '<a:tr h="' + rh + '">' + Array.from({ length: cols }, (_, j) => cell(r[j] === undefined ? "" : r[j], i === 0)).join("") + "</a:tr>").join("");
    return '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' + id + '" name="Stats table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' + emu(x) + '" y="' + emu(y) + '"/><a:ext cx="' + cw * cols + '" cy="' + rh * rows.length + '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>'
      + Array.from({ length: cols }, () => '<a:gridCol w="' + cw + '"/>').join("") + "</a:tblGrid>" + body + "</a:tbl></a:graphicData></a:graphic></p:graphicFrame>";
  }

  /**
   * opts: { title, caption (string, paragraphs split on blank lines), png: Uint8Array, pngW, pngH (pixels, for aspect ratio),
   * table: [[header...], [row...]] optional, alt }. Returns the .pptx bytes as a Uint8Array.
   */
  function build(opts) {
    const title = opts.title || "FCS figure", margin = 0.5, top = 1.05;
    const hasTable = opts.table && opts.table.length > 1, paras = String(opts.caption || "").split(/\n\s*\n/).map((s) => s.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
    // Picture on the left (or centred when there is nothing beside it), caption and table on the right.
    const sideW = hasTable || paras.length ? 4.6 : 0, availW = W_IN - 2 * margin - (sideW ? sideW + 0.3 : 0), availH = H_IN - top - 0.5;
    const ar = opts.pngW > 0 && opts.pngH > 0 ? opts.pngW / opts.pngH : 1.4;
    let pw = availW, ph = pw / ar; if (ph > availH) { ph = availH; pw = ph * ar; }
    let shapes = textBox(2, "Title", margin, 0.35, W_IN - 2 * margin, 0.55, [title], 24, true) + picture(3, margin, top, pw, ph, opts.alt || title);
    let y = top;
    if (paras.length) { const capH = hasTable ? 2.2 : availH; shapes += textBox(4, "Caption", margin + availW + 0.3, y, sideW, capH, paras, 11, false, "334155"); y += capH + 0.15; }
    if (hasTable) shapes += table(5, margin + availW + 0.3, y, sideW, opts.table, 9);
    const slide = XML + "<p:sld " + NS_A + " " + NS_R + " " + NS_P + '><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapes + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
    return zipStore([
      { name: "[Content_Types].xml", data: contentTypes() }, { name: "_rels/.rels", data: rootRels() },
      { name: "docProps/core.xml", data: core(title) }, { name: "docProps/app.xml", data: app() },
      { name: "ppt/presentation.xml", data: presentation() }, { name: "ppt/_rels/presentation.xml.rels", data: presRels() },
      { name: "ppt/slideMasters/slideMaster1.xml", data: master() }, { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: masterRels() },
      { name: "ppt/slideLayouts/slideLayout1.xml", data: layout() }, { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: layoutRels() },
      { name: "ppt/theme/theme1.xml", data: theme() },
      { name: "ppt/slides/slide1.xml", data: slide }, { name: "ppt/slides/_rels/slide1.xml.rels", data: rels([["rId1", REL + "/slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", REL + "/image", "../media/image1.png"]]) },
      { name: "ppt/media/image1.png", data: opts.png },
    ]);
  }

  XK.pptx = { crc32, zipStore, build };
  if (typeof module !== "undefined" && module.exports) module.exports = XK.pptx;
})(typeof globalThis !== "undefined" ? globalThis : this);
