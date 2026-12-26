import { ui } from "../context/Language";
import { Text } from "../context/Language";
import { useEffect, useState } from "react";
import { BellRing, ScanLine, Plus, Coffee, Play, Check } from "lucide-react";
import { Receipt, Scanner } from "../components/Tools";
import { Title, Table, Status } from "../components/Board";
export default function StaffDashboard({
  home,
  lang,
  detail: d,
  setDesk,
  services,
  rows,
  page,
  act,
  Form,
  go,
  title,
}) {
  const [now, tick] = useState(Date.now()),
    [issued, issue] = useState();
  useEffect(() => {
    const i = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const desks = services.filter(
    (s) =>
      s.status === "approved" &&
      home.counters.some((c) => c.sid === s.id && c.name === s.assigned),
  );
  if (!desks.length)
    return (
      <>
        <Title tag="STAFF">{title}</Title>
        <section>
          <h2>
            <Text>{"Waiting for a counter assignment"}</Text>
          </h2>
          <p>
            <Text>
              {
                "Ask your branch owner to select an active service counter beside your name in Manage → Team. Your desk will appear here when assigned."
              }
            </Text>
          </p>
        </section>
      </>
    );
  if (!d?.staff || !desks.some((s) => s.id === d.s.id))
    return (
      <section className="skeleton">
        <Text>{"Connecting to your counter…"}</Text>
      </section>
    );
  const { s, shift } = d,
    q = d.q.filter((x) => x.counter === shift?.desk),
    counter = home.counters.find(
      (c) => c.sid === s.id && c.name === shift?.desk,
    ),
    head = q[0],
    paused = !!shift?.resting,
    branchClosed = !!s.rules?.closure && s.rules.closure !== "open",
    unavailable = branchClosed || counter?.mode !== "open",
    status = paused
      ? "On break"
      : branchClosed
        ? "Branch closed"
        : unavailable
          ? "Counter paused"
          : "Available";
  const run = (op, v = {}, after) =>
    act(op, { bid: s.bid, sid: s.id, ...v }, after);
  const action = (op) => run(op, { id: head.id });
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: s.rules.tz,
    dateStyle: "short",
  });
  const done = rows.filter(
    (r) =>
      r.employee === home.u.id &&
      r.state === "done" &&
      date.format(r.closed) === date.format(now) &&
      r.bid === s.bid,
  );
  const duration = done.length
    ? Math.round(
        done.reduce(
          (a, r) => a + r.closed - (r.started || r.called || r.closed),
          0,
        ) /
          60000 /
          done.length,
      ) + " min"
    : "—";
  const elapsed = Math.max(
    0,
    Math.floor((now - (head?.started || head?.called || now)) / 1000),
  );
  const timer =
    Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
  const walk = (
    <section>
      <h3>
        <Plus />
        <Text>{"Generate walk-in token"}</Text>
      </h3>
      <Form
        key={JSON.stringify([s.id, shift?.desk])}
        fields={[["name", "Customer name"]]}
        label="Issue walk-in token"
        submit={(v) => run("walk", { ...v, desk: shift?.desk }, issue)}
      >
        <label>
          <Text>{"Mobile (optional)"}</Text>
          <input type="tel" name="mobile" maxLength={20} />
        </label>
      </Form>
      {issued && (
        <p>
          A{issued.id} <Receipt id={issued.id} />
        </p>
      )}
    </section>
  );
  const scan = (
    <section>
      <h3>
        <ScanLine />
        <Text>{"Scan QR code"}</Text>
      </h3>
      <Scanner act={run} />
      <Form
        fields={[["pin", "Check-in code"]]}
        label="Verify & check in"
        submit={(v) => run("scan", v)}
      />
    </section>
  );
  const line = (
    <Table
      title="Live queue"
      rows={q}
      columns={[
        "Token",
        "Customer",
        "Arrival",
        "Time in queue",
        "Service",
        "Action",
      ]}
      empty="No one is waiting at this counter."
      render={(t) => [
        "A" + t.id,
        t.name,
        <Status>
          <Text>{t.started ? "Serving" : t.arrived ? "Here" : "En route"}</Text>
        </Status>,
        Math.max(0, Math.floor((now - (t.slot || t.booked)) / 60000)) + " min",
        s.name,
        t.arrived ? (
          <Receipt id={t.id} />
        ) : (
          <button disabled={paused} onClick={() => run("here", { id: t.id })}>
            <Text>{"Check in"}</Text>
          </button>
        ),
      ]}
    />
  );
  const dashboard = page === "Dashboard" || page === "Counter";
  return (
    <>
      <Title
        tag={"STAFF / " + s.business}
        actions={
          <>
            <select
              aria-label="Assigned service"
              value={s.id}
              onChange={(e) => setDesk(+e.target.value)}
            >
              {desks.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.business} · {x.assigned} · {x.name}
                </option>
              ))}
            </select>
            <button onClick={() => run("break", { resting: !paused })}>
              <Coffee />
              <Text>{paused ? "Resume shift" : "Break mode"}</Text>
            </button>
          </>
        }
      >
        {dashboard ? (lang ? "मेरा काउंटर" : "My counter") : title}
      </Title>
      <section className="line profileBar">
        <div>
          <h3>
            {s.business} · {s.area}
          </h3>
          <small>
            {shift?.desk} · <Text>{status}</Text>
          </small>
        </div>
        <div>
          <strong>{done.length}</strong> <Text>{"Completed today"}</Text>
        </div>
        <div>
          <strong>{Math.max(0, q.length - 1)}</strong> <Text>Waiting</Text>
        </div>
        <div>
          <strong>{duration}</strong> <Text>{"Avg. service"}</Text>
        </div>
      </section>
      {dashboard && counter && (
        <section className="ops">
          <div className="opRow">
            <strong>
              {lang ? "अगला" : "Next customer"} · {q[1]?.name || "—"}
            </strong>
            {["open", "break"].includes(counter.mode) && (
              <button
                onClick={() =>
                  run("counter", {
                    cid: counter.id,
                    capacity: counter.capacity,
                    name: counter.name,
                    mode: counter.mode === "open" ? "break" : "open",
                  })
                }
              >
                {counter.mode === "open"
                  ? lang
                    ? "काउंटर विराम"
                    : "Pause counter"
                  : lang
                    ? "काउंटर खोलें"
                    : "Resume counter"}
              </button>
            )}
            {head && !head.started && !paused && (
              <select
                aria-label={lang ? "स्थानांतरण" : "Transfer customer"}
                value=""
                onChange={(e) =>
                  run("transfer", { id: head.id, desk: e.target.value })
                }
              >
                <option disabled value="">
                  {lang ? "स्थानांतरण" : "Transfer customer"}
                </option>
                {home.counters
                  .filter(
                    (c) =>
                      c.sid === s.id &&
                      c.id !== counter.id &&
                      c.mode === "open" &&
                      !c.resting &&
                      c.occupancy < c.capacity,
                  )
                  .map((c) => (
                    <option key={c.id}>{c.name}</option>
                  ))}
              </select>
            )}
          </div>
        </section>
      )}
      {paused ? (
        <section>
          <Text>
            {"On break. Resume your shift to use the counter controls."}
          </Text>
        </section>
      ) : dashboard ? (
        <div className="split">
          <section className="tokenHero">
            <div className="line">
              <small>
                {head?.started
                  ? "SERVING"
                  : head
                    ? "NOW CALLING"
                    : unavailable
                      ? ui(status)
                      : "COUNTER READY"}
              </small>
              <strong>{head ? timer : "—"}</strong>
            </div>
            <h2 className={head ? "" : "ready"}>
              <Text>
                {head
                  ? "A" + head.id
                  : unavailable
                    ? status
                    : "Ready for a visitor"}
              </Text>
            </h2>
            <p>
              {head?.name} {head ? " · " : ""}
              {s.name} · {head?.counter || s.desk}
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={unavailable || !head || !!head.started}
                onClick={() => action("call")}
              >
                <BellRing />
                <Text>Call Next</Text>
              </button>
              {head && (
                <>
                  <button
                    disabled={unavailable}
                    onClick={() => action("recall")}
                  >
                    <Text>Recall</Text>
                  </button>
                  {!head.arrived ? (
                    <button onClick={() => action("here")}>
                      <Text>Check In</Text>
                    </button>
                  ) : !head.started ? (
                    <button
                      disabled={unavailable}
                      className="primary"
                      onClick={() => action("start")}
                    >
                      <Play />
                      <Text>Start Service</Text>
                    </button>
                  ) : (
                    <button
                      className="primary"
                      onClick={() =>
                        confirm(
                          "Complete A" +
                            head.id +
                            " and call the next visitor?",
                        ) && action("finish")
                      }
                    >
                      <Check />
                      <Text>Complete Service</Text>
                    </button>
                  )}
                  <button
                    title="Move to the end"
                    disabled={q.length < 2 || !!head.started}
                    onClick={() =>
                      confirm(ui("Move this ticket to the back?")) &&
                      action("hold")
                    }
                  >
                    <Text>Hold Token</Text>
                  </button>
                  <button
                    title="Let the next visitor go first"
                    disabled={q.length < 2 || !!head.started}
                    onClick={() => action("skip")}
                  >
                    <Text>Skip Token</Text>
                  </button>
                  <button
                    disabled={
                      unavailable ||
                      !!head.arrived ||
                      elapsed < (s.grace ?? 3) * 60
                    }
                    onClick={() =>
                      confirm(ui("Record a missed visit?")) && action("miss")
                    }
                  >
                    <Text>Mark No-show</Text>
                  </button>
                </>
              )}
            </div>
          </section>
          <section className="shortcuts">
            <h3>
              <Text>Reception tools</Text>
            </h3>
            <button onClick={() => go("Walk")}>
              <Plus />
              <Text>Generate Walk-in Token</Text>
            </button>
            <button onClick={() => go("Scanner")}>
              <ScanLine />
              <Text>Scan QR Code</Text>
            </button>
            <button onClick={() => go("Queue", s.id)}>
              <Text>{"Full desk & TV display ↗"}</Text>
            </button>
          </section>
        </div>
      ) : page === "Walk" ? (
        walk
      ) : page === "Scanner" ? (
        scan
      ) : null}
      {(dashboard || page === "Live") && line}
    </>
  );
}
