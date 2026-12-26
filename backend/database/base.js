const fs = require("node:fs");
const path = require("node:path");

module.exports = async function base(db) {
  for (const stmt of fs
    .readFileSync(path.join(__dirname, "../schema.sql"), "utf8")
    .split(";"))
    if (stmt.trim()) await db.query(stmt);
};
