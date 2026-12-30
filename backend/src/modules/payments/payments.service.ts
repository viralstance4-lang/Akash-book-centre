import crypto from "crypto";

import env from "../../config/env";
import AppError from "../../lib/AppError";
import logger from "../../config/logger";
import { sendAdminOrderNotification, sendInvoiceNotification, sendOrderInvoice } from "../../lib/email";
import { generateInvoicePdf } from "../../lib/invoice";
import prisma from "../../lib/prisma";
import { ensureCouponClaimed, releaseCouponForOrder } from "../coupons/coupons.service";

// Webhook-driven confirmation for the `payment.captured` event — the safety net for
// when a customer's browser/connection drops after Razorpay captures the charge but
// before the client calls /payments/verify. Purely a status flip (payment SUCCESS,
// order/print-order CONFIRMED) — no emails are sent here, since /verify remains the
// primary path and already sends invoices in the common case.
//
// Idempotent: Razorpay may redeliver the same webhook, and /verify may also race with
// it. Every write is a conditional updateMany guarded by the row's current status, so
// a repeat delivery (or a delivery that loses the race to /verify) finds count === 0
// and safely no-ops instead of double-processing.
export const confirmCapturedPayment = async (razorpayOrderId: string, razorpayPaymentId: string) => {
  let confirmedOrderId: string | undefined;

  await prisma.$transaction(async (tx) => {
    const paymentUpdate = await tx.payment.updateMany({
      where: { razorpayOrderId, status: { not: "SUCCESS" } },
      data:  { status: "SUCCESS", razorpayPaymentId },
    });

    if (paymentUpdate.count === 0) return;

    const payment = await tx.payment.findFirst({ where: { razorpayOrderId } });
    if (!payment) return;

    const orderUpdate = await tx.order.updateMany({
      where: { id: payment.orderId, status: "PENDING" },
      data:  { status: "CONFIRMED" },
    });

    if (orderUpdate.count > 0) {
      confirmedOrderId = payment.orderId;
      await ensureCouponClaimed(tx, await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } }));
    }
  });

  if (confirmedOrderId) {
    logger.info({ razorpayOrderId, orderId: confirmedOrderId }, "[WEBHOOK] Order confirmed via payment.captured");
    return;
  }

  // Not a regular book order (or already finalized) — check print orders, which store
  // their own razorpayOrderId directly (no separate Payment row).
  const printOrderUpdate = await prisma.printOrder.updateMany({
    where: { razorpayOrderId, status: "AWAITING_PAYMENT" },
    data:  { status: "CONFIRMED", razorpayPaymentId },
  });

  if (printOrderUpdate.count > 0) {
    logger.info({ razorpayOrderId }, "[WEBHOOK] Print order confirmed via payment.captured");
    return;
  }

  logger.info({ razorpayOrderId }, "[WEBHOOK] payment.captured — nothing to update (already confirmed or unknown order)");
};

// Webhook-driven cleanup for the `payment.failed` event — without this, a
// customer whose card is declined (or who closes the Razorpay checkout after
// Razorpay itself reports failure) leaves the order stuck PENDING with its
// stock permanently decremented, since neither /verify nor cancelOrder ever
// runs for a checkout the client-side flow never completes. Mirrors the
// stock-restore + cancel done by /verify's own signature-mismatch branch.
// Idempotent via the same conditional-updateMany pattern as confirmCapturedPayment.
export const handlePaymentFailedWebhook = async (razorpayOrderId: string) => {
  const payment = await prisma.payment.findFirst({
    where: { razorpayOrderId },
    include: { order: { include: { items: true } } },
  });
  if (!payment) return;

  await prisma.$transaction(async (tx) => {
    const paymentUpdate = await tx.payment.updateMany({
      where: { razorpayOrderId, status: "PENDING" },
      data:  { status: "FAILED" },
    });
    if (paymentUpdate.count === 0) return;

    const orderUpdate = await tx.order.updateMany({
      where: { id: payment.orderId, status: "PENDING" },
      data:  { status: "CANCELLED" },
    });
    if (orderUpdate.count === 0) return;
    await releaseCouponForOrder(tx, payment.orderId);

    for (const item of payment.order.items) {
      await tx.book.update({ where: { id: item.bookId }, data: { stock: { increment: item.quantity } } });
    }
  });
};

