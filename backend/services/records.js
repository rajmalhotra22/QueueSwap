const pagination = require("./pagination");
const { rulesFor, allowed, local, boundary, belowLimit } = require("./hours");
module.exports = ({ app, db, run, one, check, num, rights, transaction }) => {
  app.get("/api/slots/:id", async (req, res) => {
    const sid = num(+req.params.id),
      date = req.query.date;
    check(
      typeof date === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().startsWith(date),
      "Invalid date",
      400,
    );
    const s = await one(
      db,
      "SELECT s.*,p.opening,p.closing,p.holiday,g.rules FROM services s JOIN businesses b ON s.bid=b.id LEFT JOIN settings p ON p.bid=b.id LEFT JOIN schedules g ON g.bid=b.id WHERE s.id=? AND b.status='approved' AND s.archived=0",
      [sid],
    );
    check(s);
    let moving;
    if (+req.query.move) {
      moving = await one(
        db,
        "SELECT t.id,t.uid,a.duration,b.owner,b.id bid FROM tickets t JOIN services v ON v.id=t.sid JOIN businesses b ON b.id=v.bid LEFT JOIN appointments a ON a.token=t.id WHERE t.id=? AND t.sid=? AND t.state='reserved'",
        [num(+req.query.move), sid],
      );
      if (moving)
        check(
          moving.uid === req.user.id ||
            (
              await rights(db, req.user, {
                id: moving.bid,
                owner: moving.owner,
              })
            ).staff,
        );
    }
    const uid = moving?.uid || req.user.id,
      duration = moving?.duration || s.minutes;
    const blocked =
      !moving &&
      ((await one(
        db,
        "SELECT id FROM tickets WHERE uid=? AND sid=? AND state IN ('reserved','active')",
        [uid, sid],
      )) ||
        (await require("./control").restriction(
          (q, ...args) => one(db, q, args),
          sid,
          uid,
          Date.now(),
        )) > Date.now());
    const r = rulesFor(s),
      now = Date.now(),
      base = Date.parse(date),
      step = s.rules ? r.interval : duration;
    const taken = await run(
      db,
      `SELECT t.id,t.uid,t.slot,COALESCE(a.duration,v.minutes) duration FROM tickets t JOIN services v ON v.id=t.sid LEFT JOIN appointments a ON a.token=t.id WHERE (t.sid=? OR t.uid=?) AND t.state='reserved' AND t.slot BETWEEN ? AND ?`,
      [sid, uid, base - 86400000, base + 2 * 86400000],
    );
    const slots = [];
    let start = base - 15 * 3600000;
    for (let i = 0; i < 3; i++) {
      const here = local(start, r.tz);
      start += base - Date.parse(here.date) - here.minute * 60000;
    }
    const day = r.days[new Date(base).getUTCDay()];
    if (day)
      for (let at = start - 3600000; at < start + 26 * 3600000; at += 60000) {
        const z = local(at, r.tz);
        if (
          z.date !== date ||
          z.minute < day[0] ||
          z.minute >= day[1] ||
          (z.minute - day[0]) % step
        )
          continue;
        const available =
          !!s.opened &&
          !blocked &&
          at >= now + 60000 &&
          at <= now + 30 * 86400000 &&
          allowed(r, at, duration) &&
          !taken.some(
            (t) =>
              t.id !== moving?.id &&
              t.slot < at + duration * 60000 &&
              t.slot + t.duration * 60000 > at,
          );
        slots.push({ at, available });
      }
    res.json({ slots, tz: r.tz, duration });
  });
  const scope = (u) =>
    u.role === "admin"
      ? ["1", []]
      : u.role === "owner"
        ? ["b.owner=?", [u.id]]
        : u.role === "staff"
          ? [
              "EXISTS(SELECT 1 FROM staff z WHERE z.bid=b.id AND z.uid=?)",
              [u.id],
            ]
          : ["t.uid=?", [u.id]];
  app.get("/api/search", async (req, res) => {
    const q = req.query.q,
      u = req.user;
    check(
      typeof q === "string" && q.trim() && q.length <= 80,
      "Invalid search",
      400,
    );
    const like = "%" + q.trim() + "%",
      [acl, args] = scope(u),
      publicOnly = u.role === "customer",
      visibility = publicOnly ? "b.status='approved'" : acl;
    const find = (cols, join, expr) =>
      run(
        db,
        `SELECT DISTINCT ${cols} FROM businesses b ${join} WHERE ${visibility} AND LOWER(${expr}) LIKE LOWER(?) LIMIT 8`,
        [...(publicOnly ? [] : args), like],
      );
    const results = await Promise.all([
      find(
        "b.id bid,CONCAT(b.name,' · ',b.area) label",
        "",
        "CONCAT_WS(' ',b.name,b.area)",
      ),
      find(
        "s.id sid,b.id bid,CONCAT(s.name,' · ',b.name) label",
        "JOIN services s ON s.bid=b.id AND s.archived=0",
        "s.name",
      ),
      find(
        "s.id sid,b.id bid,CONCAT(c.name,' · ',b.name) label",
        "JOIN counters c ON c.bid=b.id AND c.mode<>'archived' JOIN counter_services m ON c.id=m.cid JOIN services s ON s.id=m.sid AND s.archived=0",
        "c.name",
      ),
      publicOnly
        ? []
        : find(
            "b.id bid,CONCAT(u.name,' · ',b.name) label",
            "JOIN staff f ON f.bid=b.id JOIN users u ON u.id=f.uid",
            "u.name",
          ),
      run(
        db,
        `SELECT t.id,s.id sid,b.id bid,t.slot,t.paid,CONCAT('A',t.id,' · ',t.name,' · ',s.name) label FROM tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid WHERE ${acl} AND LOWER(CONCAT_WS(' ',t.name,CONCAT('A',t.id),IF(t.paid,CONCAT('INV-',t.id),''),IF(t.slot,'Appointment',''))) LIKE LOWER(?) ORDER BY t.id DESC LIMIT 20`,
        [...args, like],
      ),
      publicOnly
        ? []
        : find(
            "b.id bid,u.id uid,u.name label",
            "JOIN services s ON s.bid=b.id JOIN tickets t ON t.sid=s.id JOIN users u ON t.uid=u.id",
            "u.name",
          ),
    ]);
    res.json(
      results.flatMap((rows, i) =>
        rows.flatMap((v) => [
          ...(i === 4 && v.paid ? [{ ...v, kind: "Invoice" }] : []),
          {
            ...v,
            kind:
              i === 4 && v.slot
                ? "Appointment"
                : [
                    "Branch",
                    "Service",
                    "Counter",
                    "Staff",
                    "Token",
                    "Customer",
                  ][i],
          },
        ]),
      ),
    );
  });
  app.get("/api/list/:kind", async (req, res) => {
    const { kind } = req.params,
      u = req.user,
      page = num(+req.query.page),
      q = req.query.q || "",
      branch = +req.query.bid || 0;
    check(typeof q === "string" && q.length <= 100, "Invalid filter", 400);
    if (["Inbox", "Complaints", "Bookings", "PersonalSwaps"].includes(kind))
      res.locals.operation = "list." + kind;
    const [acl, args] = scope(u);
    let fields,
      source,
      search,
      order = "1 DESC";
    if (kind === "Points" || kind === "Vouchers") {
      args.splice(0, args.length, u.id);
      fields =
        "r.id,r.points,r.reason,r.stamp,b.name,e.expires pointExpiry,v.amount,v.expires,v.invoice,COALESCE(bc.currency,'INR') currency";
      source =
        "rewards r JOIN businesses b ON b.id=r.bid LEFT JOIN branch_currency bc ON bc.bid=b.id LEFT JOIN point_expiry e ON e.reward=r.id LEFT JOIN vouchers v ON v.reward=r.id WHERE r.uid=?";
      if (kind === "Vouchers") source += " AND v.amount>0";
      search = "r.id,r.reason,r.points,b.name";
    } else if (kind === "BranchLog") {
      check(u.kind === "owner" || u.kind === "admin");
      args.splice(0, args.length, num(branch), u.id, +(u.kind === "admin"));
      fields = "a.id,a.stamp,a.action,a.token,u.name";
      source =
        "audit a JOIN users u ON u.id=a.uid JOIN businesses b ON b.id=a.bid WHERE b.id=? AND (b.owner=? OR ?=1)";
      search = "a.action,u.name,a.token";
    } else if (kind === "SettingsHistory") {
      check(u.kind === "admin");
      args.length = 0;
      fields =
        "p.id,p.stamp,u.name,p.settings->>'$.name' platformName,p.settings->>'$.maintenance' maintenance";
      source = "platform p JOIN users u ON u.id=p.actor WHERE 1";
      search = "u.name,p.settings->>'$.name'";
    } else if (kind === "SubscriptionHistory") {
      check(u.kind === "admin" || u.kind === "owner");
      args.splice(0, args.length, u.id, +(u.kind === "admin"));
      fields = "r.*,b.name,p.amount,p.method,p.reference,p.stamp paymentTime";
      source =
        "subscriptions r LEFT JOIN subscription_receipts p ON p.subscription=r.id JOIN businesses b ON b.id=r.bid WHERE (b.owner=? OR ?=1)";
      search = "b.name,r.plan,p.reference";
    } else if (kind === "MissedVisits") {
      args.splice(0, args.length, u.id);
      fields = "t.id,t.sid,s.bid,b.name,t.closed,a.reason,o.reason resolution";
      source =
        "tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN appeals a ON a.token=t.id LEFT JOIN overrides o ON o.token=t.id WHERE t.uid=? AND t.state='missed'";
      order = "t.closed DESC,t.id DESC";
      search = "t.id,b.name,a.reason,o.reason";
    } else if (kind === "People" || kind === "Audit") {
      check(u.kind === "admin");
      if (kind === "People") {
        fields = "u.id,u.name,u.email,p.disabled,p.last_login";
        source =
          "users u LEFT JOIN preferences p ON p.uid=u.id WHERE u.kind='customer' AND NOT EXISTS(SELECT 1 FROM staff f WHERE f.uid=u.id)";
        search = "u.name,u.email";
      } else {
        fields = "a.*,u.name actor,b.name branch";
        source =
          "audit a LEFT JOIN users u ON u.id=a.uid LEFT JOIN businesses b ON b.id=a.bid WHERE 1";
        search = "u.name,b.name,a.action,a.token";
      }
    } else if (["Bookings", "PersonalSwaps", "Complaints"].includes(kind)) {
      args.splice(0, args.length, u.id);
      if (kind === "Bookings") {
        fields =
          "COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.id,t.sid,b.id bid,b.name business,s.name service,t.slot,t.booked,t.state,t.stars,t.review,t.paid,i.id invoiceTotal,COALESCE((i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0))/100,t.fee) fee";
        source =
          "tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN invoices i ON i.token=t.id WHERE t.uid=?";
        order = "(t.state IN ('active','reserved')) DESC,t.id DESC";
        search = "b.name,s.name,t.state,CONCAT('A',t.id)";
      } else if (kind === "PersonalSwaps") {
        fields = "r.*";
        source =
          "swap_requests r JOIN tickets t ON t.id=r.sender JOIN tickets k ON k.id=r.recipient WHERE (t.uid=? OR k.uid=?)";
        args.push(u.id);
        search = "r.sender,r.recipient,r.outcome";
      } else {
        fields = "c.*";
        source = "complaints c WHERE c.uid=?";
        if (u.kind === "admin") {
          source = "complaints c WHERE 1";
          args.length = 0;
        }
        search = "c.message";
      }
    } else if (kind === "Inbox") {
      const category = require("./categories").expression;
      fields = "n.*," + category + " category";
      source = "notifications n WHERE n.uid=?";
      args.splice(0, args.length, u.id);
      if (req.query.category) {
        if (req.query.category === "Unread") source += " AND seen=0";
        else {
          source += " AND (" + category + ")=?";
          args.push(req.query.category);
        }
      }
      search = "n.message";
    } else {
      if (kind === "Team") {
        check(["admin", "owner"].includes(u.role));
        fields =
          "CONCAT(f.uid,'-',f.bid) id,f.uid,f.bid,person.name,person.email,h.desk,h.resting,p.disabled";
        source =
          "staff f JOIN businesses b ON b.id=f.bid JOIN users person ON person.id=f.uid LEFT JOIN preferences p ON p.uid=f.uid LEFT JOIN shifts h ON h.bid=b.id AND h.uid=f.uid WHERE " +
          acl;
        order = "f.uid DESC,f.bid";
        search = "person.name,person.email,h.desk,b.name";
      } else if (kind === "Swaps") {
        check(u.role !== "staff");
        fields = "r.*,s.bid,t.sid";
        source =
          "swap_requests r JOIN tickets t ON t.id=r.sender JOIN tickets other ON other.id=r.recipient JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid WHERE " +
          (u.role === "customer" ? "(t.uid=? OR other.uid=?)" : acl);
        if (u.role === "customer") args.push(u.id);
        search = "r.sender,r.recipient,r.outcome,b.name";
      } else {
        check(
          [
            "Reviews",
            "History",
            "Tokens",
            "Revenue",
            "Invoices",
            "Walk",
          ].includes(kind),
        );
        if (["Revenue", "Invoices"].includes(kind))
          check(["admin", "owner"].includes(u.role));
        fields =
          "COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.id,t.sid,s.bid,s.name service,b.name business,t.slot,t.booked,t.state,t.closed,t.stars,t.review,t.fee,t.paid,CAST(i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0) AS SIGNED) invoiceTotal";
        source =
          "tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN invoices i ON i.token=t.id WHERE " +
          acl;
        if (kind === "History") {
          source +=
            " AND t.state='done' AND EXISTS(SELECT 1 FROM audit a WHERE a.action='finish' AND a.token=t.id AND a.uid=?)";
          args.push(u.id);
        }
        if (kind === "Tokens" && u.role === "customer")
          source += " AND t.state='active'";
        if (kind === "Walk") source += " AND t.uid IS NULL";
        if (kind === "Reviews") source += " AND t.stars IS NOT NULL";
        if (kind === "Revenue") source += " AND t.state='done'";
        if (kind === "Invoices") source += " AND t.paid=1";
        if (req.query.status) {
          source += " AND t.state=?";
          args.push(req.query.status);
        }
        search = "CONCAT('A',t.id),t.name,s.name,b.name,t.review,t.state";
      }
      if (branch) {
        source += " AND b.id=?";
        args.push(num(branch));
      }
    }
    if (q) {
      source += " AND LOWER(CONCAT_WS(' '," + search + ")) LIKE LOWER(?)";
      args.push("%" + q + "%");
    }
    res.json(
      await transaction(async (c) => {
        const { total } = await one(
          c,
          "SELECT COUNT(*) total FROM " + source,
          args,
        );
        const rows = await run(
          c,
          "SELECT " +
            fields +
            " FROM " +
            source +
            " ORDER BY " +
            order +
            pagination(10, (page - 1) * 10),
          args,
        );
        if (kind === "Bookings" && rows.length) {
          const events = await run(
            c,
            "SELECT token,stamp,action FROM audit WHERE token IN (" +
              rows.map(() => "?").join(",") +
              ") ORDER BY id DESC",
            rows.map((r) => r.id),
          );
          for (const r of rows)
            r.history = events.filter((e) => e.token === r.id);
        }
        return { total, rows };
      }),
    );
  });
  app.get("/api/records", async (req, res) => {
    const u = req.user,
      q = req.query,
      [acl, args] = scope(u),
      where = [acl];
    check(
      Object.values(q).every((v) => typeof v === "string"),
      "Invalid filter",
      400,
    );
    const size = Number(q.size || 25),
      page = num(Number(q.page || 1), 1, 10000000);
    check([10, 25, 50, 100].includes(size), "Invalid size", 400);
    const sorts = {
      date: "COALESCE(t.slot,t.booked)",
      name: "t.name",
      token: "t.id",
      status: "t.state",
    };
    check(
      Object.hasOwn(sorts, q.sort || "date") &&
        ["asc", "desc"].includes(q.dir || "desc"),
      "Invalid sort",
      400,
    );
    const add = (expr, ...a) => {
      where.push(expr);
      args.push(...a);
    };
    for (const [key, col] of Object.entries({
      bid: "b.id",
      sid: "s.id",
      cid: "c.id",
      id: "t.id",
      uid: "t.uid",
    }))
      if (q[key]) add(col + "=?", num(+q[key]));
    if (q.staff) {
      check(u.role !== "customer");
      add(
        "EXISTS(SELECT 1 FROM audit e WHERE e.token=t.id AND e.uid=? AND e.action IN ('finish','call','start','transfer'))",
        num(+q.staff),
      );
    }
    if (q.q) {
      check(typeof q.q === "string" && q.q.length <= 80, "Invalid name", 400);
      add(
        "LOWER(CONCAT_WS(' ',t.name,b.name,b.area,s.name,CONCAT('A',t.id))) LIKE LOWER(?)",
        "%" + q.q + "%",
      );
    }
    if (q.from) add("COALESCE(t.slot,t.booked)>=?", num(+q.from, 0, 9e15));
    if (q.to) add("COALESCE(t.slot,t.booked)<?", num(+q.to, 0, 9e15));
    if (q.status) add("t.state=?", q.status);
    if (q.kind === "invoice")
      add("(t.paid=1 OR EXISTS(SELECT 1 FROM invoices WHERE token=t.id))");
    if (q.kind === "appointment") add("t.slot IS NOT NULL");
    if (q.approval)
      add(
        "t.state='reserved' AND IF(COALESCE(ap.requiresApproval,0)=0 OR h.approved=1,'approved','pending')=?",
        q.approval,
      );
    const from = ` FROM tickets t JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN appointments ap ON ap.token=t.id LEFT JOIN handling h ON h.token=t.id LEFT JOIN allocations a ON a.token=t.id LEFT JOIN counters c ON c.id=a.cid WHERE ${where.join(" AND ")}`;
    const sql = `SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.id,t.name,b.id bid,b.name business,b.area,s.id sid,s.name service,c.name counter,t.state,t.slot,t.booked,COALESCE((SELECT (i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0))/100 FROM invoices i WHERE i.token=t.id),t.fee) fee,t.paid,IF(COALESCE(ap.requiresApproval,0)=0 OR h.approved=1,1,0) approved${from} ORDER BY ${sorts[q.sort || "date"]} ${q.dir === "asc" ? "ASC" : "DESC"},t.id DESC`;
    return transaction(async (c) => {
      const batch = (offset, n) => run(c, sql + pagination(n, offset), args);
      if (q.export === "1") {
        if (["owner", "staff"].includes(u.role)) {
          const branches = await run(
            c,
            "SELECT DISTINCT b.id,b.plan" + from,
            args,
          );
          for (const branch of branches)
            check(
              (
                await require("./control").limits(
                  (q, ...a) => one(c, q, a),
                  branch,
                  Date.now(),
                )
              ).exports !== false,
              "Exports disabled for one or more selected branches",
            );
        }
        res.attachment("visits.csv").type("text/csv");
        const words = require("../../frontend/src/context/hi.json");
        const word = (k) =>
          q.lang === "hi" && Object.hasOwn(words, k) ? words[k] : k;
        res.write(
          "Token,Name,Branch,Area,Service,Counter,State,Time UTC,Fee,Currency,Paid,Approval"
            .split(",")
            .map(word)
            .join(",") + "\n",
        );
        for (let offset = 0; !res.destroyed; offset += 500) {
          const rows = await batch(offset, 500);
          for (const t of rows)
            res.write(
              [
                t.id,
                t.name,
                t.business,
                t.area,
                t.service,
                t.counter,
                word(t.state),
                new Date(t.slot || t.booked).toISOString(),
                t.fee,
                t.currency,
                t.paid,
                t.slot ? t.approved : "",
              ]
                .map(
                  (v) =>
                    '"' +
                    String(v ?? "")
                      .replace(/^([\s]*[=+@-])/, "'$1")
                      .replaceAll('"', '""') +
                    '"',
                )
                .join(",") + "\n",
            );
          if (rows.length < 500) break;
        }
        return res.end();
      }
      const { total } = await one(c, "SELECT COUNT(*) total" + from, args);
      let counts;
      if (q.calendar === "1") {
        check(
          q.kind === "appointment" &&
            q.sid &&
            +q.to > +q.from &&
            q.to - q.from <= 45 * 86400000,
          "Invalid calendar range",
          400,
        );
        const tz = rulesFor(
          await one(
            c,
            "SELECT g.rules FROM services s LEFT JOIN schedules g ON g.bid=s.bid WHERE s.id=?",
            [+q.sid],
          ),
        ).tz;
        counts = {};
        for (const { slot, n } of await run(
          c,
          "SELECT t.slot,COUNT(*) n" + from + " GROUP BY t.slot",
          args,
        )) {
          const day = local(slot, tz).date;
          counts[day] = (counts[day] || 0) + Number(n);
        }
      }
      res.json({ counts, total, rows: await batch((page - 1) * size, size) });
    });
  });
  app.get("/api/overview", async (req, res) => {
    const u = req.user,
      [acl, args] = scope(u);
    check(u.role !== "customer");
    const branches = await run(
      db,
      `SELECT b.id,b.name,b.status,p.holiday,p.opening,p.closing,g.rules FROM businesses b LEFT JOIN settings p ON p.bid=b.id LEFT JOIN schedules g ON g.bid=b.id WHERE ${acl}`,
      args,
    );
    const now = Date.now();
    for (const b of branches) {
      const r = rulesFor(b),
        start = boundary(now, r.tz),
        end = boundary(start + 36 * 3600000, r.tz);
      b.available =
        b.status === "approved" &&
        allowed(r, now) &&
        (await belowLimit((q, ...args) => one(db, q, args), b.id, r, now));
      Object.assign(
        b,
        await one(
          db,
          `SELECT COUNT(t.slot) appointments,COUNT(IF(t.slot>=? AND t.slot<?,1,NULL)) today,COUNT(IF(t.state='reserved' AND ap.requiresApproval=1 AND COALESCE(h.approved,0)=0,1,NULL)) pending,MIN(IF(t.state='reserved' AND t.slot>=?,t.slot,NULL)) upcoming FROM tickets t JOIN services s ON s.id=t.sid LEFT JOIN appointments ap ON ap.token=t.id LEFT JOIN handling h ON h.token=t.id WHERE s.bid=?`,
          [start, end, now, b.id],
        ),
      );
      b.performance = await run(
        db,
        `SELECT c.id,c.name,IF(c.mode='open' AND EXISTS(SELECT 1 FROM shifts f WHERE f.bid=c.bid AND f.desk=c.name AND f.resting=1),'break',c.mode) mode,c.capacity,COUNT(IF(t.state='active',1,NULL)) occupancy,COUNT(IF(t.state='done',1,NULL)) completed FROM counters c LEFT JOIN allocations a ON c.id=a.cid LEFT JOIN tickets t ON t.id=a.token WHERE c.bid=? AND c.mode<>'archived' GROUP BY c.id`,
        [b.id],
      );
      b.available = !!(
        b.available &&
        b.performance.some(
          (d) => d.mode === "open" && d.occupancy < d.capacity,
        ) &&
        (await one(
          db,
          "SELECT id FROM services WHERE bid=? AND opened=1 AND archived=0 LIMIT 1",
          [b.id],
        ))
      );
      b.employees = await run(
        db,
        `SELECT c.name desk,u.name,COUNT(*) n FROM audit e JOIN allocations a ON a.token=e.token JOIN counters c ON c.id=a.cid JOIN users u ON u.id=e.uid WHERE e.bid=? AND e.action='finish' GROUP BY c.id,u.id`,
        [b.id],
      );
      const counts = Array(24).fill(0);
      for (const row of await run(
        db,
        "SELECT t.booked FROM tickets t JOIN services s ON t.sid=s.id WHERE s.bid=? AND t.booked>=?",
        [b.id, now - 30 * 86400000],
      ))
        counts[Math.floor(local(row.booked, r.tz).minute / 60)]++;
      b.peak = counts.some(Boolean)
        ? counts.indexOf(Math.max(...counts))
        : null;
      b.holidays = r.holidays.filter((d) => d >= local(now, r.tz).date).sort();
    }
    res.json(branches);
  });
};
