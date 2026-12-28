const test = require("node:test"),
  assert = require("node:assert/strict");
test("isolated MySQL workflow", async (t) => {
  assert.equal(
    process.env.QS_TEST,
    "1",
    "Use only a fresh test database. See README.",
  );
  const { start, db, run, transaction } = require("./server");
  let server;
  t.after(async () => {
    server?.close();
    await db.end();
  });
  const workflows = require("./tests/workflows");
  await t.test(
    "cloud inspection accepts an empty schema and rejects unrelated tables",
    async () => {
      const { inspect } = require("./database/inspect");
      assert.equal(await inspect(db), 0);
      const unexpected = {
        query: async () => [[{ n: "unrelated", t: "BASE TABLE" }]],
      };
      await assert.rejects(inspect(unexpected), { code: "ERR_ASSERTION" });
    },
  );
  await t.test("populated migration interruption, restart and replay", () =>
    workflows.recovery(db, transaction, run),
  );
  async function listen() {
    const instance = await start(5088);
    // Never send test requests to another process already using this port.
    if (!instance.listening) await require("node:events").once(instance, "listening");
    return instance;
  }
  server = await listen();
  assert.equal(await require("./database/inspect").inspect(db), 51);
  const health = await fetch("http://127.0.0.1:5088/healthz");
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: "ok" });
  const testPassword = require("crypto").randomUUID();
  function client() {
    let cookie = "";
    const request = async (path, data, status = 200) => {
      const r = await fetch("http://127.0.0.1:5088/api/" + path, {
        headers: { cookie, "Content-Type": "application/json" },
        method: data ? "POST" : "GET",
        body: data ? JSON.stringify(data) : undefined,
      });
      if (r.headers.get("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const body = await r.json();
      assert.equal(r.status, status, path + " HTTP " + r.status);
      return body;
    };
    request.pdf = async (path) => {
      const r = await fetch("http://127.0.0.1:5088/api/" + path, {
        headers: { cookie },
      });
      assert.equal(r.status, 200);
      assert.equal(
        Buffer.from(await r.arrayBuffer())
          .subarray(0, 4)
          .toString(),
        "%PDF",
      );
    };
    request.socket = () =>
      require("../frontend/node_modules/socket.io-client").io(
        "http://127.0.0.1:5088",
        { extraHeaders: { cookie }, reconnection: false, forceNew: true },
      );
    return request;
  }
  const [admin, o, a, b, c] = Array.from({ length: 5 }, client);
  await admin("auth", {
    email: "admin@queueswap.local",
    password: process.env.ADMIN_PASSWORD,
  });
  for (const [i, f] of [o, a, b, c].entries())
    await f("auth", {
      action: "register",
      name: "Test " + i,
      kind: i ? "customer" : "owner",
      email: i + "@demo.local",
      password: testPassword,
    });
  const { bid } = await o("action", {
    op: "create",
    name: "Studio",
    area: "Central",
  });
  await a("action", { op: "status", bid, status: "approved" }, 403);
  await admin("action", { op: "status", bid, status: "approved" });
  await t.test("owner and admin reports and mixed-case directory search", async () => {
    const owner = await o("workspace?role=owner&report=1");
    assert.equal(typeof owner.permissions[bid].analytics, "boolean");
    const platform = await admin("workspace?role=admin&report=1");
    assert.ok(Number.isFinite(Number(platform.summary.cash)));
    assert.ok((await a("search?q=sTuDiO")).some((row) => row.bid === bid));
  });
  await o("action", { op: "invite", bid, email: "3@demo.local" });
  const { sid } = await o("action", {
    op: "service",
    bid,
    name: "Cut",
    desk: "A",
    minutes: 10,
    price: 300,
  });
  const act = (f, op, x = {}, status) =>
    f("action", { op, bid, sid, ...x }, status);
  const policy = {
    steps: [15, 15, 60, 1440],
    window: 30,
    points: 0,
    cost: 100,
    silver: 50,
    gold: 200,
  };
  await t.test(
    "branch currency and loyalty policy authorization and persistence",
    async () => {
      await act(a, "policy", { ...policy, currency: "USD" }, 403);
      for (const currency of ["USD", "GBP", "AED", "EUR", "INR"]) {
        await act(o, "policy", { ...policy, currency });
        const branch = (await o("control")).branches.find((x) => x.id === bid);
        assert.equal(branch.currency, currency);
        assert.equal(branch.rules.gold, 200);
      }
      await act(o, "policy", { ...policy, currency: "XYZ" }, 400);
    },
  );
  for (const [client, role] of [
    [a, "customer"],
    [c, "staff"],
    [admin, "admin"],
    [o, "owner"],
  ]) {
    const h = await client("home");
    assert.equal(h.u.role, role);
    await client("workspace?role=" + role + "&report=1");
    await client(
      "workspace?role=" + (role === "admin" ? "customer" : "admin"),
      null,
      403,
    );
  }
  const staffId = (await c("home")).u.id;
  assert.equal((await c("home")).businesses[0].assigned, null);
  await act(o, "assign", { uid: staffId, desk: "A" });
  assert.equal((await c("home")).businesses[0].assigned, "A");
  await act(a, "assign", { uid: staffId, desk: "A" }, 403);
  await act(o, "edit", { name: "Central Studio", area: "East" });
  await act(o, "service", {
    name: "Haircut",
    desk: "A",
    minutes: 10,
    price: 350,
  });
  await act(o, "toggle");
  await act(a, "join", {}, 409);
  await act(o, "toggle");
  await act(admin, "plan", { plan: "Pro" });
  assert.equal((await a("home")).services[0].price, 350);
  await act(a, "complain", { message: "Test issue" });
  const complaint = (await admin("workspace")).complaints[0];
  await act(a, "resolve", { id: complaint.id }, 403);
  await act(admin, "resolve", { id: complaint.id });
  assert.equal((await a("workspace")).complaints[0].resolved, 1);
  await act(a, "walk", { name: "Guest" }, 403);
  const h = await act(c, "walk", { name: "Guest" });
  const twice = (fn) =>
    Promise.allSettled([fn(), fn()]).then((rs) => {
      assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1);
      assert.match(
        rs.find((r) => r.status === "rejected").reason.message,
        /409/,
      );
      return rs.find((r) => r.status === "fulfilled").value;
    });
  const x = await twice(() => act(a, "join"));
  const y = await act(b, "join");
  const queue = (f) => f("queue/" + sid);
  assert.equal((await queue(a)).q[2].name, "Guest");
  await act(a, "here", { id: y.id }, 403);
  await act(c, "scan", { pin: (await queue(b)).pin });
  const { settle, expireOffers } = require("./services/offers");
  const requestSwap = async () => {
    await act(a, "late", { id: x.id, minutes: 10 });
    return (await queue(b)).offer;
  };
  const history = async () =>
    (
      await run(
        db,
        "SELECT outcome FROM swap_requests WHERE sender=? AND recipient=? ORDER BY id",
        [x.id, y.id],
      )
    ).map((row) => row.outcome);
  const recipients = async (outcome) =>
    (
      await run(
        db,
        "SELECT uid FROM notifications WHERE message=? ORDER BY uid",
        [`Swap A${x.id} / A${y.id} · ${outcome}`],
      )
    ).map((row) => row.uid);
  const users = [(await a("home")).u.id, (await b("home")).u.id];
  const syncs = [];
  const io = { to: (room) => ({ emit: (event) => syncs.push([room, event]) }) };
  const expire = (now) => expireOffers({ db, run, transaction, io }, now);
  const first = await requestSwap();
  await t.test(
    "settlement rollback restores offer, history and inboxes",
    async () => {
      await assert.rejects(
        transaction(async (connection) => {
          const sql = (q, ...args) => run(connection, q, args);
          await sql("SELECT id FROM services WHERE id=? FOR UPDATE", sid);
          assert.equal(await settle(sql, sid, first.expires), true);
          throw Error("forced rollback");
        }),
        /forced rollback/,
      );
      assert.deepEqual(await history(), ["pending"]);
      assert.deepEqual(await recipients("expired"), []);
      assert.deepEqual((await queue(b)).offer, first);
    },
  );
  await t.test(
    "two expiry workers at the deadline notify both users exactly once",
    async () => {
      await expire(first.expires - 1);
      assert.deepEqual(await history(), ["pending"]);
      await Promise.all([expire(first.expires), expire(first.expires)]);
      await expire(first.expires + 1);
      assert.deepEqual(syncs, [["queue:" + sid, "sync"]]);
      assert.deepEqual(await history(), ["expired"]);
      assert.deepEqual(await recipients("expired"), users);
      assert.equal(
        (await run(db, "SELECT sid FROM offers WHERE sid=?", [sid])).length,
        0,
      );
    },
  );
  await t.test(
    "expired acceptance is rejected and a replacement can be issued",
    async () => {
      const offer = await requestSwap();
      const past = Date.now() - 1;
      await run(
        db,
        `UPDATE offers o JOIN swap_requests r ON r.sender=o.sender AND r.expires=o.expires
      SET o.expires=?,r.expires=? WHERE o.sid=? AND o.expires=?`,
        [past, past, sid, offer.expires],
      );
      await act(b, "accept", { id: y.id, expires: past }, 409);
      assert.equal((await queue(a)).q[1].id, x.id);
      await requestSwap();
      assert.deepEqual(await history(), ["expired", "expired", "pending"]);
      assert.deepEqual(await recipients("expired"), [
        users[0],
        users[0],
        users[1],
        users[1],
      ]);
    },
  );
  await t.test(
    "concurrent acceptance commits once and preserves history",
    async () => {
      const offer = (await queue(b)).offer;
      await twice(() => act(b, "accept", { id: y.id, expires: offer.expires }));
      assert.equal((await queue(a)).q[1].id, y.id);
      assert.deepEqual(await history(), ["expired", "expired", "accept"]);
      assert.deepEqual(await recipients("accept"), users);
      assert.equal((await queue(a)).offer, null);
    },
  );
  await act(a, "skip", { id: h.id }, 403);
  await act(c, "call", { id: h.id });
  await act(c, "recall", { id: h.id });
  await act(c, "skip", { id: h.id });
  assert.deepEqual(
    (await queue(c)).q.map((z) => z.id),
    [y.id, h.id, x.id],
  );
  await act(c, "skip", { id: y.id });
  await act(c, "finish", { id: h.id });
  await act(o, "policy", {
    steps: [15, 15, 60, 1440],
    window: 30,
    points: 10,
    cost: 10,
    discount: 100,
  });
  await act(c, "finish", { id: y.id });
  await act(c, "paid", { id: y.id });
  await act(o, "policy", { ...policy, currency: "EUR" }, 409);
  assert.equal(
    (await run(db, "SELECT snapshot FROM invoices WHERE token=?", [y.id]))[0]
      .snapshot.currency,
    "INR",
  );
  await act(b, "review", { id: y.id, stars: 5, review: "Excellent" });
  await t.test(
    "restart restores grace before a stale call can become a no-show",
    async () => {
      await new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      const resumed = Date.now();
      await db.execute("UPDATE tickets SET called=? WHERE id=?", [
        resumed - 3600000,
        x.id,
      ]);
      server = await listen();
      for (let i = 0; i < 100; i++) {
        const [ticket] = await run(
          db,
          "SELECT called,state FROM tickets WHERE id=?",
          [x.id],
        );
        assert.equal(ticket.state, "active");
        if (ticket.called >= resumed) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.fail("Startup grace was not renewed");
    },
  );
  await act(c, "miss", { id: x.id }, 409);
  await db.execute("UPDATE tickets SET called=? WHERE id=?", [
    Date.now() - 190000,
    x.id,
  ]);
  await act(c, "miss", { id: x.id });
  await act(a, "join", {}, 409);
  const slot = Date.now() + 300000;
  const z = await act(b, "reserve", { slot });
  await act(c, "reserve", { slot }, 409);
  await t.test(
    "catch-up sends exactly one appointment reminder across sweeps",
    async () => {
      const [job] = require("node-cron").getTasks().values();
      await job.execute();
      await job.execute();
      const notices = await run(
        db,
        "SELECT id FROM notifications WHERE message=?",
        ["A" + z.id + " · Appointment soon"],
      );
      assert.equal(notices.length, 1);
    },
  );
  await act(b, "activate", { id: z.id });
  await act(b, "cancel", { id: z.id });
  assert.equal((await o("business/" + bid)).report.length, 4);
  assert.ok((await a("home")).mine.length);
  await a("business/" + bid, null, 403);
  await act(a, "settings", {}, 403);
  await act(a, "suspend", { id: 1 }, 403);
  await act(a, "save", { saved: true });
  assert.ok((await a("home")).favourites.includes(bid));
  assert.equal((await a("workspace?report=1")).rows.length, 0);
  assert.equal((await o("workspace?report=1")).rows.length, 4);
  assert.equal((await admin("workspace?report=1")).users.length, 5);
  assert.equal((await a("workspace")).swaps[0].outcome, "accept");
  assert.equal(Number((await admin("workspace?report=1")).summary.cash), 350);
  assert.equal(
    (await o("workspace?role=owner&report=1")).requests[0].outcome,
    "accept",
  );
  await act(a, "read");
  assert.ok((await a("workspace")).inbox.every((x) => x.seen));
  await act(a, "dismiss", { id: (await a("workspace")).inbox[0].id });
  await act(a, "appeal", { id: x.id, reason: "Transit" });
  await act(a, "appeal", { id: x.id, reason: "Transit" }, 409);
  await workflows.checks({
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
  });
  await t.test(
    "scoped history pagination and admin self-protection",
    async () => {
      await a("list/SettingsHistory?page=1", null, 403);
      await a("list/BranchLog?page=1&bid=" + bid, null, 403);
      assert.equal(
        (await o("list/BranchLog?page=1&bid=" + bid)).rows.length,
        10,
      );
      await a("list/SubscriptionHistory?page=1", null, 403);
      assert.ok((await admin("list/SettingsHistory?page=1")).total >= 2);
      assert.ok((await o("list/SubscriptionHistory?page=1")).total >= 1);
      assert.equal((await a("list/MissedVisits?page=1")).rows[0].id, x.id);
      assert.equal((await b("list/MissedVisits?page=1")).total, 0);
      await act(
        admin,
        "suspend",
        { id: (await admin("home")).u.id, disabled: true },
        403,
      );
      await admin("home");
    },
  );
  await act(c, "override", { id: x.id, reason: "Transport disruption" });
  const again = await act(a, "join");
  await act(a, "cancel", { id: again.id });
  await t.test(
    "voucher belongs to the earning customer, is single use and preserves invoice amount",
    async () => {
      const reward = (await b("control")).rewards.find((x) => x.amount);
      await act(o, "servicePoints", { service: sid, points: 7 });
      const complete = async (user) => {
        const { id } = await act(user, "join");
        await act(user, "here", { id });
        await act(c, "finish", { id });
        return id;
      };
      const wrong = await complete(a);
      await act(o, "issue", { id: wrong, voucher: reward.id }, 409);
      const id = await complete(b);
      await act(o, "issue", { id, voucher: reward.id });
      const bill = (await o("ledger/" + bid + "?status=outstanding")).rows.find(
        (x) => x.token === id,
      );
      assert.equal(bill.total, 34900);
      assert.equal((await b("control")).balances[bid], 7);
      await act(o, "paid", { id, expected: bill.total, method: "Card" });
      await b.pdf("receipt/" + id);
      const repeat = await complete(b);
      await act(o, "issue", { id: repeat, voucher: reward.id }, 409);
    },
  );
  const rules = {
    category: "Salon",
    location: { latitude: 28.6, longitude: 77.2 },
    contact: "Central",
    opening: 0,
    closing: 1440,
    holiday: -1,
    capacity: 1,
    grace: 5,
    swaps: 1,
  };
  await act(o, "settings", { ...rules, holiday: new Date().getDay() });
  await act(b, "join", {}, 409);
  await act(o, "settings", rules);
  assert.equal((await queue(c)).s.latitude, 28.6);
  await act(c, "break", { resting: true });
  await act(c, "walk", { name: "Guest" }, 409);
  await act(c, "break", { resting: false });
  const walk = await act(c, "walk", { name: "Guest" });
  await act(a, "join", {}, 409);
  await act(c, "start", { id: walk.id });
  await act(c, "finish", { id: walk.id });
  const branch = await admin("action", {
    op: "create",
    name: "Independent",
    area: "West",
  });
  await o("business/" + branch.bid, null, 403);
  await c("business/" + branch.bid, null, 403);
  await act(
    c,
    "service",
    { bid: branch.bid, name: "Cut", desk: "B", minutes: 5, price: 10 },
    403,
  );
  const other = await admin("action", {
    op: "service",
    bid: branch.bid,
    name: "Cut",
    desk: "B",
    minutes: 5,
    price: 10,
  });
  await act(c, "walk", { ...other, name: "Guest" }, 403);
  const appt = await act(b, "reserve", { slot: Date.now() + 3600000 });
  await act(b, "reserve", { ...other, slot: Date.now() + 3600000 }, 409);
  await act(b, "reschedule", { id: appt.id, slot: Date.now() + 7200000 });
  await act(c, "approve", { id: appt.id });
  await act(b, "cancel", { id: appt.id });
  const live = a.socket(),
    guest = client().socket();
  const event = (socket, key) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Missing socket event " + key)),
        3000,
      );
      socket.once(key, () => {
        clearTimeout(timer);
        resolve();
      });
    });
  try {
    await Promise.all([event(live, "connect"), event(guest, "connect_error")]);
    const sync = event(live, "sync");
    await act(a, "save", { saved: false });
    await sync;
    live.disconnect();
    const connected = event(live, "connect");
    live.connect();
    await connected;
    const resumed = event(live, "sync");
    await act(a, "read");
    await resumed;
  } finally {
    live.disconnect();
    guest.disconnect();
  }
  const both = await Promise.allSettled([
    act(b, "reserve", { slot }),
    act(b, "reserve", { ...other, slot }),
  ]);
  assert.equal(both.filter((x) => x.status === "fulfilled").length, 1);
  assert.match(both.find((x) => x.status === "rejected").reason.message, /409/);
  const booking = both.find((x) => x.status === "fulfilled").value;
  await act(b, "cancel", booking);
  await act(o, "settings", { ...rules, capacity: 3 });
  const guestOne = await act(c, "walk", { name: "First" });
  const guestTwo = await act(c, "walk", { name: "Second" });
  await act(c, "hold", { id: guestOne.id });
  assert.equal((await queue(a)).q[0].id, guestTwo.id);
  await act(c, "finish", { id: guestTwo.id });
  await act(c, "finish", { id: guestOne.id });
  await act(o, "remove", { uid: staffId });
  assert.equal((await c("home")).u.role, "customer");
  await act(c, "walk", { name: "Denied" }, 403);
  await act(o, "archive");
  await act(o, "retire");
  assert.equal(
    (await o("home")).businesses.find((x) => x.id === bid).status,
    "suspended",
  );
  await a("queue/" + sid, null, 404);
  await t.test(
    "scheduler expires offers and voids swaps on a missed turn",
    async () => {
      const [job] = require("node-cron").getTasks().values();
      const head = await act(c, "join", other);
      const sender = await act(a, "join", other);
      const partner = await act(b, "join", other);
      await act(b, "here", partner);
      for (const outcome of ["decline", "withdraw", "expired", "void"]) {
        await act(a, "late", { ...sender, minutes: 5 });
        const { expires } = (await b("queue/" + other.sid)).offer;
        if (outcome === "decline")
          await act(b, outcome, { ...partner, expires });
        if (outcome === "withdraw")
          await act(a, outcome, { ...sender, expires });
        if (outcome === "expired") {
          const past = Date.now() - 1;
          await run(
            db,
            `UPDATE offers o JOIN swap_requests r ON r.sender=o.sender AND r.expires=o.expires
          SET o.expires=?,r.expires=? WHERE o.sid=? AND o.expires=?`,
            [past, past, other.sid, expires],
          );
          await job.execute();
        }
        if (outcome === "void") {
          await run(db, "UPDATE tickets SET called=? WHERE id=?", [
            Date.now() - 190000,
            head.id,
          ]);
          await job.execute();
          assert.equal((await b("queue/" + other.sid)).q[0].id, sender.id);
        }
        assert.deepEqual(
          await run(
            db,
            "SELECT uid FROM notifications WHERE message=? ORDER BY uid",
            [`Swap A${sender.id} / A${partner.id} · ${outcome}`],
          ),
          users.map((uid) => ({ uid })),
        );
        assert.equal((await b("queue/" + other.sid)).offer, null);
      }
      assert.deepEqual(
        (
          await run(
            db,
            "SELECT outcome FROM swap_requests WHERE sender=? ORDER BY id",
            [sender.id],
          )
        ).map((row) => row.outcome),
        ["decline", "withdraw", "expired", "void"],
      );
      await act(a, "cancel", sender);
      await act(b, "cancel", partner);
    },
  );
  await require("./tests/operations")({
    t,
    admin,
    a,
    b,
    c,
    o,
    db,
    transaction,
    other,
    act,
    event,
    twice,
  });
  await t.test(
    "USD ledger, scoped exports and historical INR totals",
    async () => {
      const before = (await admin("workspace?report=1")).summary.cash;
      const { bid } = await o("action", {
        op: "create",
        name: "Dollar Studio",
        area: "Central",
      });
      await admin("action", { op: "status", bid, status: "approved" });
      await o("action", { op: "policy", bid, ...policy, currency: "USD" });
      const { sid } = await o("action", {
        op: "service",
        bid,
        name: "Visit",
        desk: "A",
        price: 25,
        minutes: 10,
      });
      const { id } = await o("action", {
        op: "walk",
        bid,
        sid,
        name: "ऋषि शर्मा",
      });
      for (const op of ["start", "finish", "paid"])
        await o("action", { op, bid, sid, id });
      const ledger = await o("ledger/" + bid);
      assert.equal(ledger.currency, "USD");
      assert.equal(Number(ledger.collected), 2500);
      assert.equal(
        (await run(db, "SELECT snapshot FROM invoices WHERE token=?", [id]))[0]
          .snapshot.currency,
        "USD",
      );
      const day = require("./services/hours").local(Date.now()).date;
      const report = await o("trends/" + bid + "?from=" + day + "&to=" + day);
      assert.equal(report.metrics["Paid (USD)"], 25);
      assert.equal((await admin("workspace?report=1")).summary.cash, before);
      assert.equal(
        (await o("list/Invoices?page=1&bid=" + bid)).rows[0].currency,
        "USD",
      );
      await o.pdf("receipt/" + id + "?lang=hi");
      await o("action", { op: "policy", bid, ...policy, currency: "GBP" }, 409);
    },
  );
  await t.test("customer filters preserve Unicode, pagination and account scope", async () => {
    const uid = (await a("home")).u.id;
    for (const [kind, table] of [["Inbox", "notifications"], ["Complaints", "complaints"]]) {
      const values = Array.from({ length: 101 }, (_, i) => [uid, "मदद CaseTest " + i, Date.now()]);
      await db.query("INSERT INTO " + table + " (uid,message,stamp) VALUES ?", [values]);
      const path = "list/" + kind + "?page=11&q=" + encodeURIComponent("मदद casetest");
      const result = await a(path);
      assert.equal(Number(result.total), 101);
      assert.equal(result.rows.length, 1);
      assert.equal(Number((await b(path)).total), 0);
    }
    assert.ok(Array.isArray(await require("./services/availability").report(
      run, db, bid, 0, Date.now(),
    )));
  });
  const { code } = await b("action", { op: "recovery", old: testPassword });
  const creds = {
    action: "recover",
    email: "2@demo.local",
    code,
    password: require("crypto").randomUUID(),
  };
  await b("auth", creds);
  await b("auth", creds, 401);
  await b("auth", { action: "logout" });
  await b("home", null, 401);
  if (process.env.QS_BROWSER === "1") await require("./tests/roles")(db);
});

