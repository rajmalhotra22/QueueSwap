// Called inside the branch transaction. Store transitions only.
async function record(sql, bid) {
  const rows = await sql(
    `SELECT d.id,d.mode='open' AND NOT EXISTS(
    SELECT 1 FROM shifts f WHERE f.bid=d.bid AND f.desk=d.name AND f.resting=1) available,
    (SELECT available FROM counter_history WHERE cid=d.id ORDER BY stamp DESC,id DESC LIMIT 1) prior
    FROM counters d WHERE d.bid=?`,
    bid,
  );
  const stamp = Date.now();
  for (const row of rows)
    if (row.available !== row.prior)
      await sql(
        "INSERT INTO counter_history(cid,stamp,available) VALUES(?,?,?)",
        row.id,
        stamp,
        row.available,
      );
}
function summarize(events, start, end) {
  const desks = new Map();
  for (const e of events) {
    const from = Math.max(start, Number(e.stamp)),
      to = Math.min(end, Number(e.until ?? end));
    if (to <= from) continue;
    const row = desks.get(e.cid) || { name: e.name, observed: 0, open: 0 };
    row.observed += to - from;
    if (e.available) row.open += to - from;
    desks.set(e.cid, row);
  }
  return Array.from(desks.values(), (r) => ({
    ...r,
    percent: +((100 * r.open) / r.observed).toFixed(1),
  }));
}
async function report(run, db, bid, start, end) {
  const events = await run(
    db,
    `SELECT d.name,h.cid,h.stamp,h.available,
    LEAD(h.stamp) OVER(PARTITION BY h.cid ORDER BY h.stamp,h.id) AS \`until\`
    FROM counters d JOIN counter_history h ON h.cid=d.id WHERE d.bid=? AND h.stamp<?
    AND (h.stamp>=? OR h.id=(SELECT id FROM counter_history WHERE cid=d.id AND stamp<? ORDER BY stamp DESC,id DESC LIMIT 1))`,
    [bid, end, start, start],
  );
  return summarize(events, start, end);
}
module.exports = { record, summarize, report };
