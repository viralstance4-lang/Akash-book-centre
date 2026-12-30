-- Coupons can start in the future and can be limited to chosen products/categories.
ALTER TABLE "Coupon" ADD COLUMN "startsAt" TIMESTAMP(3);
ALTER TABLE "Coupon" ADD COLUMN "appliesTo" TEXT NOT NULL DEFAULT 'ALL';

CREATE TABLE "CouponBook" (
    "couponId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    CONSTRAINT "CouponBook_pkey" PRIMARY KEY ("couponId", "bookId")
);
CREATE TABLE "CouponCategory" (
    "couponId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    CONSTRAINT "CouponCategory_pkey" PRIMARY KEY ("couponId", "categoryId")
);
CREATE INDEX "CouponBook_bookId_idx" ON "CouponBook"("bookId");
CREATE INDEX "CouponCategory_categoryId_idx" ON "CouponCategory"("categoryId");
CREATE INDEX "CouponUse_orderId_idx" ON "CouponUse"("orderId");

ALTER TABLE "CouponBook" ADD CONSTRAINT "CouponBook_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CouponBook" ADD CONSTRAINT "CouponBook_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CouponCategory" ADD CONSTRAINT "CouponCategory_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CouponCategory" ADD CONSTRAINT "CouponCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
