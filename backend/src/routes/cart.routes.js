import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { Cart } from "../models/Cart.model.js";
import { Product } from "../models/Product.model.js";
import { User } from "../models/User.model.js";
import { Interaction } from "../models/Interaction.model.js";

const router = Router();

function computeSubtotal(items) {
  return Number(
    items
      .reduce((sum, i) => sum + Number(i.unitPriceSnapshot || 0) * Number(i.quantity || 0), 0)
      .toFixed(2)
  );
}

function computeEcoPreview(items) {
  return items.reduce((sum, i) => {
    const eco = Number(i.ecoScoreSnapshot || 0);
    const qty = Number(i.quantity || 0);
    return sum + Math.floor(eco / 10) * qty;
  }, 0);
}

async function responseWithUserState(req, cart) {
  const user = await User.findById(req.userId).lean();
  const cartJson = typeof cart?.toObject === "function" ? cart.toObject() : cart;
  return {
    ...cartJson,
    user: user
      ? {
          id: String(user._id),
          ecoPoints: Number(user.ecoPoints || 0) + Number(user.cartEcoPoints || 0),
          baseEcoPoints: Number(user.ecoPoints || 0),
          cartEcoPoints: Number(user.cartEcoPoints || 0),
          totalEarnedPoints: Number(user.totalEarnedPoints || 0),
          totalRedeemedPoints: Number(user.totalRedeemedPoints || 0),
        }
      : null,
  };
}

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const cart = await Cart.findOne({ userId: req.userId }).lean();
    if (!cart) {
      const user = await User.findById(req.userId).lean();
      return res.json({
        items: [],
        subtotal: 0,
        ecoPointsPreview: 0,
        user: user
          ? {
              id: String(user._id),
              ecoPoints: Number(user.ecoPoints || 0) + Number(user.cartEcoPoints || 0),
              baseEcoPoints: Number(user.ecoPoints || 0),
              cartEcoPoints: Number(user.cartEcoPoints || 0),
              totalEarnedPoints: Number(user.totalEarnedPoints || 0),
              totalRedeemedPoints: Number(user.totalRedeemedPoints || 0),
            }
          : null,
      });
    }
    res.json(await responseWithUserState(req, cart));
  } catch (e) {
    next(e);
  }
});

router.post("/", requireAuth, async (req, res, next) => {
  try {
    const { productId, quantity } = req.body || {};
    if (!productId) return res.status(400).json({ message: "productId required" });
    const qty = Math.max(1, Math.floor(Number(quantity || 1)));

    const product = await Product.findById(productId).lean();
    if (!product || product.isActive === false) return res.status(404).json({ message: "Product not found" });

    const cart = (await Cart.findOne({ userId: req.userId })) || new Cart({ userId: req.userId, items: [] });
    const ix = cart.items.findIndex((x) => String(x.productId) === String(product._id));
    if (ix >= 0) {
      cart.items[ix].quantity = qty;
      cart.items[ix].unitPriceSnapshot = Number(product.price || 0);
      cart.items[ix].ecoScoreSnapshot = Number(product.ecoScore || 0);
    } else {
      cart.items.push({
        productId: product._id,
        quantity: qty,
        unitPriceSnapshot: Number(product.price || 0),
        ecoScoreSnapshot: Number(product.ecoScore || 0),
      });
    }

    cart.subtotal = computeSubtotal(cart.items);
    cart.ecoPointsPreview = computeEcoPreview(cart.items);
    await cart.save();

    await User.findByIdAndUpdate(req.userId, { $set: { cartEcoPoints: cart.ecoPointsPreview } });
    await Interaction.create({
      userId: req.userId,
      productId: product._id,
      event: "cart_add",
      at: new Date(),
    });
    await User.findByIdAndUpdate(req.userId, {
      $set: { cartItems: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) },
    });
    res.json(await responseWithUserState(req, cart));
  } catch (e) {
    next(e);
  }
});

router.post("/add", requireAuth, async (req, res, next) => {
  req.url = "/";
  return router.handle(req, res, next);
});

router.put("/", requireAuth, async (req, res, next) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items)) return res.status(400).json({ message: "items[] required" });

    const validated = [];
    for (const item of items) {
      const qty = Math.max(1, Math.floor(Number(item?.quantity || 1)));
      const product = await Product.findById(item?.productId).lean();
      if (!product || product.isActive === false) continue;
      validated.push({
        productId: product._id,
        quantity: qty,
        unitPriceSnapshot: Number(product.price || 0),
        ecoScoreSnapshot: Number(product.ecoScore || 0),
      });
    }

    const cart = (await Cart.findOne({ userId: req.userId })) || new Cart({ userId: req.userId, items: [] });
    cart.items = validated;
    cart.subtotal = computeSubtotal(cart.items);
    cart.ecoPointsPreview = computeEcoPreview(cart.items);
    await cart.save();

    await User.findByIdAndUpdate(req.userId, { $set: { cartEcoPoints: cart.ecoPointsPreview } });
    await User.findByIdAndUpdate(req.userId, {
      $set: { cartItems: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) },
    });
    res.json(await responseWithUserState(req, cart));
  } catch (e) {
    next(e);
  }
});

router.patch("/update", requireAuth, async (req, res, next) => {
  req.url = "/";
  req.method = "PUT";
  return router.handle(req, res, next);
});

router.delete("/:productId", requireAuth, async (req, res, next) => {
  try {
    const cart = (await Cart.findOne({ userId: req.userId })) || new Cart({ userId: req.userId, items: [] });
    cart.items = cart.items.filter((x) => String(x.productId) !== String(req.params.productId));
    cart.subtotal = computeSubtotal(cart.items);
    cart.ecoPointsPreview = computeEcoPreview(cart.items);
    await cart.save();
    await User.findByIdAndUpdate(req.userId, { $set: { cartEcoPoints: cart.ecoPointsPreview } });
    await User.findByIdAndUpdate(req.userId, {
      $set: { cartItems: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })) },
    });
    res.json(await responseWithUserState(req, cart));
  } catch (e) {
    next(e);
  }
});

router.delete("/remove/:id", requireAuth, async (req, res, next) => {
  req.params.productId = req.params.id;
  req.url = `/${req.params.id}`;
  return router.handle(req, res, next);
});

router.delete("/", requireAuth, async (req, res, next) => {
  try {
    const cart = (await Cart.findOne({ userId: req.userId })) || new Cart({ userId: req.userId, items: [] });
    cart.items = [];
    cart.subtotal = 0;
    cart.ecoPointsPreview = 0;
    await cart.save();
    await User.findByIdAndUpdate(req.userId, { $set: { cartEcoPoints: 0, cartItems: [] } });
    res.json(await responseWithUserState(req, cart));
  } catch (e) {
    next(e);
  }
});

export default router;

