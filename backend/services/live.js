const attendance = require("./attendance");
const { settle, expireOffers } = require("./offers");
const { Server } = require("socket.io");
module.exports = ({
  server,
  db,
  run,
  one,
  hash,
  transaction,
  cookieName,
  cloud = false,
}) => {
  const io = new Server(server, {
    allowRequest: (req, done) =>
      done(
        null,
        !req.headers.origin ||
          req.headers.origin === "http://" + req.headers.host ||
          req.headers.origin === "https://" + req.headers.host,
      ),
  });
  const session = (key) =>
    one(db, "SELECT uid FROM sessions WHERE hash=? AND expires>?", [
      key,
      Date.now(),
    ]);
  io.use(async (socket, next) => {
    try {
      const key = hash(
        (socket.handshake.headers.cookie || "").match(
          new RegExp("(?:^|; *)" + cookieName + "=([a-f0-9]{64})"),
        )?.[1] || "",
      );
      const { uid } = await session(key);
      socket.data = { key, uid };
      next();
    } catch {
      next(Error("Sign in"));
    }
  });
  io.on("connection", async (socket) => {
    const { uid, key } = socket.data;
    socket.join("user:" + uid);
    try {
      const list = await run(
        db,
        `SELECT b.id,s.id sid FROM businesses b LEFT JOIN services s ON s.bid=b.id JOIN users u ON u.id=? WHERE b.owner=u.id OR u.kind='admin' OR EXISTS(SELECT 1 FROM staff WHERE uid=u.id AND bid=b.id) OR b.status='approved'`,
        [uid],
      );
      for (const b of list) socket.join(["business:" + b.id, "queue:" + b.sid]);
      const timer = setInterval(async () => {
        try {
          if (!(await session(key))) socket.disconnect(true);
        } catch {
          socket.disconnect(true);
        }
      }, 30000);
      socket.once("disconnect", () => clearInterval(timer));
    } catch {
      socket.disconnect(true);
    }
  });
  let lastSweep = 0,
    nextRenewalCheck = 0;
  const job = require("node-cron").schedule(
    "*/15 * * * * *",
    async () => {
      try {
        const now = Date.now();
        if (
          (await require("./control").platform((q) => one(db, q))).maintenance
        )
          return;
        // Restart or missed sweeps must leave a full response window.
        if (attendance.interrupted(lastSweep, now)) {
          const reset = await run(
            db,
            "UPDATE tickets SET called=? WHERE state='active' AND arrived=0 AND called IS NOT NULL AND called<?",
            [now, now],
          );
          if (reset.affectedRows) io.emit("sync");
        }
        await expireOffers({ db, run, transaction, io }, now);
        // Renewal notices have a seven-day window. Keep queue deadlines on the fast sweep.
        const due =
          now < nextRenewalCheck
            ? []
            : await run(
                db,
                "SELECT s.id,s.bid FROM subscriptions s WHERE s.expires BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM renewals WHERE subscription=s.id) AND NOT EXISTS(SELECT 1 FROM subscriptions later WHERE later.bid=s.bid AND later.id>s.id)",
                [now, now + 7 * 86400000],
              );
        for (const item of due) {
          const owner = await transaction(async (c) => {
            const branch = await one(
              c,
              "SELECT owner,name FROM businesses WHERE id=? FOR UPDATE",
              [item.bid],
            );
            const latest = await one(
              c,
              "SELECT id FROM subscriptions WHERE bid=? ORDER BY id DESC LIMIT 1",
              [item.bid],
            );
            if (
              latest.id !== item.id ||
              !(
                await run(c, "INSERT IGNORE INTO renewals VALUES(?)", [item.id])
              ).affectedRows
            )
              return;
            await run(
              c,
              "INSERT INTO notifications(uid,message,stamp) VALUES(?,?,?)",
              [
                branch.owner,
                branch.name + " · Subscription expires within 7 days",
                now,
              ],
            );
            return branch.owner;
          });
          if (owner) io.to("user:" + owner).emit("sync");
        }
        if (cloud && now >= nextRenewalCheck) nextRenewalCheck = now + 3600000;
        const list = await run(
          db,
          `SELECT t.*,(SELECT predicted FROM forecasts WHERE token=t.id) predicted,s.bid,s.minutes,COALESCE(p.buffer,5) buffer,COALESCE(g.grace,3) grace,
(SELECT COUNT(*) FROM tickets k WHERE k.sid=t.sid AND k.state='active' AND k.seq<t.seq AND EXISTS(SELECT 1 FROM allocations x JOIN allocations y ON x.cid=y.cid WHERE x.token=k.id AND y.token=t.id)) ahead
FROM tickets t JOIN services s ON t.sid=s.id JOIN businesses b ON b.id=s.bid LEFT JOIN preferences p ON p.uid=t.uid LEFT JOIN settings g ON g.bid=b.id WHERE b.status='approved' AND t.state IN ('active','reserved') AND t.arrived=0`,
        );
        for (const t of list) {
          const expiry =
            t.state === "reserved"
              ? now > t.slot + 1800000
              : t.called && now - t.called >= 60000 * t.grace;
          const events = expiry
            ? [t.slot && t.state === "reserved" ? "expired" : "missed"]
            : t.state === "reserved"
              ? t.slot - now <= 1800000
                ? ["Appointment soon"]
                : []
              : [
                  t.predicted && now > t.predicted + 300000 && !t.called
                    ? "Service delayed"
                    : null,
                  t.ahead === 0
                    ? "Your turn"
                    : t.ahead === 1
                      ? "One person ahead"
                      : null,
                  t.ahead <= 2 ? "Check in soon" : null,
                  t.ahead * t.minutes <= t.travel + t.buffer
                    ? "Leave now"
                    : null,
                ].filter(Boolean);
          for (const event of events) {
            const changed = await transaction(async (c) => {
              const sql = async (q, ...a) => run(c, q, a);
              const [branch] = await sql(
                "SELECT status FROM businesses WHERE id=? FOR UPDATE",
                t.bid,
              );
              if (branch.status !== "approved") return;
              await sql("SELECT id FROM services WHERE id=? FOR UPDATE", t.sid);
              const [fresh] = await sql(
                "SELECT * FROM tickets WHERE id=? FOR UPDATE",
                t.id,
              );
              if (
                fresh.state !== t.state ||
                fresh.arrived ||
                fresh.called !== t.called ||
                fresh.slot !== t.slot ||
                fresh.seq !== t.seq
              )
                return;
              if (t.state === "active") {
                const [pause] = await sql(
                  `SELECT d.mode,g.rules,p.opening,p.closing,p.holiday,p.grace,EXISTS(SELECT 1 FROM shifts f WHERE f.bid=d.bid AND f.desk=d.name AND f.resting=1) resting FROM allocations a JOIN counters d ON a.cid=d.id LEFT JOIN schedules g ON g.bid=d.bid LEFT JOIN settings p ON p.bid=d.bid WHERE a.token=?`,
                  t.id,
                );
                if (
                  !pause ||
                  pause.resting ||
                  pause.mode !== "open" ||
                  !attendance.graceOpen(
                    require("./hours").rulesFor(pause),
                    now,
                    expiry ? (pause.grace ?? 3) : 0,
                  ) ||
                  (expiry && now - fresh.called < (pause.grace ?? 3) * 60000)
                )
                  return;
              }
              if (
                !(
                  await sql(
                    "INSERT IGNORE INTO reminders VALUES(?,?)",
                    t.id,
                    event,
                  )
                ).affectedRows
              )
                return;
              if (expiry) {
                await sql(
                  "UPDATE tickets SET state=?,closed=? WHERE id=?",
                  event,
                  now,
                  t.id,
                );
                await sql(
                  "INSERT INTO audit(bid,sid,action,token,stamp) VALUES(?,?,?,?,?)",
                  t.bid,
                  t.sid,
                  event,
                  t.id,
                  now,
                );
                if (event === "missed") {
                  await sql(
                    "UPDATE tickets SET called=? WHERE sid=? AND state='active' AND id IN (SELECT a.token FROM allocations a JOIN allocations prior ON prior.cid=a.cid WHERE prior.token=?) ORDER BY seq LIMIT 1",
                    now,
                    t.sid,
                    t.id,
                  );
                  await settle(sql, t.sid, now);
                }
              }
              if (t.uid)
                await sql(
                  "INSERT INTO notifications(uid,message,stamp) VALUES(?,?,?)",
                  t.uid,
                  "A" +
                    t.id +
                    " · " +
                    (event === "missed"
                      ? await attendance.message(
                          async (...a) => (await sql(...a))[0],
                          t,
                          now,
                        )
                      : event),
                  now,
                );
              return true;
            });
            if (changed) io.to("queue:" + t.sid).emit("sync");
          }
        }
        lastSweep = now;
      } catch (e) {
        console.error("Reminder task", e.code);
      }
    },
    { noOverlap: true },
  );
  job.execute().catch((e) => console.error("Initial reminders", e.code));
  server.once("close", () => job.destroy());
  return io;
};
