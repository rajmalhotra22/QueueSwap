const fs = require("node:fs"),
  path = require("node:path");
module.exports = async function migrate(db, transaction) {
  for (const stmt of fs
    .readFileSync(path.join(__dirname, "002.sql"), "utf8")
    .split(";"))
    if (stmt.trim()) await db.query(stmt);
  await transaction(async (c) => {
    const [r] = await c.query(
      "INSERT IGNORE INTO migrations(version) VALUES(2)",
    );
    if (!r.affectedRows) return;
    await c.query(
      "INSERT INTO counters(bid,name) SELECT DISTINCT bid,desk FROM services WHERE archived=0",
    );
    await c.query(
      "INSERT INTO counter_services SELECT c.id,s.id FROM services s JOIN counters c ON c.bid=s.bid AND c.name=s.desk WHERE s.archived=0",
    );
    await c.query(
      "INSERT INTO appointments SELECT t.id,s.minutes,0 FROM tickets t JOIN services s ON s.id=t.sid WHERE t.slot IS NOT NULL",
    );
    await c.query(
      `INSERT INTO allocations SELECT t.id,COALESCE(d.id,c.id),COALESCE(t.slot,t.booked,0) FROM tickets t JOIN services s ON s.id=t.sid JOIN counters c ON c.bid=s.bid AND c.name=s.desk LEFT JOIN handling h ON h.token=t.id LEFT JOIN counters d ON d.bid=s.bid AND d.name=h.counter WHERE t.state IN ('active','done','missed')`,
    );
  });

  for (const version of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
    const file = String(version).padStart(3, "0") + ".sql";
    for (const stmt of fs
      .readFileSync(path.join(__dirname, file), "utf8")
      .split(";"))
      if (stmt.trim()) await db.query(stmt);
    await db.query("INSERT IGNORE INTO migrations(version) VALUES(?)", [
      version,
    ]);
  }
};