test("wait fallback, progress and measured error", () => {
  const { estimate } = require("./services/forecast");
  const now = Date.now();
  const fallback = estimate([], [{}], 8, "Asia/Kolkata", now);
  assert.equal(fallback.start, now + 480000);
  assert.equal(fallback.mae, null);
  const history = Array(5).fill({
    state: "done",
    started: now - 600000,
    closed: now,
    predicted: now - 480000,
  });
  const result = estimate(
    history,
    [{ started: now - 180000 }],
    8,
    "Asia/Kolkata",
    now,
  );
  assert.equal(result.mae, 2);
  assert.equal(result.start, now + 420000);
});

test("reward expiry preserves previously redeemed points and branch isolation", () => {
  const { balances } = require("./services/rewards");
  const rows = [
    { id: 1, bid: 1, stamp: 1, points: 20, pointExpiry: 10 },
    { id: 2, bid: 1, stamp: 5, points: -10 },
    { id: 3, bid: 1, stamp: 8, points: 5 },
    { id: 4, bid: 2, stamp: 8, points: 80 },
  ];
  assert.deepEqual(balances(rows, 9), { 1: 15, 2: 80 });
  assert.deepEqual(balances(rows, 10), { 1: 5, 2: 80 });
});

test("no-show steps, rolling expiry, closure and lunch grace", async () => {
  const { restriction } = require("./services/control"),
    { graceOpen } = require("./services/attendance");
  const now = Date.UTC(2026, 11, 25, 12);
  for (const [n, minutes] of [0, 15, 60, 1440, 1440].entries()) {
    const first = async (q) =>
      q.includes("policies")
        ? { rules: { steps: [0, 15, 60, 1440], window: 7 } }
        : { n: n + 1, last: now };
    assert.equal(await restriction(first, 1, 1, now), now + minutes * 60000);
  }
  const rules = { ...require("./services/hours").rulesFor(), tz: "UTC" };
  assert.equal(graceOpen({ ...rules, closure: "temporary" }, now, 3), false);
  assert.equal(
    graceOpen({ ...rules, days: Array(7).fill([0, 1440, 690, 720]) }, now, 3),
    false,
  );
  assert.equal(graceOpen(rules, now, 3), true);
});

