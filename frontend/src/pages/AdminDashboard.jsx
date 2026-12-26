import { Text } from "../context/Language";
import { useState } from "react";
import { Users, Building2, Ticket, Wallet } from "lucide-react";
import {
  Stat,
  Title,
  Plot,
  Queues,
  Feed,
  Heatmap,
  Blank,
  day,
  date,
  series,
  group,
} from "../components/Board";
function compare(now, then, period = "yesterday") {
  const diff = now - then;
  return (
    (diff > 0 ? "+" : "") +
    (then ? Math.round((100 * diff) / then) + "%" : diff + " net") +
    " vs " +
    period
  );
}
export default function AdminDashboard({ w, services, branches, go, lang }) {
  const [days, set] = useState(14);
  const rows = w.rows,
    customers = w.users.filter((u) => u.kind === "customer" && !u.team);
  const daily = series(rows, null, 30),
    revenue = series(
      rows.filter((r) => r.currency === "INR"),
      "revenue",
      30,
    );
  const active = branches.filter((b) => b.status === "approved").length;
  const history = w.summary?.counts || [],
    prior = history.find((x) => x.dayKey === date(day(1)));
  const counts = Array.from(
    { length: 15 },
    (_, i) => customers.filter((x) => x.created < day(13 - i)).length,
  );
  const rank = group(rows, (r) => r.business).slice(0, 5);
  const stats = [
    [
      Users,
      lang ? "कुल ग्राहक" : "Total customers",
      customers.length,
      compare(customers.length, counts.at(-8), "7 days ago"),
      counts,
    ],
    [
      Building2,
      lang ? "सक्रिय व्यवसाय" : "Active businesses",
      active,
      prior
        ? compare(active, prior.n)
        : "Daily baseline · " + history.length + " snapshot(s)",
      history.map((x) => x.n).reverse(),
    ],
    [
      Ticket,
      lang ? "आज के टोकन" : "Today’s tokens",
      daily.at(-1).value,
      compare(daily.at(-1).value, daily.at(-2).value),
      daily.map((x) => x.value),
    ],
    [
      Wallet,
      lang ? "कुल आय · INR" : "Total revenue · INR",
      Number(w.summary?.cash || 0),
      compare(
        revenue.slice(-7).reduce((a, x) => a + x.value, 0),
        revenue.slice(-14, -7).reduce((a, x) => a + x.value, 0),
        "prior 7d · booking date",
      ),
      revenue.slice(-14).map((x) => x.value),
    ],
  ];
  return (
    <>
      <Title tag="SUPER ADMIN / OVERVIEW" actions={<StatusDate />}>
        {lang ? "प्लैटफ़ॉर्म अवलोकन" : "Platform overview"}
      </Title>
      <div className="stats">
        {stats.map(([icon, label, value, delta, points], i) => (
          <Stat
            key={label}
            {...{ icon, label, value, delta, points, index: i, money: i === 3 }}
          />
        ))}
      </div>
      <div className="split">
        <Plot
          title="Booking trend"
          tools={
            <select
              aria-label="Booking period"
              value={days}
              onChange={(e) => set(+e.target.value)}
            >
              {[7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  <Text>{"Last"}</Text> {n} <Text>{"days"}</Text>
                </option>
              ))}
            </select>
          }
          data={daily.slice(-days)}
        />
        <Plot
          title="Token status"
          type="pie"
          data={group(rows, (r) => r.state)}
        />
      </div>
      <div className="split">
        <Queues services={services} go={go} brief />
        <Feed w={w} go={go} />
      </div>
      <div className="thirds">
        <Plot title="Revenue · ₹" data={revenue.slice(-14)} />
        <Heatmap rows={rows} />
        <section>
          <h3>
            <Text>Top businesses</Text>
          </h3>
          <p>
            <Text>{"Bookings · 30 days"}</Text>
          </p>
          {!rank.length && <Blank />}
          {rank.map((x, i) => (
            <div className="line rank" key={x.name}>
              <span>
                {i + 1}　{x.name}
              </span>
              <strong>{x.value}</strong>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
function StatusDate() {
  return (
    <span className="today">
      {new Date().toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "long",
        year: "numeric",
      })}
    </span>
  );
}
