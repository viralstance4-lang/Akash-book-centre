import api from "./axios";
import type { ApiSuccessResponse } from "../types";

export type Coupon = {
  id: string;
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number | string;
  minOrderAmount?: number | string | null;
  maxUses?: number | null;
  usedCount: number;
  isActive: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  appliesTo: "ALL" | "SELECTED";
  books: { book: { id: string; title: string } }[];
  categories: { category: { id: string; name: string } }[];
  createdAt: string;
};

export type CouponInput = {
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  minOrderAmount: number | null;
  maxUses: number | null;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  appliesTo: "ALL" | "SELECTED";
  bookIds: string[];
  categoryIds: string[];
};

export type CouponValidation = {
  coupon: Pick<Coupon, "id" | "code" | "discountType" | "discountValue">;
  discount: number;
  /** Only some of the cart's products get the discount. */
  partial: boolean;
};

/** The server prices the discount from the customer's own cart. */
export const validateCoupon = async (code: string) => {
  const response = await api.post<ApiSuccessResponse<CouponValidation>>("/coupons/validate", { code });
  return response.data;
};

export const getAdminCoupons = async () => {
  const response = await api.get<ApiSuccessResponse<Coupon[]>>("/admin/coupons");
  return response.data;
};

export const createCoupon = async (data: CouponInput) => {
  const response = await api.post<ApiSuccessResponse<Coupon>>("/admin/coupons", data);
  return response.data;
};

export const updateCoupon = async (id: string, data: CouponInput) => {
  const response = await api.patch<ApiSuccessResponse<Coupon>>(`/admin/coupons/${id}`, data);
  return response.data;
};

export const deleteCoupon = async (id: string) => {
  const response = await api.delete(`/admin/coupons/${id}`);
  return response.data;
};
