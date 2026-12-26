// Caller holds the service lock and commits before broadcasting.
async function settle(sql, sid, now, outcome = "void", onlyExpired = false) {
  const [o] = await sql("SELECT * FROM offers WHERE sid=? FOR UPDATE", sid);

  if (!o || (onlyExpired && o.expires > now)) {
    return false;
  }

  const result = o.expires <= now ? "expired" : outcome;

  await sql(
    `UPDATE swap_requests
     SET outcome=?
     WHERE sender=? AND recipient=? AND expires=? AND outcome='pending'`,
    result,
    o.sender,
    o.recipient,
    o.expires,
  );

  await sql(
    `INSERT INTO notifications(uid,message,stamp)
     SELECT DISTINCT uid,?,?
     FROM tickets
     WHERE id IN (?,?) AND uid IS NOT NULL`,
    `Swap A${o.sender} / A${o.recipient} · ${result}`,
    now,
    o.sender,
    o.recipient,
  );

  await sql("DELETE FROM offers WHERE sid=?", sid);

  return true;
}

async function expireOffers({ db, run, transaction, io }, now = Date.now()) {
  const due = await run(db, "SELECT sid FROM offers WHERE expires<=?", [now]);

  for (const { sid } of due) {
    const changed = await transaction(async (c) => {
      const sql = (q, ...args) => run(c, q, args);

      await sql("SELECT id FROM services WHERE id=? FOR UPDATE", sid);

      return settle(sql, sid, now, "expired", true);
    });

    if (changed) {
      io.to("queue:" + sid).emit("sync");
    }
  }
}

module.exports = { settle, expireOffers };
