import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { renderPrintPages, PrintPageError } from "../src/lib/print-pages";
import { invoicePdf } from "./pdf-fixture";

const require = createRequire(import.meta.url);
const { validatePrintRequest, pageSetup, printDocumentHtml } = require("../desktop/app/printing.cjs") as {
  validatePrintRequest: (payload: unknown, printers: string[]) => {
    images: { extension: string; bytes: Buffer; widthPt: number; heightPt: number }[];
    deviceName: string;
    copies: number;
  };
  pageSetup: (images: { widthPt: number; heightPt: number }[]) => {
    landscape: boolean;
    pageSize: string | { width: number; height: number };
  };
  printDocumentHtml: (images: { extension: string }[]) => string;
};

const png = "data:image/png;base64," + Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const page = { dataUrl: png, widthPt: 595.28, heightPt: 841.89 };
const printers = ["LBP251", "Microsoft Print to PDF"];

describe("print page rendering", () => {
  it("renders every PDF page as a PNG with its size in points", async () => {
    const pages = await renderPrintPages(invoicePdf(), "application/pdf");
    expect(pages).toHaveLength(1);
    expect(pages[0].dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(pages[0]).toMatchObject({ widthPt: 595, heightPt: 842 });
  });
  it("passes images through on an A4 page and rejects other types", async () => {
    const bytes = Buffer.from("89504e470d0a1a0a", "hex");
    expect(await renderPrintPages(bytes, "image/png")).toEqual([
      { dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, widthPt: 595.28, heightPt: 841.89 },
    ]);
    await expect(renderPrintPages(bytes, "text/plain")).rejects.toThrow(PrintPageError);
  });
});

describe("desktop print request", () => {
  it("accepts a valid request for a listed printer", () => {
    const request = validatePrintRequest({ pages: [page, page], deviceName: "LBP251", copies: 2 }, printers);
    expect(request.deviceName).toBe("LBP251");
    expect(request.copies).toBe(2);
    expect(request.images.map((image) => image.extension)).toEqual(["png", "png"]);
    expect(request.images[0].bytes.equals(Buffer.from("89504e470d0a1a0a", "hex"))).toBe(true);
  });
  it.each([
    [{ pages: [page], deviceName: "Unknown printer", copies: 1 }, "unknown printer"],
    [{ pages: [page], deviceName: "LBP251", copies: 0 }, "invalid copies"],
    [{ pages: [page], deviceName: "LBP251", copies: 21 }, "invalid copies"],
    [{ pages: [page], deviceName: "LBP251", copies: 1.5 }, "invalid copies"],
    [{ pages: [], deviceName: "LBP251", copies: 1 }, "invalid pages"],
    [{ pages: Array(31).fill(page), deviceName: "LBP251", copies: 1 }, "invalid pages"],
    [{ pages: [{ ...page, dataUrl: "data:text/html;base64,PGgxPg==" }], deviceName: "LBP251", copies: 1 }, "invalid image"],
    [{ pages: [{ ...page, dataUrl: "file:///C:/secret.png" }], deviceName: "LBP251", copies: 1 }, "invalid image"],
    [{ pages: [{ ...page, widthPt: 10 }], deviceName: "LBP251", copies: 1 }, "invalid page size"],
    [null, "invalid request"],
  ])("rejects %j", (payload, message) => {
    expect(() => validatePrintRequest(payload, printers)).toThrow(message);
  });
  it("uses standard paper names and detects landscape", () => {
    expect(pageSetup([{ widthPt: 595.28, heightPt: 841.89 }])).toEqual({ landscape: false, pageSize: "A4" });
    expect(pageSetup([{ widthPt: 841.89, heightPt: 595.28 }])).toEqual({ landscape: true, pageSize: "A4" });
    // Scanned A4 pages are often a few points off.
    expect(pageSetup([{ widthPt: 596, heightPt: 843 }]).pageSize).toBe("A4");
    expect(pageSetup([{ widthPt: 612, heightPt: 792 }]).pageSize).toBe("Letter");
  });
  it("uses a custom size in microns for other papers", () => {
    // 100 x 200 mm receipt; allow rounding of a few microns.
    const setup = pageSetup([{ widthPt: 283.46, heightPt: 566.93 }]);
    const size = setup.pageSize as { width: number; height: number };
    expect(setup.landscape).toBe(false);
    expect(Math.abs(size.width - 100000)).toBeLessThan(10);
    expect(Math.abs(size.height - 200000)).toBeLessThan(10);
  });
  it("puts each page image on its own printed page without scripts", () => {
    const html = printDocumentHtml([{ extension: "png" }, { extension: "jpg" }]);
    expect(html.match(/<div class="page">/g)).toHaveLength(2);
    expect(html).toContain('src="page-1.png"');
    expect(html).toContain('src="page-2.jpg"');
    expect(html).not.toContain("<script");
  });
});
