import { pool } from "./db.js";
import { seedStarterCatalog } from "./starter-catalog.js";

try {
  const { added, total } = await seedStarterCatalog();
  console.log(`Katalog starter J2ME: ${added} game baru dari ${total} judul.`);
} finally {
  await pool.end();
}
