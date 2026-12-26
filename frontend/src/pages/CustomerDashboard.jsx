import { Text, translate } from "../context/Language";
import React, { useState } from "react";
import { motion } from "framer-motion";
import { Search, ArrowLeftRight, MapPin, Clock3 } from "lucide-react";
import { Title, Table, Blank, stamp, Status } from "../components/Board";
import { Receipt, Crowd } from "../components/Tools";
import { categories } from "./Landing";
import { locate, distance } from "../utils/location";
export default function CustomerDashboard({
  home,
  go,
  lang,
  detail: d,
  act,
  services,
  visits,
  swaps,
}) {
  const [query, find] = useState(""),
    [category, set] = useState(""),
    [origin, loc] = useState(),
    [mode, choose] = useState(""),
    [delay, change] = useState(10);
  const { u, mine, alerts } = home;
  const [now, tick] = useState(Date.now());
  React.useEffect(() => {
    if (!alerts.length) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [alerts.length]);
  const myTicket = d?.q.find((x) => x.mine);
  if (myTicket) d = { ...d, q: d.q.filter((x) => x.cid === myTicket.cid) };
  const index = d?.q.findIndex((x) => x.mine) ?? -1,
    t = d?.q[index],
    s = d?.s;
  const run = (op, values = {}) =>
    act(op, { id: t.id, bid: s.bid, sid: s.id, ...values });
  const speed = s?.speed || 0;
  const serving = d?.q[0]?.started;
  const prediction = s?.forecast;
  const clock = (ms) =>
    new Date(ms).toLocaleTimeString(lang ? "hi-IN" : "en-IN", {
      timeZone: s.rules.tz,
      hour: "2-digit",
      minute: "2-digit",
    });
  const wait = prediction
      ? Math.max(0, Math.ceil((prediction.start - now) / 60000))
      : Math.max(
          0,
          index * speed -
            (serving
              ? Math.min(speed, Math.floor((now - serving) / 60000))
              : 0),
        ),
    leave = wait - (t?.travel || 0) - u.buffer;
  const candidates = t
    ? d.q.filter(
        (x, i) =>
          i > index &&
          x.online &&
          x.arrived &&
          !x.special &&
          x.swapped < (s.swaps ?? 1),
      )
    : [];
  const match =
    candidates.find((x) => (d.q.indexOf(x) - index) * s.minutes >= delay) ||
    candidates.at(-1);
  const list = services.filter((x) => x.status === "approved" && x.available);
  const short = [...list].sort(
    (a, b) => a.waiting * a.minutes - b.waiting * b.minutes,
  );
  const results = short.filter(
    (x) =>
      (!category || category === (x.category || "Other")) &&
      [x.business, x.area, x.name]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const nearby = origin
    ? list
        .filter((x) => x.latitude != null)
        .sort((a, b) => distance(origin, a) - distance(origin, b))
    : list.filter(
        (x) => query && x.area.toLowerCase().includes(query.toLowerCase()),
      );
  function choices(title, data, empty, tools) {
    return (
      <section>
        <div className="line">
          <h3>
            <Text>{title}</Text>
          </h3>
          {tools}
        </div>
        {!data.length ? (
          <Blank>{empty}</Blank>
        ) : (
          data.slice(0, 3).map((x) => (
            <div className="line choice" key={x.id}>
              <div>
                <strong>{x.business}</strong>
                <small>
                  {x.name} · {x.area} · {x.waiting * x.minutes}{" "}
                  <Text>{"min"}</Text>{" "}
                  {origin && x.latitude != null
                    ? " · " + distance(origin, x).toFixed(1) + " km"
                    : ""}
                </small>
              </div>
              <button onClick={() => go("Queue", x.id)}>
                <Text>Book now</Text>
              </button>
            </div>
          ))
        )}
      </section>
    );
  }
  return (
    <>
      <Title
        tag="YOUR VISITS"
        actions={
          <button className="primary" onClick={() => go("Explore")}>
            <Search />
            <Text>Explore businesses</Text>
          </button>
        }
      >
        {lang ? "नमस्ते, " : "Welcome back, "}
        {u.name.split(" ")[0]}
      </Title>
      {alerts.length && !t ? (
        <section className="skeleton">
          <Text>{"Fetching your ticket…"}</Text>
        </section>
      ) : t ? (
        <section className="tokenHero digital">
          <div className="line">
            <div>
              <small>
                {s.business} / {s.name} · {t?.counter}
              </small>
              <h2>A{t.id}</h2>
              <p>
                <Text>{"Now serving A"}</Text>
                {d.q[0].id} ·{" "}
                <Text>{t.arrived ? "Checked in" : "Awaiting arrival"}</Text>
              </p>
            </div>
            <img width="130" alt="Private check-in QR" src={d.code} />
          </div>
          {prediction && !t.started && (
            <p>
              {lang ? "अनुमानित सेवा" : "Estimated service"}{" "}
              {clock(prediction.start)} – {clock(prediction.end)} ·{" "}
              {lang ? "पहुँचें" : "Arrive by"}{" "}
              {clock(Math.max(now, prediction.start - u.buffer * 60000))} ·{" "}
              {lang ? "विश्वास" : "Confidence"}{" "}
              <Text>{prediction.confidence}</Text> ·{" "}
              {prediction.samples < 5
                ? lang
                  ? "सीमित डेटा"
                  : "Limited data"
                : prediction.samples +
                  (lang ? " पिछले सत्र" : " recent services")}
              {prediction.mae != null && (
                <>
                  {" "}
                  · {lang ? "औसत त्रुटि" : "Mean absolute error"} {prediction.mae}{" "}
                  <Text>{"min (n="}</Text>
                  {prediction.measured})
                </>
              )}
            </p>
          )}
          <div className="journey">
            {[
              ["Ahead", index],
              ["Position", index + 1 + " / " + d.q.length],
              ["Est. wait", s.paused ? "—" : wait + " min"],
              ["Service", (prediction?.duration || s.minutes) + " min"],
            ].map(([n, v]) => (
              <div key={n}>
                <small>
                  <Text>{n}</Text>
                </small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="track">
            <motion.div
              initial={{ width: 0 }}
              animate={{
                width: (100 * (d.q.length - index)) / d.q.length + "%",
              }}
            />
          </div>
          <div className="actions">
            <button onClick={() => choose("late")}>
              <Clock3 />
              <Text>Running Late</Text>
            </button>
            <button
              onClick={() => {
                change(10);
                choose("smart");
              }}
            >
              <ArrowLeftRight />
              <Text>Smart Swap</Text>
            </button>
            {!t.arrived && (
              <button className="primary" onClick={() => run("here")}>
                <Text>Check In</Text>
              </button>
            )}
            <button onClick={() => choose("travel")}>
              <Text>Leave Home Alert</Text>
            </button>
            <button
              onClick={() =>
                confirm(
                  lang ? "A" + t.id + " रद्द करें?" : "Cancel A" + t.id + "?",
                ) && run("cancel")
              }
            >
              <Text>Cancel Booking</Text>
            </button>
            <a href={"/api/receipt/" + t.id} download={"A" + t.id + ".pdf"}>
              <Text>Download Token</Text>
            </a>
            <button onClick={() => go("Queue", s.id)}>
              <Text>{"Live queue ↗"}</Text>
            </button>
          </div>
          {d.offer ? (
            <div className="actions">
              <p>
                A{d.offer.sender} ↔ A{d.offer.recipient} ·{" "}
                {Math.max(0, Math.ceil((d.offer.expires - now) / 1000))}s
              </p>
              {(d.offer.sender === t.id
                ? ["withdraw"]
                : ["accept", "decline"]
              ).map((op) => (
                <button
                  key={op}
                  onClick={() => run(op, { expires: d.offer.expires })}
                >
                  {op}
                </button>
              ))}
            </div>
          ) : mode === "travel" ? (
            <div className="actions">
              <p>
                {t.arrived
                  ? "You’re checked in"
                  : leave > 0
                    ? "Leave in " + leave + " min"
                    : "Leave now"}{" "}
                · {u.buffer} <Text>{"min buffer"}</Text>
              </p>
              <select
                aria-label="Travel minutes"
                value={t.travel}
                onChange={(e) => run("travel", { minutes: +e.target.value })}
              >
                {[...new Set([t.travel, 0, 5, 10, 15, 20, 30, 45, 60])].map(
                  (n) => (
                    <option key={n} value={n}>
                      {n} <Text>{"min trip"}</Text>
                    </option>
                  ),
                )}
              </select>
            </div>
          ) : (
            mode &&
            (!index || t.special || t.swapped >= (s.swaps ?? 1) ? (
              <p>
                <Text>
                  {
                    "This ticket cannot swap while called, prioritised or at its swap limit."
                  }
                </Text>
              </p>
            ) : !candidates.length ? (
              <p>
                <Text>
                  {"Waiting for an eligible checked-in customer behind you."}
                </Text>
              </p>
            ) : (
              <div className="actions">
                {mode === "late" && (
                  <label>
                    <Text>{"Delay (minutes)"}</Text>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={delay}
                      onChange={(e) => change(+e.target.value)}
                    />
                  </label>
                )}
                {(mode === "late" ? [match] : candidates).map((x) => (
                  <button
                    disabled={delay < 1 || delay > 180}
                    key={x.id}
                    onClick={() =>
                      confirm(
                        lang
                          ? "A" + x.id + " को अपनी जगह दें?"
                          : "Offer your place to A" + x.id + "?",
                      ) && run("late", { minutes: delay, partner: x.id })
                    }
                  >
                    <Text>{"Request A"}</Text>
                    {x.id} · {d.q.indexOf(x) * s.minutes}{" "}
                    <Text>{"min wait"}</Text>
                  </button>
                ))}
              </div>
            ))
          )}
        </section>
      ) : (
        <section className="bookStart">
          <h2>
            <Text>No active ticket</Text>
          </h2>
          <p>
            <Text>Find a service and book your place.</Text>
          </p>
          <div className="actions">
            <input
              type="search"
              aria-label={translate(
                "Search by business, service or area",
                lang,
              )}
              placeholder={translate(
                "Search by business, service or area",
                lang,
              )}
              value={query}
              onChange={(e) => find(e.target.value)}
            />
            <select
              aria-label={translate("Business category", lang)}
              value={category}
              onChange={(e) => set(e.target.value)}
            >
              <option value="">
                <Text>{"All categories"}</Text>
              </option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {translate(c, lang)}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}
      {alerts.slice(1).map((x) => (
        <button key={x.id} onClick={() => go("Queue", x.sid)}>
          <Text>{"Open A"}</Text>
          {x.id}
        </button>
      ))}
      <div className="pair">
        {choices(
          "Shortest waiting queues",
          results,
          "No matching services open",
        )}
        {choices(
          "Nearby businesses",
          nearby,
          "Enter your area or use your location to find branches with shared coordinates.",
          <button onClick={() => locate(loc)}>
            <MapPin />
            <Text>{"Locate me"}</Text>
          </button>,
        )}
      </div>
      {visits}
      <div className="pair">
        {choices(
          "Favourite businesses",
          list.filter((x) => home.favourites.includes(x.bid)),
          "Save a business with the heart in Explore.",
        )}
        {choices(
          "Recently visited",
          Array.from(
            new Set(mine.filter((r) => r.state === "done").map((r) => r.sid)),
          )
            .map((id) => list.find((x) => x.id === id))
            .filter(Boolean),
          "Your completed visits will appear here.",
        )}
      </div>
      {d && (
        <div>
          <h3>
            <Text>{"Crowd prediction ·"}</Text> {s.business} / {s.name} ·{" "}
            {t?.counter}
          </h3>
          <Crowd patterns={d.patterns} />
        </div>
      )}
      <Table
        title="Booking history"
        rows={mine}
        columns={["Token", "Visit", "Date", "Status", "Receipt"]}
        render={(r) => [
          "A" + r.id,
          r.business + " · " + r.service,
          stamp(r.slot || r.booked),
          <Status>{r.state}</Status>,
          <Receipt {...r} />,
        ]}
        limit={4}
      />
      {swaps}
    </>
  );
}
