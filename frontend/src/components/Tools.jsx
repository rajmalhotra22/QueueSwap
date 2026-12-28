import { Text, Hindi, ui } from "../context/Language";
import { locate } from "../utils/location";
import React, { useState, useEffect, useRef } from "react";
import { categories } from "../pages/Landing";
import toast from "react-hot-toast";
export function Receipt({ id, paid, invoiceTotal }) {
  const hi = React.useContext(Hindi);
  return (
    <a
      className="receipt"
      target="_blank"
      rel="noreferrer"
      href={"/api/receipt/" + id + (hi ? "?lang=hi" : "")}
    >
      <Text>{paid || invoiceTotal != null ? "Invoice" : "Ticket"}</Text>{" "}
      <Text>{"PDF ↗"}</Text>
    </a>
  );
}
function Picture({ onChange, title = "Profile picture" }) {
  const hi = React.useContext(Hindi);
  return (
    <input
      type="file"
      aria-label={hi ? (title === "Logo" ? "लोगो" : "प्रोफ़ाइल फ़ोटो") : title}
      accept="image/png,image/jpeg,image/webp"
      onChange={(e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
          return toast.error(ui("Select a PNG, JPEG or WebP image"));
        if (file.size > 150000)
          return toast.error(ui("Choose an image under 150 KB"));
        const reader = new FileReader();
        reader.onload = () => onChange(reader.result);
        reader.readAsDataURL(file);
      }}
    />
  );
}
export function Profile({ u, act, w, Form }) {
  const [avatar, set] = useState(),
    [muted, mute] = useState(u.muted || []),
    [alerts, enable] = useState(!!u.alerts);
  return (
    <>
      <h3>
        <Text>{"Profile & departure alerts"}</Text>
      </h3>
      <Picture onChange={set} />
      {(avatar || u.avatar) && (
        <img width="58" src={avatar || u.avatar} alt="Profile" />
      )}
      <Form
        fields={[
          ["name", "Display name", "text", u.name],
          ["buffer", "Safety buffer (minutes)", "number", u.buffer],
        ]}
        label="Save preferences"
        submit={(v) => act("profile", { ...v, alerts, avatar, muted })}
      >
        <label>
          <input
            type="checkbox"
            checked={alerts}
            onChange={(e) => enable(e.target.checked)}
          />{" "}
          <Text>{"Browser alerts"}</Text>
        </label>
        <fieldset>
          <legend>
            <Text>Browser alert categories</Text>
          </legend>
          {[
            "Queue",
            "Swap",
            "Billing",
            "Appointment",
            "Rewards",
            "Subscription",
            "Announcement",
          ].map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                disabled={!alerts}
                checked={!muted.includes(k)}
                onChange={(e) =>
                  mute(
                    e.target.checked
                      ? muted.filter((v) => v !== k)
                      : [...muted, k],
                  )
                }
              />
              <Text>{k}</Text>
            </label>
          ))}
        </fieldset>
      </Form>
      {"Notification" in window && (
        <button
          onClick={async () =>
            toast(
              "Browser permission · " +
                (await Notification.requestPermission()),
            )
          }
        >
          <Text>{"Allow notifications"}</Text>
        </button>
      )}
      <details>
        <summary>
          <Text>{"Recent sign-ins"}</Text>
        </summary>
        {w.logins.map((x, i) => (
          <p key={i}>{new Date(x.stamp).toLocaleString()}</p>
        ))}
      </details>
      <p>
        {w.sessions.length} <Text>{"sessions · Last sign-in"}</Text>{" "}
        {new Date(u.last_login).toLocaleString()}
      </p>
      <button onClick={() => act("revoke")}>
        <Text>{"Sign out other sessions"}</Text>
      </button>
    </>
  );
}
export function SettingsForm({ b, act, Form }) {
  const [logo, set] = useState(),
    [location, pin] = useState();
  return (
    <section>
      <details>
        <summary>
          <Text>{"Branch profile, hours & queue rules"}</Text>
        </summary>
        <p>
          <Text>{"Logo"}</Text>
        </p>
        <Picture title="Logo" onChange={set} />
        <button onClick={() => locate(pin)}>
          <Text>{"Use current location as branch address"}</Text>
        </button>
        <p>
          {location
            ? "Coordinates ready. Save to share with customers."
            : b.latitude != null
              ? "Branch location shared with customers"
              : "Optional · Only use when physically at the branch."}
        </p>
        <Form
          fields={[
            ["category", "Category", categories, b.category || "Other"],
            ["contact", "Address & contact", "text", b.contact || b.area],
            ...Object.entries({
              opening: ["Open · minutes after midnight", 0],
              closing: ["Close · minutes after midnight", 1440],
              holiday: ["Weekly closure · Sunday 0 to Saturday 6, none −1", -1],
              capacity: ["Queue capacity", 300],
              grace: ["No-show grace in minutes", 3],
              swaps: ["Swaps per ticket", 1],
            }).map(([k, [label, v]]) => [k, label, "number", b[k] ?? v]),
          ]}
          label="Update rules"
          submit={(v) => act("settings", { ...v, logo, location })}
        />
      </details>
      {b.status === "approved" && (
        <details>
          <summary>
            <Text>{"Branch booking QR"}</Text>
          </summary>
          <img width="180" alt="Booking link" src={"/api/qr/" + b.id} />
        </details>
      )}
    </section>
  );
}
export function Scanner({ act }) {
  const video = useRef(),
    [on, start] = useState(false);
  useEffect(() => {
    if (!on) return;
    let stopped = false,
      stream,
      timer;
    async function scan() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current.srcObject = stream;
        const reader = new BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (stopped) return;
          try {
            const [code] = await reader.detect(video.current);
            if (stopped) return;
            if (code) {
              start(false);
              act("scan", { pin: code.rawValue });
              return;
            }
          } catch {}
          timer = setTimeout(tick, 400);
        };
        tick();
      } catch {
        toast.error(ui("Camera unavailable. Enter the code below."));
        start(false);
      }
    }
    scan();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on]);
  return "BarcodeDetector" in window ? (
    <>
      <button onClick={() => start(!on)}>
        <Text>{on ? "Stop camera" : "Scan with camera"}</Text>
      </button>
      {on && <video width="230" ref={video} autoPlay muted playsInline />}
    </>
  ) : null;
}
export function Crowd({ patterns }) {
  const total = patterns.reduce((a, x) => a + x.n, 0);
  const valid = patterns
    .filter((x) => x.n >= 3 && x.waitMin != null)
    .sort((a, b) => a.waitMin - b.waitMin);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  if (total < 20 || !valid.length)
    return (
      <section>
        <Text>{"Insufficient history for a weekly forecast."}</Text>
      </section>
    );
  const best = valid[0];
  return (
    <section>
      <h3>
        <Text>{"Weekly crowd patterns"}</Text>
      </h3>
      <p>
        <Text>{"Based on"}</Text> {total}{" "}
        <Text>
          {
            "closed visits · 90 days. Light to dark shows low, medium and high volume. Blank hours have no data."
          }
        </Text>
      </p>
      <div className="heat">
        {days.map((day, i) => (
          <div key={day}>
            <small>
              <Text>{day}</Text>
            </small>
            {Array.from({ length: 24 }, (_, h) => {
              const p = patterns.find((x) => +x.hr === h && +x.dow === i);
              return (
                <span
                  key={h}
                  tabIndex={p ? 0 : -1}
                  style={{
                    background: !p
                      ? "#e2e8f0"
                      : p.n < 4
                        ? "#99f6e4"
                        : p.n < 8
                          ? "#14b8a6"
                          : "#115e59",
                  }}
                  title={day + " " + h + ":00 · " + (p?.n || 0) + " visits"}
                />
              );
            })}
          </div>
        ))}
      </div>
      <p>
        <Text>{"Shortest observed wait ·"}</Text> {days[best.dow]} {best.hr}:00
        · ~{Math.round(best.waitMin)} <Text>{"min across"}</Text> {best.n}{" "}
        <Text>{"records, including"}</Text> {best.cancelled}{" "}
        <Text>{"cancellations. Staffing can change."}</Text>
      </p>
    </section>
  );
}
export function Slots({ s, now, act }) {
  const local = (ms) =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: s.rules.tz,
      dateStyle: "short",
    }).format(ms);
  const [day, select] = useState(local(now)),
    [slots, setSlots] = useState(null),
    [slotError, setSlotError] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    if (!day) {
      setSlots([]);
      setSlotError(false);
      return;
    }
    setSlots(null);
    setSlotError(false);
    fetch("/api/slots/" + s.id + "?date=" + day, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw Error("Slot lookup failed");
        return r.json();
      })
      .then((r) => {
        if (ctrl.signal.aborted) return;
        setSlots(r.slots.filter((x) => x.available).map((x) => x.at));
        setSlotError(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSlotError(true);
      });
    return () => ctrl.abort();
  }, [day, s]);
  return (
    <>
      <label>
        <Text>{"Available arrivals ·"}</Text> {s.rules.tz}
        <input
          type="date"
          min={local(now)}
          max={local(now + 30 * 86400000)}
          value={day}
          onChange={(e) => select(e.target.value)}
        />
      </label>
      <div
        className="flex gap-2 flex-wrap"
        style={{ maxHeight: 150, overflow: "auto" }}
      >
        {slotError && (
          <p role="alert">
            <Text>Unable to load slots. Please retry.</Text>
          </p>
        )}
        {!slotError && slots === null && <p role="status">…</p>}
        {!slotError && slots?.length === 0 && (
          <p>
            <Text>{"No available slots."}</Text>
          </p>
        )}
        {!slotError &&
          slots?.map((slot) => {
            const time = new Date(slot).toLocaleTimeString([], {
              timeZone: s.rules.tz,
              hour: "2-digit",
              minute: "2-digit",
            });
            return (
              <button
                key={slot}
                onClick={() =>
                  confirm(
                    document.documentElement.lang === "hi"
                      ? day + " को " + time + " पर बुक करें?"
                      : "Book " + day + " at " + time + "?",
                  ) && act("reserve", { slot })
                }
              >
                {time}
              </button>
            );
          })}
      </div>
    </>
  );
}
