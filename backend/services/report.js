const { local, rulesFor } = require("./hours");
const DAY = 86400000;
function summarize(rows, currency = "INR") {
  const customers = new Set(),
    returning = new Set(),
    days = new Map();
  let appointments = 0,
    converted = 0;
  for (const t of rows) {
    if (t.uid) {
      customers.add(t.uid);
      if (t.prior) returning.add(t.uid);
    }
    if (t.slot) {
      appointments++;
      if (t.state === "done") converted++;
    }
    const item = days.get(t.date) || { date: t.date, tokens: 0, revenue: 0 };
    item.tokens++;
    if (t.paid) item.revenue += Number(t.paise);
    days.set(t.date, item);
  }
  const avg = (xs) =>
    xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : null;
  const done = rows.filter((t) => t.state === "done");
  const metrics = {
    Tokens: rows.length,
    Customers: customers.size,
    New: customers.size - returning.size,
    Returning: returning.size,
    Completed: done.length,
    Cancelled: rows.filter((t) => t.state === "cancelled").length,
    Missed: rows.filter((t) => ["missed", "expired"].includes(t.state)).length,
    "Wait (min)": avg(
      done
        .filter((t) => t.called)
        .map((t) => Math.max(0, t.called - (t.slot || t.booked)) / 60000),
    ),
    "Service (min)": avg(
      done
        .filter((t) => t.started && t.closed > t.started)
        .map((t) => (t.closed - t.started) / 60000),
    ),
    Rating: avg(done.filter((t) => t.stars).map((t) => t.stars)),
    Appointments: appointments,
    "Conversion %": appointments
      ? +((converted * 100) / appointments).toFixed(1)
      : null,
    Accepted: rows.reduce((n, t) => n + Number(t.accepted), 0),
    Declined: rows.reduce((n, t) => n + Number(t.declined), 0),
    ["Paid (" + currency + ")"]:
      Array.from(days.values()).reduce((n, t) => n + t.revenue, 0) / 100,
  };
  return {
    metrics,
    days: Array.from(days.values(), (t) => ({
      ...t,
      revenue: t.revenue / 100,
    })),
  };
}
function register({ app, db, one, run, num, check }) {
  app.get("/api/trends/:bid", async (req, res) => {
    const bid = num(+req.params.bid);
    const branch = await one(
      db,
      "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,b.id,b.plan,b.owner,g.rules FROM businesses b LEFT JOIN schedules g ON g.bid=b.id WHERE b.id=?",
      [bid],
    );
    check(
      branch && (req.user.kind === "admin" || branch.owner === req.user.id),
    );
    const access = await require("./plans").permissions(
      (q, ...a) => one(db, q, a),
      branch,
      req.user,
    );
    check(
      access.analytics !== false,
      "Branch reports are disabled for this plan",
    );
    check(
      req.query.pdf !== "1" || access.exports !== false,
      "Report exports are disabled for this plan",
    );
    const tz = rulesFor(branch).tz;
    const parse = (v) => {
      const d = Date.parse(v);
      check(
        Number.isFinite(d) && new Date(d).toISOString().slice(0, 10) === v,
        "Invalid date",
        400,
      );
      return d;
    };
    const start = parse(req.query.from),
      end = parse(req.query.to) + DAY,
      prev = start - (end - start);
    check(end > start && end - start <= 366 * DAY, "Choose 1–366 days", 400);
    const midnight = (d) => {
      let a = d - DAY,
        b = d + DAY;
      while (b - a > 1) {
        const m = Math.floor((a + b) / 2);
        if (Date.parse(local(m, tz).date) < d) a = m;
        else b = m;
      }
      return b;
    };
    const cutoff = midnight(start),
      priorStart = midnight(prev),
      stop = midnight(end);
    const rows = await run(
      db,
      `SELECT t.uid,t.state,t.booked,s.id sid,s.name service,d.id cid,d.name counter,
 (SELECT MAX(e.uid) FROM audit e WHERE e.token=t.id AND e.action='finish') employee,t.slot,t.closed,t.called,t.stars,t.paid,COALESCE((SELECT (i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0)) FROM invoices i WHERE i.token=t.id),t.fee*100) paise,h.started,
 (SELECT COUNT(*) FROM swap_requests WHERE sender=t.id AND outcome='accept') accepted,
 (SELECT COUNT(*) FROM swap_requests WHERE sender=t.id AND outcome='decline') declined,
 EXISTS(SELECT 1 FROM tickets k JOIN services v ON v.id=k.sid WHERE v.bid=s.bid AND k.uid=t.uid AND k.booked<IF(t.booked>=?,?,?)) prior
 FROM services s JOIN tickets t ON t.sid=s.id LEFT JOIN handling h ON h.token=t.id LEFT JOIN allocations a ON a.token=t.id LEFT JOIN counters d ON d.id=a.cid WHERE s.bid=? AND t.booked>=? AND t.booked<? ORDER BY t.booked`,
      [cutoff, cutoff, priorStart, bid, priorStart, stop],
    );
    const priorCounters = new Map(),
      priorStaff = new Map();
    const service = new Map(),
      staff = new Map(),
      counters = new Map(),
      heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const t of rows) {
      const here = local(t.booked, tz);
      t.date = here.date;
      if (t.booked < cutoff) {
        if (t.state === "done") {
          if (t.employee)
            priorStaff.set(t.employee, (priorStaff.get(t.employee) || 0) + 1);
          if (t.cid && t.started && t.closed > t.started)
            priorCounters.set(
              t.cid,
              (priorCounters.get(t.cid) || 0) + (t.closed - t.started) / 60000,
            );
        }
        continue;
      }
      heat[here.day][Math.floor(here.minute / 60)]++;
      const item = service.get(t.sid) || {
        name: t.service + " #" + t.sid,
        tokens: 0,
        completed: 0,
        paise: 0,
      };
      item.tokens++;
      if (t.paid) item.paise += Number(t.paise);
      if (t.state === "done") {
        item.completed++;
        if (t.employee) staff.set(t.employee, (staff.get(t.employee) || 0) + 1);
        if (t.cid) {
          const desk = counters.get(t.cid) || {
            name: t.counter,
            previousMinutes: priorCounters.get(t.cid) ?? null,
            completed: 0,
            minutes: 0,
            measured: 0,
          };
          desk.completed++;
          if (t.started && t.closed > t.started) {
            desk.minutes += (t.closed - t.started) / 60000;
            desk.measured++;
          }
          counters.set(t.cid, desk);
        }
      }
      service.set(t.sid, item);
    }
    const current = summarize(
        rows.filter((t) => t.booked >= cutoff),
        branch.currency,
      ),
      previous = summarize(
        rows.filter((t) => t.booked < cutoff),
        branch.currency,
      ).metrics;
    if (req.query.pdf === "1") {
      const PDF = require("pdfkit"),
        doc = new PDF({ size: "A4" });
      res.type("application/pdf").attachment("branch-" + bid + ".pdf");
      const word = require("./pdf")(doc, req.query.lang);
      doc.pipe(res);
      doc
        .fontSize(20)
        .text("QueueSwap / " + word("Branch") + " " + bid)
        .moveDown()
        .fontSize(12)
        .text(
          req.query.from +
            " " +
            word("through") +
            " " +
            req.query.to +
            " / " +
            tz,
        )
        .moveDown()
        .text(word("Booking dates compared with preceding equal period"))
        .moveDown();
      const line = (label, a, b) => {
        const y = doc.y;
        doc
          .text(word(label), 72, y)
          .text(String(a ?? "-"), 300, y)
          .text(String(b ?? "-"), 420, y);
        doc.moveDown(0.4);
      };
      line("Metric", word("Current"), word("Previous"));
      for (const [key, value] of Object.entries(current.metrics))
        line(key, value, previous[key]);
      return doc.end();
    }
    res.json({
      exports: access.exports !== false,
      tz,
      currency: branch.currency,
      ...current,
      previous,
      heat,
      availability: await require("./availability").report(
        run,
        db,
        bid,
        cutoff,
        Math.min(stop, Date.now()),
      ),
      services: Array.from(service.values()),
      staff: Object.fromEntries(staff),
      previousStaff: Object.fromEntries(priorStaff),
      counters: Array.from(counters.values()),
    });
  });
}
module.exports = { register, summarize };
