import { totals } from "../utils/money";
import { ui } from "../context/Language";
import Ledger from "../components/Ledger";
import { Text, notice } from "../context/Language";
import Control from "../components/Control";
import {
  Calendar,
  Summary,
  Counters,
  Schedule,
} from "../components/Operations";
import React, { useState } from "react";
import AdminDashboard from "./AdminDashboard";
import OwnerDashboard from "./OwnerDashboard";
import StaffDashboard from "./StaffDashboard";
import CustomerDashboard from "./CustomerDashboard";
import {
  Title,
  Table,
  Plot,
  Heatmap,
  Queues,
  Status,
  cash,
  group,
  series,
  stamp,
} from "../components/Board";
import { Receipt } from "../components/Tools";
export default function Workspace(props) {
  const { role, page, title, home, w, go, act } = props;
  const [branch, pick] = useState(0),
    [filter, change] = useState(""),
    [category, selectCategory] = useState("");
  React.useEffect(() => change(""), [page]);
  const admin = role === "admin",
    customer = role === "customer",
    staff = role === "staff",
    owner = role === "owner";
  const authorized = home.businesses.filter(
    (b) =>
      admin ||
      (owner
        ? b.owner === home.u.id
        : staff
          ? b.team
          : b.status === "approved"),
  );
  const selected = authorized.some((b) => b.id === branch) ? branch : 0;
  const branches = authorized.filter((b) => !selected || b.id === selected);
  const includes = (r) => branches.some((b) => b.id === r.bid);
  const services = home.services.filter(includes).map((s) => {
    const b = branches.find((b) => b.id === s.bid);
    return {
      ...s,
      business: b.name,
      area: b.area,
      category: b.category,
      assigned: b.assigned,
      available:
        !!s.opened &&
        s.waiting < (b.capacity ?? 300) &&
        b.available &&
        home.counters.some(
          (c) =>
            c.sid === s.id &&
            c.mode === "open" &&
            !c.resting &&
            c.occupancy < c.capacity,
        ),
      status: b.status,
      latitude: b.latitude,
      longitude: b.longitude,
    };
  });
  const rows = (customer ? home.mine : w.rows).filter(
      (r) => customer || includes(r),
    ),
    team = w.team.filter(includes);
  const select = (
    <select
      aria-label="Branch"
      value={selected}
      onChange={(e) => pick(+e.target.value)}
    >
      <option value={0}>
        <Text>{"All branches"}</Text>
      </option>
      {authorized.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name} · {b.area}
        </option>
      ))}
    </select>
  );
  const open = (r) =>
    services.some((s) => s.id === r.sid && s.status === "approved") ? (
      <button onClick={() => go("Queue", r.sid)}>
        <Text>{"Open queue"}</Text>
      </button>
    ) : (
      <Status>
        <Text>Unavailable</Text>
      </Status>
    );
  const visits = (
    <Table
      title="Upcoming appointments"
      rows={rows
        .filter((r) => r.state === "reserved")
        .sort((a, b) => a.slot - b.slot)}
      columns={["Arrival", "Token", "Branch", "Service", "Actions"]}
      render={(r) => [
        stamp(r.slot),
        "A" + r.id,
        r.business,
        r.service,
        open(r),
      ]}
    />
  );
  const reviews = (
    <Table
      title="Customer feedback"
      remote="Reviews"
      refresh={home}
      params={"bid=" + selected}
      rows={rows.filter((x) => x.stars)}
      columns={["Branch", "Service", "Rating", "Review", "Date"]}
      render={(x) => [
        x.business,
        x.service,
        x.stars + " / 5",
        x.review,
        stamp(x.closed),
      ]}
    />
  );
  const swaps = (
    <Table
      title="Swap requests"
      // The workspace already establishes an empty personal history. Avoid
      // queuing a role-specific fetch while a customer is promoted to staff.
      remote={customer && page === "Dashboard" && !w.swaps.length ? null : "Swaps"}
      refresh={home}
      params={"bid=" + selected}
      rows={customer ? w.swaps : w.requests.filter(includes)}
      columns={["From", "To", "Deadline", "Status", ""]}
      render={(x) => {
        const sid =
          x.sid ||
          home.mine.find((r) => [x.sender, x.recipient].includes(r.id))?.sid;
        return [
          "A" + x.sender,
          "A" + x.recipient,
          stamp(x.expires),
          <Status>{x.outcome}</Status>,
          sid && x.outcome === "pending" ? open({ sid }) : null,
        ];
      }}
    />
  );
  const ctx = {
    ...props,
    branches,
    services,
    team,
    rows,
    visits,
    reviews,
    swaps,
    select,
  };
  if (
    staff &&
    ["Dashboard", "Counter", "Live", "Walk", "Scanner"].includes(page)
  )
    return (
      <>
        <StaffDashboard {...ctx} />
        {page === "Dashboard" && <Summary {...ctx} />}
      </>
    );
  if (page === "Dashboard") {
    if (admin)
      return (
        <>
          <AdminDashboard {...ctx} />
          <Summary {...ctx} />
        </>
      );
    if (customer) return <CustomerDashboard {...ctx} />;
    return (
      <>
        <OwnerDashboard {...ctx} />
        <Summary {...ctx} />
      </>
    );
  }
  const header = (
    <Title
      tag={customer ? "MY VISITS" : staff ? "SERVICE DESK" : "MANAGEMENT"}
      actions={
        !customer && !["People", "Audit", "Inbox"].includes(page)
          ? select
          : null
      }
    >
      {title}
    </Title>
  );
  const unit = branches.length === 1 ? branches[0].currency : "INR";
  const archive = rows.filter((r) => !staff || r.employee === home.u.id);
  const manage = (b) => (
    <button onClick={() => go("Manage", b.id)}>
      <Text>{"Manage"}</Text>
    </button>
  );
  const members =
    page === "People"
      ? w.users.filter((x) => x.kind === "customer" && !x.team)
      : team;
  const business = (r) => authorized.find((b) => b.id === r.bid)?.name;
  const filtered = rows.filter((x) =>
    page === "Tokens"
      ? !customer || x.state === "active"
      : page === "Invoices"
        ? x.paid
        : page === "History"
          ? x.employee === home.u.id && x.state === "done"
          : x.state === "done",
  );
  const tools = (
    <select
      aria-label={ui("Status")}
      value={filter}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">
        <Text>{"All states"}</Text>
      </option>
      {[...new Set(filtered.map((x) => x.state))].map((x) => (
        <option key={x} value={x}>
          <Text>{x}</Text>
        </option>
      ))}
    </select>
  );
  return (
    <>
      {header}
      {(page === "Invoices" || page === "Revenue") && (admin || owner) && (
        <Ledger key={selected} {...ctx} />
      )}
      {["Plans", "Business", "Saved"].includes(page) && <Control {...ctx} />}
      {["Tokens", "History", "Invoices", "Appointments", "Revenue"].includes(
        page,
      ) && (
        <button onClick={() => window.dispatchEvent(new Event("qs-records"))}>
          {props.lang ? "विज़िट छाँटें और निर्यात करें" : "Filter & export visits"}
        </button>
      )}
      {page === "Performance" &&
        branches
          .filter((b) => b.manager)
          .map((b) => (
            <section key={b.id}>
              <h3>
                {b.name} <Text>{"· Branch manager"}</Text>
              </h3>
              <Schedule b={b} act={act} />
              <Counters {...{ home, b, act }} />
            </section>
          ))}
      {page === "Live" && <Queues services={services} go={go} />}
      {page === "Inbox" && (
        <Table
          title="Notification centre"
          remote="Inbox"
          refresh={home}
          rows={[]}
          params={"category=" + category}
          tools={
            <>
              <select
                aria-label="Notification filter"
                value={category}
                onChange={(e) => selectCategory(e.target.value)}
              >
                <option value="">
                  <Text>{"All"}</Text>
                </option>
                {[
                  "Unread",
                  "Queue",
                  "Swap",
                  "Appointment",
                  "Billing",
                  "Rewards",
                  "Subscription",
                  "Announcement",
                ].map((c) => (
                  <option key={c} value={c}>
                    <Text>{c}</Text>
                  </option>
                ))}
              </select>
              <button onClick={() => act("read")}>
                <Text>Mark all read</Text>
              </button>
            </>
          }
          columns={["Date", "Category", "Message", "Actions"]}
          render={(x) => [
            stamp(x.stamp),
            <Text>{x.category}</Text>,
            notice(x.message, props.lang),
            <div className="actions">
              {!x.seen && (
                <button onClick={() => act("read", { id: x.id })}>
                  <Text>Read</Text>
                </button>
              )}
              <button
                onClick={() =>
                  confirm(ui("Delete this notification?")) &&
                  act("dismiss", { id: x.id })
                }
              >
                <Text>Delete</Text>
              </button>
            </div>,
          ]}
        />
      )}
      {page === "Appointments" && <Calendar {...ctx} />}
      {page === "Counters" &&
        branches.map((b) => <Counters key={b.id} {...{ home, b, act }} />)}
      {page === "Swaps" && swaps}
      {page === "Reviews" && reviews}
      {page === "Audit" && (
        <Table
          title="Recent activity"
          remote="Audit"
          refresh={home}
          rows={[]}
          columns={["Timestamp", "Actor", "Action", "Branch", "Token"]}
          render={(r) => [
            stamp(r.stamp),
            r.actor || "System",
            r.action,
            r.branch || "—",
            r.token ? "A" + r.token : "—",
          ]}
        />
      )}
      {page === "Saved" && (
        <Table
          title="Saved places"
          rows={branches.filter((x) => home.favourites.includes(x.id))}
          columns={["Business", "Area", "Services", ""]}
          render={(b) => [
            b.name,
            b.area,
            <div className="actions">
              {services
                .filter((s) => s.bid === b.id)
                .map((s) => (
                  <button key={s.id} onClick={() => go("Queue", s.id)}>
                    {s.name}
                  </button>
                ))}
            </div>,
            <button onClick={() => act("save", { bid: b.id, saved: false })}>
              <Text>{"Remove"}</Text>
            </button>,
          ]}
          tools={
            <button onClick={() => go("Explore")}>
              <Text>{"Explore businesses"}</Text>
            </button>
          }
        />
      )}
      {["Team", "People"].includes(page) && (
        <>
          <Table
            title={page === "Team" ? "Branch staff" : "Registered customers"}
            remote={page}
            params={"bid=" + selected}
            refresh={home}
            rows={members.map((x) => ({
              ...x,
              uid: x.id,
              id: x.id + "-" + (x.bid || 0),
            }))}
            columns={[
              "Name",
              "Email",
              page === "People" ? "Last login" : "Branch / desk",
              "Status",
              "Actions",
            ]}
            render={(x) => [
              x.name,
              x.email,
              page === "People"
                ? stamp(x.last_login)
                : business(x) + " · " + (x.desk || "Unassigned"),
              <Status>
                {x.disabled ? "Suspended" : x.resting ? "Break" : "Active"}
              </Status>,
              <div className="actions">
                {admin && (
                  <button
                    onClick={() =>
                      confirm(ui("Change access for") + " " + x.name + "?") &&
                      act("suspend", {
                        id: x.uid ?? x.id,
                        disabled: !x.disabled,
                      })
                    }
                  >
                    <Text>{x.disabled ? "Restore" : "Suspend"}</Text>
                  </button>
                )}
                {x.bid && manage(authorized.find((b) => b.id === x.bid))}
              </div>,
            ]}
          />
          {page === "Team" && (
            <Table
              title="Assignments & invitations"
              rows={branches}
              columns={["Branch", "Team members", ""]}
              render={(b) => [
                b.name,
                team.filter((t) => t.bid === b.id).length,
                manage(b),
              ]}
            />
          )}
        </>
      )}
      {["Business", "Plans"].includes(page) && (
        <Table
          title={admin ? "Branch plans" : "Business profiles"}
          rows={branches}
          tools={
            <button onClick={() => go("Businesses")}>
              <Text>{"Manage branches"}</Text>
            </button>
          }
          columns={["Name", "Area", "Status", "Plan", "Action"]}
          render={(b) => [
            b.name,
            b.area,
            <Status>{b.status}</Status>,
            b.plan,
            admin ? (
              <button
                onClick={() =>
                  confirm(ui("Change subscription for") + " " + b.name + "?") &&
                  act("plan", {
                    bid: b.id,
                    plan: b.plan === "Free" ? "Pro" : "Free",
                  })
                }
              >
                <Text>{"Switch to"}</Text> {b.plan === "Free" ? "Pro" : "Free"}
              </button>
            ) : (
              manage(b)
            ),
          ]}
        />
      )}
      {["Services", "Counters", "Walk"].includes(page) && (
        <>
          <Table
            title={page === "Walk" ? "Select a walk-in desk" : title}
            rows={
              page === "Counters"
                ? services.flatMap((s) =>
                    home.counters
                      .filter((c) => c.sid === s.id && c.mode !== "archived")
                      .map((c) => ({
                        ...s,
                        desk: c.name,
                        opened: s.opened && c.mode === "open" && !c.resting,
                      })),
                  )
                : services
            }
            columns={[
              "Branch",
              "Service",
              "Counter",
              page === "Counters" ? "Assigned staff" : "Price",
              "Duration",
              "Bookings",
              "Actions",
            ]}
            render={(s) => [
              s.business,
              s.name,
              s.desk,
              page === "Counters"
                ? team
                    .filter((t) => t.bid === s.bid && t.desk === s.desk)
                    .map((t) => t.name)
                    .join(", ") || "Unassigned"
                : cash(s.price, s.currency),
              s.minutes + " min",
              <Status>{s.opened ? "Open" : "Paused"}</Status>,
              <div className="actions">
                {s.status === "approved" && (
                  <button onClick={() => go("Queue", s.id)}>
                    <Text>{"Open desk"}</Text>
                  </button>
                )}
                {page !== "Walk" &&
                  manage(branches.find((b) => b.id === s.bid))}
              </div>,
            ]}
          />
          {page !== "Walk" && (
            <Table
              title="Add or edit a service and counter"
              rows={branches}
              columns={["Branch", "Action"]}
              render={(b) => [b.name, manage(b)]}
            />
          )}
          {page === "Walk" && (
            <Table
              remote="Walk"
              params={"bid=" + selected}
              refresh={home}
              title="Walk-in history"
              rows={rows.filter((r) => r.walkin)}
              columns={["Token", "Branch", "Service", "Status", "Ticket"]}
              render={(r) => [
                "A" + r.id,
                r.business,
                r.service,
                r.state,
                <Receipt {...r} />,
              ]}
            />
          )}
        </>
      )}
      {["Analytics", "Performance"].includes(page) && (
        <>
          <div className="pair">
            <Plot
              title={staff ? "My completed visits" : "Bookings"}
              data={series(archive, null, 30)}
            />
            <Plot
              title="Service distribution"
              type="pie"
              data={group(archive, (r) => r.service)}
            />
            <Heatmap rows={archive} />
            <Plot
              type="bar"
              title="By counter"
              data={group(archive, (r) => r.counter)}
            />
          </div>
        </>
      )}
      {page === "Revenue" && (
        <div className="split">
          <Plot
            title={"Net payments by booking date · " + unit}
            data={series(
              rows.filter((r) => r.currency === unit),
              "revenue",
              30,
            )}
          />
          <section>
            <h3>
              <Text>{"Net payments · 30 days"}</Text>
            </h3>
            <h2>{totals(rows, (r) => r.revenue)}</h2>
            <p>
              {filtered.filter((x) => !x.paid).length}{" "}
              <Text>{"completed visits awaiting payment"}</Text>
            </p>
          </section>
        </div>
      )}
      {["Tokens", "History", "Revenue", "Invoices"].includes(page) && (
        <Table
          title={title}
          tools={tools}
          remote={page}
          refresh={home}
          params={new URLSearchParams({
            bid: selected,
            status: filter,
          }).toString()}
          rows={filtered.filter((x) => !filter || x.state === filter)}
          columns={[
            "Token",
            "Business",
            "Service",
            "Date",
            "Status",
            "Fee",
            "Actions",
          ]}
          render={(x) => [
            "A" + x.id,
            x.business,
            x.service,
            stamp(x.booked),
            <Status>{x.state}</Status>,
            cash(
              x.invoiceTotal == null ? x.fee : x.invoiceTotal / 100,
              x.currency,
            ),
            <div className="actions">
              {["active", "reserved"].includes(x.state) && open(x)}
              {page === "Revenue" && !x.paid && x.invoiceTotal == null && (
                <button
                  onClick={() =>
                    confirm(
                      "Record " +
                        cash(x.fee, x.currency) +
                        " received for A" +
                        x.id +
                        "?",
                    ) && act("paid", { id: x.id, bid: x.bid, sid: x.sid })
                  }
                >
                  <Text>{"Record cash"}</Text>
                </button>
              )}
              {page === "Revenue" && !x.paid && <Billing x={x} act={act} />}
              <Receipt {...x} />
            </div>,
          ]}
        />
      )}
    </>
  );
}

