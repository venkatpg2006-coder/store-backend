import { Router } from "express";
import Razorpay from "razorpay";
import crypto from "crypto";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Create Razorpay order from customer's cart
router.post("/create-order", requireAuth, async (req, res) => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const items = req.body.items;

if (!Array.isArray(items) || items.length === 0) {
  await client.query("ROLLBACK");
  return res.status(400).json({ error: "Your cart is empty" });
}

const productIds = [...new Set(items.map((item) => Number(item.productId)))];

if (
  productIds.some((id) => !Number.isInteger(id) || id <= 0) ||
  items.some(
    (item) =>
      !Number.isInteger(item.quantity) ||
      item.quantity < 1
  )
) {
  await client.query("ROLLBACK");
  return res.status(400).json({ error: "Invalid cart items" });
}

const { rows: products } = await client.query(
  `SELECT id, name, price, stock, sizes
   FROM products
   WHERE id = ANY($1::int[])
   FOR UPDATE`,
  [productIds]
);

if (products.length !== productIds.length) {
  await client.query("ROLLBACK");
  return res.status(400).json({ error: "Some products were not found" });
}

const productMap = new Map(products.map((p) => [p.id, p]));

const rows = items.map((item) => {
  const product = productMap.get(Number(item.productId));

  return {
    product_id: product.id,
    name: product.name,
    price: product.price,
    stock: product.stock,
    sizes: product.sizes,
    size: item.size || null,
    quantity: item.quantity,
  };
});

const quantities = new Map();

for (const item of rows) {
  quantities.set(
    item.product_id,
    (quantities.get(item.product_id) || 0) + item.quantity
  );

  if (
    item.size &&
    item.sizes?.length > 0 &&
    !item.sizes.includes(item.size)
  ) {
    await client.query("ROLLBACK");
    return res.status(400).json({
      error: `Invalid size for ${item.name}`,
    });
  }
}

for (const [productId, quantity] of quantities) {
  if (quantity > productMap.get(productId).stock) {
    await client.query("ROLLBACK");
    return res.status(400).json({
      error: "Insufficient stock",
    });
  }
}

    if (rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Your cart is empty" });
    }

    let totalPaise = 0;

    for (const item of rows) {
      if (
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > item.stock
      ) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Insufficient stock for ${item.name}`,
        });
      }

      totalPaise += Math.round(Number(item.price) * 100) * item.quantity;
    }

    if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Invalid cart total" });
    }

    const razorpayOrder = await razorpay.orders.create({
      amount: totalPaise,
      currency: "INR",
      receipt: `store_${Date.now()}`,
    });

    const { rows: orderRows } = await client.query(
      `INSERT INTO orders
       (user_id, total, status, payment_order_id)
       VALUES ($1, $2, 'pending', $3)
       RETURNING id`,
      [
        req.user.id,
        (totalPaise / 100).toFixed(2),
        razorpayOrder.id,
      ]
    );

    const orderId = orderRows[0].id;

    for (const item of rows) {
      await client.query(
        `INSERT INTO order_items
         (order_id, product_id, size, quantity, price)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          orderId,
          item.product_id,
          item.size,
          item.quantity,
          item.price,
        ]
      );
    }

    await client.query("COMMIT");

    res.json({
      orderId,
      razorpayOrderId: razorpayOrder.id,
      amount: totalPaise,
      currency: "INR",
      keyId: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ error: "Could not create payment order" });
  } finally {
    client.release();
  }
});

// Verify Razorpay payment
router.post("/verify", requireAuth, async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({ error: "Payment details missing" });
    }

    const { rows } = await pool.query(
      `SELECT * FROM orders
       WHERE payment_order_id = $1 AND user_id = $2`,
      [razorpay_order_id, req.user.id]
    );

    const order = rows[0];

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (order.status === "paid") {
      return res.json({ success: true, message: "Payment already verified" });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${order.payment_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const received = Buffer.from(razorpay_signature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");

    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      return res.status(400).json({ error: "Invalid payment signature" });
    }

    const payment = await razorpay.payments.fetch(razorpay_payment_id);

    if (
      payment.order_id !== order.payment_order_id ||
      payment.status !== "captured" ||
      payment.amount !== Math.round(Number(order.total) * 100)
    ) {
      return res.status(400).json({
        error: "Payment is not confirmed as captured",
      });
    }

    await pool.query(
      `UPDATE orders
       SET status = 'paid', payment_id = $1
       WHERE id = $2`,
      [razorpay_payment_id, order.id]
    );

    res.json({ success: true, message: "Payment verified successfully" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Payment verification failed" });
  }
});

export default router;