import React, { useEffect, useState, useRef, useContext } from "react";
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Download,
} from "lucide-react";
import { Hindi, translate } from "../context/Language";
import "./operations.css";
const useText = () => {
  const hi = useContext(Hindi);
  return (en, h) => (hi ? h : en);
};
const labels = {
  Branch: "शाखा",
  Service: "सेवा",
  Counter: "काउंटर",
  Staff: "कर्मचारी",
  Token: "टोकन",
  Customer: "ग्राहक",
  Appointment: "अपॉइंटमेंट",
  Invoice: "चालान",
  open: "खुला",
  closed: "बंद",
  disabled: "निष्क्रिय",
  archived: "संग्रहीत",
  break: "विराम",
  active: "सक्रिय",
  reserved: "आरक्षित",
  pending: "लंबित",
  approved: "स्वीकृत",
  cancelled: "रद्द",
  done: "पूर्ण",
  missed: "छूटा",
  rejected: "अस्वीकृत",
  expired: "समाप्त",
  temporary: "अस्थायी बंद",
  emergency: "आपात बंद",
  name: "नाम",
  date: "तारीख",
  token: "टोकन",
  status: "स्थिति",
  asc: "आरोही",
  desc: "अवरोही",
  appointment: "अपॉइंटमेंट",
  invoice: "चालान",
};
export function useData(url, home, delay = 0) {
  const [state, set] = useState({});
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/" + url, { signal: ctrl.signal }),
          data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (!ctrl.signal.aborted) set({ url, data });
      } catch (e) {
        if (!ctrl.signal.aborted) set({ url, error: e.message });
      }
    }, delay);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [url, home, delay]);
  const hi = useContext(Hindi);
  return state.url === url
    ? { ...state, error: translate(state.error, hi) }
    : {};
}
function Loading({ error }) {
  const t = useText();
  return error ? (
    <p role="alert">{error}</p>
  ) : (
    <p className="skeleton">{t("Loading…", "लोड हो रहा है…")}</p>
  );
}
const unique = (list) => [...new Map(list.map((x) => [x.id, x])).values()];
const dateKey = (at, tz) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short" }).format(
    at,
  );
const when = (at, tz, hi) =>
  new Date(at).toLocaleString(hi ? "hi-IN" : "en-IN", {
    timeZone: tz,
    dateStyle: "medium",
    timeStyle: "short",
  });
const mins = (m) =>
  String(Math.floor(m / 60)).padStart(2, "0") +
  ":" +
  String(m % 60).padStart(2, "0");
