const { rulesFor } = require("./hours");
const { platform, limits } = require("./control");
async function create({ u, x, sql, first, check, text }) {
  await first("SELECT id FROM users WHERE id=? FOR UPDATE", u.id);
  const config = await platform(first);
  const plan =
    (await first(
      "SELECT name,terms FROM plans WHERE name=? AND archived=0",
      config.plan,
    )) || (await first("SELECT name,terms FROM plans WHERE name='Free'"));
  const owned = await sql(
    "SELECT id,plan FROM businesses WHERE owner=? AND status<>'suspended'",
    u.id,
  );
  // A branch with a higher allowance expands the owner's portfolio.
  let cap = plan.terms.branches || 0;
  if (owned.length) {
    const caps = [];
    for (const branch of owned)
      caps.push((await limits(first, branch, Date.now())).branches || 0);
    cap = caps.includes(0) ? 0 : Math.max(...caps);
  }
  check(
    u.kind === "admin" || !cap || owned.length < cap,
    "Branch limit reached",
    409,
  );
  const { insertId: bid } = await sql(
    "INSERT INTO businesses(owner,name,area,status,plan) VALUES(?,?,?,?,?)",
    u.id,
    text(x.name),
    text(x.area, 100),
    u.kind === "admin" || !config.approval ? "approved" : "pending",
    plan.name,
  );
  const now = Date.now();
  await sql(
    "INSERT INTO subscriptions(bid,plan,started,expires,actor) VALUES(?,?,?,?,?)",
    bid,
    plan.name,
    now,
    plan.terms.trial ? now + plan.terms.trial * 86400000 : null,
    u.id,
  );
  await sql(
    "INSERT INTO settings(bid,opening,closing,holiday,capacity,grace,swaps) VALUES(?,0,1440,-1,?,?,?)",
    bid,
    config.capacity,
    config.grace,
    config.swaps,
  );
  if (config.timezone)
    await sql(
      "INSERT INTO schedules VALUES(?,?)",
      bid,
      JSON.stringify({ ...rulesFor(), tz: config.timezone }),
    );
  await sql(
    "INSERT INTO policies VALUES(?,?)",
    bid,
    JSON.stringify({
      steps: [config.first, config.second, config.third, config.repeated],
      window: config.window,
      points: 0,
      cost: 100,
    }),
  );
  return bid;
}
async function permissions(first, b, u) {
  if (u.kind === "admin") return {};
  return limits(first, b, Date.now());
}
module.exports = { create, permissions };
