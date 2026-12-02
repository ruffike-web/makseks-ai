"use client";
import { useEffect, useState } from "react";
import { IconPrinter } from "@tabler/icons-react";
import { useLanguage } from "./language";
import { api } from "./api";
import type { PrintPage } from "@/lib/print-pages";
import type { Preview } from "./invoice-editor";

type Printer = { name: string; displayName: string; isDefault?: boolean; isLast?: boolean };
type DesktopPrinting = {
  listPrinters: () => Promise<Printer[]>;
  printPages: (request: { pages: PrintPage[]; deviceName: string; copies: number }) => Promise<void>;
  onPrintShortcut?: (callback: () => void) => () => void;
};

export function desktopPrinting(): DesktopPrinting | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { makseksDesktop?: DesktopPrinting }).makseksDesktop ?? null;
}

// In the desktop app the PDF viewer's own toolbar is hidden: its print button
// opens the Windows system dialog, which fails for some printer drivers.
export function viewerUrl(url: string) {
  return desktopPrinting() ? `${url}#toolbar=0` : url;
}

async function pagesFor(preview: Preview): Promise<PrintPage[]> {
  const blob = await (await fetch(preview.url)).blob();
  const form = new FormData();
  // The upload check also requires a matching file extension.
  const extension = preview.mime === "application/pdf" ? "pdf" : preview.mime === "image/png" ? "png" : "jpg";
  form.append("file", new File([blob], `invoice.${extension}`, { type: preview.mime }));
  return (await api<{ pages: PrintPage[] }>("print-pages", "POST", form)).pages;
}

export function PrintButton({ preview }: { preview: Preview }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  useEffect(() => desktopPrinting()?.onPrintShortcut?.(() => setOpen(true)), []);
  if (!desktopPrinting()) return null;
  return (
    <>
      <button type="button" className="preview-action preview-print" onClick={() => setOpen(true)}>
        <IconPrinter size={14} /> {t("Prindi")}
      </button>
      {open && <PrintDialog preview={preview} close={() => setOpen(false)} />}
    </>
  );
}

function PrintDialog({ preview, close }: { preview: Preview; close: () => void }) {
  const { t, message: translateMessage } = useLanguage();
  const [printers, setPrinters] = useState<Printer[] | null>(null);
  const [printer, setPrinter] = useState("");
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    desktopPrinting()!
      .listPrinters()
      .then((list) => {
        setPrinters(list);
        const preferred = list.find((p) => p.isLast) ?? list.find((p) => p.isDefault);
        setPrinter((current) => current || preferred?.name || "");
      })
      .catch(() => {
        setPrinters([]);
        setStatus({ text: t("Printerite loetelu ei õnnestunud lugeda."), error: true });
      });
  }, [t]);

  async function print() {
    if (!printer) return;
    setBusy(true);
    setStatus({ text: t("Valmistan lehekülgi printimiseks…"), error: false });
    let pages: PrintPage[];
    try {
      pages = await pagesFor(preview);
    } catch (e) {
      // Server messages (page limit, file type) explain the problem themselves.
      setStatus({ text: translateMessage(e instanceof Error ? e.message : ""), error: true });
      setBusy(false);
      return;
    }
    try {
      setStatus({ text: t("Saadan printerisse…"), error: false });
      await desktopPrinting()!.printPages({ pages, deviceName: printer, copies });
      setStatus({ text: t("Arve saadeti printerisse {printer}.", { printer }), error: false });
    } catch (e) {
      const reason = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : "";
      setStatus({
        text: `${t("Printimine ebaõnnestus. Kontrolli, et printer on sisse lülitatud ja ühendatud.")}${reason ? ` (${reason})` : ""}`,
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop print-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) close();
      }}
    >
      <section
        className="editor"
        style={{ maxWidth: 480 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-title"
      >
        <header className="editor-heading">
          <h2 id="print-title">{t("Prindi arve")}</h2>
          <button type="button" className="button secondary" disabled={busy} onClick={close}>
            {t("Sulge")}
          </button>
        </header>
        <form
          className="editor-form"
          onSubmit={(e) => {
            e.preventDefault();
            void print();
          }}
        >
          {status && (
            <p role={status.error ? "alert" : "status"} className={status.error ? "notification error" : "help"}>
              {status.text}
            </p>
          )}
          <label className="field">
            <span>{t("Printer")}</span>
            <select
              autoFocus
              value={printer}
              disabled={busy || !printers?.length}
              onChange={(e) => setPrinter(e.target.value)}
            >
              <option value="">{printers === null ? t("Laadin printereid…") : t("Vali printer")}</option>
              {printers?.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("Koopiaid")}</span>
            <input
              type="number"
              min={1}
              max={20}
              value={copies}
              disabled={busy}
              onChange={(e) => setCopies(Math.min(20, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))}
            />
          </label>
          <p className="help">
            {t("Arve saadetakse otse valitud printerisse. Paberi suurus võetakse arve esimeselt leheküljelt.")}
          </p>
          <button className="button primary" disabled={busy || !printer}>
            <IconPrinter size={16} /> {t("Prindi")}
          </button>
        </form>
      </section>
    </div>
  );
}
