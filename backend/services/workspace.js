const PDF = require("pdfkit"),
  qr = require("qrcode");
const { query, validationResult } = require("express-validator");
module.exports = function ({ app, db, run, one, check, num, rights }) {
  app.get(
    "/api/workspace",
    query("days").optional().isInt({ min: 1, max: 366 }),
    async (req, res) => {
      check(validationResult(req).isEmpty(), "Invalid period", 400);
      const u = req.user,
        admin = u.kind === "admin",
        id = u.id;
      if (req.query.role)
        check(
          req.query.role === u.role,
          "Role does not match this session",
          403,
        );
      const days = num(Number(req.query.days || 30), 1, 366),
        end = num(Number(req.query.end || Date.now()), 1, 9e15);
      const begin = end - days * 86400000;
      const personal = (sql) => run(db, sql, [id]);
      const inbox = await personal(
        "SELECT *," +
          require("./categories").expression +
          " category FROM notifications WHERE uid=? ORDER BY id DESC LIMIT 100",
      );
      const complaints = await run(
        db,
        "SELECT * FROM complaints " +
          (admin ? "" : "WHERE uid=? ") +
          "ORDER BY id DESC LIMIT 200",
        admin ? [] : [id],
      );
      const swaps = await run(
        db,
        `SELECT r.* FROM swap_requests r JOIN tickets a ON a.id=r.sender JOIN tickets b ON b.id=r.recipient WHERE a.uid=? OR b.uid=? ORDER BY r.id DESC LIMIT 100`,
        [id, id],
      );
      const report = req.query.report === "1";
      const history = await personal(
        "SELECT a.token,a.action,a.stamp FROM audit a JOIN tickets t ON t.id=a.token AND t.sid=a.sid WHERE t.uid=? ORDER BY a.id DESC LIMIT 400",
      );
      const logins = await personal(
        "SELECT stamp FROM login_events WHERE uid=? ORDER BY id DESC LIMIT 10",
      );
      const users =
        admin && report
          ? await run(
              db,
              `SELECT UNIX_TIMESTAMP(u.created)*1000 created,u.id,u.name,u.kind,u.email,p.disabled,p.last_login,EXISTS(SELECT 1 FROM staff WHERE uid=u.id) team FROM users u LEFT JOIN preferences p ON p.uid=u.id ORDER BY u.id DESC`,
            )
          : [];
      const activity =
        admin && report
          ? await run(db, "SELECT * FROM audit ORDER BY id DESC LIMIT 40")
          : [];
      const rows = !report
        ? []
        : await run(
            db,
            `SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.sid,t.review,t.paid,t.fee,t.arrived,t.id,t.uid customer,s.bid,s.name service,b.name business,t.state,t.slot,t.booked,t.closed,t.called,t.stars,COALESCE((SELECT (i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0))/100 FROM invoices i WHERE i.token=t.id),t.fee)*t.paid revenue,(SELECT CAST(i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0) AS SIGNED) FROM invoices i WHERE i.token=t.id) invoiceTotal,t.uid IS NULL walkin,h.started,COALESCE(d.name,h.counter,s.desk) counter,
f.employee,
(SELECT count(*) FROM swap_requests r WHERE r.sender=t.id AND outcome='accept') accepted,
(SELECT count(*) FROM swap_requests r WHERE r.sender=t.id AND outcome='decline') rejected
FROM tickets t LEFT JOIN (SELECT token,sid,MAX(uid) employee FROM audit WHERE action='finish' GROUP BY token,sid) f ON f.token=t.id AND f.sid=t.sid JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid LEFT JOIN handling h ON h.token=t.id LEFT JOIN allocations al ON al.token=t.id LEFT JOIN counters d ON d.id=al.cid
WHERE (b.owner=? OR ? OR EXISTS(SELECT 1 FROM staff f WHERE f.uid=? AND f.bid=b.id)) AND (t.booked BETWEEN ? AND ? OR t.state IN ('active','reserved')) ORDER BY t.id DESC`,
            [
              id,
              admin,
              id,
              req.query.calendar === "1" ? begin - 2 * 86400000 : begin,
              req.query.calendar === "1" ? end + 2 * 86400000 : end,
            ],
          );
      const manager = report && (admin || u.kind === "owner");
      const team =
        u.role === "staff"
          ? await run(
              db,
              "SELECT f.bid,u.id,u.name,h.desk FROM staff f JOIN users u ON u.id=f.uid LEFT JOIN shifts h ON h.bid=f.bid AND h.uid=f.uid WHERE EXISTS(SELECT 1 FROM staff z WHERE z.bid=f.bid AND z.uid=?)",
              [id],
            )
          : admin || u.kind === "owner"
            ? await run(
                db,
                "SELECT f.bid,u.id,u.name,u.email,h.desk,h.resting,p.disabled FROM staff f JOIN users u ON f.uid=u.id JOIN businesses b ON b.id=f.bid LEFT JOIN shifts h ON h.uid=f.uid AND h.bid=f.bid LEFT JOIN preferences p ON p.uid=f.uid WHERE b.owner=? OR ?",
                [id, admin],
              )
            : [];
      const requests = manager
        ? await run(
            db,
            "SELECT r.*,s.bid,s.id sid,b.name business FROM swap_requests r JOIN tickets t ON t.id=r.sender JOIN services s ON s.id=t.sid JOIN businesses b ON b.id=s.bid WHERE b.owner=? OR ? ORDER BY r.id DESC LIMIT 500",
            [id, admin],
          )
        : [];
      let summary;
      if (admin && report) {
        await run(
          db,
          "INSERT INTO branch_counts SELECT CURRENT_DATE,COUNT(*) FROM businesses WHERE status='approved' ON DUPLICATE KEY UPDATE active_count=VALUES(active_count)",
        );
        summary = {
          counts: await run(
            db,
            "SELECT DATE_FORMAT(day_key,'%Y-%m-%d') dayKey,active_count n FROM branch_counts ORDER BY day_key DESC LIMIT 30",
          ),
          cash: (
            await one(
              db,
              "SELECT COALESCE(SUM(COALESCE((SELECT (i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id),0))/100 FROM invoices i WHERE i.token=tickets.id),fee)),0) total FROM tickets WHERE paid=1 AND NOT EXISTS(SELECT 1 FROM services s JOIN branch_currency bc ON bc.bid=s.bid WHERE s.id=tickets.sid AND bc.currency<>'INR')",
            )
          ).total,
        };
      }
      const permissions = {};
      if (u.kind === "owner" && report) {
        for (const branch of await run(
          db,
          `SELECT b.id,p.terms FROM businesses b
          LEFT JOIN (SELECT bid,MAX(id) latest_id FROM subscriptions GROUP BY bid) latest ON latest.bid=b.id
          LEFT JOIN subscriptions sub ON sub.id=latest.latest_id
          LEFT JOIN plans p ON p.name=IF(sub.expires<=?,'Free',b.plan)
          WHERE b.owner=?`,
          [Date.now(), id],
        )) {
          const plan = branch.terms || {};
          permissions[branch.id] = {
            analytics: plan.analytics !== false,
            exports: plan.exports !== false,
          };
        }
      }
      res.json({
        permissions,
        summary,
        team,
        requests,
        logins,
        history,
        inbox,
        unread: (
          await one(
            db,
            "SELECT COUNT(*) n FROM notifications WHERE uid=? AND seen=0",
            [id],
          )
        ).n,
        complaints,
        swaps,
        users,
        activity,
        rows,
        begin,
        end,
        sessions: await personal(
          "SELECT expires FROM sessions WHERE uid=? AND expires>UNIX_TIMESTAMP()*1000",
        ),
      });
    },
  );
  app.get("/api/receipt/:id", async (req, res) => {
    const t = await one(
      db,
      `SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,t.*,s.name service,b.name business,b.owner,b.id bid FROM tickets t JOIN services s ON t.sid=s.id JOIN businesses b ON b.id=s.bid WHERE t.id=?`,
      [num(+req.params.id)],
    );
    check(
      t &&
        (t.uid === req.user.id ||
          (await rights(db, req.user, { owner: t.owner, id: t.bid })).staff),
    );
    const invoice = await one(
      db,
      "SELECT i.*,p.method,p.stamp FROM invoices i LEFT JOIN payments p ON p.invoice=i.id WHERE i.token=?",
      [t.id],
    );
    const code = t.state === "active" ? await qr.toBuffer(t.pin) : null;
    res
      .type("application/pdf")
      .set("Content-Disposition", "inline; filename=A" + t.id + ".pdf");
    const doc = new PDF({ size: "A5" });
    const label = require("./pdf")(doc, req.query.lang);
    doc.pipe(res);
    if (invoice) {
      const a = invoice.snapshot,
        code = a.currency || "INR";
      const money = (n) => (n / 100).toFixed(2);
      const date = (n) =>
        new Date(n).toLocaleString("en-IN", { timeZone: a.tz });
      if (a.logo?.startsWith("data:image/")) {
        try {
          doc.image(Buffer.from(a.logo.split(",")[1], "base64"), 310, 48, {
            fit: [50, 50],
          });
        } catch {}
      }
      doc
        .fontSize(19)
        .text(label("Invoice") + " #" + invoice.id + " / A" + t.id)
        .moveDown()
        .fontSize(12)
        .text(a.business)
        .text(date(invoice.issued) + " " + a.tz)
        .text(label("Customer") + ": " + a.customer)
        .moveDown()
        .text(
          a.service + " x " + a.quantity + " @ " + code + " " + money(a.unit),
        )
        .text(label("Subtotal") + ": " + money(a.subtotal))
        .text(label("Discount") + ": " + money(a.discount))
        .text(label("Tax") + " (" + a.rate / 100 + "%): " + money(a.tax))
        .moveDown()
        .text(label("Total") + " " + code + " " + money(invoice.total))
        .text(
          invoice.method
            ? label("Paid by") +
                " " +
                invoice.method +
                " / " +
                date(invoice.stamp)
            : label("Outstanding"),
        );
      const credits = await run(
        db,
        "SELECT * FROM credits WHERE invoice=? ORDER BY id",
        [invoice.id],
      );
      let net = invoice.total;
      for (const note of credits) {
        net -= note.amount;
        doc
          .text(
            label(note.kind) +
              " #" +
              note.id +
              " / " +
              date(note.stamp) +
              " / - " +
              code +
              " " +
              money(note.amount),
          )
          .text(note.reason);
      }
      if (credits.length)
        doc.text(label("Net") + " " + code + " " + money(net));
      return doc.end();
    }
    doc
      .fontSize(20)
      .text(
        "QueueSwap   /   " +
          label(t.paid ? "Legacy payment receipt" : "Token receipt"),
      )
      .moveDown()
      .fontSize(34)
      .text("A" + t.id)
      .fontSize(14)
      .text(t.business + " / " + t.service)
      .text(
        new Date(t.slot || t.booked).toLocaleString(
          req.query.lang === "hi" ? "hi-IN" : "en-IN",
          { timeZone: "UTC" },
        ) + " UTC",
      )
      .text(label(t.state) + "   " + t.currency + " " + t.fee);
    if (code) doc.image(code, { width: 160 });
    doc.end();
  });
  app.get("/api/qr/:id", async (req, res) => {
    const id = num(+req.params.id);
    check(
      await one(
        db,
        "SELECT id FROM businesses WHERE id=? AND status='approved'",
        [id],
      ),
    );
    res
      .type("png")
      .send(
        await qr.toBuffer(
          req.protocol + "://" + req.get("host") + "/?branch=" + id,
        ),
      );
  });
};
