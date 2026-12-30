import { Prisma } from "@prisma/client";
import AppError from "../../lib/AppError";
import prisma from "../../lib/prisma";
import type { CreateCouponInput, UpdateCouponInput } from "./coupons.schema";

type Db = Prisma.TransactionClient;
type CouponItem = { bookId: string; quantity: number; price: Prisma.Decimal };

const formatIst = (date: Date) =>
  date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

// ── Redemption bookkeeping ───────────────────────────────────────────────────
// A coupon is claimed when the order is placed, which for online payments is
// before any money moves. These helpers hand it back when the order falls through.

/** Hands back the coupon held by an order that was cancelled or whose payment failed. */
export const releaseCouponForOrder = async (db: Db, orderId: string) => {
  await db.$executeRaw`
    WITH released AS (DELETE FROM "CouponUse" WHERE "orderId" = ${orderId}::uuid RETURNING "couponId")
    UPDATE "Coupon" c SET "usedCount" = GREATEST(c."usedCount" - 1, 0)
    FROM released r WHERE c.id = r."couponId"`;
};

/**
 * Hands back uses held by online orders that were never paid (checkout closed, tab
 * lost): the customer's own straight away so they can retry, anyone else's after an hour.
 */
const releaseAbandonedUses = async (couponId: string, userId: string) => {
  await prisma.$executeRaw`
    WITH released AS (
      DELETE FROM "CouponUse" u USING "Order" o, "Payment" p
      WHERE u."couponId" = ${couponId}::uuid AND o.id = u."orderId" AND p."orderId" = o.id
        AND o.status = 'PENDING' AND p.status = 'PENDING' AND p.method = 'ONLINE'
        AND (u."userId" = ${userId}::uuid OR u."createdAt" < ${new Date(Date.now() - 60 * 60 * 1000)})
      RETURNING u.id
    )
    UPDATE "Coupon" SET "usedCount" = GREATEST("usedCount" - (SELECT count(*) FROM released)::int, 0)
    WHERE id = ${couponId}::uuid AND EXISTS (SELECT 1 FROM released)`;
};

/** Re-records the use when an order whose hold was released above gets paid after all. */
export const ensureCouponClaimed = async (db: Db, order: { id: string; userId: string; couponCode: string | null }) => {
  if (!order.couponCode) return;
  const coupon = await db.coupon.findUnique({ where: { code: order.couponCode } });
  if (!coupon) return;
  const { count } = await db.couponUse.createMany({
    data: [{ couponId: coupon.id, userId: order.userId, orderId: order.id }],
    skipDuplicates: true,
  });
  if (count) await db.coupon.update({ where: { id: coupon.id }, data: { usedCount: { increment: 1 } } });
};

// ── Applying a coupon ────────────────────────────────────────────────────────

/** Ids of the given books that the coupon covers, directly or through a category. */
const getEligibleBookIds = async (
  coupon: { appliesTo: string; books: { bookId: string }[]; categories: { categoryId: string }[] },
  bookIds: string[],
): Promise<Set<string>> => {
  if (coupon.appliesTo === "ALL") return new Set(bookIds);
  const categoryId = { in: coupon.categories.map((c) => c.categoryId) };
  const eligible = await prisma.book.findMany({
    where: {
      id: { in: bookIds },
      OR: [
        { id: { in: coupon.books.map((b) => b.bookId) } },
        { categoryId },
        { bookCategories:    { some: { categoryId } } },
        { bookSubcategories: { some: { subcategory: { categoryId } } } },
      ],
    },
    select: { id: true },
  });
  return new Set(eligible.map((b) => b.id));
};

/**
 * Checks every condition of a coupon against the customer's items and returns the
 * discount. Discounts are on product prices only — not binding or delivery charges.
 */
export const applyCoupon = async (code: string, userId: string, items: CouponItem[]) => {
  const coupon = await prisma.coupon.findUnique({
    where: { code: code.trim().toUpperCase() },
    include: { books: true, categories: true },
  });
  if (!coupon) throw new AppError("Invalid coupon code", 400, "INVALID_COUPON");
  if (!coupon.isActive) throw new AppError("This coupon is no longer active", 400, "COUPON_INACTIVE");

  const now = new Date();
  if (coupon.startsAt && coupon.startsAt > now)
    throw new AppError(`This coupon is valid from ${formatIst(coupon.startsAt)}`, 400, "COUPON_NOT_STARTED");
  if (coupon.expiresAt && coupon.expiresAt <= now) throw new AppError("Coupon has expired", 400, "COUPON_EXPIRED");

  const lineTotal = (i: CouponItem) => new Prisma.Decimal(i.price).mul(i.quantity);
  const sum       = (list: CouponItem[]) => list.reduce((t, i) => t.plus(lineTotal(i)), new Prisma.Decimal(0));

  if (coupon.minOrderAmount && sum(items).lt(coupon.minOrderAmount)) {
    const missing = coupon.minOrderAmount.minus(sum(items));
    throw new AppError(
      `Minimum order for this coupon is ₹${coupon.minOrderAmount}. Add books worth ₹${missing} more`,
      400, "COUPON_MIN_ORDER",
    );
  }

  const eligibleIds    = await getEligibleBookIds(coupon, items.map((i) => i.bookId));
  const eligibleAmount = sum(items.filter((i) => eligibleIds.has(i.bookId)));
  if (eligibleAmount.lte(0))
    throw new AppError("This coupon doesn't apply to any product in your cart", 400, "COUPON_NOT_APPLICABLE");

  await releaseAbandonedUses(coupon.id, userId);
  const [alreadyUsed, current] = await Promise.all([
    prisma.couponUse.findFirst({ where: { couponId: coupon.id, userId } }),
    prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id }, select: { usedCount: true } }),
  ]);
  if (alreadyUsed) throw new AppError("You have already used this coupon", 400, "COUPON_ALREADY_USED");
  if (coupon.maxUses != null && current.usedCount >= coupon.maxUses)
    throw new AppError("Coupon usage limit reached", 400, "COUPON_LIMIT_REACHED");

  const discount = coupon.discountType === "percentage"
    ? eligibleAmount.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
    : Prisma.Decimal.min(coupon.discountValue, eligibleAmount);

  return { coupon, discount: Prisma.Decimal.min(discount, eligibleAmount), partial: eligibleIds.size < new Set(items.map((i) => i.bookId)).size };
};

