// Invoked only by the disposable demo launcher.
const assert = require("node:assert/strict");
module.exports = async function load(db, web) {
  assert(process.argv.includes("--qa-web") && process.argv.includes("--demo"));
  const base = "http://127.0.0.1:5078/api/";
  const [a] = await db.query("SELECT COUNT(*) n FROM tickets");
  for (const n of [10, 25, 50, 100]) {
    const latencies = [];
    const responses = await Promise.allSettled(
      Array.from({ length: n }, async () => {
        const start = performance.now();
        const r = await fetch(base + "public", {
          signal: AbortSignal.timeout(5000),
        });
        assert(r.ok);
        await r.json();
        latencies.push(performance.now() - start);
      }),
    );
    latencies.sort((a, b) => a - b);
    const failures = responses.filter((x) => x.status === "rejected").length;
    console.log(
      "discovery",
      n,
      "ok",
      latencies.length,
      "failed",
      failures,
      "mean",
      Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length),
      "p95",
      Math.round(latencies[Math.ceil(latencies.length * 0.95) - 1]),
    );
    assert.equal(failures, 0);
    if (
      latencies.at(-1) > 2500 ||
      process.memoryUsage().rss > 512 * 1024 * 1024
    )
      break;
  }
  assert.deepEqual((await db.query("SELECT COUNT(*) n FROM tickets"))[0], a);
  const crypto = require("node:crypto");
  const users = (
    await db.query(
      "SELECT id FROM users WHERE name LIKE 'Customer %' ORDER BY id LIMIT 100",
    )
  )[0];
  assert.equal(users.length, 100);
  let sampleCookie;
  const session = async (uid) => {
    const token = crypto.randomBytes(32).toString("hex");
    sampleCookie ??= "qs_demo=" + token;
    await db.execute("INSERT INTO sessions VALUES(?,?,?)", [
      crypto.createHash("sha256").update(token).digest("hex"),
      uid,
      Date.now() + 180000,
    ]);
    return async (path, data) => {
      const r = await fetch(base + path, {
        method: data ? "POST" : "GET",
        headers: {
          cookie: "qs_demo=" + token,
          "content-type": "application/json",
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(10000),
      });
      const result = await r.json();
      if (!r.ok) throw Error(path + " " + r.status + " " + result.error);
      return result;
    };
  };
  const clients = await Promise.all(users.map((u) => session(u.id)));
  const owner = await session(
    (await db.query("SELECT owner FROM businesses WHERE id=1"))[0][0].owner,
  );
  const batch = async (name, n, fn) => {
    const times = [];
    const results = await Promise.allSettled(
      clients.slice(0, n).map(async (client, i) => {
        const start = performance.now();
        const value = await fn(client, i);
        times.push(performance.now() - start);
        return value;
      }),
    );
    const failed = results.filter((r) => r.status === "rejected");
    times.sort((a, b) => a - b);
    console.log(
      name,
      n,
      "ok",
      times.length,
      "failed",
      failed.length,
      "mean",
      Math.round(times.reduce((s, v) => s + v, 0) / times.length),
      "p95",
      Math.round(times[Math.ceil(times.length * 0.95) - 1]),
    );
    if (failed.length) {
      console.log(failed[0].reason.message);
      throw Error("QA stopped");
    }
    assert(
      times.at(-1) < 7500 && process.memoryUsage().rss < 768 * 1024 * 1024,
    );
    return results.map((r) => r.value);
  };
  for (const n of [10, 25, 50, 100]) {
    await batch("mixed", n, (c, i) =>
      c(
        [
          "home",
          "search?q=Salon",
          "list/Bookings?page=1",
          "list/Inbox?page=1",
          "workspace?role=customer",
        ][i % 5],
      ),
    );
  }
  await batch("reports", 10, () =>
    owner(
      "trends/1?from=" +
        new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) +
        "&to=" +
        new Date().toISOString().slice(0, 10),
    ),
  );
  const action = (c, op, extra = {}) =>
    c("action", { op, bid: 1, sid: 1, ...extra });
  const tickets = await batch("join", 25, (c) => action(c, "join"));
  const queue = (await owner("queue/1")).q;
  assert.equal(queue.length, 25);
  const index = (t) => tickets.findIndex((x) => x.id === t.id);
  const sender = clients[index(queue[1])],
    recipient = clients[index(queue[2])];
  await action(recipient, "here", { id: queue[2].id });
  await action(sender, "late", { id: queue[1].id, minutes: 10 });
  const offer = (await recipient("queue/1")).offer;
  await action(recipient, "accept", {
    id: queue[2].id,
    expires: offer.expires,
  });
  assert.equal((await owner("queue/1")).q[1].id, queue[2].id);
  for (const c of [sender, recipient])
    assert.ok(
      (await c("list/Inbox?page=1")).rows.some((r) =>
        r.message.includes("accept"),
      ),
    );
  await batch("cancel", 25, (c, i) =>
    action(c, "cancel", { id: tickets[i].id }),
  );
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  await batch("reserve", 25, (c, i) =>
    action(c, "reserve", { slot: +tomorrow + i * 900000 }),
  );
  const [dupes] = await db.query(
    "SELECT sid,uid FROM tickets WHERE state IN ('active','reserved') GROUP BY sid,uid HAVING COUNT(*)>1",
  );
  assert.equal(dupes.length, 0);
  assert.equal(
    (
      await db.query("SELECT COUNT(*) n FROM tickets WHERE state='reserved'")
    )[0][0].n,
    25,
  );
  assert.equal(
    (
      await db.query("SELECT COUNT(*) n FROM allocations WHERE token IN (?)", [
        tickets.map((t) => t.id),
      ])
    )[0][0].n,
    25,
  );
  console.log(
    "25 allocations, swap and inbox delivery, 25 reservations, zero duplicate active/reserved pairs",
  );
  const connection = await db.getConnection();
  connection.destroy();
  const start = performance.now();
  for (let i = 0; i < 12; i++) {
    await batch("steady", 5, (c) => c("list/Inbox?page=1"));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(
    "Pool connection discarded, steady window ms",
    Math.round(performance.now() - start),
  );
  await reconnect(web, sampleCookie);
  assert.equal((await owner("queue/1")).q.length, 0);
};
async function reconnect(web, cookie) {
  const { once } = require("node:events");
  const socket = require("../../frontend/node_modules/socket.io-client").io(
    "http://127.0.0.1:5078",
    {
      extraHeaders: { cookie },
      transports: ["polling"],
      reconnectionDelay: 250,
      timeout: 1500,
    },
  );
  const signal = AbortSignal.timeout(12000);
  try {
    await once(socket, "connect", { signal });
    const reconnected = once(socket, "connect", { signal });
    const closed = once(web, "close", { signal });
    web.close();
    web.closeAllConnections();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 500));
    web.listen(5078, "127.0.0.1");
    await reconnected;
    console.log("Socket reconnected after HTTP listener restart");
  } finally {
    socket.close();
  }
}
