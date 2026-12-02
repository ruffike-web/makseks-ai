/**
 * Renders an uploaded invoice into page images for printing. The desktop app
 * prints these images directly to the chosen printer, bypassing the Windows
 * system print dialog, which fails for some printer drivers (0x8000ffff).
 */
export type PrintPage = { dataUrl: string; widthPt: number; heightPt: number };

export const maxPrintPages = 30;
/** About 200 dpi across an A4 page. */
const renderWidth = 1700;
const maxPixelsPerPage = 14_000_000;

export class PrintPageError extends Error {}

export async function renderPrintPages(bytes: Buffer, mime: string): Promise<PrintPage[]> {
  if (mime === "image/png" || mime === "image/jpeg")
    // Size the page from A4; the printer fits the image inside it.
    return [{ dataUrl: `data:${mime};base64,${bytes.toString("base64")}`, widthPt: 595.28, heightPt: 841.89 }];
  if (mime !== "application/pdf") throw new PrintPageError("Seda failitüüpi ei saa printida.");
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: bytes, isEvalSupported: false });
  try {
    const info = await parser.getInfo({ parsePageInfo: true });
    if (info.total < 1 || info.total > maxPrintPages)
      throw new PrintPageError(`Printida saab kuni ${maxPrintPages}-leheküljelist arvet.`);
    if (
      info.pages.length !== info.total ||
      info.pages.some(
        (page) =>
          !Number.isFinite(page.width) || !Number.isFinite(page.height) ||
          page.width <= 0 || page.height <= 0 ||
          renderWidth * ((renderWidth * page.height) / page.width) > maxPixelsPerPage,
      )
    )
      throw new PrintPageError("PDF-i lehekülje mõõtmed ei sobi printimiseks.");
    const result = await parser.getScreenshot({
      desiredWidth: renderWidth,
      imageDataUrl: true,
      imageBuffer: false,
    });
    if (result.pages.length !== info.total || result.pages.some((page) => !page.dataUrl.startsWith("data:image/png;base64,")))
      throw new PrintPageError("PDF-i lehekülgede ettevalmistamine printimiseks ebaõnnestus.");
    return result.pages.map((page, index) => ({
      dataUrl: page.dataUrl,
      widthPt: info.pages[index].width,
      heightPt: info.pages[index].height,
    }));
  } finally {
    await parser.destroy();
  }
}