const day = 86400000;
const getSaved = (key, fallback) => {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
};
function Confirm({ children, onYes }) {
  const ref = useRef(),
    t = useText();
  return (
    <>
      <button onClick={() => ref.current.showModal()}>{children}</button>
      <dialog
        ref={ref}
        className="opDialog"
        aria-label={t("Confirm this change?", "बदलाव की पुष्टि करें?")}
      >
        <h3>{children}</h3>
        <p>{t("Confirm this change?", "बदलाव की पुष्टि करें?")}</p>
        <button onClick={() => ref.current.close()}>{t("Back", "वापस")}</button>
        <button
          className="primary"
          onClick={() => {
            ref.current.close();
            onYes();
          }}
        >
          {t("Confirm", "पुष्टि करें")}
        </button>
      </dialog>
    </>
  );
}
export function Finder({ home, go, w, findBranch }) {
  const ref = useRef(),
    input = useRef(),
    t = useText(),
    [q, set] = useState(""),
    [index, pick] = useState(0),
    [filters, show] = useState(null);
  const key = "recent" + home.u.id,
    [recent, save] = useState(() => getSaved(key, []));
  const { data, error } = useData(
    q.trim() ? "search?q=" + encodeURIComponent(q) : null,
    home,
    240,
  );
  const items = q.trim() ? data || [] : recent.map((label) => ({ label }));
  const open = () => {
    ref.current.showModal();
    input.current.focus();
  };
  useEffect(() => {
    const listener = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    };
    const browse = () => {
      open();
      show({});
    };
    window.addEventListener("qs-records", browse);
    window.addEventListener("keydown", listener);
    return () => {
      window.removeEventListener("qs-records", browse);
      window.removeEventListener("keydown", listener);
    };
  }, []);
  function choose(v) {
    if (!v) return;
    if (!v.kind) {
      set(v.label);
      pick(0);
      return;
    }
    const next = [q, ...recent.filter((x) => x !== q)].slice(0, 5);
    save(next);
    sessionStorage.setItem(key, JSON.stringify(next));
    if (v.kind === "Branch" && home.u.role === "customer") {
      ref.current.close();
      go("Explore");
      findBranch(home.businesses.find((b) => b.id === v.bid)?.name || "");
      return;
    }
    if (
      v.id ||
      v.uid ||
      (!v.sid && !["admin", "owner"].includes(home.u.role))
    ) {
      show({ bid: v.bid, id: v.id, uid: v.uid });
      return;
    }
    ref.current.close();
    go(v.sid ? "Queue" : "Manage", v.sid || v.bid);
  }
  return (
    <>
      <button
        className="findBtn"
        aria-label={t("Global search", "वैश्विक खोज")}
        onClick={open}
      >
        <Search />
        <span>{t("Search…", "खोजें…")}　⌘ K</span>
      </button>
      <dialog
        ref={ref}
        className="opDialog ops"
        aria-label={t("Global search", "वैश्विक खोज")}
        onClose={() => {
          show(null);
          set("");
          pick(0);
        }}
      >
        <div className="opRow">
          <Search />
          <input
            ref={input}
            maxLength={80}
            aria-label={t("Search records", "रिकॉर्ड खोजें")}
            placeholder={t(
              "Name, branch, token or invoice",
              "नाम, शाखा, टोकन या चालान",
            )}
            value={q}
            onChange={(e) => {
              set(e.target.value);
              pick(0);
              show(null);
            }}
            onKeyDown={(e) => {
              if (["ArrowDown", "ArrowUp", "Enter"].includes(e.key)) {
                e.preventDefault();
                if (e.key === "Enter") choose(items[index]);
                else
                  pick(
                    (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                      (items.length || 1),
                  );
              }
            }}
          />
          <button
            onClick={() => {
              set("");
              pick(0);
              show(null);
            }}
          >
            {t("Clear", "हटाएँ")}
          </button>
          <button
            aria-label={t("Close", "बंद करें")}
            onClick={() => ref.current.close()}
          >
            <X />
          </button>
        </div>
        {filters ? (
          <Records
            key={JSON.stringify(filters)}
            {...{ home, w, go }}
            initial={filters}
            close={() => ref.current.close()}
          />
        ) : (
          <>
            <button onClick={() => show({})}>
              {t("Filter & export visits", "विज़िट छाँटें और निर्यात करें")}
            </button>
            {!q.trim() && <h3>{t("Recent searches", "हाल की खोजें")}</h3>}
            {q.trim() && !data ? (
              <Loading error={error} />
            ) : !items.length ? (
              <p>{t("No results", "कोई परिणाम नहीं")}</p>
            ) : (
              items.map((v, i) => (
                <button
                  key={i}
                  ref={(el) => {
                    if (i === index && ref.current?.open)
                      el?.scrollIntoView({ block: "nearest" });
                  }}
                  className={"suggest " + (i === index ? "primary" : "")}
                  onClick={() => choose(v)}
                >
                  {v.kind && <b>{t(v.kind, labels[v.kind])} · </b>}
                  {v.label}
                </button>
              ))
            )}
          </>
        )}
      </dialog>
    </>
  );
}
function Records({ home, w, go, initial, close }) {
  const t = useText(),
    key = "records" + home.u.id + home.u.role,
    [f, set] = useState(() =>
      Object.keys(initial).length ? initial : getSaved(key, {}),
    );
  const change = (patch) => {
    const n = { ...f, page: 1, ...patch };
    set(n);
    sessionStorage.setItem(key, JSON.stringify(n));
  };
  const params = new URLSearchParams(
    Object.entries({
      ...f,
      from: f.from ? Date.parse(f.from + "T00:00") : null,
      to: f.to
        ? new Date(
            new Date(f.to + "T00:00").setDate(
              new Date(f.to + "T00:00").getDate() + 1,
            ),
          ).getTime()
        : null,
    }).filter(([, v]) => v),
  );
  const { data, error } = useData("records?" + params, home, 180);
  const select = (k, title, choices) => (
    <label>
      {title}
      <select
        value={f[k] || ""}
        onChange={(e) =>
          change({
            [k]: e.target.value,
            ...(k === "bid" ? { sid: "", cid: "", staff: "" } : {}),
          })
        }
      >
        <option value="">{t("All", "सभी")}</option>
        {choices.map((x) => (
          <option key={x.id || x} value={x.id || x}>
            {x.name || t(x, labels[x] || x)}
          </option>
        ))}
      </select>
    </label>
  );
  const role = home.u.role,
    branches = home.businesses.filter(
      (b) =>
        role === "admin" ||
        role === "customer" ||
        (role === "staff" ? b.team : b.owner === home.u.id),
    ),
    match = (x) =>
      branches.some((b) => b.id === x.bid) && (!f.bid || x.bid === +f.bid);
  const p = +f.page || 1,
    size = +f.size || 25,
    total = data?.total || 0,
    last = Math.ceil(total / size);
  return (
    <>
      <h3>{t("Visit records", "विज़िट रिकॉर्ड")}</h3>
      <div className="opRow">
        <label>
          {t("Name or token", "नाम या टोकन")}
          <input
            maxLength="80"
            value={f.q || ""}
            onChange={(e) => change({ q: e.target.value })}
          />
        </label>
        {select(
          "bid",
          t("Business / branch", "व्यवसाय / शाखा"),
          branches.map((b) => ({ ...b, name: b.name + " · " + b.area })),
        )}
        {select("sid", t("Service", "सेवा"), home.services.filter(match))}
        {select(
          "cid",
          t("Counter", "काउंटर"),
          unique(home.counters.filter(match)),
        )}
        {role !== "customer" &&
          select(
            "staff",
            t("Staff", "कर्मचारी"),
            unique(
              (w?.team || [])
                .filter(match)
                .map((x) => ({ ...x, id: x.uid || x.id })),
            ),
          )}
        {select("kind", t("Type", "प्रकार"), ["appointment", "invoice"])}
        {select("status", t("Token status", "टोकन स्थिति"), [
          "active",
          "reserved",
          "done",
          "missed",
          "expired",
          "rejected",
          "cancelled",
        ])}
        {select("approval", t("Approval", "अनुमोदन"), ["approved", "pending"])}
        {["from", "to"].map((k, i) => (
          <label key={k}>
            {i ? t("Through", "तक") : t("From", "से")}
            <input
              type="date"
              value={f[k] || ""}
              onChange={(e) => change({ [k]: e.target.value })}
            />
          </label>
        ))}
        {select("sort", t("Sort by", "क्रम"), [
          "date",
          "name",
          "token",
          "status",
        ])}
        {select("dir", t("Direction", "दिशा"), ["asc", "desc"])}
        <label>
          {t("Page size", "पृष्ठ आकार")}
          <select
            value={size}
            onChange={(e) => change({ size: e.target.value })}
          >
            {[10, 25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            set({});
            sessionStorage.removeItem(key);
          }}
        >
          {t("Clear all", "सब हटाएँ")}
        </button>
        <a href={"/api/records?export=1&lang=" + t("en", "hi") + "&" + params}>
          <Download />
          {t("Export CSV", "CSV निर्यात")}
        </a>
      </div>
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          {!data.rows.length ? (
            <p>{t("No matching visits", "कोई विज़िट नहीं")}</p>
          ) : (
            data.rows.map((r) => (
              <div className="opRow item" key={r.id}>
                <b>
                  A{r.id} · {r.name}
                </b>
                {r.business} / {r.service} · {r.counter} ·{" "}
                {new Date(r.slot || r.booked).toLocaleString()} ·{" "}
                {t(r.state, labels[r.state])}
                {r.paid === 1 && (
                  <a href={"/api/receipt/" + r.id}>{t("Invoice", "चालान")}</a>
                )}
                <button
                  onClick={() => {
                    close();
                    go("Queue", r.sid);
                  }}
                >
                  {t("View queue", "कतार देखें")}
                </button>
              </div>
            ))
          )}
          <div className="opRow">
            {t("Showing", "दिखा रहे हैं")}{" "}
            {data.rows.length ? (p - 1) * size + 1 : 0}–
            {Math.min(total, p * size)} / {total}
            <button disabled={p <= 1} onClick={() => change({ page: p - 1 })}>
              {t("Previous", "पिछला")}
            </button>
            {Array.from(
              { length: Math.min(last, 5) },
              (_, i) => i + Math.max(1, Math.min(p - 2, last - 4)),
            ).map((n) => (
              <button
                key={n}
                disabled={p === n}
                onClick={() => change({ page: n })}
              >
                {n}
              </button>
            ))}
            <button
              disabled={p >= last}
              onClick={() => change({ page: p + 1 })}
            >
              {t("Next", "अगला")}
            </button>
          </div>
        </>
      )}
    </>
  );
}
function Hours({ rules: r }) {
  const t = useText(),
    hi = useContext(Hindi);
  return (
    <details>
      <summary>
        {t("Hours & holidays", "समय और छुट्टियाँ")} · {r.tz} ·{" "}
        {t(r.closure, labels[r.closure])}
      </summary>
      {r.days.map((v, i) => (
        <p key={i}>
          {weekday(i, hi)} · {v ? v.map(mins).join(" – ") : t("Closed", "बंद")}
        </p>
      ))}
      {r.holidays.join(", ")}
    </details>
  );
}
const weekday = (i, hi) =>
  new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString(
    hi ? "hi-IN" : "en-IN",
    { weekday: "short", timeZone: "UTC" },
  );
