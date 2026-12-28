import { totals } from "../utils/money";
import { Text, Hindi, translate } from "../context/Language";
import { useData } from "../components/Operations";
import { LineChart, Line, AreaChart, Area, Legend } from "recharts";
import { exportExcel, exportTable } from "../utils/excel";
import React, { useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const colors = [
  "#0d9488",
  "#6366f1",
  "#f59e0b",
  "#ef4444",
  "#38bdf8",
  "#64748b",
];
function Chart({ title, items, pie }) {
  const data = Object.entries(items)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => ({ name, value }));
  return (
    <section>
      <dl className="sr-only">
        {data.map(({ name, value }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3>
        <Text>{title}</Text>
      </h3>
      {!data.length ? (
        <p>
          <Text>{"No records for this period."}</Text>
        </p>
      ) : (
        <ResponsiveContainer width="100%" height={195}>
          {pie ? (
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                innerRadius={45}
                outerRadius={70}
              >
                {data.map((e, i) => (
                  <Cell key={e.name} fill={colors[i % 6]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          ) : (
            <BarChart data={data}>
              <XAxis dataKey="name" fontSize={11} />
              <YAxis width={40} fontSize={11} />
              <Tooltip />
              <Bar dataKey="value" fill="#0d9488" radius={[5, 5, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      )}
      {pie &&
        data.map((d, i) => (
          <span key={d.name} style={{ color: colors[i % 6] }}>
            {d.name} {d.value}　
          </span>
        ))}
    </section>
  );
}
function group(rows, key, value = () => 1) {
  const map = new Map();
  for (const row of rows) {
    const k = key(row);
    map.set(k, (map.get(k) || 0) + Number(value(row)));
  }
  return Object.fromEntries(map);
}
const avg = (rows, fn) =>
  rows.length
    ? (rows.reduce((n, r) => n + fn(r), 0) / rows.length).toFixed(1)
    : "—";
function download(rows) {
  const csv = exportTable(rows)
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^[=+@\-\t\r]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv" }));
  a.download = "QueueSwap.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export default function Insights({ home, w, range, setRange }) {
  const [bid, branch] = useState("");
  const { u, businesses } = home,
    admin = u.kind === "admin",
    staff = businesses.some((b) => b.team);
  const list = businesses.filter(
    (b) =>
      admin || (b.owner === u.id && w.permissions?.[b.id]?.analytics !== false),
  );
  const exporting = list
    .filter((b) => !bid || b.id === +bid)
    .every((b) => w.permissions?.[b.id]?.exports !== false);
  const allowed = new Set(list.map((b) => b.id));
  const selected = w.rows.filter(
    (r) => allowed.has(r.bid) && (!bid || r.bid === +bid),
  );
  const zones = new Map(list.map((b) => [b.id, b.rules.tz]));
  // Reuse the same branch-local calendar across every chart in this render.
  const clocks = new Map();
  const now = Date.now();
  for (const timeZone of new Set(zones.values())) {
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone });
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit" });
    clocks.set(timeZone, { date, hour, today: date.format(now) });
  }
  const clock = (r) => clocks.get(zones.get(r.bid));
  const dates = new Map();
  const day = (r) => {
    if (!dates.has(r)) dates.set(r, clock(r).date.format(new Date(r.booked)));
    return dates.get(r);
  };
  const rows = selected.filter((r) => {
    const end = range.date || clock(r).today;
    const diff = (Date.parse(end) - Date.parse(day(r))) / 86400000;
    return diff >= 0 && diff < range.days;
  });
  const unit = list.find((b) => b.id === +bid)?.currency || "INR";
  const count = (s) => rows.filter((r) => r.state === s).length,
    done = rows.filter((r) => r.state === "done"),
    sum = (k) => rows.reduce((a, r) => a + Number(r[k]), 0);
  const live = selected.filter((r) => r.state === "active"),
    appointments = selected
      .filter((r) => r.state === "reserved")
      .sort((a, b) => a.slot - b.slot);
  const cards = {
    ...(admin
      ? {
          Customers: w.users.filter((x) => x.kind === "customer" && !x.team)
            .length,
          Businesses: list.length,
          Approved: list.filter((b) => b.status === "approved").length,
          Pending: list.filter((b) => b.status === "pending").length,
          Staff: w.users.filter((x) => x.team).length,
        }
      : {}),
    "Tokens today": rows.filter((r) => day(r) === clock(r).today).length,
    "Active queues": home.services.filter(
      (s) => allowed.has(s.bid) && (!bid || s.bid === +bid) && s.waiting,
    ).length,
    Waiting: live.filter((r) => !r.called).length,
    "At counter": live.filter((r) => r.called).length,
    Completed: done.length,
    Cancelled: count("cancelled"),
    Missed: count("missed"),
    "No-show rate": rows.length
      ? ((100 * count("missed")) / rows.length).toFixed(1) + "%"
      : "—",
    "Walk-ins": sum("walkin"),
    Swaps: sum("accepted"),
    "Avg wait · min": avg(
      done.filter((r) => r.called),
      (r) => Math.max(0, r.called - (r.slot || r.booked)) / 60000,
    ),
    "Avg service · min": avg(
      done.filter((r) => r.started && r.closed > r.started),
      (r) => (r.closed - r.started) / 60000,
    ),
    "Rating / 5": avg(
      done.filter((r) => r.stars),
      (r) => r.stars,
    ),
    "Net payments": totals(rows, (r) => r.revenue),
  };

  const week = (r) => {
    const dt = new Date(day(r));
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    return dt.toISOString().slice(0, 10);
  };
  const monthly = (r) => day(r).slice(0, 7);
  return (
    <>
      <div className="line title">
        <div>
          <small>
            <Text>
              {admin ? "SUPER ADMIN" : staff ? "STAFF" : "BUSINESS OWNER"}
            </Text>
          </small>
          <h1>
            <Text>{"Reports & exports"}</Text>
          </h1>
        </div>
        <button disabled={!exporting} onClick={() => print()}>
          <Text>Print / PDF</Text>
        </button>
      </div>
      <div className="flex flex-wrap gap-3 items-center mb-5">
        <select
          aria-label="Branch"
          value={bid}
          onChange={(e) => branch(e.target.value)}
        >
          <option value="">
            <Text>{"All branches"}</Text>
          </option>
          {list.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Period"
          value={range.days}
          onChange={(e) => setRange({ ...range, days: +e.target.value })}
        >
          {[1, 7, 30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n} <Text>{"days"}</Text>
            </option>
          ))}
        </select>
        <label>
          <Text>{"Through"}</Text>{" "}
          <input
            type="date"
            value={range.date}
            onChange={(e) => setRange({ ...range, date: e.target.value })}
          />
        </label>
        <button
          disabled={!rows.length || !exporting}
          onClick={() => download(rows)}
        >
          <Text>{"Export CSV"}</Text>
        </button>
        <button
          disabled={!rows.length || !exporting}
          onClick={() => exportExcel(rows)}
        >
          <Text>{"Excel XML"}</Text>
        </button>
      </div>
      <Trends
        key={bid}
        home={home}
        list={list.filter((b) => !bid || b.id === +bid)}
      />
      <section>
        <h3>
          <Text>{"Period summary"}</Text>
        </h3>
        <dl className="summaryList">
          {Object.entries(cards).map(([k, v]) => (
            <div key={k}>
              <dt>
                <Text>{k}</Text>
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>{" "}
      <div className="grid my-5">
        <Chart title="Tokens by day" items={group(rows, day)} />
        <Chart
          title={"Net payments by booking day · " + unit}
          items={group(
            rows.filter((r) => r.currency === unit),
            day,
            (r) => r.revenue,
          )}
        />
        <Chart
          title="Peak hours"
          items={group(rows, (r) => clock(r).hour.format(new Date(r.booked)))}
        />
        <Chart title="Token status" pie items={group(rows, (r) => r.state)} />
        <Chart title="Weekly visits" items={group(rows, week)} />
        <Chart title="Monthly visits" items={group(rows, monthly)} />
        <Chart
          title="Completed by service"
          items={group(done, (r) => r.service)}
        />
        <Chart
          title="Swaps"
          items={{ Accepted: sum("accepted"), Rejected: sum("rejected") }}
        />
        <Chart
          title="Completed by staff ID"
          items={group(done, (r) => r.employee || "Unassigned")}
        />
        <Chart
          title="Completed by counter"
          items={group(done, (r) => r.counter)}
        />
        <Chart
          title="Branches by category"
          pie
          items={group(list, (b) => b.category || "Other")}
        />
        <Chart
          title="Visits by branch"
          items={group(rows, (r) => r.business)}
        />
      </div>
      <section>
        <h3>
          <Text>{"Repeat no-shows by customer ID"}</Text>
        </h3>
        {Object.entries(
          group(
            rows.filter((r) => r.customer && r.state === "missed"),
            (r) => r.customer,
          ),
        )
          .filter(([, n]) => n > 1)
          .map(([id, n]) => (
            <p key={id}>
              #{id} · {n} <Text>{"missed visits"}</Text>
            </p>
          ))}
        <small>
          <Text>
            {
              "Only customers with multiple missed visits in this period appear here."
            }
          </Text>
        </small>
      </section>
      <section>
        <h3>
          <Text>{"Appointment agenda"}</Text>
        </h3>
        {!appointments.length && (
          <p>
            <Text>{"No upcoming appointments"}</Text>
          </p>
        )}
        {appointments.map((r) => (
          <p key={r.id}>
            {new Date(r.slot).toLocaleString(undefined, {
              timeZone: zones.get(r.bid),
            })}{" "}
            · {r.business} · {r.service} · A{r.id}
          </p>
        ))}
      </section>
    </>
  );
}
function Trends({ list, home }) {
  const hi = React.useContext(Hindi);
  const [search, filter] = useState("");
  const [bid, pick] = useState(""),
    b = list.find((x) => x.id === +bid) || list[0];
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: b?.rules?.tz,
  });
  const day = (date, n) =>
    new Date(Date.parse(date) - n * 86400000).toISOString().slice(0, 10);
  const [from, start] = useState(day(today, 29)),
    [to, end] = useState(today);
  const { data, error } = useData(
    b && from && to ? "trends/" + b.id + "?from=" + from + "&to=" + to : null,
    home,
  );
  if (!b) return null;
  const rows = data
    ? Object.entries(data.metrics).map(([metric, current]) => ({
        metric,
        current,
        previous: data.previous[metric],
      }))
    : [];
  return (
    <section className="trends">
      <h3>
        <Text>{"Branch comparison ·"}</Text> {b.name}
      </h3>
      <p>
        <Text>{"Booking dates in"}</Text> {b.rules.tz}{" "}
        <Text>{"· previous equal period · customers exclude walk-ins"}</Text>
      </p>
      <div className="opRow">
        {list.length > 8 && (
          <label>
            <Text>Filter branches</Text>
            <input
              type="search"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
        )}
        <select
          aria-label={translate("Comparison branch", hi)}
          value={b.id}
          onChange={(e) => pick(e.target.value)}
        >
          {list
            .filter(
              (x) =>
                x.id === b.id ||
                x.name.toLowerCase().includes(search.trim().toLowerCase()),
            )
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
        <label>
          <Text>From</Text>{" "}
          <input
            type="date"
            value={from}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          <Text>Through</Text>{" "}
          <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
        {[1, 7, 30, 365].map((n) => (
          <button
            key={n}
            onClick={() => {
              start(day(today, n - 1));
              end(today);
            }}
          >
            {n}d
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>…</p>
      ) : (
        <>
          {data.exports && (
            <div className="opRow">
              <button onClick={() => download(rows)}>
                <Text>Comparison CSV</Text>
              </button>
              <button onClick={() => exportExcel(rows)}>
                <Text>Comparison Excel</Text>
              </button>
              <a
                href={
                  "/api/trends/" +
                  b.id +
                  "?from=" +
                  from +
                  "&to=" +
                  to +
                  "&pdf=1" +
                  (hi ? "&lang=hi" : "")
                }
              >
                <Text>{"Download PDF"}</Text>
              </a>
              <button onClick={() => window.print()}>
                <Text>Print / PDF</Text>
              </button>
            </div>
          )}
          {data.days.length > 0 && (
            <ResponsiveContainer width="100%" height={210}>
              <AreaChart data={data.days}>
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Area dataKey="revenue" stroke="#0d9488" fill="#0d948844" />
              </AreaChart>
            </ResponsiveContainer>
          )}
          {data.days.length > 0 && (
            <>
              <div className="pair">
                <div>
                  <h4>
                    <Text>Tokens by day</Text>
                  </h4>
                  <ResponsiveContainer width="100%" height={210}>
                    <LineChart data={data.days}>
                      <XAxis dataKey="date" />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Line dataKey="tokens" stroke="#0d9488" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div>
                  <h4>
                    <Text>Visit comparison</Text>
                  </h4>
                  <ResponsiveContainer width="100%" height={210}>
                    <BarChart
                      data={rows.filter((x) =>
                        ["Tokens", "Completed", "Cancelled", "Missed"].includes(
                          x.metric,
                        ),
                      )}
                    >
                      <XAxis dataKey="metric" fontSize={10} />
                      <YAxis />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="previous" fill="#64748b" />
                      <Bar dataKey="current" fill="#0d9488" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <h4>
                <Text>Peak hours</Text> · {data.tz}
              </h4>
              <div className="heat">
                {data.heat.map((counts, i) => (
                  <div key={i}>
                    <small>
                      {new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString(
                        document.documentElement.lang,
                        { weekday: "short", timeZone: "UTC" },
                      )}
                    </small>
                    {counts.map((n, h) => (
                      <span
                        key={h}
                        title={h + ":00 · " + n}
                        aria-label={h + ":00 · " + n}
                        tabIndex={n ? 0 : -1}
                        style={{
                          background:
                            "rgba(13,148,136," +
                            (0.09 +
                              (0.91 * n) / Math.max(1, ...data.heat.flat())) +
                            ")",
                        }}
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div className="pair">
                <Chart title="Completed by staff ID" items={data.staff} />
                <Chart
                  title="Previous completions by staff ID"
                  items={data.previousStaff}
                />
                <Chart
                  title="Net payments by service"
                  items={Object.fromEntries(
                    data.services.map((x) => [x.name, x.paise / 100]),
                  )}
                />
              </div>
              {!!data.counters.length && (
                <div className="wrapTable">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Counter",
                          "Completed",
                          "Measured visits",
                          "Busy minutes",
                          "Previous busy minutes",
                        ].map((k) => (
                          <th key={k}>
                            <Text>{k}</Text>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.counters.map((x) => (
                        <tr key={x.name}>
                          <td>{x.name}</td>
                          <td>{x.completed}</td>
                          <td>{x.measured}</td>
                          <td>{x.measured ? x.minutes.toFixed(1) : "—"}</td>
                          <td>{x.previousMinutes?.toFixed(1) ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          {!!data.availability?.length && (
            <section>
              <h4>
                <Text>Counter availability</Text>
              </h4>
              <p>
                <Text>
                  Open mode excluding staff breaks, over recorded calendar time
                </Text>
              </p>
              {data.availability.map((d) => (
                <p key={d.name}>
                  {d.name} · {d.percent}% · {(d.observed / 60000).toFixed(1)}{" "}
                  <Text>observed minutes</Text>
                </p>
              ))}
            </section>
          )}
          <div className="wrapTable">
            <table>
              <thead>
                <tr>
                  <th>
                    <Text>Metric</Text>
                  </th>
                  <th>
                    <Text>Current</Text>
                  </th>
                  <th>
                    <Text>Previous</Text>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.metric}>
                    <td>
                      <Text>{r.metric}</Text>
                    </td>
                    <td>{r.current ?? "—"}</td>
                    <td>{r.previous ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
