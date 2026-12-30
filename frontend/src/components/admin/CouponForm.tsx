import { useQuery } from "@tanstack/react-query";
import { Save, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getBooks } from "../../api/books.api";
import { getCategories } from "../../api/categories.api";
import type { Coupon, CouponInput } from "../../api/coupons.api";

const labelClass = "mb-1.5 block text-xs uppercase tracking-widest text-text-muted";
const inputClass = "w-full rounded-xl border border-black/10 bg-[#f8f4ee] px-4 py-2.5 text-sm outline-none focus:border-black/25 focus:bg-white";

/** ISO timestamp → the local "YYYY-MM-DDTHH:mm" that datetime-local inputs use. */
const toLocalInput = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

type Props = {
  coupon?: Coupon;
  isSaving: boolean;
  serverError: string;
  onSave: (data: CouponInput) => void;
  onCancel: () => void;
};

export default function CouponForm({ coupon, isSaving, serverError, onSave, onCancel }: Props) {
  const [form, setForm] = useState({
    code:           coupon?.code ?? "",
    discountType:   coupon?.discountType ?? ("percentage" as "percentage" | "fixed"),
    discountValue:  coupon ? String(Number(coupon.discountValue)) : "",
    minOrderAmount: coupon?.minOrderAmount ? String(Number(coupon.minOrderAmount)) : "",
    maxUses:        coupon?.maxUses ? String(coupon.maxUses) : "",
    isActive:       coupon?.isActive ?? true,
    startsAt:       toLocalInput(coupon?.startsAt),
    expiresAt:      toLocalInput(coupon?.expiresAt),
    appliesTo:      coupon?.appliesTo ?? ("ALL" as "ALL" | "SELECTED"),
  });
  const [books, setBooks]             = useState(coupon?.books.map((b) => b.book) ?? []);
  const [categoryIds, setCategoryIds] = useState(coupon?.categories.map((c) => c.category.id) ?? []);
  const [bookSearch, setBookSearch]   = useState("");
  const [debounced, setDebounced]     = useState("");
  const [error, setError]             = useState("");

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const isSelected = form.appliesTo === "SELECTED";

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(bookSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [bookSearch]);

  const { data: categoriesData } = useQuery({ queryKey: ["categories"], queryFn: getCategories, enabled: isSelected });
  const { data: searchData, isFetching } = useQuery({
    queryKey: ["books", "coupon-picker", debounced],
    queryFn:  () => getBooks({ q: debounced, limit: 15, page: 1 }),
    enabled:  isSelected && debounced !== "",
  });
  const matches = (searchData?.data.books ?? []).filter((b) => !books.some((s) => s.id === b.id));

  const handleSave = () => {
    const discountValue = Number(form.discountValue);
    if (form.code.trim().length < 3) return setError("Coupon code must be at least 3 characters");
    if (!Number.isFinite(discountValue) || discountValue <= 0) return setError("Discount value must be a positive number");
    if (form.discountType === "percentage" && discountValue > 100) return setError("Percentage discount cannot exceed 100%");
    if (form.minOrderAmount && !(Number(form.minOrderAmount) > 0)) return setError("Minimum order amount must be more than 0, or left empty");
    if (form.maxUses && !(Number.isInteger(Number(form.maxUses)) && Number(form.maxUses) > 0)) return setError("Max uses must be a whole number, or left empty for unlimited");
    if (form.startsAt && form.expiresAt && form.startsAt >= form.expiresAt) return setError("Expiry must be after the start date");
    if (isSelected && books.length + categoryIds.length === 0) return setError("Select at least one product or category");
    setError("");
    onSave({
      code:           form.code.trim(),
      discountType:   form.discountType,
      discountValue,
      minOrderAmount: form.minOrderAmount ? Number(form.minOrderAmount) : null,
      maxUses:        form.maxUses ? Number(form.maxUses) : null,
      isActive:       form.isActive,
      startsAt:       toIso(form.startsAt),
      expiresAt:      toIso(form.expiresAt),
      appliesTo:      form.appliesTo,
      bookIds:        isSelected ? books.map((b) => b.id) : [],
      categoryIds:    isSelected ? categoryIds : [],
    });
  };

  const shownError = error || serverError;

  return (
    <div>
      {shownError && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{shownError}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Coupon Code *</span>
          <input type="text" maxLength={20} value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="e.g. SAVE20" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Discount Type *</span>
          <select value={form.discountType} onChange={(e) => set({ discountType: e.target.value as "percentage" | "fixed" })} className={inputClass}>
            <option value="percentage">Percentage (%)</option>
            <option value="fixed">Fixed Amount (₹)</option>
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>Discount Value *</span>
          <input type="number" min={0} max={form.discountType === "percentage" ? 100 : undefined} value={form.discountValue}
            onChange={(e) => set({ discountValue: e.target.value })}
            placeholder={form.discountType === "percentage" ? "e.g. 10 for 10%" : "e.g. 50 for ₹50"} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Min Order Amount (₹)</span>
          <input type="number" min={0} value={form.minOrderAmount} onChange={(e) => set({ minOrderAmount: e.target.value })} placeholder="Optional" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Valid From</span>
          <input type="datetime-local" value={form.startsAt} onChange={(e) => set({ startsAt: e.target.value })} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Expires At</span>
          <input type="datetime-local" value={form.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Max Uses</span>
          <input type="number" min={1} value={form.maxUses} onChange={(e) => set({ maxUses: e.target.value })} placeholder="Optional (unlimited)" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Applies To</span>
          <select value={form.appliesTo} onChange={(e) => set({ appliesTo: e.target.value as "ALL" | "SELECTED" })} className={inputClass}>
            <option value="ALL">All products</option>
            <option value="SELECTED">Selected products / categories</option>
          </select>
        </label>
      </div>

      {isSelected && (
        <div className="mt-4 space-y-4 rounded-xl border border-black/10 p-4">
          <div>
            <p className={labelClass}>Categories ({categoryIds.length} selected)</p>
            <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
              {(categoriesData?.data ?? []).map((c) => {
                const on = categoryIds.includes(c.id);
                return (
                  <button key={c.id} type="button" aria-pressed={on}
                    onClick={() => setCategoryIds((ids) => (on ? ids.filter((id) => id !== c.id) : [...ids, c.id]))}
                    className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${on ? "border-[#1d1a17] bg-[#1d1a17] text-white" : "border-black/10 bg-white text-text-primary hover:bg-[#f4efe7]"}`}>
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className={labelClass}>Products ({books.length} selected)</p>
            {books.length > 0 && (
              <div className="mb-2 max-h-40 space-y-1 overflow-y-auto">
                {books.map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 rounded-lg bg-[#f4efe7] px-3 py-1.5 text-xs">
                    <span className="truncate">{b.title}</span>
                    <button type="button" aria-label={`Remove ${b.title}`} onClick={() => setBooks((s) => s.filter((x) => x.id !== b.id))} className="shrink-0 rounded-full p-1 hover:bg-black/10"><X size={12} /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input type="text" value={bookSearch} onChange={(e) => setBookSearch(e.target.value)} placeholder="Search products to add..." className={`${inputClass} pl-9`} />
            </div>
            {debounced && (
              <div className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-black/10 bg-white">
                {matches.map((b) => (
                  <button key={b.id} type="button" onClick={() => setBooks((s) => [...s, { id: b.id, title: b.title }])}
                    className="block w-full truncate px-3 py-2 text-left text-xs hover:bg-[#f4efe7]">
                    {b.title} · ₹{Number(b.price)}
                  </button>
                ))}
                {matches.length === 0 && <p className="px-3 py-2 text-xs text-text-muted">{isFetching ? "Searching..." : "No more products found"}</p>}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs uppercase tracking-widest text-text-muted">Active</span>
          <button type="button" role="switch" aria-checked={form.isActive} aria-label="Active" onClick={() => set({ isActive: !form.isActive })}
            className={`relative h-6 w-11 rounded-full transition-colors ${form.isActive ? "bg-emerald-500" : "bg-gray-200"}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${form.isActive ? "left-[calc(100%-1.375rem)]" : "left-0.5"}`} />
          </button>
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={onCancel} className="rounded-full border border-black/10 px-4 py-2 text-sm text-text-muted">Cancel</button>
          <button type="button" onClick={handleSave} disabled={isSaving}
            className="inline-flex items-center gap-2 rounded-full bg-[#1d1a17] px-5 py-2 text-sm text-white hover:bg-black disabled:opacity-60">
            <Save size={14} />{isSaving ? "Saving..." : "Save Coupon"}
          </button>
        </div>
      </div>
    </div>
  );
}
