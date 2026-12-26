import { money } from "../utils/money";
import { Text } from "../context/Language";
import { useState } from "react";
import { useData } from "./Operations";
import { Receipt } from "./Tools";
import { stamp } from "./Board";

export default function Ledger({ branches, home, act }) {
  const [selected, pick] = useState(0),
    [q, search] = useState(""),
    [status, filter] = useState(""),
    [page, set] = useState(1);
  const bid = branches.find((x) => x.id === selected)?.id || branches[0]?.id;
  const { data, error } = useData(
    bid
      ? "ledger/" + bid + "?" + new URLSearchParams({ q, status, page })
      : null,
    home,
    160,
  );
  const amount = (v) => money(v / 100, data?.currency);
  if (!bid) return null;
  return (
    <section className="control">
      <h3>
        <Text>{"Invoice ledger"}</Text>
      </h3>
      <div className="opRow">
        <label>
          <Text>{"Branch"}</Text>
          <select
            value={bid}
            onChange={(e) => {
              pick(+e.target.value);
              set(1);
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <Text>{"Find invoice"}</Text>
          <input
            maxLength={80}
            value={q}
            onChange={(e) => {
              search(e.target.value);
              set(1);
            }}
          />
        </label>
        <label>
          <Text>{"Payment status"}</Text>
          <select
            value={status}
            onChange={(e) => {
              filter(e.target.value);
              set(1);
            }}
          >
            <option value="">
              <Text>{"All"}</Text>
            </option>
            <option value="paid">
              <Text>{"Paid"}</Text>
            </option>
            <option value="outstanding">
              <Text>{"Outstanding"}</Text>
            </option>
            <option value="refund">
              <Text>{"Refunded in part or full"}</Text>
            </option>
          </select>
        </label>
      </div>
      {!data ? (
        <p role="status">{error || "…"}</p>
      ) : (
        <>
          <p>
            <Text>{"Today ·"}</Text> {data.tz} <Text>{"· Collected"}</Text>{" "}
            {amount(data.collected)} <Text>{"· Refunds"}</Text>{" "}
            {amount(data.refunded)} <Text>{"· Net"}</Text>{" "}
            {amount(data.collected - data.refunded)}
          </p>
          <small>
            <Text>
              {
                "Includes finalized invoices since ledger activation. Earlier payments remain in visit history."
              }
            </Text>
          </small>
          {!data.total && (
            <p>
              <Text>{"No matching invoices."}</Text>
            </p>
          )}
          {data.rows.map((row) => {
            const net =
              row.total - row.credits.reduce((v, n) => v + n.amount, 0);
            const kind = row.method ? "refund" : "adjustment";
            return (
              <div key={row.id} className="line item">
                <details>
                  <summary>
                    #{row.id} · A{row.token} · {row.customer} · {row.service} ·{" "}
                    {amount(net)} · {row.method || "Outstanding"}
                  </summary>
                  <p>
                    <Text>{"Issued"}</Text> {stamp(row.issued)} ·{" "}
                    {amount(row.total)}{" "}
                    {row.method && " · Paid " + stamp(row.stamp)}
                  </p>

                  {row.credits.map((c) => (
                    <p key={c.id}>
                      #{c.id} {stamp(c.stamp)} · {c.kind} · {c.reference} · −
                      {amount(c.amount)} · {c.reason}
                    </p>
                  ))}
                  {net > 0 && (
                    <form
                      className="opRow"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const values = Object.fromEntries(
                          new FormData(e.currentTarget),
                        );
                        if (
                          confirm(
                            "Record " +
                              kind +
                              " of " +
                              amount(values.amount) +
                              "? No funds will move.",
                          )
                        )
                          act("credit", {
                            ...values,
                            bid,
                            id: row.token,
                            kind,
                            amount: +values.amount,
                          });
                      }}
                    >
                      <label>
                        <Text>{"Credit (minor units)"}</Text>
                        <input
                          type="number"
                          min="1"
                          max={net}
                          name="amount"
                          required
                        />
                      </label>
                      <label>
                        <Text>{"Unique reference"}</Text>
                        <input name="reference" required maxLength={60} />
                      </label>
                      <label>
                        <Text>{"Reason"}</Text>
                        <input name="reason" required maxLength={180} />
                      </label>
                      <button>
                        <Text>{"Record"}</Text> {kind}
                      </button>
                    </form>
                  )}
                </details>
                <Receipt id={row.token} paid />
              </div>
            );
          })}
          <button disabled={page === 1} onClick={() => set(page - 1)}>
            <Text>{"Previous"}</Text>
          </button>{" "}
          {page}{" "}
          <button
            disabled={page * 10 >= data.total}
            onClick={() => set(page + 1)}
          >
            <Text>{"Next"}</Text>
          </button>
        </>
      )}
    </section>
  );
}
