const attendance = require("./services/attendance");
const control = require("./services/control");
const { forecast } = require("./services/forecast");
if (process.env.QS_CLOUD !== "1") require("dotenv").config({ quiet: true });
const express = require("express"),
  mysql = require("mysql2/promise"),
  crypto = require("node:crypto"),
  path = require("node:path"),
  bcrypt = require("bcrypt"),
  qr = require("qrcode");
const { rateLimit } = require("express-rate-limit");
const { settle } = require("./services/offers");
const hours = require("./services/hours"),
  counters = require("./services/counters");
const app = express();
let demoIds,
  io,
  cookieName = "qs";
const runtime = require("./services/runtime")(process.env);
const db = mysql.createPool(runtime.database);
if (runtime.proxy) app.set("trust proxy", runtime.proxy);
app.use((req, res, next) => {
  res.set("X-Request-ID", crypto.randomUUID());
  next();
});
let draining = false;
app.get("/healthz", async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (draining) throw Error();
    await db.query({ sql: "SELECT 1", timeout: 3000 });
    res.json({ status: "ok" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});
const run = async (c, sql, args = []) => (await c.execute(sql, args))[0];
const one = async (...a) => (await run(...a))[0];
const rand = (n = 32) => crypto.randomBytes(n).toString("hex");
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
function check(ok, message = "Not allowed", status = 403) {
  if (!ok) throw Object.assign(Error(message), { status });
}
function text(v, n = 60) {
  check(
    typeof v === "string" && v.trim() && v.trim().length <= n,
    "Enter valid text (max " + n + ")",
    400,
  );
  return v.trim();
}
function num(v, min = 1, max = 2147483647) {
  check(Number.isInteger(v) && v >= min && v <= max, "Invalid number", 400);
  return v;
}
function email(v) {
  const e = text(v, 190).toLowerCase();
  check(/^\S+@\S+\.\S+$/.test(e), "Check email", 400);
  return e;
}
function password(v) {
  check(
    typeof v === "string" && v.length >= 8 && Buffer.byteLength(v) <= 72,
    "Password requires 8 to 72 bytes, at least 8 characters",
    400,
  );
  return v;
}
const transaction = async (fn, write = false) => {
  const c = await db.getConnection();
  try {
    if (write) await c.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await c.beginTransaction();
    const data = await fn(c);
    await c.commit();
    return data;
  } catch (e) {
    await c.rollback();
    throw e;
  } finally {
    c.release();
  }
};
const cookie = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.SECURE_COOKIE === "1",
  path: "/",
};
app.use(
  require("helmet")({
    strictTransportSecurity:
      process.env.SECURE_COOKIE === "1"
        ? { maxAge: 15552000, includeSubDomains: false }
        : false,
    contentSecurityPolicy: {
      directives: {
        "upgrade-insecure-requests": null,
        "style-src": ["'self'", "'unsafe-inline'"],
      },
    },
  }),
);
app.use(express.json({ limit: "250kb" }));
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method === "POST" &&
    (!req.is("application/json") ||
      req.headers["sec-fetch-site"] === "cross-site")
  )
    return res.sendStatus(415);
  req.key = hash(
    (req.headers.cookie || "").match(
      new RegExp("(?:^|; *)" + cookieName + "=([a-f0-9]{64})"),
    )?.[1] || "",
  );
  next();
});
async function availability(rows) {
  const now = Date.now();
  for (const b of rows) {
    const rules = hours.rulesFor(b);
    b.available =
      b.available !== 0 &&
      hours.allowed(rules, now) &&
      (await hours.belowLimit(
        (q, ...args) => one(db, q, args),
        b.id,
        rules,
        now,
      ));
  }
}
let pendingDiscovery;
app.get("/api/public", async (req, res) => {
  // Share only concurrent anonymous reads. No completed response is retained.
  pendingDiscovery ??= discover().finally(() => {
    pendingDiscovery = undefined;
  });
  res.json(await pendingDiscovery);
});
async function discover() {
  const rows = await run(
    db,
    `SELECT b.id,b.name,b.area,p.category,p.opening,p.closing,p.holiday,g.rules,
EXISTS(SELECT 1 FROM services v JOIN counter_services m ON m.sid=v.id JOIN counters d ON d.id=m.cid
WHERE v.bid=b.id AND v.opened=1 AND v.archived=0 AND d.mode='open'
AND NOT EXISTS(SELECT 1 FROM shifts f WHERE f.bid=b.id AND f.desk=d.name AND f.resting=1)
AND (SELECT COUNT(*) FROM allocations a JOIN tickets t ON a.token=t.id WHERE a.cid=d.id AND t.state='active')<d.capacity
AND (SELECT COUNT(*) FROM tickets t WHERE t.sid=v.id AND t.state='active')<COALESCE(p.capacity,300)) available FROM businesses b LEFT JOIN schedules g ON g.bid=b.id LEFT JOIN settings p ON p.bid=b.id WHERE status='approved' ORDER BY name`,
  );
  await availability(rows);
  return {
    demo: !!demoIds,
    settings: await control.platform((q) => one(db, q)),
    places: rows.map(({ id, name, area, category, available }) => ({
      id,
      name,
      area,
      category,
      available: +available,
    })),
  };
}

app.post(
  "/api/auth",
  rateLimit({
    windowMs: 60000,
    limit: 30,
    message: { error: "Try again in one minute" },
  }),
  async (req, res) => {
    const { action, name, kind } = req.body;
    if (action === "logout") {
      await run(db, "DELETE FROM sessions WHERE hash=?", [req.key]);
      for (const socket of io?.sockets.sockets.values() || [])
        if (socket.data.key === req.key) socket.disconnect(true);
      res.clearCookie(cookieName, cookie);
      return res.json({});
    }
    let uid;
    if (action === "demo") {
      check(demoIds && Object.hasOwn(demoIds, req.body.role));
      uid = demoIds[req.body.role];
    } else {
      const e = email(req.body.email),
        pass = password(req.body.password);
      if (action === "recover") {
        await transaction(async (c) => {
          const row = await one(
            c,
            "SELECT r.uid FROM recovery r JOIN users u ON u.id=r.uid WHERE u.email=? AND r.digest=? FOR UPDATE",
            [e, hash(text(req.body.code, 100))],
          );
          check(row, "Invalid recovery details", 401);
          await run(c, "UPDATE users SET pass=? WHERE id=?", [
            await bcrypt.hash(pass, 11),
            row.uid,
          ]);
          await run(c, "DELETE FROM sessions WHERE uid=?", [row.uid]);
          await run(c, "DELETE FROM recovery WHERE uid=?", [row.uid]);
          uid = row.uid;
        });
      } else if (action === "register") {
        const settings = await control.platform((q) => one(db, q));
        check(
          settings.registration && !settings.maintenance,
          "Registration paused",
        );
        check(["customer", "owner"].includes(kind));
        uid = (
          await run(
            db,
            "INSERT INTO users(name,email,pass,kind) VALUES(?,?,?,?)",
            [text(name), e, await bcrypt.hash(pass, 11), kind],
          )
        ).insertId;
        await run(db, "INSERT INTO preferences(uid,alerts) VALUES(?,?)", [
          uid,
          +settings.alerts,
        ]);
      } else {
        const u = await one(db, "SELECT * FROM users WHERE email=?", [e]);
        check(
          u && (await bcrypt.compare(pass, u.pass)),
          "Incorrect email or password",
          401,
        );
        uid = u.id;
      }
    }
    await run(
      db,
      "INSERT INTO preferences(uid,last_login) VALUES(?,?) ON DUPLICATE KEY UPDATE last_login=VALUES(last_login)",
      [uid, Date.now()],
    );
    check(
      !(await one(db, "SELECT disabled FROM preferences WHERE uid=?", [uid]))
        .disabled,
      "Account suspended",
    );
    await run(db, "INSERT INTO login_events(uid,stamp) VALUES(?,?)", [
      uid,
      Date.now(),
    ]);
    const token = rand(),
      ttl = req.body.remember ? 30 * 86400000 : 86400000;
    await run(db, "DELETE FROM sessions WHERE expires<? OR hash=?", [
      Date.now(),
      req.key,
    ]);
    await run(db, "INSERT INTO sessions VALUES(?,?,?)", [
      hash(token),
      uid,
      Date.now() + ttl,
    ]);
    res
      .cookie(cookieName, token, {
        ...cookie,
        maxAge: req.body.remember ? ttl : undefined,
      })
      .json({ uid });
  },
);
app.use("/api", async (req, res, next) => {
  req.user = await one(
    db,
    "SELECT u.id,u.name,u.email,u.kind,(SELECT muted FROM alert_preferences WHERE uid=u.id) muted,COALESCE(p.buffer,5) buffer,COALESCE(p.alerts,1) alerts,p.avatar,p.last_login FROM users u LEFT JOIN preferences p ON p.uid=u.id JOIN sessions s ON s.uid=u.id WHERE COALESCE(p.disabled,0)=0 AND s.hash=? AND s.expires>?",
    [req.key, Date.now()],
  );
  check(req.user, "Sign in first", 401);
  if (req.user.kind !== "admin")
    check(
      !(await control.platform((q) => one(db, q))).maintenance,
      "Under maintenance",
      503,
    );
  req.user.role =
    req.user.kind === "customer" &&
    (await one(db, "SELECT bid FROM staff WHERE uid=? LIMIT 1", [req.user.id]))
      ? "staff"
      : req.user.kind;
  next();
});
const rights = async (c, u, b) => {
  const owner = b.owner === u.id || u.kind === "admin";
  return {
    owner,
    staff:
      owner ||
      !!(await one(c, "SELECT uid FROM staff WHERE uid=? AND bid=?", [
        u.id,
        b.id,
      ])),
  };
};
require("./services/ledger").register({
  app,
  one,
  run,
  num,
  check,
  transaction,
});
control.register({ app, db, one, run, check });
require("./services/report").register({ app, db, one, run, num, check });
require("./services/workspace")({ app, db, run, one, check, num, rights });
require("./services/records")({
  app,
  db,
  run,
  one,
  check,
  num,
  rights,
  transaction,
});
const ticketSql =
  "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.id,t.sid,t.name,t.state,t.slot,t.booked,t.closed,COALESCE((SELECT (i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0))/100 FROM invoices i WHERE i.token=t.id),t.fee) fee,t.paid,t.stars,t.review,s.name service,b.name business,b.id bid FROM tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid ";
