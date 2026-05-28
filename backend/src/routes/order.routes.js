import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { Product } from "../models/Product.model.js";
import { Order } from "../models/Order.model.js";
import { User } from "../models/User.model.js";
import { Cart } from "../models/Cart.model.js";
import { computeEcoPointsForOrder, ecoPointsToDiscountCents } from "../lib/ecoPoints.js";
import Stripe from "stripe";

const router = Router();

function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key);
}

router.post("/", requireAuth, async (req, res, next) => {
  try {
    const { items, redeemEcoPoints } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "items[] required" });
    }
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    let redeem = Math.min(Number(redeemEcoPoints || 0), user.ecoPoints);
    redeem = Math.max(0, Math.floor(redeem));

    const lines = [];
    for (const item of items) {
      const p = await Product.findById(item.productId);
      if (!p || p.isActive === false) {
        return res.status(400).json({ message: `Invalid product ${item.productId}` });
      }
      const qty = Math.max(1, Number(item.quantity || 1));
      if (p.stock < qty) {
        return res.status(400).json({ message: `Insufficient stock for ${p.name}` });
      }
      lines.push({
        productId: p._id,
        quantity: qty,
        unitPrice: p.price,
        ecoScoreAtPurchase: p.ecoScore,
      });
    }

    const subtotalCents = lines.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.quantity, 0);
    const discountCents = Math.min(ecoPointsToDiscountCents(redeem), subtotalCents);
    const payableCents = subtotalCents - discountCents;

    const ecoPointsEarned = computeEcoPointsForOrder(lines);

    const order = await Order.create({
      userId: user._id,
      products: lines,
      lines,
      subtotal: subtotalCents / 100,
      total: payableCents / 100,
      finalAmount: payableCents / 100,
      ecoPointsEarned,
      ecoPointsUsed: redeem,
      ecoPointsRedeemed: redeem,
      discountApplied: discountCents / 100,
      discountFromEcoPoints: discountCents / 100,
      status: "pending",
    });

    await User.findByIdAndUpdate(user._id, {
      $inc: { ecoPoints: -redeem, totalRedeemedPoints: redeem },
      $set: { cartEcoPoints: 0 },
      $push: {
        sessionActivity: {
          $each: lines.map((l) => ({
            productId: l.productId,
            event: "purchase",
            at: new Date(),
          })),
          $slice: -200,
        },
        interactionHistory: {
          $each: lines.map((l) => ({
            productId: l.productId,
            purchased: true,
            at: new Date(),
          })),
          $slice: -500,
        },
        purchaseHistory: {
          $each: lines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            at: new Date(),
          })),
          $slice: -500,
        },
      },
    });

    for (const l of lines) {
      await Product.findByIdAndUpdate(l.productId, { $inc: { stock: -l.quantity } });
    }
    await Cart.findOneAndUpdate(
      { userId: req.userId },
      { $set: { items: [], subtotal: 0, ecoPointsPreview: 0 } },
      { upsert: true }
    );

    const stripe = stripeClient();
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
    if (stripe) {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        client_reference_id: String(order._id),
        success_url: `${frontendUrl}/cart?paid=1&order=${order._id}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendUrl}/cart?canceled=1&order=${order._id}`,
        line_items: [
          {
            price_data: {
              currency: "usd",
              product_data: { name: `Order ${order._id}` },
              unit_amount: payableCents,
            },
            quantity: 1,
          },
        ],
      });

      order.status = "pending_payment";
      order.paymentProvider = "stripe";
      order.paymentIntentId = session.id;
      await order.save();

      return res.status(201).json({
        order,
        message: "Order created. Redirect to Stripe Checkout to pay.",
        payment: { provider: "stripe", checkoutUrl: session.url, sessionId: session.id },
      });
    }

    res.status(201).json({
      order,
      message: "Order created (payment placeholder — integrate gateway in Phase 4)",
      payment: { amountDue: payableCents / 100, currency: "USD" },
    });
  } catch (e) {
    next(e);
  }
});

router.get("/mine", requireAuth, async (req, res, next) => {
  try {
    const orders = await Order.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(50).lean();
    res.json(orders);
  } catch (e) {
    next(e);
  }
});

/** Simulate payment success — replace with real webhook in Phase 4 */
router.post("/:id/confirm-payment", requireAuth, async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, userId: req.userId });
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.status === "paid") {
      return res.json(order);
    }
    order.status = "paid";
    order.paymentProvider = "mock";
    order.paymentIntentId = `mock_${order._id}`;
    await order.save();
    await User.findByIdAndUpdate(req.userId, {
      $inc: { ecoPoints: order.ecoPointsEarned, totalEarnedPoints: order.ecoPointsEarned },
      $set: { cartEcoPoints: 0, cartItems: [] },
    });
    res.json(order);
  } catch (e) {
    next(e);
  }
});

/** Stripe success return verification (demo-friendly alternative to webhooks). */
router.post("/:id/confirm-stripe", requireAuth, async (req, res, next) => {
  try {
    const { sessionId } = req.body || {};
    const stripe = stripeClient();
    if (!stripe) return res.status(400).json({ message: "Stripe is not configured" });
    if (!sessionId) return res.status(400).json({ message: "sessionId required" });

    const order = await Order.findOne({ _id: req.params.id, userId: req.userId });
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.status === "paid") return res.json(order);

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const ok = session?.payment_status === "paid" && String(session.client_reference_id) === String(order._id);
    if (!ok) return res.status(400).json({ message: "Payment not confirmed" });

    order.status = "paid";
    order.paymentProvider = "stripe";
    order.paymentIntentId = sessionId;
    await order.save();
    await User.findByIdAndUpdate(req.userId, {
      $inc: { ecoPoints: order.ecoPointsEarned, totalEarnedPoints: order.ecoPointsEarned },
      $set: { cartEcoPoints: 0, cartItems: [] },
    });
    res.json(order);
  } catch (e) {
    next(e);
  }
});

export default router;
