import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.get("/products/:id/comments", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.body, c.created_at, c.user_id, u.name
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.product_id = $1 ORDER BY c.created_at DESC LIMIT 100`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: "Could not load comments" });
  }
});

router.post("/products/:id/comments", requireAuth, async (req, res) => {
  const body = String(req.body.body || "").trim();
  if (!body || body.length > 500)
    return res.status(400).json({ error: "Comment must be 1 to 500 characters" });
  try {
    await pool.query(
      "INSERT INTO comments (product_id, user_id, body) VALUES ($1, $2, $3)",
      [req.params.id, req.user.id, body]
    );
    res.status(201).json({ ok: true });
  } catch (e) {
    if (e.code === "23503") return res.status(404).json({ error: "Product not found" });
    console.error(e);
    res.status(400).json({ error: "Could not post comment" });
  }
});

router.delete("/comments/:id", requireAuth, async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      "DELETE FROM comments WHERE id = $1 AND ($2 OR user_id = $3)",
      [req.params.id, req.user.role === "admin", req.user.id]
    );
    if (!rowCount) return res.status(403).json({ error: "Not allowed" });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: "Could not delete comment" });
  }
});

export default router;
