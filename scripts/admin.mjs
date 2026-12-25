import pg from "pg";
const db = new pg.Pool();
const out = await db.query(
  "update users set admin=true where email=$1 returning email",
  [process.argv[2]?.toLowerCase()],
);
console.log(out.rows);
await db.end();
