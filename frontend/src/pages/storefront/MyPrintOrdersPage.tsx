import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Eye, FolderDown, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { getMyPrintOrders } from "../../api/print.api";
import { ToastViewport, useToast } from "../../components/ui/Toast";
import { usePrintFileDownloads } from "../../hooks/usePrintFileDownloads";
import { formatOrderDateTime } from "../../utils/formatDateTime";

const formatPrice = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);

const buttonClass =
  "inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs text-text-primary transition-colors hover:bg-[#f4efe7] disabled:opacity-50";

export default function MyPrintOrdersPage() {
  const { toast, showToast } = useToast();
  const { busyKey, viewFile, downloadFile, downloadAll } = usePrintFileDownloads((m) => showToast(false, m));
  const { data, isLoading, isError } = useQuery({ queryKey: ["my-print-orders"], queryFn: getMyPrintOrders });
  const orders = data?.data ?? [];

  return (
    <div className="space-y-4">
      <ToastViewport toast={toast} />
      <div>
        <Link to="/orders" className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-primary">
          <ArrowLeft size={14} /> Book orders
        </Link>
        <h1 className="mt-1 font-serif text-2xl text-text-primary sm:text-4xl">Print Orders</h1>
      </div>

      {isLoading && [1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />)}

      {!isLoading && orders.length === 0 && (
        <div className="rounded-3xl border border-dashed border-black/10 bg-[#fbf8f2] px-6 py-14 text-center">
          <p className="font-serif text-2xl text-text-primary">{isError ? "Couldn't load your print orders" : "No print orders yet"}</p>
          <p className="mt-2 text-sm text-text-muted">
            {isError ? "Please refresh the page to try again." : "PDFs you send for printing will appear here."}
          </p>
          {!isError && (
            <Link to="/print-book" className="mt-5 inline-flex rounded-full bg-[#1d1a17] px-5 py-2.5 text-sm text-white hover:bg-black">Print a PDF</Link>
          )}
        </div>
      )}

      {orders.map((order) => {
        const files = order.files ?? [];
        return (
          <article key={order.id} className="rounded-2xl border border-black/8 bg-[#fbf8f2] p-3.5 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-serif text-lg text-text-primary">#{order.id.slice(0, 8)}</p>
                <p className="mt-0.5 text-xs text-text-muted">{formatOrderDateTime(order.createdAt)}</p>
                <p className="mt-1.5 text-xs font-medium uppercase tracking-wide text-text-primary">{order.status.replace(/_/g, " ")}</p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <p className="font-serif text-lg text-[#8f2d22]">{formatPrice(Number(order.totalPrice) + Number(order.deliveryCharge ?? 0))}</p>
                {files.length > 1 && (
                  <button type="button" disabled={busyKey === `zip:${order.id}`} onClick={() => downloadAll(order.id)} className={buttonClass}>
                    {busyKey === `zip:${order.id}` ? <Loader2 size={12} className="animate-spin" /> : <FolderDown size={12} />}
                    Download all ({files.length})
                  </button>
                )}
              </div>
            </div>

            <ul className="mt-3 space-y-2">
              {files.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/8 bg-white px-3 py-2.5">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate text-sm text-text-primary">{f.originalName}</p>
                    <p className="text-xs text-text-muted">{f.fileSize || "—"} · {f.pageCount} pages · {f.copies} {f.copies === 1 ? "copy" : "copies"}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={busyKey === `view:${f.id}`} onClick={() => viewFile(f.id)} className={buttonClass}>
                      {busyKey === `view:${f.id}` ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />} View
                    </button>
                    <button type="button" disabled={busyKey === `file:${f.id}`} onClick={() => downloadFile(f.id)} className={buttonClass}>
                      {busyKey === `file:${f.id}` ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Download
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}
