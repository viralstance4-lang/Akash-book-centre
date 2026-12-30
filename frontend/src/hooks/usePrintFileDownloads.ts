import { useState } from "react";
import { API_BASE_URL } from "../api/axios";
import { getPrintFileLink, getPrintZipPath } from "../api/print.api";
import { getErrorMessage } from "../components/ui/Toast";

/** Hands the URL to the browser's own downloader, which shows progress and streams to disk. */
const startDownload = (url: string) => {
  const a = document.createElement("a");
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

/** View / download / download-all for print-order PDFs. `busyKey` is "view:<id>", "file:<id>" or "zip:<orderId>". */
export function usePrintFileDownloads(onError: (message: string) => void) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const run = async (key: string, task: () => Promise<void>) => {
    setBusyKey(key);
    try {
      await task();
    } catch (e) {
      onError(getErrorMessage(e, "Couldn't open the file. Please try again."));
    } finally {
      setBusyKey(null);
    }
  };

  return {
    busyKey,
    viewFile: (fileId: string) => {
      // Opened inside the click so popup blockers allow it, then pointed at the file
      const win = window.open("", "_blank");
      return run(`view:${fileId}`, async () => {
        try {
          const url = await getPrintFileLink(fileId, "inline");
          if (win) win.location.href = url;
        } catch (e) {
          win?.close();
          throw e;
        }
      });
    },
    downloadFile: (fileId: string) =>
      run(`file:${fileId}`, async () => startDownload(await getPrintFileLink(fileId, "attachment"))),
    downloadAll: (printOrderId: string) =>
      run(`zip:${printOrderId}`, async () => startDownload(`${API_BASE_URL}${await getPrintZipPath(printOrderId)}`)),
  };
}
