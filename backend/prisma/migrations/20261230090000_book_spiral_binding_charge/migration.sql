-- Spiral binding charge set per book. NULL means "use the default from site settings".
ALTER TABLE "Book" ADD COLUMN "spiralBindingCharge" DECIMAL(10,2);
