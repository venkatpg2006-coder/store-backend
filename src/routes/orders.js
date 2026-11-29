import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";

const router = Router();

const SELECT = `
  SELECT o.id, o.total, o.status, o.created_at, o.customer_name, o.phone, o.address, o.city, o.pincode, o.payment_id, o.courier, o.tracking_id,
         u.name AS account_name, u.email,
         COALESCE(json_agg(json_build_object(
           'name', p.name, 'size', oi.size, 'quantity', oi.quantity, 'price', oi.price, 'image_url', p.image_url
         )) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
  FROM orders o
  JOIN users u ON u.id = o.user_id
  LEFT JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN products p ON p.id = oi.product_id`;

// Admin: every paid order (unfinished checkouts are hidden)
router.get("/", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `${SELECT} WHERE o.status <> 'pending' GROUP BY o.id, u.name, u.email ORDER BY o.created_at DESC LIMIT 300`
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not load orders" });
  }
});

// Customer: their own orders
router.get("/mine", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `${SELECT} WHERE o.user_id = $1 AND o.status <> 'pending' GROUP BY o.id, u.name, u.email ORDER BY o.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not load orders" });
  }
});

router.patch("/:id/status", requireAuth, requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  if (!["paid", "shipped", "delivered", "cancelled"].includes(status))
    return res.status(400).json({ error: "Invalid status" });
  const courier = String(req.body.courier || "").trim().slice(0, 60) || null;
  const tracking = String(req.body.tracking_id || "").trim().slice(0, 60) || null;
  try {
    const { rowCount } = await pool.query(
      `UPDATE orders SET status = $1, courier = COALESCE($3, courier), tracking_id = COALESCE($4, tracking_id)
       WHERE id = $2 AND status <> 'pending'`,
      [status, req.params.id, courier, tracking]
    );
    if (!rowCount) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: "Could not update order" });
  }
});

// Customer confirms they received a shipped order
router.post("/:id/received", requireAuth, async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      "UPDATE orders SET status = 'delivered' WHERE id = $1 AND user_id = $2 AND status = 'shipped'",
      [req.params.id, req.user.id]
    );
    if (!rowCount) return res.status(400).json({ error: "This order is not marked as shipped yet" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: "Could not update order" });
  }
});

export default router;