/** Checkout preview — priced from the customer's saved cart, exactly like the order will be. */
export const previewCoupon = async (code: string, userId: string) => {
  const cart = await prisma.cart.findUnique({ where: { userId }, include: { items: { include: { book: { select: { price: true } } } } } });
  if (!cart?.items.length) throw new AppError("Cart is empty", 400, "CART_EMPTY");
  const { coupon, discount, partial } = await applyCoupon(
    code, userId, cart.items.map((i) => ({ bookId: i.bookId, quantity: i.quantity, price: i.book.price })),
  );
  return {
    coupon: { id: coupon.id, code: coupon.code, discountType: coupon.discountType, discountValue: Number(coupon.discountValue) },
    discount: discount.toNumber(),
    /** True when only some of the cart's products get the discount */
    partial,
  };
};

// ── Admin ────────────────────────────────────────────────────────────────────

const adminInclude = {
  books:      { include: { book: { select: { id: true, title: true } } } },
  categories: { include: { category: { select: { id: true, name: true } } } },
} as const;

type CouponRules = Pick<UpdateCouponInput, "discountType" | "appliesTo"> & {
  discountValue: number; startsAt?: Date | null; expiresAt?: Date | null; targets: number;
};
const assertValidRules = (r: CouponRules) => {
  if (r.discountType === "percentage" && r.discountValue > 100)
    throw new AppError("Percentage discount cannot exceed 100%", 400, "INVALID_DISCOUNT");
  if (r.startsAt && r.expiresAt && r.startsAt >= r.expiresAt)
    throw new AppError("Expiry must be after the start date", 400, "INVALID_VALIDITY");
  if (r.appliesTo === "SELECTED" && r.targets === 0)
    throw new AppError("Select at least one product or category for this coupon", 400, "NO_APPLICABLE_PRODUCTS");
};

const toDate = (v: string | null | undefined) => (v ? new Date(v) : v === null ? null : undefined);

const rethrowDuplicateCode = (err: unknown): never => {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
    throw new AppError("Coupon code already exists", 409, "COUPON_EXISTS");
  throw err;
};

export const getAllCoupons = async () =>
  prisma.coupon.findMany({ include: adminInclude, orderBy: { createdAt: "desc" } });

export const createCoupon = async ({ bookIds = [], categoryIds = [], ...data }: CreateCouponInput) => {
  const startsAt  = toDate(data.startsAt);
  const expiresAt = toDate(data.expiresAt);
  assertValidRules({ ...data, startsAt, expiresAt, targets: bookIds.length + categoryIds.length });
  return prisma.coupon.create({
    data: {
      ...data, startsAt, expiresAt,
      books:      { create: bookIds.map((bookId) => ({ bookId })) },
      categories: { create: categoryIds.map((categoryId) => ({ categoryId })) },
    },
    include: adminInclude,
  }).catch(rethrowDuplicateCode);
};

export const updateCoupon = async (id: string, { bookIds, categoryIds, ...data }: UpdateCouponInput) => {
  const existing = await prisma.coupon.findUnique({ where: { id }, include: { books: true, categories: true } });
  if (!existing) throw new AppError("Coupon not found", 404, "COUPON_NOT_FOUND");

  const startsAt  = toDate(data.startsAt);
  const expiresAt = toDate(data.expiresAt);
  assertValidRules({
    discountType:  data.discountType  ?? (existing.discountType as "percentage" | "fixed"),
    discountValue: data.discountValue ?? Number(existing.discountValue),
    appliesTo:     data.appliesTo     ?? (existing.appliesTo as "ALL" | "SELECTED"),
    startsAt:      startsAt  === undefined ? existing.startsAt  : startsAt,
    expiresAt:     expiresAt === undefined ? existing.expiresAt : expiresAt,
    targets:       (bookIds ?? existing.books).length + (categoryIds ?? existing.categories).length,
  });

  return prisma.coupon.update({
    where: { id },
    data: {
      ...data, startsAt, expiresAt,
      ...(bookIds     && { books:      { deleteMany: {}, create: bookIds.map((bookId) => ({ bookId })) } }),
      ...(categoryIds && { categories: { deleteMany: {}, create: categoryIds.map((categoryId) => ({ categoryId })) } }),
    },
    include: adminInclude,
  }).catch(rethrowDuplicateCode);
};

export const deleteCoupon = async (id: string) => prisma.coupon.delete({ where: { id } });