app.get("/api/home", async (req, res) => {
  const u = req.user;
  const businesses = await run(
    db,
    "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,b.*,EXISTS(SELECT 1 FROM managers m WHERE m.bid=b.id AND m.uid=?) manager,g.rules,p.category,p.opening,p.closing,p.contact,p.holiday,p.capacity,p.grace,p.swaps,p.logo,l.latitude,l.longitude,(SELECT desk FROM shifts WHERE bid=b.id AND uid=?) assigned, EXISTS(SELECT uid FROM staff WHERE bid=b.id AND uid=?) team FROM businesses b LEFT JOIN schedules g ON g.bid=b.id LEFT JOIN settings p ON p.bid=b.id LEFT JOIN locations l ON l.bid=b.id WHERE status='approved' OR owner=? OR ?='admin' ORDER BY id DESC",
    [u.id, u.id, u.id, u.id, u.kind],
  );
  const services = await run(
    db,
    "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,s.*,(SELECT COUNT(*) FROM tickets t WHERE t.sid=s.id AND state='active') waiting FROM services s JOIN businesses b ON b.id=s.bid WHERE archived=0 AND (b.status='approved' OR b.owner=? OR ?='admin')",
    [u.id, u.kind],
  );
  const mine = await run(
    db,
    ticketSql +
      "WHERE t.uid=? ORDER BY (state IN ('active','reserved')) DESC,t.id DESC LIMIT 100",
    [u.id],
  );
  const alerts = await run(
    db,
    `SELECT t.sid,t.id,t.arrived,t.travel,s.minutes,o.sender,
 (SELECT COUNT(*) FROM tickets k WHERE k.sid=t.sid AND k.state='active' AND k.seq<t.seq AND EXISTS(SELECT 1 FROM allocations x JOIN allocations y ON x.cid=y.cid WHERE x.token=k.id AND y.token=t.id)) ahead
 FROM tickets t JOIN services s ON t.sid=s.id JOIN businesses b ON s.bid=b.id
 LEFT JOIN offers o ON o.recipient=t.id AND o.expires>?
 WHERE t.uid=? AND t.state='active' AND b.status='approved'`,
    [Date.now(), u.id],
  );
  await availability(businesses);
  const saved = await run(db, "SELECT bid FROM favourites WHERE uid=?", [u.id]);
  res.json({
    favourites: saved.map((x) => x.bid),
    demo: !!demoIds,
    u,
    businesses: businesses.map((b) => ({
      ...b,

      rules: hours.rulesFor(b),
    })),
    services,
    counters: await run(
      db,
      `SELECT c.*,m.sid,
 (SELECT COUNT(*) FROM allocations a JOIN tickets t ON t.id=a.token WHERE a.cid=c.id AND t.state='active') occupancy,
 EXISTS(SELECT 1 FROM shifts f WHERE f.bid=c.bid AND f.desk=c.name AND f.resting=1) resting
 FROM counters c JOIN counter_services m ON m.cid=c.id JOIN businesses b ON b.id=c.bid WHERE b.status='approved' OR b.owner=? OR ?='admin'`,
      [u.id, u.kind],
    ),
    mine,
    alerts,
  });
});
app.get("/api/business/:id", async (req, res) => {
  const bid = num(+req.params.id),
    b = await one(db, "SELECT * FROM businesses WHERE id=?", [bid]);
  check(b);
  const r = await rights(db, req.user, b);
  check(r.owner);
  const staff = await run(
    db,
    "SELECT u.id,u.name,u.email,h.desk,h.resting FROM users u JOIN staff f ON u.id=f.uid LEFT JOIN shifts h ON h.bid=f.bid AND h.uid=f.uid WHERE f.bid=?",
    [bid],
  );
  const logs =
    req.query.paged === "1"
      ? []
      : await run(
          db,
          "SELECT a.*,u.name FROM audit a JOIN users u ON u.id=a.uid WHERE bid=? ORDER BY id DESC LIMIT 80",
          [bid],
        );
  const report = await run(
    db,
    ticketSql + "WHERE b.id=? ORDER BY t.id DESC LIMIT 500",
    [bid],
  );
  res.json({
    exports:
      (
        await require("./services/plans").permissions(
          (q, ...args) => one(db, q, args),
          b,
          req.user,
        )
      ).exports !== false,
    staff,
    logs,
    report,
    counters: await run(db, "SELECT * FROM counters WHERE bid=?", [bid]),
  });
});
const getQueue = (c, sid) =>
  run(
    c,
    "SELECT t.*,h.started,COALESCE(d.name,h.counter) counter,d.id cid,h.special FROM tickets t LEFT JOIN handling h ON h.token=t.id LEFT JOIN allocations a ON a.token=t.id LEFT JOIN counters d ON d.id=a.cid WHERE sid=? AND state='active' ORDER BY seq,id",
    [sid],
  );
