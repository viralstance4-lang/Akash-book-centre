import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { getAdminCoupons, createCoupon, updateCoupon, deleteCoupon, type Coupon, type CouponInput } from "../../api/coupons.api";
import CouponForm from "../../components/admin/CouponForm";
import type { ApiErrorResponse } from "../../types";
import { formatOrderDateTime } from "../../utils/formatDateTime";

const errorMessage = (e: unknown, fallback: string) => (e as AxiosError<ApiErrorResponse>).response?.data?.message ?? fallback;

const getStatus = (c: Coupon): { label: string; className: string } => {
  if (!c.isActive) return { label: "Inactive", className: "bg-gray-100 text-gray-500" };
  if (c.expiresAt && new Date(c.expiresAt) <= new Date()) return { label: "Expired", className: "bg-red-50 text-red-600" };
  if (c.startsAt && new Date(c.startsAt) > new Date()) return { label: "Scheduled", className: "bg-amber-50 text-amber-700" };
  if (c.maxUses != null && c.usedCount >= c.maxUses) return { label: "Used up", className: "bg-red-50 text-red-600" };
  return { label: "Active", className: "bg-emerald-50 text-emerald-700" };
};

const describeScope = (c: Coupon) => {
  if (c.appliesTo === "ALL") return "All products";
  const parts = [
    c.categories.length > 0 && c.categories.map((x) => x.category.name).join(", "),
    c.books.length > 0 && `${c.books.length} product${c.books.length > 1 ? "s" : ""}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : "No products left — edit to add some";
};

export default function AdminCouponsPage() {
  const queryClient = useQueryClient();
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const { data, isLoading } = useQuery({ queryKey: ["admin-coupons"], queryFn: getAdminCoupons });
  const coupons = data?.data ?? [];

  const closeForms = () => { setIsAdding(false); setEditingId(null); setError(""); };

  const saveMutation = useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CouponInput }) => (id ? updateCoupon(id, input) : createCoupon(input)),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] }); closeForms(); },
    onError: (e) => setError(errorMessage(e, "Failed to save coupon")),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteCoupon,
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["admin-coupons"] }); setError(""); },
    onError: (e) => setError(errorMessage(e, "Failed to delete coupon")),
  });

  if (isLoading) return <div className="space-y-3">{[1,2,3].map(i => <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />)}</div>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[0.72rem] uppercase tracking-[0.28em] text-text-muted">Manage</p>
          <h2 className="font-serif text-2xl text-text-primary">Coupon Codes</h2>
        </div>
        <button type="button" onClick={() => { closeForms(); setIsAdding(true); }}
          className="inline-flex items-center gap-2 rounded-full bg-[#1d1a17] px-4 py-2.5 text-sm text-white hover:-translate-y-0.5 hover:bg-black transition-all">
          <Plus size={15} /> Add Coupon
        </button>
      </div>

      {isAdding && (
        <div className="rounded-2xl border border-black/10 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-serif text-xl text-text-primary">New Coupon</h3>
            <button type="button" aria-label="Close" onClick={closeForms} className="rounded-full p-1.5 text-text-muted hover:bg-[#f4efe7]"><X size={16} /></button>
          </div>
          <CouponForm isSaving={saveMutation.isPending} serverError={error} onCancel={closeForms}
            onSave={(input) => saveMutation.mutate({ input })} />
        </div>
      )}

      {error && !isAdding && !editingId && <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-600">{error}</div>}

      {coupons.length === 0 && !isAdding ? (
        <div className="rounded-2xl border border-dashed border-black/10 bg-white px-6 py-12 text-center">
          <p className="font-serif text-xl text-text-primary">No coupons yet</p>
          <p className="mt-2 text-sm text-text-muted">Create your first coupon code.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {coupons.map((coupon) => (
            <div key={coupon.id} className="overflow-hidden rounded-2xl border border-black/8 bg-white">
              {editingId === coupon.id ? (
                <div className="p-5">
                  <CouponForm coupon={coupon} isSaving={saveMutation.isPending} serverError={error} onCancel={closeForms}
                    onSave={(input) => saveMutation.mutate({ id: coupon.id, input })} />
                </div>
              ) : (
                <div className="flex items-center gap-4 p-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-text-primary">{coupon.code}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${getStatus(coupon).className}`}>
                        {getStatus(coupon).label}
                      </span>
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                        {coupon.discountType === "percentage" ? `${Number(coupon.discountValue)}% off` : `₹${Number(coupon.discountValue)} off`}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-text-muted">
                      <span>{describeScope(coupon)}</span>
                      {coupon.minOrderAmount && <span>Min: ₹{Number(coupon.minOrderAmount)}</span>}
                      <span>Uses: {coupon.usedCount}{coupon.maxUses ? `/${coupon.maxUses}` : ""}</span>
                      {coupon.startsAt && <span>From: {formatOrderDateTime(coupon.startsAt)}</span>}
                      {coupon.expiresAt && <span>Expires: {formatOrderDateTime(coupon.expiresAt)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => { closeForms(); setEditingId(coupon.id); }}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-black/10 text-text-muted hover:text-text-primary">
                      <Pencil size={14} />
                    </button>
                    <button type="button" onClick={() => { if (window.confirm(`Delete coupon "${coupon.code}"? Customers will no longer be able to use it.`)) { deleteMutation.mutate(coupon.id); } }} disabled={deleteMutation.isPending}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-red-100 text-red-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
