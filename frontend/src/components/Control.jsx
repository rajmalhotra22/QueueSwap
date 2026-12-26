import { money, totals } from "../utils/money";
import { exportExcel } from "../utils/excel";
import { ui } from "../context/Language";
import { useState } from "react";
import { useData } from "./Operations";
import { Table, stamp } from "./Board";
import { Text } from "../context/Language";
function Editor({ title, values, submit, children, literal = false }) {
  const [busy, setBusy] = useState(false);
  return (
    <details>
      <summary>{literal ? title : <Text>{title}</Text>}</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          const fields = Object.fromEntries(
            Object.entries(values).map(([k, v]) => [
              k,
              typeof v === "boolean"
                ? form.has(k)
                : typeof v === "number"
                  ? Number(form.get(k))
                  : form.get(k),
            ]),
          );
          setBusy(true);
          try {
            await submit(fields, form);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="opRow">
          {Object.entries(values)
            .filter(([k]) => k !== "logo")
            .map(([k, v]) => (
              <label key={k}>
                <Text>{k}</Text>
                {k === "currency" ? (
                  <select name={k} defaultValue={v}>
                    {["INR", "USD", "EUR", "GBP", "AED"].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                ) : typeof v === "boolean" ? (
                  <input type="checkbox" name={k} defaultChecked={v} />
                ) : typeof v === "number" ? (
                  <input
                    type="number"
                    required
                    min={k === "amount" ? -1000000 : 0}
                    name={k}
                    defaultValue={v}
                  />
                ) : (
                  <input name={k} defaultValue={v} required={k === "name"} />
                )}
              </label>
            ))}
          {children}
          <button disabled={busy} className="primary">
            <Text>{busy ? "Working…" : "Save"}</Text>
          </button>
        </div>
      </form>
    </details>
  );
}
export default function Control({ home, act, page, w }) {
  const { data, error } = useData("control?paged=1", home);
  const [choice, set] = useState(0);
  if (!data) return <section role="status">{error || "…"}</section>;
  const { branches, plans, settings, orgs, rewards } = data;
  const b = branches.find((v) => v.id === choice) || branches[0],
    r = b?.rules || {};
  if (page === "Saved") {
    const balances = new Map(
      Object.entries(data.balances).map(([k, v]) => [+k, v]),
    );
    return (
      <section>
        <h3>
          <Text>Rewards</Text>
        </h3>
        {Array.from(balances, ([bid, points]) => {
          const row = rewards.find((x) => x.bid === bid);
          return (
            <p key={bid}>
              {row.name} · {points} <Text>{"pts ·"}</Text>{" "}
              {ui(
                points >= (row.gold ?? 500)
                  ? "Gold"
                  : points >= (row.silver ?? 100)
                    ? "Silver"
                    : "Member",
              )}{" "}
              {row.cost > 0 && (
                <button
                  disabled={points < row.cost}
                  onClick={() =>
                    confirm(
                      document.documentElement.lang === "hi"
                        ? row.cost + " अंक खर्च करें?"
                        : "Spend " + row.cost + " points?",
                    ) && act("redeem", { bid })
                  }
                >
                  <Text>{"Redeem"}</Text> {row.cost}
                </button>
              )}
            </p>
          );
        })}
        <Table
          title="Missed visits"
          remote="MissedVisits"
          refresh={home}
          rows={[]}
          columns={["Token", "Branch", "Date", "Review"]}
          render={(t) => [
            "A" + t.id,
            t.name,
            stamp(t.closed),
            t.resolution ? (
              ui("Overridden")
            ) : t.reason ? (
              ui("Requested")
            ) : (
              <button
                onClick={() => {
                  const reason = prompt(ui("Reason for review"));
                  if (reason)
                    act("appeal", { id: t.id, bid: t.bid, sid: t.sid, reason });
                }}
              >
                <Text>{"Request review"}</Text>
              </button>
            ),
          ]}
        />
        {data.hasVouchers && (
          <Table
            title="Discount vouchers"
            remote="Vouchers"
            refresh={home}
            rows={[]}
            columns={["Voucher", "Branch", "Discount", "Expiry", "Status"]}
            render={(t) => [
              "#" + t.id,
              t.name,
              money(t.amount / 100, t.currency),
              stamp(t.expires),
              t.invoice
                ? ui("Used")
                : t.expires <= Date.now()
                  ? ui("Expired")
                  : ui("Available"),
            ]}
          />
        )}
        <Table
          title="Points history"
          remote="Points"
          refresh={home}
          rows={[]}
          columns={["Date", "Branch", "Points", "Reason", "Expiry"]}
          render={(t) => [
            stamp(t.stamp),
            t.name,
            t.points,
            t.reason,
            t.pointExpiry ? stamp(t.pointExpiry) : "—",
          ]}
        />
      </section>
    );
  }
  return (
    <section className="control">
      <h3>
        <Text>{settings ? "Platform settings" : "Organization"}</Text>
      </h3>
      {settings ? (
        <>
          <Editor
            title="Platform settings"
            values={settings}
            submit={(v, f) => {
              if (!confirm(ui("Update platform settings?"))) return;
              const file = f.get("picture");
              if (!file.size)
                return act("platform", {
                  ...v,
                  logo: f.has("clear") ? "" : settings.logo,
                });
              if (file.size > 125000)
                return alert(ui("Use a logo under 125 KB"));
              const reader = new FileReader();
              reader.onload = () =>
                act("platform", { ...v, logo: reader.result });
              reader.readAsDataURL(file);
            }}
          >
            <label>
              <Text>{"Platform logo"}</Text>
              <input
                type="file"
                name="picture"
                accept="image/png,image/jpeg,image/webp"
              />
            </label>
            <label>
              <Text>{"Clear logo"}</Text>
              <input type="checkbox" name="clear" />
            </label>
          </Editor>
          <p>
            <Text>
              {
                "Language en or hi · IANA timezone or blank for server time · defaults apply to new accounts and branches. First through repeated are cooldowns in minutes."
              }
            </Text>
          </p>
          <Table
            title="Settings history"
            remote="SettingsHistory"
            refresh={home}
            rows={[]}
            columns={["Date", "Admin", "Platform", "Maintenance"]}
            render={(c) => [
              stamp(c.stamp),
              c.name,
              c.platformName,
              c.maintenance,
            ]}
          />
          <h4>
            <Text>
              {"Plan definitions · prices in INR, zero limits are unlimited"}
            </Text>
          </h4>
          {[...plans, {}].map((p) => (
            <Editor
              key={p.name || "new"}
              literal={!!p.name}
              title={p.name || "New plan"}
              values={{
                ...(!p.name ? { name: "" } : {}),
                monthly: 0,
                yearly: 0,
                trial: 0,
                branches: 0,
                analytics: true,
                exports: true,
                rewards: true,
                services: p.name === "Free" ? 5 : 0,
                counters: 0,
                staff: 0,
                daily: 0,
                ...p.terms,
                archived: !!p.archived,
              }}
              submit={(v) =>
                act("definition", { ...v, name: p.name || v.name })
              }
            />
          ))}
        </>
      ) : (
        [...orgs, {}].map((o) => (
          <Editor
            key={o.id || 0}
            literal={!!o.name}
            title={o.name || "New organization"}
            values={{ name: o.name || "" }}
            submit={async (v, f) => {
              const file = f.get("logo");
              if (!file.size) return act("organization", { ...v, org: o.id });
              if (file.size > 125000)
                return alert(ui("Use a logo under 125 KB"));
              const reader = new FileReader();
              reader.onload = () =>
                act("organization", { ...v, org: o.id, logo: reader.result });
              reader.readAsDataURL(file);
            }}
          >
            {o.logo && <img width="64" src={o.logo} alt="" />}
            <label>
              <Text>{"Logo"}</Text>
              <input
                type="file"
                name="logo"
                accept="image/png,image/jpeg,image/webp"
              />
            </label>
          </Editor>
        ))
      )}
      {b && (
        <div key={b.id}>
          <label>
            <Text>{"Branch"}</Text>
            <select value={b.id} onChange={(e) => set(+e.target.value)}>
              {branches.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            {b.plan} {b.expires ? stamp(b.expires) : ""}
          </p>
          {settings ? (
            <Editor
              title="Assign plan"
              values={{}}
              submit={(_, f) =>
                act("plan", {
                  bid: b.id,
                  plan: f.get("plan"),
                  trial: f.has("trial"),
                  expires: f.get("expires")
                    ? new Date(f.get("expires")).getTime()
                    : null,
                })
              }
            >
              <select name="plan" aria-label="Plan" defaultValue={b.plan}>
                {plans
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.name}>{p.name}</option>
                  ))}
              </select>
              <label>
                <Text>{"Use trial duration"}</Text>
                <input type="checkbox" name="trial" />
              </label>
              <label>
                <Text>{"Expiry (local)"}</Text>
                <input type="datetime-local" name="expires" />
              </label>
            </Editor>
          ) : (
            orgs.length > 0 && (
              <Editor
                title="Assign organization"
                values={{}}
                submit={(_, f) =>
                  act("link", { bid: b.id, org: +f.get("org") })
                }
              >
                <select
                  aria-label="Organization"
                  name="org"
                  defaultValue={b.org}
                >
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </Editor>
            )
          )}
          {!settings && (
            <Editor
              title="Request plan change"
              values={{}}
              submit={(_, f) =>
                act("requestPlan", { bid: b.id, plan: f.get("plan") })
              }
            >
              <select name="plan" aria-label="Requested plan">
                {plans
                  .filter((p) => p.name !== b.plan)
                  .map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name} · ₹{p.terms.monthly || 0}
                      <Text>{"/mo"}</Text>
                    </option>
                  ))}
              </select>
            </Editor>
          )}
          {settings && (
            <Editor
              title="Adjust customer points"
              values={{ customer: 0, amount: 0, reason: "" }}
              submit={(v) =>
                confirm(
                  document.documentElement.lang === "hi"
                    ? "ग्राहक " + v.customer + " के अंक बदलें?"
                    : "Apply adjustment to customer " + v.customer + "?",
                ) && act("adjustPoints", { ...v, bid: b.id })
              }
            />
          )}
          <details>
            <summary>
              <Text>{"Branch managers"}</Text>
            </summary>
            <p>
              <Text>
                {
                  "Managers can edit schedules and counters from Staff Performance."
                }
              </Text>
            </p>
            {data.staff
              .filter((x) => x.bid === b.id)
              .map((x) => (
                <p key={x.uid}>
                  {x.name}{" "}
                  <button
                    onClick={() =>
                      act("manager", {
                        bid: b.id,
                        uid: x.uid,
                        enabled: !x.manager,
                      })
                    }
                  >
                    {ui(x.manager ? "Remove manager" : "Make manager")}
                  </button>
                </p>
              ))}
          </details>
          <Editor
            key={"announce" + b.id}
            title="Announcement to customers who saved this branch"
            values={{ message: "", reference: "" }}
            submit={(v) =>
              confirm(ui("Publish this announcement?")) &&
              act("announce", { ...v, bid: b.id })
            }
          />
          <p>
            <Text>
              {
                "Rolling window in days. Cooldowns in minutes, zero means warning. Points per completion, zero disables rewards. Cost per redemption. Discount in minor units per voucher, valid for the configured days. Zero discount gives a manual reward. Expiry controls the lifetime of newly earned points in days. Zero keeps them indefinitely."
              }
            </Text>
          </p>
          <p>
            <Text>
              Currency applies to service fees and locks after the first
              booking.
            </Text>
          </p>
          <Editor
            key={b.id + "-" + b.currency}
            title="Visit policy"
            values={{
              currency: b.currency,
              silver: r.silver ?? 100,
              gold: r.gold ?? 500,
              window: r.window ?? 30,
              first: r.steps?.[0] ?? 15,
              second: r.steps?.[1] ?? 15,
              third: r.steps?.[2] ?? 60,
              repeated: r.steps?.[3] ?? 1440,
              points: r.points ?? 0,
              cost: r.cost ?? 100,
              discount: r.discount ?? 0,
              days: r.days ?? 30,
              expiry: r.expiry ?? 0,
            }}
            submit={(v) =>
              act("policy", {
                ...v,
                bid: b.id,
                steps: [v.first, v.second, v.third, v.repeated],
              })
            }
          />
          <details>
            <summary>
              <Text>{"Service points"}</Text>
            </summary>
            <p>
              <Text>
                {
                  "Override the branch rate for each service. Enable rewards above first."
                }
              </Text>
            </p>
            {data.rates
              .filter((s) => s.bid === b.id)
              .map((s) => (
                <Editor
                  key={s.id}
                  literal
                  title={s.name}
                  values={{ points: s.points ?? r.points ?? 0 }}
                  submit={(v) =>
                    act("servicePoints", { ...v, bid: b.id, service: s.id })
                  }
                />
              ))}
          </details>
        </div>
      )}
      {data.requests.map((x) => (
        <p key={x.id}>
          {x.name} · {x.plan} <Text>{"· Pending"}</Text>{" "}
          {settings && (
            <>
              {["plan", "declinePlan"].map((op) => (
                <button
                  key={op}
                  onClick={() =>
                    confirm(ui("Apply this decision?")) &&
                    act(op, { bid: x.bid, request: x.id })
                  }
                >
                  {ui(op === "plan" ? "Approve request" : "Decline request")}
                </button>
              ))}
            </>
          )}
        </p>
      ))}
      <Table
        title="Subscription history"
        remote="SubscriptionHistory"
        refresh={home}
        rows={[]}
        columns={["Branch", "Plan", "Start", "Expiry", "Payment"]}
        render={(x) => [
          x.name,
          x.plan,
          stamp(x.started),
          x.expires ? stamp(x.expires) : "—",
          x.amount ? (
            "₹" +
            (x.amount / 100).toFixed(2) +
            " · " +
            x.method +
            " · " +
            x.reference +
            " · " +
            stamp(x.paymentTime)
          ) : settings ? (
            <Editor
              title="Record subscription receipt"
              values={{ amount: 0, reference: "" }}
              submit={(v, f) =>
                confirm(
                  "Record ₹" +
                    (v.amount / 100).toFixed(2) +
                    " received for " +
                    x.name +
                    "?",
                ) &&
                act("subscriptionPayment", {
                  ...v,
                  subscription: x.id,
                  bid: x.bid,
                  method: f.get("method"),
                })
              }
            >
              <label>
                Amount is in paise
                <select name="method" aria-label="Subscription payment method">
                  {["Cash", "UPI", "Card", "Other"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </Editor>
          ) : (
            "—"
          ),
        ]}
      />
      {orgs.map((o) => {
        const rows = branches.filter((x) => x.org === o.id);
        return (
          <Table
            key={o.id}
            title={
              "Organization · " +
              o.name +
              " · " +
              totals(rows, (r) => r.collected / 100)
            }
            rows={rows}
            tools={
              rows.length > 0 &&
              rows.every(
                (r) =>
                  w.permissions?.[r.id]?.exports !== false &&
                  w.permissions?.[r.id]?.analytics !== false,
              ) ? (
                <button
                  onClick={() =>
                    exportExcel(
                      rows.map((r) => ({
                        Branch: r.name,
                        Completed: r.completed,
                        Currency: r.currency,
                        Paid: Number(r.collected) / 100,
                      })),
                    )
                  }
                >
                  <Text>Organization export</Text>
                </button>
              ) : null
            }
            columns={["Branch", "Completed", "Paid"]}
            render={(x) => [
              x.name,
              x.completed,
              money(x.collected / 100, x.currency),
            ]}
          />
        );
      })}
    </section>
  );
}