export function Calendar({ home, branches, services, act, go }) {
  const t = useText(),
    hi = useContext(Hindi),
    [sid, select] = useState(0),
    [view, mode] = useState(0),
    [selected, pick] = useState(""),
    [move, setMove] = useState(null),
    [page, setPage] = useState(1);
  const options = services.filter((s) => s.status === "approved"),
    s = options.find((s) => s.id === sid) || options[0],
    b = branches.find((b) => b.id === s?.bid),
    tz = b?.rules.tz;
  const date = selected || dateKey(Date.now(), tz),
    at = Date.parse(date),
    dt = new Date(at),
    month = dt.getUTCMonth(),
    year = dt.getUTCFullYear();
  const first = Date.UTC(year, month, 1),
    start =
      view === 0
        ? first - new Date(first).getUTCDay() * day
        : view === 1
          ? at - dt.getUTCDay() * day
          : at;
  const count = [42, 7, 1][view],
    dates = Array.from({ length: count }, (_, i) =>
      new Date(start + i * day).toISOString().slice(0, 10),
    );
  const moving = move?.sid === s?.id ? move : null;
  const { data, error } = useData(
    s ? "slots/" + s.id + "?date=" + date + "&move=" + (moving?.id || 0) : null,
    home,
  );
  const clock = React.useMemo(
    () =>
      new Intl.DateTimeFormat(hi ? "hi-IN" : "en-IN", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
      }),
    [tz, hi],
  );
  const records = useData(
    s
      ? "records?calendar=1&kind=appointment&sid=" +
          s.id +
          "&size=100&page=" +
          page +
          "&dir=asc&from=" +
          Math.max(0, start - day) +
          "&to=" +
          (start + (count + 1) * day)
      : null,
    home,
  );
  if (!s)
    return <section>{t("No services available", "कोई सेवा उपलब्ध नहीं")}</section>;
  const rows = (records.data?.rows || []).filter((x) =>
    dates.includes(dateKey(x.slot, tz)),
  );
  function choose(d) {
    pick(d);
    setPage(1);
  }
  const step = (n) =>
    choose(
      new Date(view === 0 ? Date.UTC(year, month + n, 1) : at + n * count * day)
        .toISOString()
        .slice(0, 10),
    );
  const run = (op, x) =>
    act(op, { bid: b.id, sid: s.id, ...x }, () => setMove(null));
  const status = (x) =>
    x.state === "reserved" ? (x.approved ? "approved" : "pending") : x.state;
  return (
    <section className="ops">
      <div className="opRow">
        <h2>
          <CalendarDays />{" "}
          {dt.toLocaleDateString(hi ? "hi-IN" : "en-IN", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </h2>
        <select
          aria-label={t("Calendar service", "कैलेंडर सेवा")}
          value={s.id}
          onChange={(e) => {
            select(+e.target.value);
            setMove(null);
            choose("");
          }}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.business} · {o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="opRow">
        {[t("Month", "माह"), t("Week", "सप्ताह"), t("Day", "दिन")].map(
          (v, i) => (
            <button
              key={v}
              aria-pressed={view === i}
              onClick={() => {
                mode(i);
                setPage(1);
              }}
            >
              {v}
            </button>
          ),
        )}
        <button aria-label={t("Earlier", "पहले")} onClick={() => step(-1)}>
          <ChevronLeft />
        </button>
        <button onClick={() => choose("")}>{t("Today", "आज")}</button>
        <button aria-label={t("Later", "बाद")} onClick={() => step(1)}>
          <ChevronRight />
        </button>
        <input
          aria-label={t("Selected date", "तारीख")}
          type="date"
          value={date}
          onChange={(e) => choose(e.target.value)}
        />
      </div>
      {view !== 2 && (
        <div className="month">
          {dates.slice(0, 7).map((_, i) => (
            <small key={i}>{weekday(i, hi)}</small>
          ))}
          {dates.map((d) => {
            const n = records.data?.counts?.[d] || 0;
            return (
              <button
                aria-label={d + " · " + n}
                key={d}
                aria-pressed={date === d}
                className={d.slice(0, 7) !== date.slice(0, 7) ? "outside" : ""}
                onClick={() => choose(d)}
              >
                {+d.slice(-2)}
                <span>{n > 0 && <b className="reserved">{n}</b>}</span>
              </button>
            );
          })}
        </div>
      )}
      <Hours rules={b.rules} />
      <h3>
        {date} · {data?.duration || s.minutes} {t("minutes", "मिनट")} ·{" "}
        {b.rules.manual
          ? t("Approval required", "अनुमोदन आवश्यक")
          : t("Automatic approval", "स्वचालित स्वीकृति")}
      </h3>
      {moving && (
        <button onClick={() => setMove(null)}>
          {t("Stop moving", "स्थानांतरण रोकें")} A{moving.id} ×
        </button>
      )}
      {!data ? (
        <Loading error={error} />
      ) : !data.slots.length ? (
        <p>{t("Closed", "बंद")}</p>
      ) : (
        <div className="opRow slots">
          {data.slots.map((v) => (
            <button
              key={v.at}
              disabled={!v.available}
              onClick={() =>
                run(moving ? "reschedule" : "reserve", {
                  slot: v.at,
                  id: moving?.id,
                })
              }
            >
              {clock.format(v.at)}
            </button>
          ))}
        </div>
      )}
      <small>
        {t(
          "Choose an available time to book or move a visit. Grey times are unavailable.",
          "बुकिंग या बदलाव के लिए समय चुनें। धूसर समय उपलब्ध नहीं है।",
        )}
      </small>
      <h3>{t("Appointments & history", "अपॉइंटमेंट और इतिहास")}</h3>
      {!records.data ? (
        <Loading error={records.error} />
      ) : !rows.length ? (
        <p>{t("No appointments", "कोई अपॉइंटमेंट नहीं")}</p>
      ) : (
        rows.map((x) => (
          <div key={x.id} className="item opRow">
            <b className={status(x)}>
              A{x.id} · {t(status(x), labels[status(x)])}
            </b>
            {x.name} · {when(x.slot, tz, hi)}
            <button onClick={() => go("Queue", x.sid)}>
              {t("Open queue", "कतार खोलें")}
            </button>
            {x.state === "reserved" && (
              <>
                {home.u.role !== "customer" && !x.approved && (
                  <>
                    <button onClick={() => run("approve", { id: x.id })}>
                      {t("Approve visit", "स्वीकृत करें")}
                    </button>
                    <Confirm onYes={() => run("reject", { id: x.id })}>
                      {t("Reject visit", "अस्वीकार करें")}
                    </Confirm>
                  </>
                )}
                <button
                  disabled={
                    !x.approved ||
                    Date.now() < x.slot - 600000 ||
                    Date.now() > x.slot + 1800000
                  }
                  onClick={() => run("activate", { id: x.id })}
                >
                  {t("Check in", "चेक इन")}
                </button>
                <button
                  onClick={() => {
                    setMove(x);
                    choose(dateKey(x.slot, tz));
                  }}
                >
                  {t("Move appointment", "समय बदलें")}
                </button>
                <Confirm onYes={() => run("cancel", { id: x.id })}>
                  {t("Cancel visit", "विज़िट रद्द करें")}
                </Confirm>
              </>
            )}
          </div>
        ))
      )}
      {page > 1 && (
        <button onClick={() => setPage(page - 1)}>
          {t("Previous", "पिछला")}
        </button>
      )}
      {records.data?.total > 100 * page && (
        <button onClick={() => setPage(page + 1)}>{t("Next", "अगला")}</button>
      )}
    </section>
  );
}
export function Schedule({ b, act }) {
  const t = useText(),
    hi = useContext(Hindi),
    [r, set] = useState(b.rules),
    [holiday, choose] = useState("");
  const patch = (x) => set({ ...r, ...x }),
    update = (i, v) => patch({ days: r.days.map((d, j) => (i === j ? v : d)) });
  return (
    <section className="ops">
      <details>
        <summary>
          {t("Weekly hours & booking policy", "साप्ताहिक समय और बुकिंग नीति")}
        </summary>
        <p>
          {t(
            "Saving overrides basic hours. Existing bookings keep their times. Closure pauses new bookings and check-in.",
            "यह समय सामान्य समय की जगह लेगा। पुरानी बुकिंग सुरक्षित रहेंगी। बंद होने पर नई बुकिंग और चेक इन रुकेंगे।",
          )}
        </p>
        <div className="opRow">
          <label>
            {t("Timezone", "समय क्षेत्र")}
            <input
              list="zones"
              value={r.tz}
              onChange={(e) => patch({ tz: e.target.value })}
            />
          </label>
          <datalist id="zones">
            {["UTC", ...Intl.supportedValuesOf("timeZone")].map((z) => (
              <option key={z}>{z}</option>
            ))}
          </datalist>
          <label>
            {t("Branch status", "शाखा की स्थिति")}
            <select
              value={r.closure}
              onChange={(e) => patch({ closure: e.target.value })}
            >
              {["open", "temporary", "emergency"].map((k) => (
                <option key={k} value={k}>
                  {t(k, labels[k])}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Interval (min)", "अंतराल (मिनट)")}
            <input
              type="number"
              min="1"
              max="240"
              value={r.interval}
              onChange={(e) => patch({ interval: +e.target.value })}
            />
          </label>
          <label>
            {t("Daily tokens (0 unlimited)", "दैनिक टोकन (0 असीमित)")}
            <input
              type="number"
              min="0"
              value={r.daily}
              onChange={(e) => patch({ daily: +e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={r.manual}
              onChange={(e) => patch({ manual: e.target.checked })}
            />
            {t("Manual approval", "मैन्युअल स्वीकृति")}
          </label>
        </div>
        {r.days.map((d, i) => (
          <div className="opRow item" key={i}>
            <label>
              <input
                type="checkbox"
                checked={!!d}
                onChange={() => update(i, d ? null : [540, 1080])}
              />
              {weekday(i, hi)}
            </label>
            {d && (
              <>
                {d.map((n, j) => (
                  <label key={j}>
                    {
                      [
                        t("Open", "खुलना"),
                        t("Close", "बंद"),
                        t("Lunch", "भोजन"),
                        t("Resume", "वापसी"),
                      ][j]
                    }
                    <input
                      type="time"
                      value={mins(n === 1440 ? 0 : n)}
                      onChange={(e) => {
                        if (e.target.value) {
                          const [h, m] = e.target.value.split(":").map(Number);
                          update(
                            i,
                            d.map((v, k) =>
                              j === k ? h * 60 + m || (j === 1 ? 1440 : 0) : v,
                            ),
                          );
                        }
                      }}
                    />
                  </label>
                ))}
                <button
                  onClick={() =>
                    update(i, d.length === 2 ? [...d, 780, 840] : d.slice(0, 2))
                  }
                >
                  {d.length === 2 ? "+" : "−"} {t("Lunch", "भोजन")}
                </button>
              </>
            )}
          </div>
        ))}
        <div className="opRow">
          <input
            type="date"
            aria-label={t("Holiday", "छुट्टी")}
            value={holiday}
            onChange={(e) => choose(e.target.value)}
          />
          <button
            disabled={!holiday || r.holidays.includes(holiday)}
            onClick={() => patch({ holidays: [...r.holidays, holiday] })}
          >
            {t("Add holiday", "छुट्टी जोड़ें")}
          </button>
          {r.holidays.map((d) => (
            <button
              key={d}
              onClick={() =>
                patch({ holidays: r.holidays.filter((v) => v !== d) })
              }
            >
              {d} ×
            </button>
          ))}
        </div>
        <Confirm onYes={() => act("schedule", { bid: b.id, rules: r })}>
          {t("Save schedule", "समय सहेजें")}
        </Confirm>
      </details>
    </section>
  );
}
export function Counters({ home, b, act }) {
  const t = useText(),
    list = home.counters.filter((c) => c.bid === b.id),
    services = home.services.filter((s) => s.bid === b.id);
  if (!services.length) return null;
  return (
    <section className="ops">
      <h3>
        {b.name} · {t("Counter availability", "काउंटर उपलब्धता")}
      </h3>
      {[...unique(list), {}].map((c) => (
        <details
          key={JSON.stringify([
            c.id,
            c.capacity,
            c.name,
            c.mode,
            list.filter((x) => x.id === c.id).map((x) => x.sid),
          ])}
        >
          <summary>
            {c.id
              ? c.name +
                " · " +
                t(c.mode, labels[c.mode]) +
                " · " +
                c.occupancy +
                "/" +
                c.capacity
              : t("Add counter", "काउंटर जोड़ें")}
          </summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form);
              if (!f.getAll("services").length) {
                const box = form.querySelector("input[type=checkbox]");
                box.setCustomValidity(t("Select a service", "सेवा चुनें"));
                box.reportValidity();
                box.setCustomValidity("");
                return;
              }
              if (
                await act("counter", {
                  bid: b.id,
                  cid: c.id,
                  name: f.get("name"),
                  mode: f.get("mode"),
                  capacity: +f.get("capacity"),
                  services: f.getAll("services").map(Number),
                })
              )
                form.reset();
            }}
          >
            <div className="opRow">
              <label>
                {t("Counter name", "काउंटर नाम")}
                <input
                  required
                  name="name"
                  maxLength={30}
                  defaultValue={c.name}
                />
              </label>
              <label>
                {t("Capacity", "क्षमता")}
                <input
                  required
                  name="capacity"
                  type="number"
                  min={1}
                  max={500}
                  defaultValue={c.capacity || 10}
                />
              </label>
              <label>
                {t("Availability", "उपलब्धता")}
                <select name="mode" defaultValue={c.mode}>
                  {["open", "break", "closed", "disabled", "archived"].map(
                    (k) => (
                      <option key={k} value={k}>
                        {t(k, labels[k])}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {services.map((s) => (
                <label key={s.id}>
                  <input
                    name="services"
                    type="checkbox"
                    defaultChecked={
                      !c.id || list.some((x) => x.id === c.id && x.sid === s.id)
                    }
                    value={s.id}
                  />
                  {s.name}
                </label>
              ))}
              <button className="primary">
                {t("Save counter", "काउंटर सहेजें")}
              </button>
            </div>
          </form>
        </details>
      ))}
    </section>
  );
}
export function Summary({ home, branches }) {
  const t = useText(),
    hi = useContext(Hindi),
    { data, error } = useData("overview", home);
  if (!data) return <Loading error={error} />;
  const rows = data.filter((x) => branches.some((b) => b.id === x.id)),
    c = rows.flatMap((x) => x.performance);
  return (
    <section className="ops">
      <h3>{t("Branch availability", "शाखा उपलब्धता")}</h3>
      <p>
        {t("Active counters", "सक्रिय काउंटर")} ·{" "}
        {c.filter((x) => x.mode === "open").length}　{t("Available", "उपलब्ध")} ·{" "}
        {c.filter((x) => x.mode === "open" && x.occupancy < x.capacity).length}
        　{t("Occupied", "व्यस्त")} · {c.filter((x) => x.occupancy).length}　
        {t("Appointments", "अपॉइंटमेंट")} ·{" "}
        {rows.reduce((a, x) => a + x.appointments, 0)}
      </p>
      {rows.map((x) => (
        <details key={x.id}>
          <summary>
            {x.name} · {x.available ? t("Open", "खुला") : t("Closed", "बंद")} ·{" "}
            {t("Today", "आज")} {x.today} · {t("Pending", "लंबित")} {x.pending}
          </summary>
          <p>
            {t("Total appointments", "कुल अपॉइंटमेंट")} {x.appointments} ·{" "}
            {t("Peak hour (30 days)", "व्यस्त समय (30 दिन)")}{" "}
            {x.peak == null ? "—" : mins(x.peak * 60)} ·{" "}
            {t("Next visit", "अगली विज़िट")}{" "}
            {x.upcoming
              ? when(
                  x.upcoming,
                  home.businesses.find((b) => b.id === x.id).rules.tz,
                  hi,
                )
              : "—"}
          </p>
          {x.performance.map((d) => (
            <p key={d.id}>
              {d.name} · {t(d.mode, labels[d.mode])} · {d.occupancy}/
              {d.capacity} ({Math.round((100 * d.occupancy) / d.capacity)}%) ·{" "}
              {t("Completed", "पूर्ण")} {d.completed}
            </p>
          ))}
          {x.employees.map((e, i) => (
            <p key={i}>
              {e.desk} · {e.name} · {e.n}
            </p>
          ))}
          <p>
            {t("Holidays", "छुट्टियाँ")} · {x.holidays.join(", ") || "—"}
          </p>
        </details>
      ))}
    </section>
  );
}

export function PagedList({ kind, home, children, params = "", empty }) {
  const [query, search] = useState(""),
    [page, set] = useState(1);
  const t = useText();
  const { data, error } = useData(
    "list/" +
      kind +
      "?" +
      new URLSearchParams({ page, q: query }) +
      "&" +
      params,
    home,
    120,
  );
  useEffect(() => {
    if (data && page > 1 && !data.rows.length)
      set(Math.max(1, Math.ceil(data.total / 10)));
  }, [data, page]);
  return (
    <>
      <div className="opRow">
        <label className="listFilter">
          <span>{t("Filter", "फ़िल्टर")}</span>
          <input
            type="search"
            maxLength={100}
            value={query}
            onChange={(e) => {
              set(1);
              search(e.target.value);
            }}
          />
        </label>
        {data?.total > 10 && (
          <>
            <button disabled={page === 1} onClick={() => set(page - 1)}>
              {t("Previous", "पिछला")}
            </button>
            <span>
              {page} / {Math.ceil(data.total / 10)}
            </span>
            <button
              disabled={page * 10 >= data.total}
              onClick={() => set(page + 1)}
            >
              {t("Next", "अगला")}
            </button>
          </>
        )}
      </div>
      {!data ? (
        <Loading error={error} />
      ) : data.rows.length ? (
        data.rows.map(children)
      ) : (
        <p>{empty || t("No matching records", "कोई मेल खाता रिकॉर्ड नहीं")}</p>
      )}
    </>
  );
}
