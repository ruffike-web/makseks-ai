// Prints invoice page images directly to a chosen printer. The Windows system
// print dialog fails for some drivers (0x8000ffff), so the renderer shows its
// own printer choice and this module prints silently to that printer.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MAX_PAGES = 30;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
const POINT_IN_MICRONS = 25400 / 72;
const imagePattern = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

function validatePrintRequest(payload, printerNames) {
  if (!payload || typeof payload !== "object") throw new Error("invalid request");
  const { pages, deviceName, copies } = payload;
  if (typeof deviceName !== "string" || !printerNames.includes(deviceName))
    throw new Error("unknown printer");
  if (!Number.isInteger(copies) || copies < 1 || copies > 20) throw new Error("invalid copies");
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > MAX_PAGES)
    throw new Error("invalid pages");
  let total = 0;
  const images = pages.map((page) => {
    if (!page || typeof page !== "object" || typeof page.dataUrl !== "string")
      throw new Error("invalid page");
    const match = imagePattern.exec(page.dataUrl);
    if (!match) throw new Error("invalid image");
    const { widthPt, heightPt } = page;
    if (![widthPt, heightPt].every((v) => Number.isFinite(v) && v >= 72 && v <= 14400))
      throw new Error("invalid page size");
    const bytes = Buffer.from(match[2], "base64");
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) throw new Error("document too large");
    return { extension: match[1] === "png" ? "png" : "jpg", bytes, widthPt, heightPt };
  });
  return { images, deviceName, copies };
}

// Standard papers in points (short side, long side). Printer drivers accept
// these by name more reliably than a custom size.
const NAMED_PAPERS = [
  ["A3", 841.89, 1190.55],
  ["A4", 595.28, 841.89],
  ["A5", 419.53, 595.28],
  ["Letter", 612, 792],
  ["Legal", 612, 1008],
  ["Tabloid", 792, 1224],
];
const PAPER_TOLERANCE_PT = 6;

function pageSetup(images) {
  // Use the first page for paper size; every page is fitted inside it.
  const { widthPt, heightPt } = images[0];
  const landscape = widthPt > heightPt;
  const shortPt = Math.min(widthPt, heightPt);
  const longPt = Math.max(widthPt, heightPt);
  const named = NAMED_PAPERS.find(
    ([, short, long]) =>
      Math.abs(short - shortPt) <= PAPER_TOLERANCE_PT && Math.abs(long - longPt) <= PAPER_TOLERANCE_PT,
  );
  if (named) return { landscape, pageSize: named[0] };
  return {
    landscape,
    pageSize: { width: Math.round(shortPt * POINT_IN_MICRONS), height: Math.round(longPt * POINT_IN_MICRONS) },
  };
}

function printDocumentHtml(images) {
  const pages = images
    .map((image, index) => `<div class="page"><img src="page-${index + 1}.${image.extension}" alt=""></div>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Makseks AI</title><style>
html,body{margin:0;padding:0;background:#fff}
.page{width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;overflow:hidden;break-after:page;page-break-after:always}
.page:last-child{break-after:auto;page-break-after:auto}
img{max-width:100%;max-height:100%;object-fit:contain}
</style></head><body>${pages}</body></html>`;
}

async function printPages({ BrowserWindow, request }) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "makseks-print-"));
  let window;
  try {
    request.images.forEach((image, index) =>
      fs.writeFileSync(path.join(directory, `page-${index + 1}.${image.extension}`), image.bytes),
    );
    const file = path.join(directory, "print.html");
    fs.writeFileSync(file, printDocumentHtml(request.images));
    window = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    });
    await window.loadFile(file);
    const { landscape, pageSize } = pageSetup(request.images);
    await new Promise((resolve, reject) => {
      window.webContents.print(
        {
          silent: true,
          deviceName: request.deviceName,
          copies: request.copies,
          printBackground: true,
          landscape,
          pageSize,
          margins: { marginType: "printableArea" },
        },
        (success, failureReason) =>
          success ? resolve() : reject(new Error(failureReason || "print failed")),
      );
    });
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

module.exports = { validatePrintRequest, pageSetup, printDocumentHtml, printPages, MAX_PAGES };
