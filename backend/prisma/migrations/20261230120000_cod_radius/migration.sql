-- Cash on Delivery is offered only within this straight-line distance of the store.
ALTER TABLE "ShippingSettings" ADD COLUMN "codRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 3;
