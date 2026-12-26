// All writers lock the branch first, including transfers and check-ins.
async function ensure(sql, bid, sid, desk) {
  await sql(
    "INSERT INTO counters(bid,name) VALUES(?,?) ON DUPLICATE KEY UPDATE id=id",
    bid,
    desk,
  );
  await sql(
    "INSERT IGNORE INTO counter_services SELECT id,? FROM counters WHERE bid=? AND name=?",
    sid,
    bid,
    desk,
  );
}
async function edit({ sql, first, bid, x, r, u, check, num, text }) {
  const name = text(x.name, 30),
    capacity = num(x.capacity, 1, 500);
  check(
    ["open", "break", "closed", "disabled", "archived"].includes(x.mode),
    "Invalid mode",
    400,
  );
  const old = x.cid
    ? await first(
        "SELECT * FROM counters WHERE id=? AND bid=? FOR UPDATE",
        num(x.cid),
        bid,
      )
    : null;
  if (x.cid) check(old);
  if (old && old.mode !== "open" && x.mode === "open" && (r.owner || r.staff)) {
    // Reopening gives an absent visitor a fresh grace period. Unauthorized edits roll back.
    await sql(
      "UPDATE tickets t JOIN allocations a ON t.id=a.token SET t.called=? WHERE a.cid=? AND t.state='active' AND t.called IS NOT NULL AND t.arrived=0",
      Date.now(),
      old.id,
    );
  }
  if (!r.owner) {
    check(
      r.staff &&
        old &&
        ["open", "break"].includes(old.mode) &&
        ["open", "break"].includes(x.mode) &&
        (await first(
          "SELECT uid FROM shifts WHERE bid=? AND uid=? AND desk=?",
          bid,
          u.id,
          old.name,
        )),
    );
    await sql("UPDATE counters SET mode=? WHERE id=?", x.mode, old.id);
    return;
  }
  check(
    Array.isArray(x.services) && x.services.length > 0,
    "Select a service",
    400,
  );
  const ids = [...new Set(x.services.map((v) => num(v)))];
  for (const id of ids)
    check(
      await first(
        "SELECT id FROM services WHERE bid=? AND id=? AND archived=0",
        bid,
        id,
      ),
    );
  if (old) {
    const active = await sql(
      "SELECT t.sid FROM allocations a JOIN tickets t ON t.id=a.token WHERE a.cid=? AND t.state='active'",
      old.id,
    );
    check(
      active.length <= capacity &&
        active.every((t) => ids.includes(t.sid)) &&
        (!active.length || !["disabled", "archived"].includes(x.mode)),
      "Move active tickets first",
      409,
    );
    if (x.mode === "archived")
      check(
        !(await first(
          "SELECT uid FROM shifts WHERE bid=? AND desk=?",
          bid,
          old.name,
        )),
        "Reassign staff first",
        409,
      );
    await sql(
      "UPDATE counters SET name=?,capacity=?,mode=? WHERE id=?",
      name,
      capacity,
      x.mode,
      old.id,
    );
    await sql(
      "UPDATE shifts SET desk=? WHERE bid=? AND desk=?",
      name,
      bid,
      old.name,
    );
    await sql(
      "UPDATE services SET desk=? WHERE bid=? AND desk=?",
      name,
      bid,
      old.name,
    );
    await sql("DELETE FROM counter_services WHERE cid=?", old.id);
  }
  const cid =
    old?.id ||
    (
      await sql(
        "INSERT INTO counters(bid,name,capacity,mode) VALUES(?,?,?,?)",
        bid,
        name,
        capacity,
        x.mode,
      )
    ).insertId;
  for (const id of ids)
    await sql("INSERT INTO counter_services VALUES(?,?)", cid, id);
}
async function choose(sql, sid, check, desk = null) {
  const [c] = await sql(
    `SELECT c.id,c.name,c.capacity,(SELECT COUNT(*) FROM allocations a JOIN tickets t ON t.id=a.token WHERE a.cid=c.id AND t.state='active') usedCount
 FROM counters c JOIN counter_services m ON c.id=m.cid WHERE m.sid=? AND c.mode='open' AND (? IS NULL OR c.name=?)
 AND NOT EXISTS(SELECT 1 FROM shifts f WHERE f.bid=c.bid AND f.desk=c.name AND f.resting=1)
 HAVING usedCount<c.capacity ORDER BY usedCount,c.id LIMIT 1`,
    sid,
    desk,
    desk,
  );
  check(c, "No available counter", 409);
  return c;
}
module.exports = { ensure, edit, choose };
