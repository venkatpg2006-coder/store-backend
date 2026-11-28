import { pool } from "./src/db.js";
try {
  console.log((await pool.query("select now()")).rows);
  console.log((await pool.query("select count(*) from users")).rows);
} catch (e) {
  console.error("DB ERROR:", e.message);
}
process.exit();