app.get("/api/queue/:id", async (req, res) => {
  const sid = num(+req.params.id),
    u = req.user;
  res.json(
    await transaction(async (c) => {
      const s = await one(
        c,
        "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,s.*,b.name business,b.area,b.owner FROM services s JOIN businesses b ON s.bid=b.id WHERE s.id=? AND archived=0 AND status='approved'",
        [sid],
      );
      check(s, "Queue not available", 404);
      const r = await rights(c, u, { id: s.bid, owner: s.owner });
      const q = await getQueue(c, sid);
      Object.assign(
        s,
        await one(
          c,
          "SELECT grace,capacity,swaps,opening,closing,holiday FROM settings WHERE bid=?",
          [s.bid],
        ),
      );
      Object.assign(
        s,
        await one(c, "SELECT latitude,longitude FROM locations WHERE bid=?", [
          s.bid,
        ]),
      );
      s.rules = hours.rulesFor({
        ...s,
        ...(await one(c, "SELECT rules FROM schedules WHERE bid=?", [s.bid])),
      });
      const shift = await one(
        c,
        "SELECT desk,resting FROM shifts WHERE uid=? AND bid=?",
        [u.id, s.bid],
      );
      const misses = r.staff
        ? await run(
            c,
            "SELECT t.id,t.closed,(SELECT reason FROM appeals WHERE token=t.id) appeal FROM tickets t LEFT JOIN overrides o ON o.token=t.id WHERE t.sid=? AND t.state='missed' AND t.closed>? AND o.token IS NULL",
            [sid, Date.now() - 7 * 86400000],
          )
        : [];
      const cooldown = await control.restriction(
        (q, ...a) => one(c, q, a),
        sid,
        u.id,
        Date.now(),
      );
      const pace = await one(
        c,
        "SELECT IF(COUNT(*)>=5,ROUND(AVG(duration)),NULL) speed FROM (SELECT (closed-started)/60000 duration FROM tickets t JOIN handling h ON h.token=t.id WHERE sid=? AND state='done' AND closed>started ORDER BY closed DESC LIMIT 20) recent",
        [sid],
      );
      s.speed = Math.min(s.minutes * 2, Math.max(1, pace.speed || s.minutes));
      const { patterns, history } = require("./services/forecast").demand(
        await run(
          c,
          "SELECT booked,slot,closed,state,called FROM tickets WHERE sid=? AND booked>?",
          [sid, Date.now() - 90 * 86400000],
        ),
        s.rules.tz,
        Date.now(),
      );
      const offer = await one(
        c,
        "SELECT * FROM offers WHERE sid=? AND expires>?",
        [sid, Date.now()],
      );
      const mine = q.find((x) => x.uid === u.id);
      if (mine) {
        const desk = await one(
          c,
          "SELECT mode,EXISTS(SELECT 1 FROM shifts f WHERE f.bid=d.bid AND f.desk=d.name AND f.resting=1) resting FROM counters d WHERE id=?",
          [mine.cid],
        );
        s.paused =
          desk?.mode !== "open" || !!desk.resting || s.rules.closure !== "open";
        if (!s.paused)
          s.forecast = await forecast(
            (query, ...args) => run(c, query, args),
            s,
            q.slice(0, q.indexOf(mine)).filter((x) => x.cid === mine.cid),
            s.rules.tz,
            Date.now(),
          );
      }
      const reviews = await run(
        c,
        "SELECT stars,review FROM tickets WHERE sid=? AND stars IS NOT NULL ORDER BY closed DESC LIMIT 10",
        [sid],
      );
      const reserved = await run(
        c,
        "SELECT id,slot,name,uid,IF(EXISTS(SELECT 1 FROM appointments a WHERE a.token=tickets.id AND a.requiresApproval=1),COALESCE((SELECT approved FROM handling WHERE token=tickets.id),0),1) approved FROM tickets WHERE sid=? AND state='reserved' ORDER BY slot",
        [sid],
      );
      if (s.forecast) {
        const availability = await one(
          c,
          `SELECT COUNT(DISTINCT d.id) desks,COUNT(DISTINCT f.uid) assigned
        FROM counters d JOIN counter_services m ON m.cid=d.id LEFT JOIN shifts f ON f.bid=d.bid AND f.desk=d.name
        WHERE m.sid=? AND d.mode='open' AND COALESCE(f.resting,0)=0`,
          [sid],
        );
        const upcoming = reserved.filter(
          (x) => x.approved && x.slot >= Date.now() && x.slot < s.forecast.end,
        ).length;
        s.forecast.confidence =
          s.forecast.samples < 5
            ? "Limited"
            : upcoming >= availability.desks || !availability.assigned
              ? "Moderate"
              : s.forecast.samples >= 20 &&
                  s.forecast.measured >= 10 &&
                  s.forecast.p90 <= s.forecast.duration &&
                  s.forecast.mae <= s.forecast.duration / 2
                ? "High"
                : "Moderate";
      }
      return {
        s,
        ...r,
        now: Date.now(),
        shift,
        misses,
        cooldown,
        patterns,
        history,
        reviews,
        reserved: reserved.map((x) => ({
          id: x.id,
          approved: x.approved,
          slot: x.slot,
          mine: x.uid === u.id,
          name: r.staff || x.uid === u.id ? x.name : null,
        })),
        q: q.map((x) => ({
          id: x.id,
          name: r.staff || x.uid === u.id ? x.name : "Guest",
          mine: x.uid === u.id,
          booked: x.booked,
          online: !!x.uid,
          arrived: x.arrived,
          started: x.started,
          counter: x.counter,
          cid: x.cid,
          special: x.special,
          swapped: x.swapped,
          called: x.called,
          travel: x.uid === u.id ? x.travel : null,
        })),
        code: mine ? await qr.toDataURL(mine.pin) : null,
        pin: mine?.pin,
        offer:
          offer && mine && [offer.sender, offer.recipient].includes(mine.id)
            ? offer
            : null,
      };
    }),
  );
});
app.post("/api/action", async (req, res) => {
  const x = req.body,
    u = req.user,
    op = text(x.op, 32);
  const result = await transaction(async (c) => {
    const sql = (q, ...a) => run(c, q, a),
      first = async (...a) => (await sql(...a))[0];
    let bid = x.bid || null,
      sid = x.sid || null,
      id = x.id || null;
    if (bid !== null) num(bid);
    if (sid) num(sid);
    if (id) num(id);
    const log = async () => {
      if (
        bid &&
        ["counter", "service", "assign", "break", "remove"].includes(op)
      )
        await require("./services/availability").record(sql, bid);
      if (
        [
          "profile",
          "revoke",
          "suspend",
          "complain",
          "resolve",
          "read",
          "dismiss",
          "status",
          "plan",
          "create",
          "edit",
          "invite",
          "remove",
          "settings",
          "assign",
          "break",
          "save",
          "service",
          "archive",
          "toggle",
        ].includes(op)
      )
        id = null;
      if (
        [
          "status",
          "plan",
          "edit",
          "invite",
          "remove",
          "settings",
          "assign",
          "break",
          "save",
        ].includes(op)
      )
        sid = null;
      await sql(
        "INSERT INTO audit(uid,bid,sid,action,token,stamp) VALUES(?,?,?,?,?,?)",
        u.id,
        bid,
        sid,
        op,
        id,
        Date.now(),
      );
      return { bid, sid, id };
    };
    const notify = async (uid, message) => {
      if (uid)
        await sql(
          "INSERT INTO notifications(uid,message,stamp) VALUES(?,?,?)",
          uid,
          message,
          Date.now(),
        );
    };
    if (
      [
        "profile",
        "revoke",
        "suspend",
        "complain",
        "resolve",
        "read",
        "dismiss",
      ].includes(op)
    ) {
      bid = sid = null;
      if (op === "profile") {
        await sql("UPDATE users SET name=? WHERE id=?", text(x.name), u.id);
        if (x.muted !== undefined) {
          check(
            Array.isArray(x.muted) &&
              x.muted.length <= 7 &&
              x.muted.every((k) =>
                require("./services/categories").names.includes(k),
              ),
            "Invalid alert categories",
            400,
          );
          await sql(
            "INSERT INTO alert_preferences VALUES(?,?) ON DUPLICATE KEY UPDATE muted=VALUES(muted)",
            u.id,
            JSON.stringify(x.muted),
          );
        }
        const avatar = x.avatar || null;
        check(
          !avatar || require("./services/image")(avatar),
          "Invalid image",
          400,
        );
        await sql(
          "UPDATE preferences SET buffer=?,alerts=?,avatar=COALESCE(?,avatar) WHERE uid=?",
          num(x.buffer, 0, 90),
          +!!x.alerts,
          avatar,
          u.id,
        );
      }
      if (op === "revoke")
        await sql(
          "DELETE FROM sessions WHERE uid=? AND hash<>?",
          u.id,
          req.key,
        );
      if (op === "suspend") {
        check(u.kind === "admin" && id !== u.id);
        await sql(
          "INSERT INTO preferences(uid,disabled) VALUES(?,?) ON DUPLICATE KEY UPDATE disabled=VALUES(disabled)",
          num(id),
          +!!x.disabled,
        );
        await sql("DELETE FROM sessions WHERE uid=?", id);
      }
      if (op === "complain")
        await sql(
          "INSERT INTO complaints(uid,message,stamp) VALUES(?,?,?)",
          u.id,
          text(x.message, 240),
          Date.now(),
        );
      if (op === "resolve") {
        check(u.kind === "admin");
        await sql("UPDATE complaints SET resolved=1 WHERE id=?", num(id));
      }
      if (op === "read")
        await sql(
          "UPDATE notifications SET seen=1 WHERE uid=? AND (? IS NULL OR id=?)",
          u.id,
          id,
          id,
        );
      if (op === "dismiss")
        await sql(
          "DELETE FROM notifications WHERE uid=? AND id=?",
          u.id,
          num(id),
        );
      return log();
    }
    if (op === "recovery") {
      const account = await first(
        "SELECT pass FROM users WHERE id=? FOR UPDATE",
        u.id,
      );
      check(
        await bcrypt.compare(password(x.old), account.pass),
        "Incorrect password",
      );
      const code = rand(16);
      await sql(
        "REPLACE INTO recovery(uid,digest) VALUES(?,?)",
        u.id,
        hash(code),
      );
      bid = sid = id = null;
      await log();
      return { code };
    }
    if (op === "password") {
      const account = await first(
        "SELECT pass FROM users WHERE id=? FOR UPDATE",
        u.id,
      );
      check(
        await bcrypt.compare(password(x.old), account.pass),
        "Current password incorrect",
      );
      await sql(
        "UPDATE users SET pass=? WHERE id=?",
        await bcrypt.hash(password(x.password), 11),
        u.id,
      );
      await sql("DELETE FROM recovery WHERE uid=?", u.id);
      await sql("DELETE FROM sessions WHERE uid=? AND hash<>?", u.id, req.key);
      bid = sid = id = null;
      return log();
    }
    if (
      [
        "definition",
        "platform",
        "organization",
        "policy",
        "link",
        "redeem",
        "adjustPoints",
        "manager",
        "announce",
        "servicePoints",
        "subscriptionPayment",
      ].includes(op)
    ) {
      sid = id = null;
      if (["definition", "platform", "organization"].includes(op)) bid = null;
      await control.save({
        sql,
        first,
        u,
        x,
        op,
        bid,
        check,
        num,
        text,
        notify,
      });
      return log();
    }
    if (op === "create") {
      check(["owner", "admin"].includes(u.kind));
      bid = await require("./services/plans").create({
        u,
        x,
        sql,
        first,
        check,
        text,
      });
      sid = id = null;
      return log();
    }
    if (["reserve", "reschedule"].includes(op)) {
      const account =
        op === "reserve"
          ? u.id
          : (
              await first(
                "SELECT uid FROM tickets WHERE id=? AND sid=?",
                num(id),
                num(sid),
              )
            )?.uid;
      if (account)
        await first("SELECT id FROM users WHERE id=? FOR UPDATE", account);
    }
    const b = await first(
      "SELECT * FROM businesses WHERE id=? FOR UPDATE",
      num(bid),
    );
    check(b);
    const r = await rights(c, u, b);
    if (op === "credit") {
      check(r.owner);
      sid = null;
      await require("./services/ledger").credit({
        first,
        sql,
        u,
        id,
        bid,
        x,
        num,
        text,
        check,
        notify,
      });
      return log();
    }
    if (op === "requestPlan") {
      check(b.owner === u.id);
      check(
        await first(
          "SELECT name FROM plans WHERE name=? AND archived=0",
          text(x.plan, 20),
        ),
      );
      check(
        !(await first(
          "SELECT id FROM requests WHERE bid=? AND decision IS NULL",
          bid,
        )),
        "Request pending",
        409,
      );
      await sql(
        "INSERT INTO requests(bid,plan,stamp) VALUES(?,?,?)",
        bid,
        x.plan,
        Date.now(),
      );
      sid = id = null;
      return log();
    }
    if (op === "declinePlan" || (op === "plan" && x.request)) {
      check(u.kind === "admin");
      const request = await first(
        "SELECT plan FROM requests WHERE bid=? AND id=? AND decision IS NULL FOR UPDATE",
        bid,
        num(x.request),
      );
      check(request, "Request already handled", 409);
      await sql(
        "UPDATE requests SET decision=?,actor=? WHERE id=?",
        op === "plan" ? "approved" : "declined",
        u.id,
        x.request,
      );
      if (op === "declinePlan") {
        await notify(b.owner, b.name + " · Plan request declined");
        sid = id = null;
        return log();
      }
      x.plan = request.plan;
    }
    const limits = await control.limits(first, b, Date.now());
    const before =
      limits.counters && ["service", "counter"].includes(op)
        ? (
            await first(
              "SELECT COUNT(*) n FROM counters WHERE bid=? AND mode<>'archived'",
              bid,
            )
          ).n
        : 0;
    const checkCounters = async () => {
      if (limits.counters)
        check(
          (
            await first(
              "SELECT COUNT(*) n FROM counters WHERE bid=? AND mode<>'archived'",
              bid,
            )
          ).n <= Math.max(before, limits.counters),
          "Counter limit reached",
          409,
        );
    };
    if (op === "schedule" || op === "counter") {
      const manager = await first(
        "SELECT uid FROM managers WHERE bid=? AND uid=?",
        bid,
        u.id,
      );
      if (manager) r.owner = true;
      if (op === "schedule") {
        check(r.owner);
        const rules = hours.valid(x.rules, check, num);
        const prior = await first(
          "SELECT rules FROM schedules WHERE bid=?",
          bid,
        );
        if (
          prior &&
          prior.rules.closure !== "open" &&
          rules.closure === "open"
        ) {
          await sql(
            "UPDATE tickets t JOIN services v ON v.id=t.sid SET t.called=? WHERE v.bid=? AND t.state='active' AND t.called IS NOT NULL AND t.arrived=0",
            Date.now(),
            bid,
          );
        }
        await sql(
          "INSERT INTO schedules VALUES(?,?) ON DUPLICATE KEY UPDATE rules=VALUES(rules)",
          bid,
          JSON.stringify(rules),
        );
      } else
        await counters.edit({ sql, first, bid, x, r, u, check, num, text });
      if (op === "counter") await checkCounters();
      sid = id = null;
      return log();
    }
    if (op === "assign" && x.desk === null) {
      check(r.owner);
      await sql(
        "UPDATE shifts SET desk=NULL,resting=0 WHERE bid=? AND uid=?",
        bid,
        num(x.uid),
      );
      return log();
    }
    if (op === "assign" || op === "break") {
      const uid = op === "assign" ? num(x.uid) : u.id;
      check(
        (op === "assign" ? r.owner : r.staff) &&
          (await first(
            "SELECT uid FROM staff WHERE bid=? AND uid=?",
            bid,
            uid,
          )),
      );
      if (op === "assign") {
        const desk = text(x.desk, 30);
        check(
          await first(
            "SELECT id FROM counters WHERE name=? AND bid=? AND mode IN ('open','break')",
            desk,
            bid,
          ),
        );
        check(
          !(await first(
            "SELECT uid FROM shifts WHERE bid=? AND desk=? AND uid<>?",
            bid,
            desk,
            uid,
          )),
          "Counter already assigned",
          409,
        );
        await sql(
          "INSERT INTO shifts(bid,uid,desk) VALUES(?,?,?) ON DUPLICATE KEY UPDATE desk=VALUES(desk)",
          bid,
          uid,
          desk,
        );
      } else {
        if (!x.resting) {
          await sql(
            "UPDATE tickets t JOIN allocations a ON t.id=a.token JOIN counters d ON d.id=a.cid JOIN shifts f ON f.desk=d.name AND f.bid=d.bid SET t.called=? WHERE f.uid=? AND f.bid=? AND f.resting=1 AND t.state='active' AND t.called IS NOT NULL AND t.arrived=0",
            Date.now(),
            uid,
            bid,
          );
        }
        await sql(
          "INSERT INTO shifts(bid,uid,resting) VALUES(?,?,?) ON DUPLICATE KEY UPDATE resting=VALUES(resting)",
          bid,
          uid,
          +!!x.resting,
        );
      }
      return log();
    }
    if (op === "retire") {
      check(r.owner);
      check(
        !(await first(
          "SELECT t.id FROM tickets t JOIN services s ON s.id=t.sid WHERE s.bid=? AND t.state IN ('active','reserved') LIMIT 1",
          bid,
        )),
        "Clear active bookings first",
        409,
      );
      await sql("UPDATE businesses SET status='suspended' WHERE id=?", bid);
      await sql("UPDATE services SET opened=0 WHERE bid=?", bid);
      id = sid = null;
      return log();
    }
    if (op === "save") {
      check(b.status === "approved");
      await sql(
        x.saved
          ? "INSERT IGNORE INTO favourites VALUES(?,?)"
          : "DELETE FROM favourites WHERE uid=? AND bid=?",
        u.id,
        bid,
      );
      return log();
    }
    if (op === "settings") {
      check(r.owner);
      if (x.location) {
        const { latitude, longitude } = x.location;
        check(
          Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            Math.abs(latitude) <= 90 &&
            Math.abs(longitude) <= 180,
          "Invalid coordinates",
          400,
        );
        await sql(
          "INSERT INTO locations VALUES(?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude)",
          bid,
          latitude,
          longitude,
        );
      }
      check(x.opening < x.closing, "Closing must follow opening", 400);
      check(!x.logo || require("./services/image")(x.logo));
      await sql(
        "INSERT INTO settings(bid,category,contact,opening,closing,holiday,capacity,grace,swaps,logo) VALUES(?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE category=VALUES(category),contact=VALUES(contact),opening=VALUES(opening),closing=VALUES(closing),holiday=VALUES(holiday),capacity=VALUES(capacity),grace=VALUES(grace),swaps=VALUES(swaps),logo=COALESCE(VALUES(logo),logo)",
        bid,
        text(x.category),
        text(x.contact, 100),
        num(x.opening, 0, 1439),
        num(x.closing, 1, 1440),
        num(x.holiday, -1, 6),
        num(x.capacity, 1, 500),
        num(x.grace, 1, 60),
        num(x.swaps, 0, 10),
        x.logo || null,
      );
      return log();
    }
    if (op === "status" || op === "plan") {
      check(u.kind === "admin");
      if (op === "status") {
        check(["approved", "suspended"].includes(x.status));
        await notify(b.owner, b.name + " · " + x.status);
        await sql("UPDATE businesses SET status=? WHERE id=?", x.status, bid);
      } else {
        const selected = await first(
          "SELECT name,terms FROM plans WHERE name=? AND archived=0",
          text(x.plan, 20),
        );
        check(selected);
        x.plan = selected.name;
        const started = Date.now();
        await sql(
          "INSERT INTO subscriptions(bid,plan,started,expires,actor) VALUES(?,?,?,?,?)",
          bid,
          x.plan,
          started,
          x.expires
            ? num(x.expires, started + 1, 9e15)
            : x.trial && selected.terms.trial
              ? started + selected.terms.trial * 86400000
              : null,
          u.id,
        );
        await notify(b.owner, b.name + " · " + x.plan);
        await sql("UPDATE businesses SET plan=? WHERE id=?", x.plan, bid);
      }
      return log();
    }
    if (["edit", "invite", "remove", "service"].includes(op)) {
      check(r.owner);
      if (op === "edit")
        await sql(
          "UPDATE businesses SET name=?, area=? WHERE id=?",
          text(x.name),
          text(x.area, 100),
          bid,
        );
      if (op === "invite") {
        const account = await first(
          "SELECT id FROM users WHERE email=? AND kind='customer'",
          email(x.email),
        );
        check(account, "Register a customer account first", 400);
        if (limits.staff)
          check(
            (await first("SELECT COUNT(*) n FROM staff WHERE bid=?", bid)).n <
              limits.staff,
            "Staff limit reached",
            409,
          );
        await sql("INSERT INTO staff VALUES(?,?)", bid, account.id);
      }
      if (op === "remove")
        await sql("DELETE FROM staff WHERE bid=? AND uid=?", bid, num(x.uid));
      if (op === "service") {
        const vals = [
          text(x.name),
          text(x.desk, 30),
          num(x.minutes, 1, 240),
          num(x.price, 0, 100000),
        ];
        const prior =
          sid &&
          (await first(
            "SELECT desk FROM services WHERE id=? AND bid=?",
            sid,
            bid,
          ));
        if (sid)
          check(
            (
              await sql(
                "UPDATE services SET name=?,desk=?,minutes=?,price=?,rev=rev+1 WHERE id=? AND bid=? AND archived=0",
                ...vals,
                sid,
                bid,
              )
            ).affectedRows,
          );
        else {
          if (limits.services)
            check(
              (
                await first(
                  "SELECT COUNT(*) n FROM services WHERE bid=? AND archived=0",
                  bid,
                )
              ).n < limits.services,
              "Service limit reached",
              409,
            );
          sid = (
            await sql(
              "INSERT INTO services(name,desk,minutes,price,bid) VALUES(?,?,?,?,?)",
              ...vals,
              bid,
            )
          ).insertId;
        }
        if (prior?.desk !== vals[1]) {
          await counters.ensure(sql, bid, sid, vals[1]);
          await checkCounters();
          if (prior) {
            check(
              !(await first(
                "SELECT t.id FROM tickets t JOIN allocations a ON t.id=a.token JOIN counters d ON d.id=a.cid WHERE t.sid=? AND t.state='active' AND d.name=?",
                sid,
                prior.desk,
              )),
              "Move active tickets before changing the default desk",
              409,
            );
            await sql(
              "DELETE m FROM counter_services m JOIN counters d ON d.id=m.cid WHERE m.sid=? AND d.bid=? AND d.name=? AND d.name<>?",
              sid,
              bid,
              prior.desk,
              vals[1],
            );
          }
        }
      }
      return log();
    }
    check(b.status === "approved");
    const s = await first(
      "SELECT * FROM services WHERE id=? AND bid=? AND archived=0 FOR UPDATE",
      num(sid),
      bid,
    );
    check(s);
    const now = Date.now(),
      all = await getQueue(c, sid),
      t = all.find((z) => z.id === id),
      q = t ? all.filter((v) => v.cid === t.cid) : all,
      head = q[0];
    const target = async () =>
      first("SELECT * FROM tickets WHERE sid=? AND id=?", sid, num(id));
    if (op === "appeal") {
      const missed = await target();
      check(
        missed?.uid === u.id &&
          missed.state === "missed" &&
          !(await first("SELECT token FROM overrides WHERE token=?", id)),
      );
      await sql(
        "INSERT INTO appeals VALUES(?,?,?)",
        id,
        text(x.reason, 180),
        now,
      );
      await notify(b.owner, "Review requested · A" + id);
      return log();
    }
    if (op === "override") {
      const z = await target();
      check(r.staff && z?.state === "missed");
      await sql(
        "INSERT INTO overrides VALUES(?,?,?,?)",
        id,
        u.id,
        text(x.reason, 180),
        now,
      );
      await notify(z.uid, "A" + id + " · You may rejoin");
      return log();
    }
    if (
      !r.owner &&
      r.staff &&
      [
        "recall",
        "skip",
        "call",
        "hold",
        "transfer",
        "start",
        "finish",
        "miss",
        "walk",
        "scan",
      ].includes(op)
    )
      check(
        !(await first(
          "SELECT uid FROM shifts WHERE bid=? AND uid=? AND resting=1",
          bid,
          u.id,
        )),
        "End your break first",
        409,
      );
    const config = await first("SELECT * FROM settings WHERE bid=?", bid);
    const schedule = await first(
      "SELECT rules FROM schedules WHERE bid=?",
      bid,
    );
    const rules = schedule?.rules || hours.rulesFor(config);
    if (t && ["call", "recall", "start", "miss"].includes(op)) {
      check(rules.closure === "open", "Branch closed", 409);
      if (op === "miss")
        check(
          attendance.graceOpen(rules, now, config?.grace ?? 3) &&
            !(await first(
              "SELECT uid FROM shifts WHERE bid=? AND desk=? AND resting=1",
              bid,
              t.counter,
            )),
          "Allow a full grace period during open hours",
          409,
        );
      check(
        await first(
          "SELECT id FROM counters WHERE id=? AND mode='open'",
          t.cid,
        ),
        "Counter paused",
        409,
      );
    }
    if (
      t &&
      [
        "call",
        "recall",
        "start",
        "miss",
        "skip",
        "hold",
        "transfer",
        "finish",
      ].includes(op)
    ) {
      if (!r.owner)
        check(
          !!(await first(
            "SELECT uid FROM shifts WHERE bid=? AND uid=? AND desk=?",
            bid,
            u.id,
            t.counter,
          )),
          "Use your assigned counter",
          403,
        );
    }
    const capacity = config?.capacity ?? 300;
    const daily = async () =>
      check(
        await hours.belowLimit(
          first,
          bid,
          limits.daily
            ? {
                ...rules,
                daily: Math.min(rules.daily || limits.daily, limits.daily),
              }
            : rules,
          now,
        ),
        "Daily token limit reached",
        409,
      );
    const checkOverlap = async (uid, slot, duration = s.minutes) => {
      check(
        !(await first(
          "SELECT t.id FROM tickets t JOIN services v ON v.id=t.sid LEFT JOIN appointments ap ON ap.token=t.id WHERE t.uid=? AND t.state='reserved' AND t.id<>? AND t.slot<? AND t.slot+COALESCE(ap.duration,v.minutes)*60000>?",
          uid,
          op === "reserve" ? 0 : id,
          slot + duration * 60000,
          slot,
        )),
        "Another visit overlaps this time",
        409,
      );
    };
    const validateTime = (at, duration = 0) =>
      check(
        hours.allowed(
          rules,
          at,
          schedule ||
            (config && (config.opening !== 0 || config.closing !== 1440))
            ? duration
            : 0,
        ),
        "Outside business hours",
        409,
      );
    const freeSlot = async (slot, duration, exclude = 0) =>
      check(
        !(await first(
          "SELECT t.id FROM tickets t LEFT JOIN appointments a ON a.token=t.id WHERE t.sid=? AND t.state='reserved' AND t.id<>? AND t.slot<? AND t.slot+COALESCE(a.duration,?)*60000>?",
          sid,
          exclude,
          slot + duration * 60000,
          s.minutes,
          slot,
        )),
        "Slot unavailable",
        409,
      );
    const allocate = async (token, d) =>
      sql(
        "INSERT INTO allocations(token,cid,issued) VALUES(?,?,UNIX_TIMESTAMP(NOW(3))*1000) ON DUPLICATE KEY UPDATE cid=VALUES(cid)",
        token,
        d.id,
      );
    const invalidate = (outcome) => settle(sql, sid, now, outcome);
    const own = () => check(t && t.uid === u.id);
    const next = (all.at(-1)?.seq || 0) + 1;
    if (op === "archive" || op === "toggle") {
      check(r.owner);
      if (op === "archive") {
        check(
          !all.length &&
            !(await first(
              "SELECT id FROM tickets WHERE sid=? AND state='reserved'",
              sid,
            )),
          "Clear active bookings first",
          409,
        );
        await sql("UPDATE services SET archived=1 WHERE id=?", sid);
      } else await sql("UPDATE services SET opened=1-opened WHERE id=?", sid);
    } else if (["join", "walk", "reserve"].includes(op)) {
      check(s.opened, "Bookings paused", 409);
      const walk = op === "walk",
        future = op === "reserve";
      check(all.length < capacity || future, "Queue is full", 409);
      if (walk) {
        check(r.staff);
        if (!r.owner) {
          const shift = await first(
            "SELECT desk FROM shifts WHERE bid=? AND uid=?",
            bid,
            u.id,
          );
          check(
            shift?.desk && (x.desk == null || x.desk === shift.desk),
            "Use your assigned counter",
            403,
          );
          x.desk = shift.desk;
        }
      } else {
        check(
          !(await first(
            "SELECT id FROM tickets WHERE sid=? AND uid=? AND state IN ('active','reserved')",
            sid,
            u.id,
          )) && (await control.restriction(first, sid, u.id, now)) <= now,
          "Already booked or in cooldown",
          409,
        );
      }
      let slot = null;
      if (future) {
        slot = num(x.slot, now + 60000, now + 30 * 86400000);
        await checkOverlap(u.id, slot);
        await freeSlot(slot, s.minutes);
      } else await daily();
      validateTime(slot || now, future ? s.minutes : 0);
      const counter = future
        ? null
        : await counters.choose(
            sql,
            sid,
            check,
            walk && x.desk ? text(x.desk, 30) : null,
          );
      id = (
        await sql(
          "INSERT INTO tickets(sid,uid,name,seq,state,arrived,pin,booked,slot,called,fee) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          sid,
          walk ? null : u.id,
          text(x.name || u.name),
          next,
          future ? "reserved" : "active",
          walk ? 1 : 0,
          rand(12),
          now,
          slot,
          !future && !all.some((z) => z.cid === counter.id) ? now : null,
          s.price,
        )
      ).insertId;
      if (future) {
        await sql(
          "INSERT INTO appointments VALUES(?,?,?)",
          id,
          s.minutes,
          +rules.manual,
        );
        if (!rules.manual)
          await sql("INSERT INTO handling(token,approved) VALUES(?,1)", id);
      } else await allocate(id, counter);
      if (walk)
        await sql(
          "INSERT INTO handling(token,mobile,special) VALUES(?,?,?)",
          id,
          x.mobile ? text(x.mobile, 20) : null,
          +!!x.special,
        );
      else
        await notify(
          u.id,
          "A" + id + (future ? " · Appointment booked" : " · Joined " + s.name),
        );
    } else if (["approve", "reject", "reschedule"].includes(op)) {
      const z = await target();
      check(z?.state === "reserved" && (r.staff || z.uid === u.id));
      const ap = await first("SELECT * FROM appointments WHERE token=?", id);
      if (op === "reject") {
        check(r.staff);
        await sql(
          "UPDATE tickets SET state='rejected',closed=? WHERE id=?",
          now,
          id,
        );
      } else if (op === "approve") {
        check(r.staff);
        await sql(
          "INSERT INTO handling(token,approved) VALUES(?,1) ON DUPLICATE KEY UPDATE approved=1",
          id,
        );
      } else {
        const slot = num(x.slot, now + 60000, now + 30 * 86400000);
        const duration = ap?.duration || s.minutes;
        validateTime(slot, duration);
        check(s.opened, "Bookings paused", 409);
        await checkOverlap(z.uid, slot, duration);
        await freeSlot(slot, duration, id);
        await sql(
          "UPDATE appointments SET requiresApproval=? WHERE token=?",
          +rules.manual,
          id,
        );
        await sql(
          "INSERT INTO handling(token,approved) VALUES(?,?) ON DUPLICATE KEY UPDATE approved=VALUES(approved)",
          id,
          +!rules.manual,
        );
        await sql("UPDATE tickets SET slot=? WHERE id=?", slot, id);

        await sql("DELETE FROM reminders WHERE token=?", id);
      }
      await notify(z.uid, "Appointment A" + id + " · " + op);
    } else if (["activate", "cancel", "review", "paid", "issue"].includes(op)) {
      const z = await target();
      check(z);
      if (op === "paid" || op === "issue") {
        check(r.staff && z.state === "done" && !z.paid);
        let bill = await first(
          "SELECT id,CAST(total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=invoices.id),0) AS SIGNED) total FROM invoices WHERE token=?",
          id,
        );
        check(!bill || op === "paid", "Invoice already issued", 409);
        if (!bill) {
          const quantity = num(x.quantity ?? 1, 1, 100),
            unit = num(z.fee, 0, 100000) * 100;
          const subtotal = quantity * unit;
          const voucher = x.voucher
            ? await first(
                "SELECT v.amount FROM vouchers v JOIN rewards r ON r.id=v.reward WHERE v.reward=? AND r.uid=? AND r.bid=? AND v.invoice IS NULL AND v.expires>? FOR UPDATE",
                num(x.voucher),
                z.uid,
                bid,
                now,
              )
            : null;
          check(!x.voucher || voucher, "Voucher unavailable", 409);
          const discount =
            num(x.discount ?? 0, 0, subtotal) + (voucher?.amount || 0);
          check(discount <= subtotal, "Discount exceeds subtotal", 400);
          const rate = num(x.tax ?? 0, 0, 10000),
            tax = Math.floor(((subtotal - discount) * rate + 5000) / 10000);
          const total = subtotal - discount + tax;
          const snapshot = {
            currency:
              (
                await first(
                  "SELECT currency FROM branch_currency WHERE bid=?",
                  b.id,
                )
              )?.currency ?? "INR",
            business: b.name,
            customer: z.name,
            service: s.name,
            quantity,
            unit,
            subtotal,
            discount,
            rate,
            tax,
            logo: config?.logo || null,
            tz: rules.tz,
          };
          const row = await sql(
            "INSERT INTO invoices(token,issuer,issued,snapshot,total) VALUES(?,?,?,?,?)",
            id,
            u.id,
            now,
            JSON.stringify(snapshot),
            total,
          );
          bill = { id: row.insertId, total };
          if (voucher)
            await sql(
              "UPDATE vouchers SET invoice=? WHERE reward=?",
              bill.id,
              x.voucher,
            );
        }
        if (op === "paid") {
          const method = x.method ?? "Cash";
          check(
            ["Cash", "UPI", "Card", "Other"].includes(method),
            "Invalid method",
            400,
          );
          check(
            bill.total === (x.expected ?? z.fee * 100),
            "Review invoice total",
            409,
          );
          await sql(
            "INSERT INTO payments VALUES(?,?,?,?)",
            bill.id,
            u.id,
            now,
            method,
          );
          await sql("UPDATE tickets SET paid=1 WHERE id=?", id);
        }
        await notify(
          z.uid,
          "Invoice #" +
            bill.id +
            " · " +
            (op === "paid" ? "Payment recorded" : "Issued"),
        );
      } else if (op === "review") {
        check(z.uid === u.id && z.state === "done");
        await sql(
          "UPDATE tickets SET stars=?,review=? WHERE id=?",
          num(x.stars, 1, 5),
          text(x.review, 240),
          id,
        );
      } else {
        check(r.staff || z.uid === u.id);
        if (op === "activate") {
          check(
            all.length < capacity &&
              z.state === "reserved" &&
              now <= z.slot + 1800000 &&
              now >= z.slot - 600000,
            "Check-in opens 10 minutes before the appointment",
            409,
          );
          check(
            !(await first(
              "SELECT token FROM appointments a WHERE token=? AND requiresApproval=1 AND NOT EXISTS(SELECT 1 FROM handling h WHERE h.token=a.token AND approved=1)",
              id,
            )),
            "Approval required",
            409,
          );
          check(rules.closure === "open", "Branch closed", 409);
          await daily();
          const d = await counters.choose(sql, sid, check);
          await allocate(id, d);
          await sql(
            "UPDATE tickets SET state='active',arrived=1,seq=?,called=? WHERE id=?",
            next,
            all.some((z) => z.cid === d.id) ? null : now,
            id,
          );
        } else {
          check(["active", "reserved"].includes(z.state));
          await sql(
            "UPDATE tickets SET state='cancelled',closed=? WHERE id=?",
            now,
            id,
          );
          await notify(z.uid, "A" + id + " cancelled");
          if (t) {
            await invalidate();
            if (t === head && q[1])
              await sql("UPDATE tickets SET called=? WHERE id=?", now, q[1].id);
          }
        }
      }
    } else if (op === "here" || op === "scan") {
      const z = op === "scan" ? q.find((v) => v.pin === text(x.pin, 24)) : t;
      check(
        z && (op === "scan" ? r.staff : r.staff || z.uid === u.id),
        "Check token or access",
      );
      id = z.id;
      await sql("UPDATE tickets SET arrived=1 WHERE id=?", id);
    } else if (op === "travel") {
      own();
      await sql(
        "UPDATE tickets SET travel=? WHERE id=?",
        num(x.minutes, 0, 180),
        id,
      );
    } else if (
      ["recall", "hold", "skip", "call", "start", "transfer"].includes(op)
    ) {
      check(r.staff && t && t === head);
      if (op === "call") {
        check(!t.started, "Complete the current service first", 409);
        await sql("UPDATE tickets SET called=? WHERE id=?", now, id);
      }
      if (op === "skip") {
        check(!t.started && q.length > 1, "No next customer", 409);
        await invalidate();
        await sql(
          "UPDATE tickets SET called=NULL,seq=? WHERE id=?",
          q[1].seq,
          id,
        );
        await sql(
          "UPDATE tickets SET called=?,seq=? WHERE id=?",
          now,
          t.seq,
          q[1].id,
        );
        await notify(q[1].uid, "A" + q[1].id + " · Your turn");
      }
      if (op === "recall")
        await sql("UPDATE tickets SET called=? WHERE id=?", now, id);
      if (op === "start") {
        check(t.arrived && !t.started);
        await sql(
          "INSERT INTO handling(token,started) VALUES(?,?) ON DUPLICATE KEY UPDATE started=VALUES(started)",
          id,
          now,
        );
      }
      if (op === "transfer") {
        const desk = text(x.desk, 30);
        check(!t.started, "Service already started", 409);
        const d = await counters.choose(sql, sid, check, desk);
        check(d.id !== t.cid, "Already assigned", 409);
        await invalidate();
        await allocate(id, d);
        await sql(
          "UPDATE tickets SET seq=?,called=? WHERE id=?",
          next,
          all.some((z) => z.cid === d.id) ? null : now,
          id,
        );
        if (q[1])
          await sql("UPDATE tickets SET called=? WHERE id=?", now, q[1].id);
        await sql(
          "INSERT INTO handling(token,counter) VALUES(?,?) ON DUPLICATE KEY UPDATE counter=VALUES(counter)",
          id,
          desk,
        );
      }
      if (op === "hold") {
        check(q.length > 1 && !t.started);
        await invalidate();
        await sql("UPDATE tickets SET seq=?,called=NULL WHERE id=?", next, id);
        await sql("UPDATE tickets SET called=? WHERE id=?", now, q[1].id);
      }
      await notify(t.uid, "A" + id + " · " + op);
    } else if (["finish", "miss"].includes(op)) {
      check(r.staff && t && t === head);
      check(
        op === "finish"
          ? t.arrived
          : !t.arrived &&
              !!t.called &&
              now - t.called >= (config?.grace ?? 3) * 60000,
        "Check arrival and grace period",
        409,
      );
      await sql(
        "UPDATE tickets SET state=?,closed=? WHERE id=?",
        op === "finish" ? "done" : "missed",
        now,
        id,
      );
      if (t.uid && op === "finish") {
        const policy = (
          await first("SELECT rules FROM policies WHERE bid=?", bid)
        )?.rules;
        const points =
          policy?.points &&
          ((await first("SELECT points FROM service_points WHERE sid=?", sid))
            ?.points ??
            policy.points);
        if (points && limits.rewards !== false) {
          const grant = await sql(
            "INSERT INTO rewards(uid,bid,token,points,stamp,reason) VALUES(?,?,?,?,?,?)",
            t.uid,
            bid,
            id,
            points,
            now,
            "Completed",
          );
          if (policy.expiry)
            await sql(
              "INSERT INTO point_expiry VALUES(?,?)",
              grant.insertId,
              now + policy.expiry * 86400000,
            );
          await notify(t.uid, b.name + " · +" + points + " points");
        }
      }
      await notify(
        t.uid,
        "A" +
          id +
          " · " +
          (op === "finish"
            ? "Completed"
            : await attendance.message(first, t, now)),
      );
      if (q[1])
        await sql("UPDATE tickets SET called=? WHERE id=?", now, q[1].id);
      await invalidate();
    } else if (op === "priority") {
      check(r.staff && t);
      await invalidate();
      await sql(
        "INSERT INTO handling(token,special) VALUES(?,1) ON DUPLICATE KEY UPDATE special=1",
        id,
      );
    } else if (op === "late") {
      own();
      check(
        t !== head &&
          !t.special &&
          !t.started &&
          t.swapped < (config?.swaps ?? 1) &&
          !(await first(
            "SELECT sid FROM offers WHERE sid=? AND expires>?",
            sid,
            now,
          )),
        "Swap unavailable. Retry shortly.",
        409,
      );
      const opts = q.filter(
        (v) =>
          v.seq > t.seq &&
          v.uid &&
          v.uid !== t.uid &&
          !v.special &&
          !v.started &&
          v.arrived &&
          v.swapped < (config?.swaps ?? 1),
      );
      const delay = num(x.minutes, 1, 180);
      const partner = x.partner
        ? opts.find((v) => v.id === x.partner)
        : opts.find(
            (v) => (q.indexOf(v) - q.indexOf(t)) * s.minutes >= delay,
          ) || opts.at(-1);
      check(partner, "No eligible partner yet", 409);
      await invalidate();
      await sql(
        "INSERT INTO offers VALUES(?,?,?,?)",
        sid,
        id,
        partner.id,
        now + 120000,
      );
      await sql(
        "INSERT INTO swap_requests(sender,recipient,expires,outcome) VALUES(?,?,?,'pending')",
        id,
        partner.id,
        now + 120000,
      );
      await notify(partner.uid, "Swap request from A" + id);
    } else if (["accept", "decline", "withdraw"].includes(op)) {
      own();
      const o = await first(
        "SELECT * FROM offers WHERE sid=? AND expires>? FOR UPDATE",
        sid,
        now,
      );
      check(
        o &&
          o.expires === x.expires &&
          (op === "withdraw" ? o.sender : o.recipient) === id,
        "Offer unavailable",
        409,
      );
      if (op === "accept") {
        const other = q.find((v) => v.id === o.sender);
        check(
          other &&
            other !== head &&
            other.seq < t.seq &&
            t.arrived &&
            other.uid !== t.uid &&
            !other.special &&
            !t.special &&
            !other.started &&
            !t.started &&
            Math.max(other.swapped, t.swapped) < (config?.swaps ?? 1),
        );
        await sql(
          "UPDATE tickets SET seq=IF(id=?, ?, ?),swapped=swapped+1 WHERE id IN (?,?)",
          id,
          other.seq,
          t.seq,
          id,
          other.id,
        );
      }
      await invalidate(op);
    } else check(false, "Unknown action", 400);
    if (["join", "activate", "walk"].includes(op)) {
      const { cid } = await first(
        "SELECT cid FROM allocations WHERE token=?",
        id,
      );
      const prediction = await forecast(
        sql,
        s,
        all.filter((x) => x.cid === cid),
        rules.tz,
        now,
      );
      await sql(
        "INSERT INTO forecasts VALUES(?,?,?)",
        id,
        prediction.start,
        prediction.samples,
      );
    }
    await sql("UPDATE services SET rev=rev+1 WHERE id=?", sid);
    return log();
  }, true);
  if (op === "status" && x.status === "approved")
    io?.socketsJoin("business:" + result.bid);
  if (op === "service")
    io?.in("business:" + result.bid).socketsJoin("queue:" + result.sid);
  if (
    [
      "create",
      "platform",
      "definition",
      "invite",
      "remove",
      "status",
      "suspend",
      "complain",
      "resolve",
    ].includes(op)
  )
    io?.emit("sync");
  else
    io?.to([
      "user:" + u.id,
      ...(result.bid ? ["business:" + result.bid] : []),
      ...(result.sid ? ["queue:" + result.sid] : []),
    ]).emit("sync");
  if (["revoke", "password"].includes(op)) {
    for (const socket of io?.sockets.sockets.values() || [])
      if (socket.data.uid === u.id && socket.data.key !== req.key)
        socket.disconnect(true);
  }
  if (op === "suspend" && x.disabled)
    io?.in("user:" + x.id).disconnectSockets(true);
  res.json(result);
});
app.get(/^\/(admin|owner|staff|customer)\/[a-z-]+(?:\/\d+)?\/?$/, (req, res) =>
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html")),
);
app.use(express.static(path.join(__dirname, "../frontend/dist")));
app.use((e, req, res, next) => {
  if (!e.status) {
    const route = req.route?.path;
    const code = /^ER_[A-Z0-9_]+$/.test(e.code) ? e.code : "REQUEST_FAILED";
    console.error(
      JSON.stringify({
        requestId: res.get("X-Request-ID"),
        route: typeof route === "string" ? route : "unmatched",
        operation:
          res.locals.operation || req.method + " " + (route || "request"),
        code,
        sqlState: /^[A-Z0-9]{5}$/.test(e.sqlState) ? e.sqlState : null,
        description:
          code === "ER_WRONG_ARGUMENTS"
            ? "Invalid database arguments"
            : code === "ER_DUP_ENTRY"
              ? "Duplicate record"
              : "Request processing failed",
      }),
    );
  }
  if (res.headersSent) return res.destroy();
  if (e.code === "ER_DUP_ENTRY")
    return res.status(409).json({
      error:
        req.path === "/api/auth"
          ? "Already registered"
          : "Record already exists",
    });
  if (e.type === "entity.parse.failed" || e.type === "entity.too.large")
    return res.status(e.status).json({ error: "Invalid request body" });

  res
    .status(e.status || 500)
    .json({ error: e.status ? e.message : "Database error. Please retry." });
});
async function migrate(demo = false) {
  await require("./database/base")(db);
  if (!(await one(db, "SELECT id FROM users WHERE kind='admin'"))) {
    const pass = process.env.ADMIN_PASSWORD;
    check(pass, "Configure initial administrator", 400);
    await run(
      db,
      "INSERT INTO users(name,email,pass,kind) VALUES('Administrator',?,?,'admin')",
      [
        email(process.env.ADMIN_EMAIL || "admin@queueswap.local"),
        await bcrypt.hash(password(pass), 11),
      ],
    );
  }
  if (
    demo &&
    process.env.NODE_ENV === "development" &&
    process.env.QS_DIR === ".demo" &&
    process.argv.includes("--demo")
  ) {
    cookieName = "qs_demo";
    demoIds = await transaction(require("./services/demo"));
    await run(
      db,
      "INSERT IGNORE INTO shifts(bid,uid,desk) SELECT f.bid,f.uid,MIN(s.desk) FROM staff f JOIN services s ON s.bid=f.bid AND s.archived=0 WHERE f.uid=? GROUP BY f.bid,f.uid",
      [demoIds.staff],
    );
  }
  await require("./database/migrate")(db, transaction);
}
async function start(port = runtime.port, demo = false) {
  if (
    runtime.cloud ||
    runtime.production ||
    process.env.QS_MIGRATIONS === "manual"
  ) {
    const versions = await run(
      db,
      "SELECT version FROM migrations ORDER BY version",
    );
    if (
      versions.map((r) => r.version).join(",") !== "2,3,4,5,6,7,8,9,10,11,12,13"
    )
      throw Error("Check migration history");
    if (!(await one(db, "SELECT id FROM users WHERE kind='admin' LIMIT 1")))
      throw Error("Bootstrap required");
  } else await migrate(demo);
  const server = app.listen(port, runtime.host, () =>
    console.log("QueueSwap http://" + runtime.host + ":" + port),
  );
  io = require("./services/live")({
    server,
    db,
    run,
    one,
    hash,
    transaction,
    cookieName,
    cloud: runtime.cloud,
  });
  return server;
}
let stopping;
function shutdown(server) {
  if (!stopping)
    stopping = (async () => {
      draining = true;
      const force = setTimeout(() => server.closeAllConnections(), 10000);
      force.unref();
      try {
        await new Promise((resolve) => io.close(resolve));
        await db.end();
      } finally {
        clearTimeout(force);
      }
    })();
  return stopping;
}
if (require.main === module) {
  const fail = (e) => {
    console.error(e.code || "QueueSwap startup or shutdown failed");
    process.exit(1);
  };
  if (runtime.cloud && process.argv.includes("--migrate"))
    fail(Error("Use cloud:migrate"));
  else if (process.argv.includes("--migrate"))
    migrate()
      .then(() => db.end())
      .catch(fail);
  else
    start(runtime.port, process.argv.includes("--demo"))
      .then((server) => {
        server.once("error", fail);
        for (const sig of ["SIGTERM", "SIGINT"])
          process.once(sig, () => shutdown(server).catch(fail));
      })
      .catch(fail);
}
module.exports = { start, db, run, transaction, shutdown };
