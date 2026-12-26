module.exports = async function seed(c) {
  const sql = async (q, ...a) => (await c.execute(q, a))[0];
  const admin = (await sql("SELECT id FROM users WHERE kind='admin'"))[0].id;
  const ids = { admin };
  if (!(await sql("SELECT id FROM businesses LIMIT 1")).length) {
    const pass = await require("bcrypt").hash(
      require("crypto").randomUUID(),
      11,
    );
    for (let i = 1; i <= 125; i++)
      await sql(
        "INSERT INTO users(name,email,pass,kind) VALUES(?,?,?,?)",
        (i <= 5 ? "Owner " : i <= 25 ? "Staff " : "Customer ") + i,
        "sample" + i + "@example.invalid",
        pass,
        i <= 5 ? "owner" : "customer",
      );
    const names = [
      "Willow Salon",
      "Cedar Clinic",
      "Union Bank",
      "Pulse Diagnostics",
      "Metro Motors",
      "Citizen Centre",
      "Olive Kitchen",
      "Pixel Repair",
      "North Dental",
      "Lotus Spa",
    ];
    for (let j = 0; j < 10; j++) {
      const bid = (
        await sql(
          "INSERT INTO businesses(owner,name,area,status) VALUES(?,?,?,?)",
          2 + (j % 5),
          names[j],
          ["Indirapuram", "Noida", "Vasundhara"][j % 3],
          j === 9 ? "pending" : "approved",
        )
      ).insertId;
      await sql(
        "INSERT INTO settings(bid,category,opening,closing,capacity,grace,swaps,holiday) VALUES(?,?,0,1440,100,3,1,-1)",
        bid,
        [
          "Salon",
          "Clinic",
          "Bank",
          "Diagnostic centre",
          "Vehicle service centre",
          "Government office",
          "Restaurant",
          "Mobile repair shop",
          "Clinic",
          "Salon",
        ][j],
      );
      await sql(
        "INSERT INTO staff VALUES(?,?),(?,?)",
        bid,
        7 + j * 2,
        bid,
        8 + j * 2,
      );
      const sid = (
        await sql(
          "INSERT INTO services(bid,name,minutes,price,desk) VALUES(?, ?,10,?,'Desk 01')",
          bid,
          [
            "Haircut",
            "Consultation",
            "Account services",
            "Blood test",
            "Inspection",
            "Verification",
            "Table",
            "Repair",
            "Cleaning",
            "Styling",
          ][j],
          150 + j * 50,
        )
      ).insertId;
      for (let day = 1; day <= 30; day++) {
        let first;
        for (let i = 0; i < 10 + ((day + j) % 9); i++) {
          const date = new Date();
          date.setDate(date.getDate() - day);
          date.setHours(9 + Math.floor(i / 2), (i % 2) * 8, 0, 0);
          const at = +date,
            called = at + (5 + ((i * 3 + day) % 25)) * 60000,
            state =
              i === 5 && day % 2 ? "missed" : i === 3 ? "cancelled" : "done",
            done = state === "done";
          const token = (
            await sql(
              "INSERT INTO tickets(sid,uid,name,seq,state,arrived,booked,slot,called,closed,fee,paid,stars,review,swapped) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
              sid,
              i === 9 ? null : 27 + ((i + day + j) % 100),
              "Sample visit",
              i,
              state,
              +done,
              at,
              i === 2 ? at : null,
              called,
              called + 600000,
              150 + j * 50,
              +done,
              i === 4 ? 4 : null,
              i === 4 ? "Helpful team" : null,
              +(i < 2 && day % 2 === 0),
            )
          ).insertId;
          if (!i) first = token;
          if (i === 1)
            await sql(
              "INSERT INTO swap_requests(sender,recipient,expires,outcome) VALUES(?,?,?,?)",
              first,
              token,
              called,
              day % 2 ? "decline" : "accept",
            );
          if (done)
            await sql(
              "INSERT INTO audit(uid,bid,sid,action,token,stamp) VALUES(?,?,?,'finish',?,?)",
              7 + j * 2 + (i % 2),
              bid,
              sid,
              token,
              called + 600000,
            );
        }
      }
    }
  }
  for (const [role, n] of Object.entries({ owner: 1, staff: 6, customer: 26 }))
    ids[role] = (
      await sql(
        "SELECT id FROM users WHERE email=?",
        "sample" + n + "@example.invalid",
      )
    )[0].id;
  return ids;
};