function Billing({ x, act }) {
  const issued = x.invoiceTotal != null;
  return (
    <details>
      <summary>
        {issued
          ? ui("Outstanding") + " " + cash(x.invoiceTotal / 100, x.currency)
          : ui("Issue invoice")}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          if (
            confirm(
              issued
                ? ui("Record receipt of") +
                    " " +
                    cash(x.invoiceTotal / 100, x.currency) +
                    " by " +
                    f.method +
                    "?"
                : ui("Finalize this invoice?"),
            )
          )
            act(issued ? "paid" : "issue", {
              id: x.id,
              bid: x.bid,
              sid: x.sid,
              ...(issued
                ? { expected: x.invoiceTotal, method: f.method }
                : {
                    quantity: +f.quantity,
                    discount: +f.discount,
                    tax: +f.tax,
                    voucher: +f.voucher,
                  }),
            });
        }}
      >
        {issued ? (
          <select name="method" aria-label={ui("Payment method")}>
            {["Cash", "UPI", "Card", "Other"].map((m) => (
              <option key={m} value={m}>
                <Text>{m}</Text>
              </option>
            ))}
          </select>
        ) : (
          <>
            <label>
              <Text>Quantity</Text>
              <input
                name="quantity"
                type="number"
                required
                min="1"
                max="100"
                defaultValue="1"
              />
            </label>
            <label>
              <Text>Discount (minor units)</Text>
              <input name="discount" type="number" min="0" defaultValue="0" />
            </label>
            <label>
              <Text>{"Voucher # (optional)"}</Text>
              <input type="number" min="1" name="voucher" />
            </label>
            <label>
              <Text>{"Tax (100 = 1%)"}</Text>
              <input
                name="tax"
                type="number"
                min="0"
                max="10000"
                defaultValue="0"
              />
            </label>
          </>
        )}
        <button>
          <Text>{issued ? "Record payment" : "Finalize invoice"}</Text>
        </button>
      </form>
    </details>
  );
}