export const verifyPayment = async (
  userId: string,
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string,
) => {
  const payment = await prisma.payment.findFirst({
    where: {
      razorpayOrderId,
    },
    include: {
      order: {
        include: {
          items: {
            include: {
              book: {
                select: {
                  id: true,
                  title: true,
                  author: true,
                  coverImageUrl: true,
                  stock: true,
                },
              },
            },
          },
          payment: true,
        },
      },
    },
  });

  if (!payment) {
    throw new AppError("Payment not found", 404, "PAYMENT_NOT_FOUND");
  }

  if (payment.order.userId !== userId) {
    throw new AppError("Forbidden", 403, "FORBIDDEN");
  }

  const expectedSignature = crypto
    .createHmac("sha256", env.RAZORPAY_KEY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  if (expectedSignature !== razorpaySignature) {
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: {
          id: payment.id,
        },
        data: {
          status: "FAILED",
          razorpayPaymentId,
          razorpaySignature,
        },
      });

      if (payment.order.status !== "CANCELLED") {
        for (const item of payment.order.items) {
          await tx.book.update({
            where: {
              id: item.bookId,
            },
            data: {
              stock: {
                increment: item.quantity,
              },
            },
          });
        }

        await tx.order.update({
          where: {
            id: payment.orderId,
          },
          data: {
            status: "CANCELLED",
          },
        });
        await releaseCouponForOrder(tx, payment.orderId);
      }
    });

    throw new AppError(
      "Payment verification failed",
      400,
      "PAYMENT_VERIFICATION_FAILED",
    );
  }

  const [, updatedOrder] = await prisma.$transaction([
    prisma.payment.update({
      where: {
        id: payment.id,
      },
      data: {
        status: "SUCCESS",
        razorpayPaymentId,
        razorpaySignature,
      },
    }),
    prisma.order.update({
      where: {
        id: payment.orderId,
      },
      data: {
        status: "CONFIRMED",
      },
      include: {
        items: {
          include: {
            book: {
              select: {
                id: true,
                title: true,
                author: true,
                coverImageUrl: true,
                stock: true,
              },
            },
          },
        },
        payment: true,
      },
    }),
  ]);

  await prisma.$transaction((tx) => ensureCouponClaimed(tx, updatedOrder)).catch((err) =>
    logger.error({ err: (err as Error).message, orderId: updatedOrder.id }, "[COUPON] Could not record coupon use"),
  );

  // Send invoice emails after successful payment
  const customerEmail   = (updatedOrder as any).customerEmail ?? undefined;
  const shippingAddress = (updatedOrder as any).shippingAddress ?? {};
  const invNum          = (updatedOrder as any).invoiceNumber as string | undefined;
  const finalAmt        = Number(updatedOrder.payment?.amount ?? 0);
  const subtotal        = Number((updatedOrder as any).totalAmount ?? finalAmt);
  const deliveryCharge  = Number((updatedOrder as any).deliveryCharge ?? 0);
  const discount        = Number((updatedOrder as any).discountAmount ?? 0);

  const orderData = {
    orderId:       updatedOrder.id,
    items: updatedOrder.items.map((i) => ({
      title:        i.book.title,
      imageUrl:     i.book.coverImageUrl,
      quantity:     i.quantity,
      price:        Number(i.priceAtPurchase),
      bindingType:  (i as any).bindingType  ?? "NONE",
      bindingExtra: Number((i as any).bindingExtra ?? 0),
    })),
    total:         finalAmt,
    deliveryCharge,
    discount,
    paymentMethod: "ONLINE",
    shippingAddress,
    createdAt:     updatedOrder.createdAt.toISOString(),
    customerEmail,
    invoiceNumber: invNum,
  };

  // Payment confirmed — now safe to clear the cart
  prisma.cart.findUnique({ where: { userId } })
    .then((cart) => cart ? prisma.cartItem.deleteMany({ where: { cartId: cart.id } }) : null)
    .catch(() => {});

  sendAdminOrderNotification(orderData).catch(() => {});
  sendInvoiceNotification({
    orderId:       updatedOrder.id,
    orderType:     "BOOK",
    customerName:  shippingAddress.name ?? "Customer",
    customerEmail,
    total:         finalAmt,
    paymentMethod: "ONLINE",
  }).catch(() => {});

  if (customerEmail) {
    const sendWithPdf = async () => {
      try {
        const pdfBuffer = invNum ? await generateInvoicePdf({
          invoiceNumber:  invNum,
          orderId:        updatedOrder.id,
          createdAt:      updatedOrder.createdAt,
          customerName:   shippingAddress.name ?? "Customer",
          customerEmail,
          shippingAddress,
          items: updatedOrder.items.map((i) => ({
            name:         i.book.title,
            imageUrl:     i.book.coverImageUrl,
            quantity:     i.quantity,
            unitPrice:    Number(i.priceAtPurchase),
            bindingType:  (i as any).bindingType  ?? "NONE",
            bindingExtra: Number((i as any).bindingExtra ?? 0),
          })),
          subtotal,
          deliveryCharge,
          discount,
          total:         finalAmt,
          paymentMethod: "ONLINE",
        }) : undefined;
        await sendOrderInvoice(customerEmail, orderData, pdfBuffer);
        await prisma.order.update({
          where: { id: updatedOrder.id },
          data:  { invoiceSent: true, invoiceSentAt: new Date() },
        });
      } catch (err) {
        logger.error({ err: (err as Error).message, orderId: updatedOrder.id }, "[INVOICE] Online order invoice failed");
      }
    };
    sendWithPdf().catch(() => {});
  }

  return updatedOrder;
};
