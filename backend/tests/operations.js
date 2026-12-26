const assert = require("node:assert/strict");
module.exports = async ({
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
}) => {
  const { bid, sid } = other,
    day = 86400000,
    base = Math.floor(Date.now() / day) * day + 2 * day,
    slot = base + 10 * 3600000;
  const rules = {
    tz: "UTC",
    days: Array(7).fill([540, 1080, 720, 780]),
    interval: 15,
    daily: 0,
    manual: true,
    holidays: [],
    closure: "open",
  };
  const policy = (patch = {}) =>
    act(admin, "schedule", { bid, rules: { ...rules, ...patch } });
  const counter = (data, status) =>
    act(
      admin,
      "counter",
      {
        bid,
        name: "Extra",
        services: [sid],
        capacity: 1,
        mode: "open",
        ...data,
      },
      status,
    );
  const list = async () =>
    (await admin("home")).counters.filter((x) => x.bid === bid);
  await t.test(
    "weekday, lunch, timezone, interval, closure and holiday validation",
    async () => {
      const { local } = require("../services/hours");
      assert.equal(
        local(base - 1, "Asia/Kolkata").date,
        new Date(base).toISOString().slice(0, 10),
      );
      assert.equal(
        local(base, "America/New_York").date,
        new Date(base - day).toISOString().slice(0, 10),
      );
      await act(a, "schedule", { bid, rules }, 403);
      await policy({ holidays: [new Date(base).toISOString().slice(0, 10)] });
      const book = (slot) => act(a, "reserve", { ...other, slot }, 409);
      await book(slot);
      await policy({ days: Array(7).fill(null) });
      await book(slot);
      await policy({ closure: "emergency" });
      await act(a, "join", other, 409);
      await policy();
      await book(base + 8 * 3600000);
      await book(base + 12 * 3600000);
      await book(slot + 60000);
      await act(a, "reserve", { ...other, slot: Date.now() - 1 }, 400);
    },
  );
  await t.test(
    "appointment race, manual approval, rejection, cancellation and real-time availability",
    async () => {
      const socket = a.socket();
      try {
        await event(socket, "connect");
        const sync = event(socket, "sync");
        const result = await Promise.allSettled(
          [a, b].map((f) => act(f, "reserve", { ...other, slot })),
        );
        await sync;
        assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
        const i = result.findIndex((x) => x.status === "fulfilled"),
          booking = result[i].value,
          user = [a, b][i];
        const slots = () =>
          user(
            "slots/" +
              sid +
              "?date=" +
              new Date(base).toISOString().slice(0, 10),
          );
        assert.equal(
          (await slots()).slots.find((x) => x.at === slot).available,
          false,
        );
        await act(user, "approve", booking, 403);
        await act(admin, "approve", booking);
        await act(user, "reschedule", { ...booking, slot: slot + 900000 });
        assert.equal(
          (await user("records?approval=pending&id=" + booking.id)).total,
          1,
        );
        await act(admin, "reject", booking);
        assert.equal(
          (await user("records?status=rejected&id=" + booking.id)).total,
          1,
        );
        assert.equal(
          (await slots()).slots.find((x) => x.at === slot).available,
          true,
        );
        await policy({ manual: false });
        const z = await act(a, "reserve", { ...other, slot });
        assert.equal(
          (await a("records?approval=approved&id=" + z.id)).total,
          1,
        );
        await policy({ manual: true, closure: "temporary" });
        assert.equal(
          (await a("records?approval=approved&id=" + z.id)).total,
          1,
        );
        await act(a, "reschedule", { ...z, slot: slot + 900000 }, 409);
        await act(a, "cancel", z);
        await policy({ days: Array(7).fill([0, 1440]), interval: 1 });
        const soon = await act(a, "reserve", {
          ...other,
          slot: Date.now() + 120000,
        });
        await act(a, "activate", soon, 409);
        await act(admin, "approve", soon);
        await act(a, "activate", soon);
        await act(a, "cancel", soon);
      } finally {
        socket.disconnect();
      }
    },
  );
  await t.test(
    "counter capacity race, assignment, pause, transfer and archive",
    async () => {
      await policy({ days: Array(7).fill([0, 1440]), interval: 1 });
      const main = (await list())[0];
      await counter({ cid: main.id, name: main.name });
      await act(
        a,
        "counter",
        { ...other, name: "Extra", mode: "open", capacity: 1, services: [sid] },
        403,
      );
      const token = await twice(() =>
        act(admin, "walk", { ...other, name: "Concurrent" }),
      );
      await counter({});
      const extra = (await list()).find((x) => x.name === "Extra");
      await counter({ cid: extra.id, mode: "break" });
      await act(admin, "transfer", { ...token, desk: "Extra" }, 409);
      await counter({ cid: extra.id });
      await twice(() => act(admin, "transfer", { ...token, desk: "Extra" }));
      assert.equal((await list()).find((x) => x.id === extra.id).occupancy, 1);
      await counter({ cid: extra.id, mode: "archived" }, 409);
      await act(admin, "finish", token);
      for (const n of [1, 3])
        await act(admin, "invite", { bid, email: n + "@demo.local" });
      const uid = (await a("home")).u.id;
      await act(admin, "assign", { bid, uid, desk: "Extra" });
      await act(
        admin,
        "assign",
        { bid, uid: (await c("home")).u.id, desk: "Extra" },
        409,
      );
      await act(admin, "remove", { bid, uid });
      await act(admin, "remove", { bid, uid: (await c("home")).u.id });
      await counter({ cid: extra.id, mode: "archived" });
      await policy({ days: Array(7).fill([0, 1440]), daily: 1 });
      await act(b, "join", other, 409);
      assert.equal(
        (await b("home")).businesses.find((x) => x.id === bid).available,
        false,
      );
      assert.equal(
        (await b("public")).places.find((x) => x.id === bid).available,
        0,
      );
      await policy({ days: Array(7).fill([0, 1440]) });
    },
  );
  await t.test(
    "search scope, pagination, sorting, overview and migration replay",
    async () => {
      for (let i = 0; i < 12; i++) {
        const ticket = await act(admin, "walk", {
          ...other,
          name: "PrivateFixture" + i,
        });
        await act(admin, "finish", ticket);
      }
      const url =
        "records?q=PrivateFixture&sort=token&dir=asc&size=10&bid=" + bid;
      const first = await admin(url),
        last = await admin(url + "&page=2");
      assert.equal(first.total, 12);
      assert.equal(first.rows.length, 10);
      assert.equal(last.rows.length, 2);
      assert.ok(first.rows.at(-1).id < last.rows[0].id);
      await a("records?sort=invalid", null, 400);
      for (const f of [a, o]) {
        assert.deepEqual(await f("search?q=PrivateFixture"), []);
        assert.equal((await f(url)).total, 0);
      }
      assert.ok((await admin("search?q=PrivateFixture")).length);
      assert.ok(
        (await admin("overview")).find((x) => x.id === bid).appointments >= 2,
      );
      await a("overview", null, 403);
      const before = await list();
      await require("../database/migrate")(db, transaction);
      assert.deepEqual(await list(), before);
      assert.equal((await admin(url)).total, 12);
    },
  );
};
