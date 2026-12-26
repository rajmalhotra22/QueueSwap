import { money as formatMoney } from "../utils/money";
import { useData } from "./Operations";
import { Text, ui } from "../context/Language";
import React, { useState, useEffect } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Tooltip,
  CartesianGrid,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";
import { Search, ArrowUpRight, Inbox } from "lucide-react";
import { motion, animate } from "framer-motion";
export { money as cash } from "../utils/money";
export const date = (n) => new Date(n).toLocaleDateString("sv-SE");
export const stamp = (n) =>
  n
    ? new Date(n).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  d.setHours(0, 0, 0, 0);
  return +d;
};
export const total = (rows, key) =>
  rows.reduce((v, r) => v + Number(r[key] || 0), 0);
export const group = (rows, label, value = () => 1) => {
  const buckets = new Map();
  for (const x of rows) {
    const k = label(x);
    buckets.set(k, (buckets.get(k) || 0) + Number(value(x)));
  }
  return [...buckets]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
};
export function series(rows, key, days = 14) {
  const map = new Map();
  for (const r of rows) {
    const k = date(r.booked);
    map.set(k, (map.get(k) || 0) + (key ? Number(r[key]) : 1));
  }
  return Array.from({ length: days }, (_, i) => {
    const d = day(days - i - 1);
    return {
      name: new Date(d).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      }),
      value: map.get(date(d)) || 0,
    };
  });
}
export const Status = ({ children }) => (
  <span className={"stamp " + String(children).toLowerCase()}>
    <Text>{children}</Text>
  </span>
);
export const Blank = ({ children }) => (
  <div className="blank">
    <Inbox />
    <Text>{children || "No records yet"}</Text>
  </div>
);
export function Title({ children, tag, actions }) {
  return (
    <div className="line boardTitle">
      <div>
        <small>{tag}</small>
        <h1>{children}</h1>
      </div>
      <div className="actions">{actions}</div>
    </div>
  );
}
export function Table({
  title,
  columns,
  rows,
  render,
  empty,
  tools,
  remote,
  refresh,
  params = "",
  limit = 7,
  quiet = false,
}) {
  const [query, find] = useState(""),
    [page, set] = useState(0);
  const result = useData(
    remote
      ? "list/" +
          remote +
          "?page=" +
          (page + 1) +
          "&q=" +
          encodeURIComponent(query) +
          "&" +
          params
      : null,
    refresh,
    150,
  );
  useEffect(() => {
    if (remote) set(0);
  }, [remote, params]);
  useEffect(() => {
    if (result.data && page > 0 && !result.data.rows.length)
      set(Math.max(0, Math.ceil(result.data.total / 10) - 1));
  }, [page, result.data]);
  if (remote) limit = 10;
  const data = remote
    ? result.data?.rows || []
    : query
      ? rows.filter((r) =>
          Object.values(r)
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
      : rows;
  const size = remote ? result.data?.total || 0 : data.length;
  const max = Math.max(0, Math.ceil(size / limit) - 1),
    index = Math.min(max, page);
  return (
    <section className="ledger">
      <div className="line">
        <h3>
          <Text>{title}</Text>
        </h3>
        {tools}
        {!quiet && (
          <label className="quick">
            <Search />
            <input
              aria-label={ui("Search") + " " + ui(title)}
              placeholder={ui("Filter records")}
              maxLength={100}
              value={query}
              onChange={(e) => {
                find(e.target.value);
                set(0);
              }}
            />
          </label>
        )}
      </div>
      {remote && !result.data ? (
        <p role="status">{result.error || "…"}</p>
      ) : !data.length ? (
        <Blank>{query ? "No matching records" : empty}</Blank>
      ) : (
        <div className="wrapTable">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>
                    <Text>{c}</Text>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(remote
                ? data
                : data.slice(index * limit, (index + 1) * limit)
              ).map((r, i) => (
                <tr key={r.id ?? i}>
                  {render(r).map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {max > 0 && (
        <div className="line pages">
          <small>
            {index * limit + 1}–{Math.min((index + 1) * limit, size)}{" "}
            <Text>{"of"}</Text> {size}
          </small>
          <div>
            <button disabled={!index} onClick={() => set(index - 1)}>
              <Text>Previous</Text>
            </button>{" "}
            <button disabled={index === max} onClick={() => set(index + 1)}>
              <Text>Next</Text>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
const palette = [
  "#0d9488",
  "#6366f1",
  "#f59e0b",
  "#ef6470",
  "#387adc",
  "#94a3b8",
];
export function Stat({
  icon: Icon,
  label,
  value,
  delta,
  points = [],
  money = false,
  currency = "INR",
  index = 0,
}) {
  const [count, set] = useState(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      set(value);
      return;
    }
    const control = animate(0, +value, {
      duration: 0.46,
      onUpdate: (v) => set(Math.round(v)),
    });
    return () => control.stop();
  }, [value]);
  const max = Math.max(...points),
    min = Math.min(...points);
  return (
    <motion.section
      className="stat"
      style={{ "--ink": palette[index] }}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div>
        <i>
          <Icon />
        </i>
        <Text>{label}</Text>
      </div>
      <strong>
        {money
          ? formatMoney(count, currency)
          : Number(count).toLocaleString("en-IN")}
      </strong>
      {points.length > 1 && (
        <svg
          viewBox="0 0 96 30"
          preserveAspectRatio="none"
          aria-label={ui("Recent trend")}
        >
          <polyline
            fill="none"
            stroke="currentColor"
            strokeLinejoin="round"
            strokeWidth="2.6"
            points={points
              .map((p, i) =>
                [
                  (i * 96) / (points.length - 1),
                  27 - (24 * (p - min)) / (max - min || 1),
                ].join(","),
              )
              .join(" ")}
          />
        </svg>
      )}
      <small>
        <Text>{delta}</Text>
      </small>
    </motion.section>
  );
}
export function Plot({ title, data, type = "area", tools }) {
  const id = React.useId().replaceAll(":", "");
  const pie = type === "pie",
    bars = type === "bar",
    Chart = bars ? BarChart : AreaChart;
  const tip = (
    <Tooltip
      contentStyle={{
        background: "#0f172a",
        color: "white",
        border: "none",
        borderRadius: 10,
      }}
      itemStyle={{ color: "white" }}
    />
  );
  return (
    <section className="plot">
      <div className="line">
        <h3>
          <Text>{title}</Text>
        </h3>
        {tools}
      </div>
      {!data.some((x) => x.value) ? (
        <Blank>
          <Text>{"No activity recorded"}</Text>
        </Blank>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={pie ? 170 : 215}>
            {pie ? (
              <PieChart>
                <Pie
                  animationDuration={440}
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={53}
                  outerRadius={74}
                  paddingAngle={2}
                >
                  {data.map((x, i) => (
                    <Cell key={i} fill={palette[i % 6]} />
                  ))}
                </Pie>
                {tip}
              </PieChart>
            ) : (
              <Chart
                data={data}
                margin={{ top: 16, right: 18, left: -10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="#14b8a6" stopOpacity=".32" />
                    <stop offset="1" stopColor="#14b8a6" stopOpacity=".01" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 4"
                  stroke="#94a3b844"
                />
                <XAxis
                  dataKey="name"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={20}
                />
                <YAxis
                  fontSize={11}
                  axisLine={false}
                  tickLine={false}
                  width={58}
                  allowDecimals={false}
                />
                {tip}
                {bars ? (
                  <Bar
                    dataKey="value"
                    name={title}
                    fill="#6366f1"
                    radius={[5, 5, 0, 0]}
                  />
                ) : (
                  <Area
                    animationDuration={440}
                    dataKey="value"
                    type="monotone"
                    name={title}
                    stroke="#0d9488"
                    strokeWidth={3}
                    fill={"url(#" + id + ")"}
                  />
                )}
              </Chart>
            )}
          </ResponsiveContainer>
          {pie && (
            <div className="legend">
              {data.map((x, i) => (
                <span key={x.name}>
                  <i style={{ background: palette[i % 6] }} />
                  {x.name} <strong>{x.value}</strong>
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
export function Heatmap({ rows }) {
  const bins = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of rows) {
    const d = new Date(r.booked);
    bins[(d.getDay() + 6) % 7][d.getHours()]++;
  }
  const max = Math.max(1, ...bins.flat());
  return (
    <section>
      <h3>
        <Text>Peak hours</Text>
      </h3>
      <p>
        <Text>{"Bookings by local hour · 30 days"}</Text>
      </p>
      <div className="heat">
        {bins.map((b, i) => (
          <div key={i}>
            <small>
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}
            </small>
            {b.map((n, h) => (
              <span
                title={h + ":00 · " + n + " bookings"}
                key={h}
                style={{
                  background: n
                    ? "rgba(13,148,136," + (0.22 + (0.78 * n) / max) + ")"
                    : "#94a3b825",
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="line hours">
        00 <span>06</span>
        <span>12</span>
        <span>18</span>23
      </div>
    </section>
  );
}
export function Queues({ services, go, brief = false, title = "Live queues" }) {
  const sorted = [...services]
    .filter((s) => s.status === "approved")
    .sort((a, b) => b.waiting - a.waiting);
  return (
    <Table
      title={title}
      rows={sorted}
      quiet={brief}
      limit={brief ? 4 : 10}
      columns={[
        "Branch / service",
        "Counter",
        "In line",
        "Est. wait",
        "Status",
        "",
      ]}
      empty="No approved queues yet"
      render={(s) => [
        <>
          <strong>{s.business}</strong>
          <small>{s.name}</small>
        </>,
        s.desk,
        s.waiting,
        s.minutes * s.waiting + " min",
        <Status>{s.opened ? "Open" : "Paused"}</Status>,
        <button aria-label={"Open " + s.name} onClick={() => go("Queue", s.id)}>
          <ArrowUpRight />
        </button>,
      ]}
    />
  );
}
export function Feed({ w, go }) {
  return (
    <section>
      <div className="line">
        <h3>
          <Text>Recent activity</Text>
        </h3>
        <button className="link" onClick={() => go("Audit")}>
          <Text>View all</Text>
        </button>
      </div>
      {!w.activity.length && <Blank />}
      {w.activity.slice(0, 5).map((a) => (
        <div key={a.id} className="feed">
          <i />
          <div>
            <strong>
              {w.users.find((x) => x.id === a.uid)?.name || "System"} ·{" "}
              {a.action}
            </strong>
            <small>
              {stamp(a.stamp)} {a.token ? " · A" + a.token : ""}
            </small>
          </div>
        </div>
      ))}
    </section>
  );
}
