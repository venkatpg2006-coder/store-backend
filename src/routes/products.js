import { Router } from "express";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { pool } from "../db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) =>
    file.mimetype.startsWith("image/") ? cb(null, true) : cb(new Error("Images only")),
});

const uploadToCloudinary = (buffer) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ folder: "store-products" }, (err, result) =>
        err ? reject(err) : resolve(result)
      )
      .end(buffer);
  });

const parseSizes = (s) =>
  Array.isArray(s) ? s : (s || "").split(",").map((x) => x.trim()).filter(Boolean);

const router = Router();

router.get("/", async (req, res) => {
  const { category, q } = req.query;
  const { rows } = await pool.query(
    `SELECT * FROM products
     WHERE ($1::text IS NULL OR category = $1)
       AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%')
     ORDER BY created_at DESC`,
    [category || null, q || null]
  );
  res.json(rows);
});

router.get("/:id", async (req, res) => {
  const { rows } = await pool.query("SELECT * FROM products WHERE id=$1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Not found" });
  res.json(rows[0]);
});

router.post("/", requireAuth, requireAdmin, upload.single("image"), async (req, res) => {
  try {
    const { name, description, price, sizes, stock, category } = req.body;
    if (!name || !price) return res.status(400).json({ error: "Name and price required" });
    let image_url = null, image_public_id = null;
    if (req.file) {
      const r = await uploadToCloudinary(req.file.buffer);
      image_url = r.secure_url;
      image_public_id = r.public_id;
    }
    const { rows } = await pool.query(
      `INSERT INTO products (name,description,price,sizes,stock,category,image_url,image_public_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [name, description || "", price, parseSizes(sizes), stock || 0, category || "", image_url, image_public_id]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not create product" });
  }
});

router.put("/:id", requireAuth, requireAdmin, upload.single("image"), async (req, res) => {
  try {
    const { rows: old } = await pool.query("SELECT * FROM products WHERE id=$1", [req.params.id]);
    if (!old[0]) return res.status(404).json({ error: "Not found" });
    const p = old[0];
    let { image_url, image_public_id } = p;
    if (req.file) {
      if (p.image_public_id) await cloudinary.uploader.destroy(p.image_public_id);
      const r = await uploadToCloudinary(req.file.buffer);
      image_url = r.secure_url;
      image_public_id = r.public_id;
    }
    const b = req.body;
    const { rows } = await pool.query(
      `UPDATE products SET name=$1,description=$2,price=$3,sizes=$4,stock=$5,category=$6,
       image_url=$7,image_public_id=$8 WHERE id=$9 RETURNING *`,
      [
        b.name ?? p.name, b.description ?? p.description, b.price ?? p.price,
        b.sizes !== undefined ? parseSizes(b.sizes) : p.sizes,
        b.stock ?? p.stock, b.category ?? p.category,
        image_url, image_public_id, req.params.id,
      ]
    );
    res.json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Could not update product" });
  }
});

router.delete("/:id", requireAuth, requireAdmin, async (req, res) => {
  const { rows } = await pool.query("DELETE FROM products WHERE id=$1 RETURNING image_public_id", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Not found" });
  if (rows[0].image_public_id) await cloudinary.uploader.destroy(rows[0].image_public_id);
  res.json({ ok: true });
});

export default router;
