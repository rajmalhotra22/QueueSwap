import { Text } from "../context/Language";
import { IndianRupee, Ticket, Clock3, CheckCircle2 } from "lucide-react";
import {
  Stat,
  Title,
  Queues,
  Plot,
  Heatmap,
  group,
  series,
  total,
  day,
} from "../components/Board";
export default function OwnerDashboard({
  lang,
  go,
  branches,
  rows,
  services,
  team,
  select,
  visits,
  reviews,
}) {
  const unit = branches.length === 1 ? branches[0].currency : "INR";
  const financial = rows.filter((r) => r.currency === unit);
  const today = rows.filter((r) => r.booked >= day(0)),
    done = rows.filter((r) => r.state === "done"),
    ratings = rows.filter((r) => r.stars);
  const stats = [
    [
      IndianRupee,
      "Revenue today · " + unit,
      total(
        today.filter((r) => r.currency === unit),
        "revenue",
      ),
      "Cash · bookings today",
    ],
    [Ticket, "Bookings today", today.length, "All channels"],
    [
      Clock3,
      "Waiting",
      rows.filter((r) => r.state === "active" && !r.called).length,
      "Currently in line",
    ],
    [
      CheckCircle2,
      "Completed",
      done.filter((r) => r.closed >= day(0)).length,
      "Services today",
    ],
  ];
  const branch = branches.length === 1 ? branches[0] : null;
  return (
    <>
      <Title tag="BUSINESS OWNER / TODAY" actions={select}>
        {lang ? "आज का संचालन" : "Operations today"}
      </Title>
      <section className="line profileBar">
        <div>
          <h3>{branch?.name || branches.length + " branches"}</h3>
          <small>
            {branch
              ? [branch.area, branch.status, branch.plan].join(" · ")
              : "Business portfolio"}
          </small>
        </div>
        <div>
          <strong>
            {team.filter((t) => !t.disabled && !t.resting).length}
          </strong>{" "}
          <Text>Available staff</Text>
        </div>
        <div>
          <strong>
            {
              new Set(
                services
                  .filter((s) => s.opened && s.status === "approved")
                  .map((s) => s.bid + ":" + s.desk),
              ).size
            }
          </strong>{" "}
          <Text>Open counters</Text>
        </div>
        <div>
          <strong>
            {ratings.length
              ? (total(ratings, "stars") / ratings.length).toFixed(1)
              : "—"}
          </strong>{" "}
          <Text>{"/ 5 satisfaction"}</Text>
        </div>
        <button
          onClick={() => (branch ? go("Manage", branch.id) : go("Businesses"))}
        >
          <Text>{branch ? "Manage" : "Branches"}</Text>
        </button>
      </section>
      <div className="stats">
        {stats.map(([icon, label, value, delta], index) => (
          <Stat
            key={label}
            {...{
              icon,
              label,
              value,
              delta,
              index,
              currency: unit,
              money: !index,
            }}
          />
        ))}
      </div>
      <Queues services={services} go={go} brief />
      <div className="split">
        <Plot
          title={"Revenue by booking date · " + unit}
          data={series(financial, "revenue")}
        />
        <Plot
          title="Service mix"
          type="pie"
          data={group(rows, (r) => r.service)}
        />
      </div>
      <div className="split">
        <Plot
          title="Completed by employee"
          type="bar"
          data={group(
            done,
            (r) => team.find((t) => t.id === r.employee)?.name || "Other",
          )}
        />
        <Heatmap rows={rows} />
      </div>
      {visits}
      {reviews}
    </>
  );
}
