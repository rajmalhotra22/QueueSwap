const assert = require("node:assert/strict");
const migrate = require("../database/migrate");
async function recovery(db, transaction, run) {
  for (const stmt of require("node:fs")
    .readFileSync(__dirname + "/../schema.sql", "utf8")
    .split(";"))
    if (stmt.trim()) await db.query(stmt);
  const { insertId: uid } = await run(
    db,
    "INSERT INTO users(name,email,pass,kind) VALUES('Administrator','admin@queueswap.local',?,'admin')",
    [await require("bcrypt").hash(process.env.ADMIN_PASSWORD, 11)],
  );
  const { insertId: bid } = await run(
    db,
    "INSERT INTO businesses(owner,name,area) VALUES(?,'Legacy','Recovery')",
    [uid],
  );
  const { insertId: sid } = await run(
    db,
    "INSERT INTO services(bid,name,desk,minutes,price) VALUES(?,'Legacy','Desk',10,1)",
    [bid],
  );
  await run(
    db,
    "INSERT INTO tickets(sid,name,state,booked,fee,paid) VALUES(?,'Legacy','done',1000,1,0)",
    [sid],
  );
  await assert.rejects(
    migrate(db, (fn) =>
      transaction(async (c) => {
        await fn(c);
        throw Error("interrupted");
      }),
    ),
    /interrupted/,
  );
  assert.equal((await run(db, "SELECT * FROM migrations")).length, 0);
  assert.equal((await run(db, "SELECT * FROM counters")).length, 0);
  await assert.rejects(
    migrate(
      {
        query: async (q, ...args) => {
          if (q.includes("CREATE TABLE IF NOT EXISTS payments"))
            throw Error("interrupted DDL");
          return db.query(q, ...args);
        },
      },
      transaction,
    ),
    /interrupted DDL/,
  );
  await migrate(db, transaction);
  await migrate(db, transaction);
  assert.equal((await run(db, "SELECT * FROM allocations")).length, 1);
  assert.deepEqual(
    (await run(db, "SELECT version FROM migrations ORDER BY version")).map(
      (x) => x.version,
    ),
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  );
}
async function checks({
  t,
  a,
  b,
  c,
  o,
  admin,
  act,
  twice,
  h,
  y,
  db,
  run,
  sid,
  bid,
}) {
  await t.test(
    "billing uniqueness, exact paise and manual settlement",
    async () => {
      const bill = { id: h.id, quantity: 2, discount: 15, tax: 500 };
      await act(a, "issue", bill, 403);
      await twice(() => act(c, "issue", bill));
      const [row] = await run(db, "SELECT * FROM invoices WHERE token=?", [
        h.id,
      ]);
      const total = row.snapshot.unit * 2 - 15;
      assert.equal(row.total, total + Math.round(total * 0.05));
      const note = {
        id: h.id,
        amount: 10,
        reason: "Rounding correction",
        reference: "COR1",
        kind: "adjustment",
      };
      await act(c, "credit", note, 403);
      await act(o, "credit", note);
      await act(o, "credit", note, 409);
      await act(c, "paid", {
        id: h.id,
        expected: row.total - 10,
        method: "UPI",
      });
      await act(o, "credit", { ...note, kind: "refund", reference: "RET1" });
      await a("ledger/" + bid, null, 403);
      const view = await o("ledger/" + bid + "?status=refund");
      assert.equal(view.rows[0].credits.length, 2);
      assert.equal(+view.refunded, 10);
      await act(c, "paid", { id: h.id }, 403);
      assert.equal(
        (await run(db, "SELECT * FROM payments WHERE invoice=?", [row.id]))
          .length,
        1,
      );
    },
  );
  await t.test("loyalty award and concurrent redemption", async () => {
    assert.equal((await b("control")).rewards[0].points, 10);
    assert.equal((await b("list/Points?page=1")).rows[0].points, 10);
    assert.equal((await b("list/Points?page=2")).rows.length, 0);
    assert.equal((await b("list/Vouchers?page=1")).total, 0);
    assert.equal((await b("control?paged=1")).rewards[0].points, undefined);
    await twice(() => act(b, "redeem"));
    const reward = (await b("control")).rewards[0];
    assert.equal(reward.amount, 100);
    const adjust = { customer: reward.uid, amount: -1, reason: "Correction" };
    await act(o, "adjustPoints", adjust, 403);
    await act(admin, "adjustPoints", adjust, 409);
    assert.equal(
      (await b("control")).rewards.reduce((n, r) => n + r.points, 0),
      0,
    );
    assert.equal(
      (await run(db, "SELECT * FROM rewards WHERE token=?", [y.id])).length,
      1,
    );
  });
  await t.test(
    "scope, platform permissions, organizations and date comparison",
    async () => {
      await act(a, "platform", {}, 403);
      await a("list/People?page=1", null, 403);
      await admin("list/Audit?page=1");
      await act(o, "organization", { name: "Group" });
      const org = (await o("control")).orgs[0].id;
      await act(o, "link", { org });
      await act(admin, "link", { org }, 403);
      assert.equal((await a("control")).orgs.length, 0);
      const today = require("../services/hours").local(Date.now()).date;
      const url = "trends/" + bid + "?from=" + today + "&to=" + today;
      await a(url, null, 403);
      const report = await o(url);
      assert.equal(report.metrics.Completed, 2);
      assert.equal(report.metrics.Accepted, 1);
      assert.equal(report.metrics.Customers, 2);
      assert.equal(report.previous.Tokens, 0);
      assert.equal(
        report.heat.flat().reduce((n, v) => n + v, 0),
        report.metrics.Tokens,
      );
      assert.equal(report.services[0].completed, 2);
      await o.pdf(url + "&pdf=1");
      await o.pdf(url + "&pdf=1&lang=hi");
      await act(a, "profile", {
        name: "Test 1",
        alerts: true,
        buffer: 5,
        muted: ["Billing"],
      });
      assert.deepEqual((await a("home")).u.muted, ["Billing"]);
      await act(
        a,
        "profile",
        { name: "Test 1", alerts: true, buffer: 5, muted: ["Fake"] },
        400,
      );
    },
  );
  await t.test("full-range appointment counts beyond page 100", async () => {
    const start = Date.now() - 7 * 86400000;
    for (let i = 0; i < 101; i++)
      await run(
        db,
        "INSERT INTO tickets(sid,name,state,booked,slot) VALUES(?,'Archived fixture','cancelled',?,?)",
        [sid, start, start + i],
      );
    const result = await admin(
      "records?calendar=1&kind=appointment&sid=" +
        sid +
        "&from=" +
        start +
        "&to=" +
        (start + 200) +
        "&size=100&page=2",
    );
    assert.equal(result.rows.length, 1);
    assert.equal(
      Object.values(result.counts).reduce((a, b) => a + b, 0),
      101,
    );
  });
  await t.test(
    "manager grants, announcement deduplication and platform history",
    async () => {
      const uid = (await c("home")).u.id;
      await act(c, "manager", { uid, enabled: true }, 403);
      await act(o, "manager", { uid, enabled: true });
      assert.equal(
        (await c("home")).businesses.find((x) => x.id === bid).manager,
        1,
      );
      await act(c, "edit", { name: "Denied", area: "Denied" }, 403);
      await act(o, "announce", {
        message: "Hours updated",
        reference: "notice1",
      });
      await act(
        o,
        "announce",
        { message: "Hours updated", reference: "notice1" },
        409,
      );
      assert.equal((await a("list/Inbox?page=1&q=Hours")).total, 1);
      const settings = (await admin("control")).settings;
      await act(
        admin,
        "platform",
        { ...settings, timezone: "Invalid/Zone" },
        400,
      );
      await act(admin, "platform", { ...settings, maintenance: true });
      await a("home", null, 503);
      await act(admin, "platform", settings);
      assert.equal((await admin("control")).changes.length, 2);
      for (const kind of [
        "People",
        "Audit",
        "Team",
        "Tokens",
        "Revenue",
        "Reviews",
        "Invoices",
        "Swaps",
      ])
        await admin("list/" + kind + "?page=1");
      await a("list/Revenue?page=1", null, 403);
      await a("list/Swaps?page=1");
    },
  );
  await t.test(
    "all plan flag combinations, protected plans and archive access",
    async () => {
      const terms = {
        name: "Matrix",
        monthly: 5,
        yearly: 50,
        trial: 2,
        branches: 3,
        counters: 4,
        staff: 5,
        services: 6,
        daily: 7,
      };
      for (const name of ["Free", "Pro"])
        await act(admin, "definition", { ...terms, name, archived: true }, 400);
      await act(o, "definition", terms, 403);
      for (let mask = 0; mask < 16; mask++) {
        const flags = {
          analytics: !!(mask & 1),
          exports: !!(mask & 2),
          rewards: !!(mask & 4),
        };
        const archived = !!(mask & 8);
        await act(admin, "definition", { ...terms, ...flags, archived });
        const saved = (await admin("control")).plans.find(
          (p) => p.name === terms.name,
        );
        assert.equal(!!saved.archived, archived);
        for (const [k, v] of Object.entries(flags))
          assert.equal(saved.terms[k], v);
        assert.equal(
          (await o("control")).plans.some((p) => p.name === terms.name),
          !archived,
        );
      }
      await act(o, "requestPlan", { plan: terms.name }, 403);
      await act(admin, "plan", { plan: terms.name }, 403);
    },
  );
  await t.test("plan limits and expiry fallback", async () => {
    const name = "Small";
    await act(admin, "definition", {
      name,
      analytics: false,
      exports: false,
      branches: 1,
      staff: 1,
      counters: 1,
      daily: 1,
      monthly: 0,
      yearly: 0,
      trial: 0,
    });
    await act(o, "requestPlan", { plan: name });
    const request = (await admin("control")).requests[0].id;
    await act(o, "plan", { request }, 403);
    await act(admin, "plan", { request, expires: Date.now() + 60000 });
    await act(o, "create", { name: "No capacity", area: "West" }, 409);
    await o("trends/" + bid + "?from=2026-01-01&to=2026-01-02", null, 403);
    await o("records?export=1&bid=" + bid, null, 403);
    await act(admin, "declinePlan", { request }, 409);
    const payment = {
      subscription: (await o("control")).subscriptions[0].id,
      amount: 15550,
      method: "UPI",
      reference: "test-receipt",
    };
    await act(o, "subscriptionPayment", payment, 403);
    await twice(() => act(admin, "subscriptionPayment", payment));
    assert.equal((await o("control")).subscriptions[0].amount, 15550);
    await act(o, "invite", { email: "1@demo.local" }, 409);
    const first = async (q, ...args) => (await run(db, q, args))[0];
    const { limits } = require("../services/control");
    assert.equal(
      (await limits(first, { id: bid, plan: name }, Date.now() + 120000)).daily,
      undefined,
    );
    await act(admin, "plan", { plan: "Free" });
  });
}
module.exports = { recovery, checks };
