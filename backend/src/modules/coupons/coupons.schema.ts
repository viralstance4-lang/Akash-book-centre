import { z } from "zod";

const couponFields = z.object({
  code: z.string().trim().min(3).max(20).toUpperCase(),
  discountType: z.enum(["percentage", "fixed"]),
  discountValue: z.number().positive(),
  minOrderAmount: z.number().positive().nullable().optional(),
  // null == unlimited
  maxUses: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  appliesTo: z.enum(["ALL", "SELECTED"]).optional(),
  bookIds: z.array(z.string().uuid()).max(500).optional(),
  categoryIds: z.array(z.string().uuid()).max(100).optional(),
});

export const createCouponSchema = couponFields;
export const updateCouponSchema = couponFields.partial();

export const validateCouponSchema = z.object({
  code: z.string().trim().min(1),
});

export type CreateCouponInput = z.infer<typeof createCouponSchema>;
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;
