// Replay in transaction order. Debits consume the oldest unexpired points first.
function balances(rows, now) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.bid)) groups.set(row.bid, []);
    groups.get(row.bid).push(row);
  }
  const result = {};
  for (const [bid, entries] of groups) {
    let cursor = 0,
      balance = 0;
    const grants = [];
    const expire = (at) => {
      for (const grant of grants)
        if (grant.left && grant.expiry && grant.expiry <= at) {
          balance -= grant.left;
          grant.left = 0;
        }
    };
    for (const row of entries.sort((a, b) => a.id - b.id)) {
      expire(row.stamp);
      if (row.points > 0) {
        grants.push({ left: row.points, expiry: row.pointExpiry });
        balance += row.points;
      } else {
        let remaining = -row.points;
        while (remaining && cursor < grants.length) {
          const amount = Math.min(remaining, grants[cursor].left);
          remaining -= amount;
          balance -= amount;
          grants[cursor].left -= amount;
          if (!grants[cursor].left) cursor++;
        }
      }
    }
    expire(now);
    result[bid] = balance;
  }
  return result;
}
async function available(sql, uid, bid, now) {
  const rows = await sql(
    "SELECT r.id,r.bid,r.stamp,r.points,e.expires pointExpiry FROM rewards r LEFT JOIN point_expiry e ON e.reward=r.id WHERE r.uid=? AND r.bid=?",
    uid,
    bid,
  );
  return balances(rows, now)[bid] || 0;
}
module.exports = { balances, available };
