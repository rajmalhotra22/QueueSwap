const pagination = require("./pagination");
const { boundary, rulesFor } = require("./hours");
function register({ app, run, one, num, check, transaction }) {
  app.get("/api/ledger/:bid", async (req, res) => {
    const bid = num(+req.params.bid),
      u = req.user,
      page = num(+(req.query.page || 1)),
      q = req.query.q || "",
      status = req.query.status || "";
    check(
      typeof q === "string" &&
        q.length <= 80 &&
        ["", "paid", "outstanding", "refund"].includes(status),
      "Invalid filter",
      400,
    );
    res.json(
      await transaction(async (c) => {
        const branch = await one(
          c,
          "SELECT COALESCE((SELECT currency FROM branch_currency WHERE bid=b.id),'INR') currency,b.owner,g.rules FROM businesses b LEFT JOIN schedules g ON g.bid=b.id WHERE b.id=?",
          [bid],
        );
        check(branch && (branch.owner === u.id || u.kind === "admin"));
        const tz = rulesFor(branch).tz,
          start = boundary(Date.now(), tz);
        const source = ` FROM invoices i JOIN tickets t ON t.id=i.token JOIN services s ON s.id=t.sid LEFT JOIN payments p ON p.invoice=i.id WHERE s.bid=?`;
        const filters =
          source +
          " AND CONCAT_WS(' ',i.id,CONCAT('A',i.token),i.snapshot->>'$.customer',i.snapshot->>'$.service',p.method) LIKE ?" +
          (status === "paid"
            ? " AND p.invoice IS NOT NULL"
            : status === "outstanding"
              ? " AND p.invoice IS NULL"
              : status === "refund"
                ? " AND EXISTS(SELECT 1 FROM credits WHERE invoice=i.id AND kind='refund')"
                : "");
        const args = [bid, "%" + q + "%"];
        const { total } = await one(c, "SELECT COUNT(*) total" + filters, args);
        const rows = await run(
          c,
          "SELECT i.id,i.token,i.issued,i.total,i.snapshot->>'$.customer' customer,i.snapshot->>'$.service' service,p.method,p.stamp" +
            filters +
            " ORDER BY i.id DESC" +
            pagination(10, (page - 1) * 10),
          args,
        );
        const credits = await run(
          c,
          "SELECT * FROM credits WHERE invoice IN (" +
            rows
              .map(() => "?")
              .join(",")
              .concat(rows.length ? "" : "NULL") +
            ") ORDER BY id",
          rows.map((x) => x.id),
        );
        for (const row of rows)
          row.credits = credits.filter((x) => x.invoice === row.id);
        const { collected } = await one(
          c,
          "SELECT COALESCE(SUM(i.total-COALESCE((SELECT SUM(amount) FROM credits WHERE invoice=i.id AND kind='adjustment'),0)),0) collected" +
            source +
            " AND p.stamp>=?",
          [bid, start],
        );
        const { refunded } = await one(
          c,
          "SELECT COALESCE(SUM(d.amount),0) refunded FROM credits d JOIN invoices i ON i.id=d.invoice JOIN tickets t ON t.id=i.token JOIN services s ON s.id=t.sid WHERE s.bid=? AND d.stamp>=? AND d.kind='refund'",
          [bid, start],
        );
        return {
          currency: branch.currency,
          rows,
          total,
          tz,
          collected,
          refunded,
        };
      }),
    );
  });
}
async function credit({ first, sql, u, id, bid, x, num, text, check, notify }) {
  const row = await first(
    "SELECT COALESCE(i.snapshot->>'$.currency','INR') currency,i.id,i.total,t.paid,t.uid FROM invoices i JOIN tickets t ON t.id=i.token JOIN services s ON s.id=t.sid WHERE t.id=? AND s.bid=? FOR UPDATE",
    num(id),
    bid,
  );
  check(row);
  const { used } = await first(
    "SELECT COALESCE(SUM(amount),0) used FROM credits WHERE invoice=?",
    row.id,
  );
  const amount = num(x.amount, 1, row.total - Number(used));
  const kind = row.paid ? "refund" : "adjustment";
  check(x.kind === kind, "Payment status changed", 409);
  const doc = await sql(
    "INSERT INTO credits(invoice,actor,stamp,amount,reason,kind,reference) VALUES(?,?,?,?,?,?,?)",
    row.id,
    u.id,
    Date.now(),
    amount,
    text(x.reason, 180),
    kind,
    text(x.reference),
  );
  await notify(
    row.uid,
    "Invoice #" +
      row.id +
      " · " +
      kind +
      " #" +
      doc.insertId +
      " · " +
      row.currency +
      " " +
      (amount / 100).toFixed(2),
  );
}
module.exports = { register, credit };
