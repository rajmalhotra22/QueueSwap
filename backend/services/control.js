const { balances, available } = require("./rewards");
const defaults = {
  language: "en",
  timezone: "",
  plan: "Free",
  capacity: 300,
  swaps: 1,
  grace: 3,
  first: 15,
  second: 15,
  third: 60,
  repeated: 1440,
  window: 30,
  alerts: true,
  logo: "",
  name: "QueueSwap",
  registration: true,
  approval: true,
  maintenance: false,
  announcement: "",
  support: "",
  terms: "",
  privacy: "",
};
async function platform(first) {
  return {
    ...defaults,
    ...(await first("SELECT settings FROM platform ORDER BY id DESC LIMIT 1"))
      ?.settings,
  };
}
async function restriction(first, sid, uid, now) {
  const policy = (
    await first(
      "SELECT p.rules FROM services s JOIN policies p ON p.bid=s.bid WHERE s.id=?",
      sid,
    )
  )?.rules;
  const steps = policy?.steps || [15, 15, 60, 1440];
  const { n, last } = await first(
    "SELECT COUNT(*) n,MAX(t.closed) last FROM tickets t LEFT JOIN overrides o ON o.token=t.id WHERE t.sid=? AND t.uid=? AND t.state='missed' AND t.closed>? AND o.token IS NULL",
    sid,
    uid,
    now - (policy?.window || 30) * 86400000,
  );
  return n ? last + steps[Math.min(n, steps.length) - 1] * 60000 : null;
}
async function limits(first, b, now) {
  const sub = await first(
    "SELECT expires FROM subscriptions WHERE bid=? ORDER BY id DESC LIMIT 1",
    b.id,
  );
  const name = sub?.expires && sub.expires <= now ? "Free" : b.plan;
  const terms =
    (await first("SELECT terms FROM plans WHERE name=?", name))?.terms || {};
  return { ...(name === "Free" ? { services: 5 } : {}), ...terms };
}
function register({ app, db, one, run, check }) {
  app.get("/api/control", async (req, res) => {
    const u = req.user,
      admin = u.kind === "admin";
    const plans = await run(db, "SELECT * FROM plans WHERE archived=0 OR ?=1", [
      +admin,
    ]);
    const orgs = await run(db, "SELECT * FROM organizations WHERE owner=?", [
      u.id,
    ]);
    const branches = await run(
      db,
      `SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,b.id,b.name,b.plan,l.org,p.rules,
 (SELECT COUNT(*) FROM services s JOIN tickets t ON t.sid=s.id WHERE s.bid=b.id AND t.state='done') completed,
 (SELECT COALESCE(SUM(COALESCE(i.total,t.fee*100)-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0)),0) FROM services s JOIN tickets t ON t.sid=s.id LEFT JOIN invoices i ON i.token=t.id WHERE s.bid=b.id AND t.paid=1) collected,
 (SELECT expires FROM subscriptions WHERE bid=b.id ORDER BY id DESC LIMIT 1) expires
 FROM businesses b LEFT JOIN branches l ON l.bid=b.id LEFT JOIN policies p ON p.bid=b.id WHERE b.owner=? OR ?=1`,
      [u.id, +admin],
    );
    const rewards = await run(
      db,
      "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,p.rules->'$.silver' silver,p.rules->'$.gold' gold,r.*,b.name,e.expires pointExpiry,v.amount,v.expires,v.invoice,IF(p.rules->'$.points'>0,p.rules->'$.cost',0) cost FROM rewards r LEFT JOIN point_expiry e ON e.reward=r.id LEFT JOIN vouchers v ON v.reward=r.id JOIN businesses b ON b.id=r.bid LEFT JOIN policies p ON p.bid=r.bid WHERE r.uid=? ORDER BY r.id DESC",
      [u.id],
    );
    const settings = admin ? await platform((q) => one(db, q)) : undefined;
    const requests = await run(
      db,
      "SELECT r.*,b.name FROM requests r JOIN businesses b ON b.id=r.bid WHERE (b.owner=? OR ?=1) AND r.decision IS NULL ORDER BY r.id DESC",
      [u.id, +admin],
    );
    const subscriptions =
      req.query.paged === "1"
        ? []
        : await run(
            db,
            "SELECT r.*,b.name,p.amount,p.method,p.reference,p.stamp paymentTime FROM subscriptions r LEFT JOIN subscription_receipts p ON p.subscription=r.id JOIN businesses b ON b.id=r.bid WHERE b.owner=? OR ?=1 ORDER BY r.id DESC LIMIT 100",
            [u.id, +admin],
          );
    const misses =
      req.query.paged === "1"
        ? []
        : await run(
            db,
            "SELECT t.id,t.sid,s.bid,b.name,t.closed,a.reason,o.reason resolution FROM tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN appeals a ON a.token=t.id LEFT JOIN overrides o ON o.token=t.id WHERE t.uid=? AND t.state='missed' ORDER BY t.closed DESC LIMIT 100",
            [u.id],
          );
    const changes =
      admin && req.query.paged !== "1"
        ? await run(
            db,
            "SELECT p.id,p.stamp,u.name,p.settings->>'$.name' platformName,p.settings->>'$.maintenance' maintenance FROM platform p JOIN users u ON u.id=p.actor ORDER BY p.id DESC LIMIT 100",
          )
        : [];
    const staff = await run(
      db,
      "SELECT f.uid,f.bid,u.name,EXISTS(SELECT 1 FROM managers m WHERE m.uid=f.uid AND m.bid=f.bid) manager FROM staff f JOIN businesses b ON b.id=f.bid JOIN users u ON u.id=f.uid WHERE b.owner=? OR ?=1",
      [u.id, +admin],
    );
    const rates = await run(
      db,
      "SELECT s.id,s.name,s.bid,p.points FROM services s JOIN businesses b ON b.id=s.bid LEFT JOIN service_points p ON p.sid=s.id WHERE s.archived=0 AND (b.owner=? OR ?=1)",
      [u.id, +admin],
    );
    res.json({
      rates,
      balances: balances(rewards, Date.now()),
      changes,
      staff,
      plans,
      orgs,
      branches,
      hasVouchers: rewards.some((r) => r.amount > 0),
      rewards:
        req.query.paged === "1"
          ? Array.from(
              new Map(
                rewards.map((r) => [
                  r.bid,
                  {
                    bid: r.bid,
                    name: r.name,
                    silver: r.silver,
                    gold: r.gold,
                    cost: r.cost,
                  },
                ]),
              ).values(),
            )
          : rewards,
      settings,
      requests,
      subscriptions,
      misses,
    });
  });
}
async function save({ sql, first, u, x, op, bid, check, num, text, notify }) {
  const now = Date.now(),
    admin = u.kind === "admin";
  if (op === "platform") {
    check(admin);
    const settings = { ...(await platform(first)), name: text(x.name) };
    for (const key of ["registration", "approval", "maintenance", "alerts"])
      if (x[key] != null) {
        check(typeof x[key] === "boolean", "Invalid setting", 400);
        settings[key] = x[key];
      }
    for (const [key, min, max] of [
      ["capacity", 1, 500],
      ["grace", 1, 60],
      ["swaps", 0, 10],
      ["window", 1, 365],
      ...["first", "second", "third", "repeated"].map((k) => [k, 0, 10080]),
    ])
      settings[key] = num(x[key] ?? settings[key], min, max);
    check(
      settings.first <= settings.second &&
        settings.second <= settings.third &&
        settings.third <= settings.repeated,
      "Use ascending cooldowns",
      400,
    );
    settings.language = x.language ?? settings.language;
    check(["en", "hi"].includes(settings.language), "Choose en or hi", 400);
    settings.timezone = x.timezone ?? settings.timezone;
    if (settings.timezone) {
      try {
        new Intl.DateTimeFormat("en", {
          timeZone: text(settings.timezone, 80),
        });
      } catch {
        check(false, "Invalid timezone", 400);
      }
    }
    settings.plan = text(x.plan ?? settings.plan, 20);
    check(
      await first(
        "SELECT name FROM plans WHERE name=? AND archived=0",
        settings.plan,
      ),
      "Choose an active plan",
      400,
    );
    if (x.logo != null) {
      check(
        typeof x.logo === "string" &&
          x.logo.length <= 180000 &&
          (!x.logo || require("./image")(x.logo)),
        "Invalid logo",
        400,
      );
      settings.logo = x.logo;
    }

    for (const k of ["announcement", "support", "terms", "privacy"])
      settings[k] = x[k] ? text(x[k], 4000) : "";
    await sql(
      "INSERT INTO platform(actor,stamp,settings) VALUES(?,?,?)",
      u.id,
      now,
      JSON.stringify(settings),
    );
  } else if (op === "definition") {
    check(admin);
    const name = text(x.name, 20);
    check(
      /^[A-Za-z][A-Za-z0-9 -]*$/.test(name) &&
        (!x.archived || !["free", "pro"].includes(name.toLowerCase())),
      "Invalid plan",
      400,
    );
    if (x.archived)
      check(
        (await platform(first)).plan.toLowerCase() !== name.toLowerCase(),
        "Choose another default plan first",
        409,
      );
    const terms = {
      services: num(x.services ?? (name === "Free" ? 5 : 0), 0, 100000),
      branches: num(x.branches ?? 0, 0, 100000),
      analytics: x.analytics !== false,
      exports: x.exports !== false,
      rewards: x.rewards !== false,
    };
    for (const k of [
      "monthly",
      "yearly",
      "trial",
      "counters",
      "staff",
      "daily",
    ])
      terms[k] = num(x[k], 0, k === "trial" ? 3650 : 10000000);
    await sql(
      "INSERT INTO plans VALUES(?,?,?) ON DUPLICATE KEY UPDATE terms=VALUES(terms),archived=VALUES(archived)",
      name,
      JSON.stringify(terms),
      +!!x.archived,
    );
  } else if (op === "organization") {
    check(u.kind === "owner" || admin);
    const logo = x.logo ? text(x.logo, 180000) : null;
    check(!logo || require("./image")(logo));
    if (x.org) {
      check(
        await first(
          "SELECT id FROM organizations WHERE id=? AND owner=? FOR UPDATE",
          num(x.org),
          u.id,
        ),
      );
      await sql(
        "UPDATE organizations SET name=?,logo=COALESCE(?,logo) WHERE id=?",
        text(x.name),
        logo,
        x.org,
      );
    } else
      await sql(
        "INSERT INTO organizations(owner,name,logo) VALUES(?,?,?)",
        u.id,
        text(x.name),
        logo,
      );
  } else {
    const b = await first(
      "SELECT * FROM businesses WHERE id=? FOR UPDATE",
      num(bid),
    );
    check(b);
    if (op === "redeem") {
      const rules = (await first("SELECT rules FROM policies WHERE bid=?", bid))
        ?.rules;
      check(rules?.points && rules.cost && b.status === "approved");
      const balance = await available(sql, u.id, bid, now);
      check(Number(balance) >= rules.cost, "Insufficient points", 409);
      const doc = await sql(
        "INSERT INTO rewards(uid,bid,points,stamp,reason) VALUES(?,?,?,?,?)",
        u.id,
        bid,
        -rules.cost,
        now,
        "Redemption",
      );
      if (rules.discount)
        await sql(
          "INSERT INTO vouchers(reward,amount,expires) VALUES(?,?,?)",
          doc.insertId,
          rules.discount,
          now + rules.days * 86400000,
        );
      await notify(u.id, b.name + " · Reward #" + doc.insertId);
      await notify(
        b.owner,
        b.name + " · Reward #" + doc.insertId + " · " + u.name,
      );
    } else {
      check(b.owner === u.id || admin);
      if (op === "subscriptionPayment") {
        check(admin);
        check(
          await first(
            "SELECT id FROM subscriptions WHERE bid=? AND id=?",
            bid,
            num(x.subscription),
          ),
        );
        check(
          ["Cash", "UPI", "Card", "Other"].includes(x.method),
          "Invalid method",
          400,
        );
        await sql(
          "INSERT INTO subscription_receipts(subscription,reference,amount,method,stamp,actor) VALUES(?,?,?,?,?,?)",
          x.subscription,
          text(x.reference),
          num(x.amount),
          x.method,
          now,
          u.id,
        );
        await notify(
          b.owner,
          b.name +
            " · Subscription payment · INR " +
            (x.amount / 100).toFixed(2),
        );
      } else if (op === "servicePoints") {
        check(
          await first(
            "SELECT id FROM services WHERE bid=? AND id=? AND archived=0",
            bid,
            num(x.service),
          ),
        );
        await sql(
          "INSERT INTO service_points VALUES(?,?) ON DUPLICATE KEY UPDATE points=VALUES(points)",
          x.service,
          num(x.points, 0, 10000),
        );
      } else if (op === "manager") {
        const uid = num(x.uid);
        check(
          await first("SELECT uid FROM staff WHERE bid=? AND uid=?", bid, uid),
        );
        await sql(
          x.enabled
            ? "INSERT IGNORE INTO managers VALUES(?,?)"
            : "DELETE FROM managers WHERE bid=? AND uid=?",
          bid,
          uid,
        );
        await notify(
          uid,
          b.name +
            " · " +
            (x.enabled ? "Branch manager assigned" : "Manager access removed"),
        );
      } else if (op === "announce") {
        const message = text(x.message, 120);
        await sql(
          "INSERT INTO announcements(bid,actor,message,stamp,reference) VALUES(?,?,?,?,?)",
          bid,
          u.id,
          message,
          now,
          text(x.reference, 64),
        );
        await sql(
          "INSERT INTO notifications(uid,message,stamp) SELECT uid,?,? FROM favourites WHERE bid=?",
          "News · " + b.name + " · " + message,
          now,
          bid,
        );
      } else if (op === "adjustPoints") {
        check(admin);
        const uid = num(x.customer),
          points = num(x.amount, -1000000, 1000000);
        check(
          points !== 0 &&
            (await first(
              "SELECT id FROM tickets t JOIN (SELECT id service FROM services WHERE bid=?) s ON s.service=t.sid WHERE t.uid=? AND t.state='done' LIMIT 1",
              bid,
              uid,
            )),
        );
        const balance = await available(sql, uid, bid, now);
        check(Number(balance) + points >= 0, "Insufficient points", 409);
        await sql(
          "INSERT INTO rewards(uid,bid,points,stamp,reason) VALUES(?,?,?,?,?)",
          uid,
          bid,
          points,
          now,
          text(x.reason, 180),
        );
        await notify(uid, b.name + " · " + points + " points");
      } else if (op === "link") {
        check(
          b.owner === u.id &&
            (await first(
              "SELECT id FROM organizations WHERE id=? AND owner=?",
              num(x.org),
              u.id,
            )),
        );
        await sql(
          "INSERT INTO branches VALUES(?,?) ON DUPLICATE KEY UPDATE org=VALUES(org)",
          bid,
          x.org,
        );
      } else {
        if (x.points)
          check(
            (await limits(first, b, now)).rewards !== false,
            "Plan does not include rewards",
            403,
          );
        check(
          op === "policy" && Array.isArray(x.steps) && x.steps.length === 4,
        );
        const silver = num(x.silver ?? 100, 1, 999999),
          gold = num(x.gold ?? 500, silver + 1, 1000000);
        if (x.currency !== undefined) {
          check(
            ["INR", "USD", "EUR", "GBP", "AED"].includes(x.currency),
            "Invalid currency",
            400,
          );
          const current =
            (
              await first(
                "SELECT currency FROM branch_currency WHERE bid=?",
                bid,
              )
            )?.currency ?? "INR";
          if (current !== x.currency) {
            check(
              !(await first(
                "SELECT t.id FROM services s JOIN tickets t ON t.sid=s.id WHERE s.bid=? LIMIT 1",
                bid,
              )),
              "Currency locked after first booking",
              409,
            );
            await sql(
              "INSERT INTO branch_currency VALUES(?,?) ON DUPLICATE KEY UPDATE currency=VALUES(currency)",
              bid,
              x.currency,
            );
          }
        }
        const steps = x.steps.map((n) => num(n, 0, 10080));
        check(
          steps.every((n, i) => !i || steps[i - 1] <= n),
          "Use ascending cooldowns",
          400,
        );
        await sql(
          "INSERT INTO policies VALUES(?,?) ON DUPLICATE KEY UPDATE rules=VALUES(rules)",
          bid,
          JSON.stringify({
            silver,
            gold,
            steps,
            window: num(x.window, 1, 365),
            points: num(x.points, 0, 10000),
            cost: num(x.cost, 1, 1000000),
            discount: num(x.discount ?? 0, 0, 10000000),
            days: num(x.days ?? 30, 1, 365),
            expiry: num(x.expiry ?? 0, 0, 3650),
          }),
        );
      }
    }
  }
}
module.exports = { register, save, limits, restriction, platform };
