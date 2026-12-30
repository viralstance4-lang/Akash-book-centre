import { Check, Copy, Mail, Share2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Book } from "../../types";
import { IconFacebook, IconTelegram, IconWhatsapp } from "./SocialIcons";

const rupees = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(v);

function defaultMessage(book: Book): string {
  const price = Number(book.price);
  const mrp = Number(book.comparePrice ?? 0);
  return `${book.title.trim()}\nPrice: ${rupees(price)}${mrp > price ? ` (MRP ${rupees(mrp)})` : ""}\n\nOrder from Akash Book Centre (ABC):`;
}

/** Shares one product's public link. Used by the admin Books page and the customer product page. */
export default function ShareProductDialog({ book, onClose }: { book: Book; onClose: () => void }) {
  const [message, setMessage] = useState(() => defaultMessage(book));
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  const link = `${window.location.origin}/books/${book.id}`;
  const fullText = `${message.trim()}\n${link}`.trim();
  const enc = encodeURIComponent;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async (what: "link" | "message") => {
    try {
      await navigator.clipboard.writeText(what === "link" ? link : fullText);
      setCopyFailed(false);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopyFailed(true);
    }
  };

  const shareViaDevice = () => {
    // Rejects when the admin closes the share sheet, which is not an error.
    navigator.share({ title: book.title, text: message.trim(), url: link }).catch(() => {});
  };

  const targets = [
    { name: "WhatsApp", href: `https://wa.me/?text=${enc(fullText)}`, icon: <IconWhatsapp />, color: "bg-[#25D366] text-white" },
    { name: "Telegram", href: `https://t.me/share/url?url=${enc(link)}&text=${enc(message.trim())}`, icon: <IconTelegram />, color: "bg-[#229ED9] text-white" },
    { name: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${enc(link)}`, icon: <IconFacebook />, color: "bg-[#1877F2] text-white" },
    { name: "Email", href: `mailto:?subject=${enc(book.title.trim())}&body=${enc(fullText)}`, icon: <Mail size={20} />, color: "bg-[#1d1a17] text-white" },
  ];
  const tile = "flex flex-col items-center gap-1.5 rounded-2xl border border-black/8 px-2 py-3 text-xs font-medium text-text-primary transition-colors hover:bg-[#f8f4ee]";
  const badge = "flex h-10 w-10 items-center justify-center rounded-full";

  // Rendered on <body> so page spacing and the mobile bottom bar cannot shift or cover it.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Share product"
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <img src={book.coverImageUrl} alt="" className="h-16 w-12 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-medium text-text-primary">Share product</h3>
            <p className="line-clamp-2 text-xs text-text-muted">{book.title}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-text-muted hover:bg-[#f4efe7]"><X size={18} /></button>
        </div>

        <label className="mt-4 block text-xs text-text-muted">
          Message (you can edit it; the product link is added at the end)
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={8}
            className="mt-1.5 w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm text-text-primary outline-none focus:border-black/20" />
        </label>

        <div className="mt-4 grid grid-cols-4 gap-2">
          {targets.map((t) => (
            <a key={t.name} href={t.href} className={tile}
              {...(t.name === "Email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
              <span className={`${badge} ${t.color}`}>{t.icon}</span>{t.name}
            </a>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-black/10 bg-[#fbf8f2] p-1.5 pl-4">
          <input readOnly value={link} aria-label="Product link" onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 bg-transparent text-xs text-text-primary outline-none" />
          <button type="button" onClick={() => void copy("link")}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#1d1a17] px-3 py-2 text-xs text-white hover:bg-black">
            {copied === "link" ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy link</>}
          </button>
        </div>
        {copyFailed && <p className="mt-2 text-xs text-red-600">Your browser blocked copying. Select the link above and copy it.</p>}

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy("message")}
            className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-black/10 px-4 py-2.5 text-xs text-text-primary hover:bg-[#f8f4ee]">
            {copied === "message" ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy message + link</>}
          </button>
          {typeof navigator.share === "function" && (
            <button type="button" onClick={shareViaDevice}
              className="inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-black/10 px-4 py-2.5 text-xs text-text-primary hover:bg-[#f8f4ee]">
              <Share2 size={13} /> More apps
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