test("held-out ten minute visit after a long interruption", () => {
  const now = Date.UTC(2026, 11, 1);
  const history = Array.from({ length: 20 }, (_, i) => ({
    state: "done",
    closed: now - (i + 1) * 3600000,
    started: now - (i + 1) * 3600000 - (i ? 10 : 120) * 60000,
  }));
  const prediction = require("./services/forecast").estimate(
    history,
    [{}],
    30,
    "UTC",
    now,
  );
  assert.ok(Math.abs(prediction.duration - 10) <= 2);
});

test("Hindi labels and Devanagari glyphs on configured PDF hosts", (t) => {
  const doc = new (require("pdfkit"))();
  const label = require("./services/pdf")(doc, "hi");
  if (label("Total") === "Total")
    return t.skip("No compatible Devanagari font");
  assert.equal(label("Total"), "कुल");
  const glyphs = doc._font.font.layout(
    "ग्राहक शुल्क ऋण क्ष त्र ज्ञ श्र ज़िंदगी फ़ीस क़तार अँक ०१२३४५६७८९",
  ).glyphs;
  assert.ok(glyphs.length && glyphs.every((g) => g.id !== 0));
  doc.end();
});

require("node:test")(
  "recovery window after startup, sleep and clock rollback",
  () => {
    const { interrupted } = require("./services/attendance");
    assert.ok(interrupted(0, 1000));
    assert.ok(interrupted(1000, 3601000));
    assert.ok(interrupted(2000, 1000));
    assert.equal(interrupted(1000, 16000), false);
  },
);
require("node:test")(
  "counter availability clips boundaries and excludes unknown time",
  () => {
    const { summarize } = require("./services/availability");
    assert.deepEqual(
      summarize(
        [
          { cid: 1, name: "A", stamp: 10, until: 40, available: 1 },
          { cid: 1, name: "A", stamp: 40, available: 0 },
        ],
        20,
        100,
      ),
      [{ name: "A", observed: 80, open: 20, percent: 25 }],
    );
    assert.deepEqual(summarize([], 0, 1), []);
  },
);
test("inline image signature must match its declared format", () => {
  const valid = require("./services/image");
  const png = require("node:fs")
    .readFileSync(__dirname + "/../frontend/public/icon192.png")
    .toString("base64");
  assert.ok(valid("data:image/png;base64," + png));
  assert.ok(!valid("data:image/jpeg;base64," + png));
  assert.ok(!valid("data:image/png;base64," + "A".repeat(180001)));
});
test("forecast tail error catches a minority of late starts", () => {
  const now = Date.UTC(2026, 11, 1);
  const rows = Array.from({ length: 20 }, (_, i) => ({
    state: "done",
    started: now - 600000,
    closed: now,
    predicted: now - 600000 - (i < 3 ? 1200000 : 0),
  }));
  const estimate = require("./services/forecast").estimate(
    rows,
    [],
    10,
    "UTC",
    now,
  );
  assert.equal(estimate.mae, 3);
  assert.equal(estimate.p90, 20);
});

test("production runtime requires external storage and secure cookies", () => {
  const config = require("./services/runtime");
  const env = { NODE_ENV: "production" };
  assert.throws(() => config(env), /MYSQL_URL/);
  env.MYSQL_URL = "mysql://db.example.invalid/queueswap";
  assert.throws(() => config(env), /SECURE_COOKIE/);
  env.SECURE_COOKIE = "1";
  const options = config({ ...env, PORT: "8123", TRUST_PROXY_HOPS: "1" });
  assert.equal(options.host, "0.0.0.0");
  assert.equal(options.port, 8123);
  assert.equal(options.proxy, 1);
  assert.equal(options.database.ssl.rejectUnauthorized, true);
  assert.equal(options.database.ssl.verifyIdentity, true);
  assert.throws(() => config({ ...env, QS_DIR: ".demo" }));
  assert.throws(() => config({ ...env, TRUST_PROXY_HOPS: "-1" }));
  assert.throws(() =>
    config({ ...env, MYSQL_URL: env.MYSQL_URL + "?ssl=false" }),
  );
});

test("TiDB URLs require TLS, a safe authority and the queueswap database", () => {
  const config = require("./services/runtime");
  const url =
    "mysql://test:p%40ss%3A%25@gateway.ap-southeast-1.test.tidbcloud.com:4000/queueswap";
  const env = { MYSQL_URL: url, MYSQL_TLS: "1", QS_CLOUD: "1" };
  const { database } = config(env);
  assert.equal(database.connectionLimit, 4);
  assert.equal(database.ssl.verifyIdentity, true);
  assert.equal(database.ssl.rejectUnauthorized, true);
  for (const bad of ["p@ss", "bad%zz", "p:ss", "p/ss", ""]) {
    assert.throws(() =>
      config({ ...env, MYSQL_URL: url.replace("p%40ss%3A%25", bad) }),
    );
  }
  for (const bad of [
    "3306/queueswap",
    "4000/other",
    "4000/queueswap?ssl=false",
  ])
    assert.throws(() =>
      config({ ...env, MYSQL_URL: url.replace("4000/queueswap", bad) }),
    );
  assert.throws(() => config({ ...env, MYSQL_TLS: "0" }));
});

test("pagination accepts only bounded integers", () => {
  const pagination = require("./services/pagination");
  assert.equal(pagination(10, 0), " LIMIT 10 OFFSET 0");
  assert.equal(pagination(500, 500), " LIMIT 500 OFFSET 500");
  for (const value of [
    null,
    undefined,
    -1,
    1.5,
    Infinity,
    NaN,
    "10",
    "0 OR 1",
    21474836471,
  ]) {
    assert.throws(() => pagination(value, 0), { status: 400 });
    assert.throws(() => pagination(10, value), { status: 400 });
  }
  assert.throws(() => pagination(501, 0));
  assert.throws(() => pagination(0, 0));
});
