import { money, totals } from "./utils/money";
import { ui } from "./context/Language";
import { PagedList, Finder, Schedule, Counters } from "./components/Operations";
import { Hindi, Text, translate, notice } from "./context/Language";
import { distance, locate } from "./utils/location";
import React, { useState as state, useEffect as effect } from "react";
import Landing, { categories } from "./pages/Landing";
const Insights = React.lazy(() => import("./pages/Insights"));
import {
  Slots,
  Receipt,
  Profile,
  SettingsForm,
  Scanner,
  Crowd,
} from "./components/Tools";
import { io } from "socket.io-client";
import { Bell, PanelLeft, Moon, Heart } from "lucide-react";
import { navigation, routes, roles, layouts } from "./layouts/Roles";
const Workspace = React.lazy(() => import("./pages/Workspace"));
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";

import {
  ArrowLeftRight,
  LogOut,
  Users,
  MapPin,
  Ticket,
  Clock3,
  Navigation,
  Activity,
  ChartColumn,
  Settings,
  ArrowRight,
  Plus,
  Search,
  Monitor,
  ShieldCheck,
  CalendarDays,
  UserRound,
} from "lucide-react";
import "./style.css";
const when = (n) =>
  n
    ? new Date(n).toLocaleString(
        document.documentElement.lang === "hi" ? "hi-IN" : "en-IN",
        {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
        },
      )
    : "—";

async function api(route, data) {
  if (data && !navigator.onLine)
    throw Error(
      localStorage.lang === "hi"
        ? "आप ऑफ़लाइन हैं"
        : "Offline. Reconnect to make changes.",
    );
  const res = await fetch("/api/" + route, {
    headers: { "Content-Type": "application/json" },
    method: data ? "POST" : "GET",
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw Object.assign(Error(json.error), { status: res.status });
  return json;
}
function Form({ fields, submit, label, children }) {
  const [busy, set] = state(false),
    [visible, show] = state(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          v = Object.fromEntries(new FormData(form));
        for (const [k, , type] of fields) {
          if (type === "number") v[k] = Number(v[k]);
          if (type === "datetime-local") v[k] = new Date(v[k]).getTime();
        }
        set(true);
        try {
          if (await submit(v)) form.reset();
        } finally {
          set(false);
        }
      }}
    >
      {fields.map(([k, title, type = "text", value]) => (
        <label key={k}>
          <Text>{title}</Text>
          {Array.isArray(type) ? (
            <select name={k} defaultValue={value}>
              {type.map((o) => (
                <option key={o} value={o}>
                  <Text>{o}</Text>
                </option>
              ))}
            </select>
          ) : (
            <input
              name={k}
              required
              defaultValue={value}
              type={type === "password" && visible ? "text" : type}
              minLength={type === "password" ? 8 : undefined}
              maxLength={k === "review" ? 240 : 100}
            />
          )}
        </label>
      ))}
      {fields.some((f) => f[2] === "password") && (
        <button type="button" onClick={() => show(!visible)}>
          <Text>{visible ? "Hide passwords" : "Show passwords"}</Text>
        </button>
      )}
      {children}
      <button disabled={busy} className="primary">
        <Text>{busy ? "Working…" : label}</Text>
        <ArrowRight />
      </button>
    </form>
  );
}
function Logo() {
  return (
    <strong>
      <em>
        <ArrowLeftRight />
      </em>
      QueueSwap
    </strong>
  );
}
function Login({ login, initial }) {
  const [remember, keep] = state(false),
    [reg, set] = state(initial !== "login"),
    [recover, reset] = state(false);
  return (
    <main className="login">
      <div className="intro">
        <nav>
          <Logo />
        </nav>
        <small>
          <Text>LIVE QUEUE MANAGEMENT</Text>
        </small>
        <h1>
          <Text>Plan your visit.</Text>
          <br />
          <Text>Keep your place.</Text>
        </h1>
        <p>
          <Text>
            Join a queue, track your turn and request a swap when you’re running
            late.
          </Text>
        </p>
        <div className="meta">
          <Ticket />
          <Text>Digital tokens</Text>　
          <Clock3 />
          <Text>Live estimates</Text>
        </div>
      </div>
      <section>
        <h1>
          <Text>
            {recover
              ? "Reset password"
              : reg
                ? "Create account"
                : "Welcome back"}
          </Text>
        </h1>
        <p>
          <Text>
            {recover
              ? "Enter the one-time code previously saved from Account."
              : reg
                ? "Staff can register as customers and be added by the business owner."
                : "Sign in to access your dashboard."}
          </Text>
        </p>
        <Form
          key={String(reg) + recover}
          fields={[
            ...(reg
              ? [
                  ["name", "Full name"],
                  ["kind", "Account type", ["customer", "owner"], initial],
                ]
              : []),
            ["email", "Email", "email"],
            ...(recover ? [["code", "Recovery code"]] : []),
            ["password", recover ? "New password" : "Password", "password"],
          ]}
          submit={(v) =>
            login({
              ...v,
              remember,
              action: recover ? "recover" : reg ? "register" : "login",
            })
          }
          label={
            recover ? "Reset and sign in" : reg ? "Create account" : "Sign in"
          }
        >
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => keep(e.target.checked)}
            />{" "}
            <Text>{"Remember me for 30 days"}</Text>
          </label>
        </Form>
        {!reg && (
          <button className="link" onClick={() => reset(!recover)}>
            <Text>{recover ? "Back to login" : "Forgot password?"}</Text>
          </button>
        )}{" "}
        {!recover && (
          <button className="link" onClick={() => set(!reg)}>
            <Text>
              {reg ? "Already registered? Sign in" : "Create an account"}
            </Text>
          </button>
        )}
      </section>
    </main>
  );
}
function App() {
  const [params] = useSearchParams();
  const navigate = useNavigate(),
    location = useLocation();
  const [deskId, setDesk] = state(0),
    [detail, detailSet] = state(null);

  const [origin, position] = state(null);
  const [range, setRange] = state({ days: 30, date: "" }),
    [w, W] = state(),
    [compact, collapse] = state(false),
    [dark, theme] = state(localStorage.dark === "true"),
    [category, cat] = state(""),
    [sort, order] = state("All"),
    [limit, more] = state(8),
    [panel, toggle] = state(""),
    [lang, language] = state(localStorage.lang === "hi");
  effect(() => {
    document.documentElement.lang = lang ? "hi" : "en";
  }, [lang]);
  const previous = React.useRef(null);
  const profileButton = React.useRef(null),
    notesButton = React.useRef(null);
  effect(() => {
    if (!panel) return;
    const dismiss = (e) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      toggle("");
      (panel === "notes" ? notesButton : profileButton).current?.focus();
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [panel]);
  effect(() => {
    document.body.classList.toggle("dark", dark);
    localStorage.dark = dark;
  }, [dark]);

  const [home, set] = state(),
    [data, D] = state(),
    [msg, M] = state(""),
    [search, F] = state(""),
    [refresh, R] = state(0);
  const [code, C] = state("");
  const u = home?.u,
    admin = u?.kind === "admin",
    role = u?.role;
  const nav = navigation(role),
    Layout = layouts[role];
  const [, prefix, slug, raw] = location.pathname.split("/");
  const route =
    role && prefix === role ? routes(role).find((x) => x.slug === slug) : null;
  const page = route?.id || "Dashboard",
    sid = page === "Queue" ? Number(raw) || 0 : 0,
    bid = page === "Manage" ? Number(raw) || 0 : 0;
  function go(name, id = 0, replace = false) {
    const target = routes(role).find((x) => x.id === name);
    toggle("");
    F("");
    more(8);
    if (name === "Explore") {
      order("All");
      cat("");
    }
    navigate(
      "/" + role + "/" + (target?.slug || "dashboard") + (id ? "/" + id : ""),
      { replace },
    );
    window.scrollTo(0, 0);
  }
  effect(() => {
    if (!role) return;
    // Resolve a booking link and the fallback route in a single navigation.
    const selected = Number(params.get("branch") || sessionStorage.branch);
    delete sessionStorage.branch;
    if (selected && role === "customer") {
      const place = home.businesses.find((b) => b.id === selected);
      if (place) {
        go("Explore", 0, true);
        F(place.name);
        return;
      }
    }
    if (!route || (["Queue", "Manage"].includes(page) && !(sid || bid)))
      go("Dashboard", 0, true);
  }, [role, location.pathname, location.search]);
  effect(() => {
    C("");
    D(null);
    detailSet(null);
    toggle("");
  }, [location.pathname, u?.id]);
  effect(() => {
    let active = true,
      busy = false,
      queued = false;
    async function poll() {
      if (!active) return;
      if (busy) {
        queued = true;
        return;
      }
      busy = true;
      try {
        const h = await api("home");
        if (!active) return;
        set(h);
        if (u && (u.id !== h.u.id || u.role !== h.u.role)) {
          W(null);
          D(null);
          detailSet(null);
          return;
        }
        if (
          sid &&
          h.u.role === "customer" &&
          !h.services.some((s) => s.id === sid)
        ) {
          D(null);
          M("Queue not available");
          go("Dashboard", 0, true);
          return;
        }
        const end =
          range.date && page === "Insights"
            ? new Date(range.date + "T23:59:59.999").getTime()
            : Date.now();
        const workspace = await api(
          "workspace?report=" +
            (h.u.role !== "customer" &&
            ![
              "Account",
              "Queue",
              "Manage",
              "Explore",
              "Bookings",
              "Inbox",
            ].includes(page)
              ? 1
              : 0) +
            "&role=" +
            h.u.role +
            "&days=" +
            (page === "Insights" ? range.days : 30) +
            (page === "Insights" ? "&calendar=1" : "") +
            "&end=" +
            end,
        );
        if (!active) return;
        const latest = workspace.inbox[0];
        if (
          previous.current &&
          latest &&
          latest.id > previous.current &&
          !latest.seen &&
          h.u.alerts &&
          !h.u.muted?.includes(latest.category) &&
          window.Notification?.permission === "granted"
        ) {
          try {
            new Notification("QueueSwap", {
              body: notice(latest.message, lang),
            });
          } catch {}
        }
        previous.current = latest?.id || -1;
        W(workspace);

        // A newer sync may have changed permissions while workspace loaded.
        if (queued) return;
        const assigned = h.services.filter((s) =>
          h.businesses.some(
            (b) =>
              b.team &&
              b.status === "approved" &&
              b.id === s.bid &&
              h.counters.some((c) => c.sid === s.id && c.name === b.assigned),
          ),
        );
        const focus =
          h.u.role === "staff"
            ? (assigned.find((s) => s.id === deskId) || assigned[0])?.id
            : h.u.role === "customer"
              ? h.alerts[0]?.sid ||
                (page === "Dashboard"
                  ? h.services.find((s) => s.opened)?.id
                  : null)
              : null;
        if (
          focus &&
          [
            "Dashboard",
            "Counter",
            "Walk",
            "Scanner",
            "Live",
            "Tokens",
            "Swaps",
          ].includes(page)
        ) {
          const next = await api("queue/" + focus);
          if (active) detailSet(next);
        } else detailSet(null);
        if (sid || bid) {
          const d = await api(
            sid ? "queue/" + sid : "business/" + bid + "?paged=1",
          );
          if (active) D(d);
        }
      } catch (e) {
        if (!active) return;
        if ([401, 503].includes(e.status)) {
          C("");
          F("");
          D(null);
          detailSet(null);
          W(null);
          previous.current = null;
          position(null);
          set(null);
          order("All");
          cat("");
          if (location.pathname !== "/") navigate("/", { replace: true });
        } else {
          M(e.message);
          if ([403, 404].includes(e.status) && page !== "Dashboard")
            go("Dashboard", 0, true);
        }
      } finally {
        busy = false;
        if (queued && active) {
          queued = false;
          poll();
        }
      }
    }
    poll();
    const socket = u ? io() : null;
    socket?.on("sync", poll);
    socket?.on("connect", poll);
    socket?.on("disconnect", (reason) => {
      if (active && reason === "io server disconnect") poll();
    });
    const timer = setInterval(
      () => {
        if (active && u) poll();
      },
      sid ? 6000 : 20000,
    );
    return () => {
      active = false;
      socket?.disconnect();
      clearInterval(timer);
    };
  }, [sid, bid, refresh, u?.id, role, range, page, deskId]);
  effect(() => {
    if (msg) {
      const id = setTimeout(() => M(""), 4500);
      return () => clearTimeout(id);
    }
  }, [msg]);
  async function send(route, v, after) {
    try {
      const r = await api(route, v);
      M(
        route === "auth"
          ? ""
          : v.op === "walk"
            ? (lang ? "टोकन जारी · A" : "Walk-in issued · A") + r.id
            : lang
              ? "सफलतापूर्वक सहेजा गया"
              : "Saved successfully",
      );
      after?.(r);
      R((n) => n + 1);
      return true;
    } catch (e) {
      M(e.message);
      return false;
    }
  }
  const act = (op, v = {}, after) =>
    send(
      "action",
      { op, bid: bid || data?.s?.bid, sid: sid || undefined, ...v },
      after,
    );
  const toast = msg && (
    <aside role="alert">
      {translate(msg, lang)}{" "}
      <button
        type="button"
        className="toastDismiss"
        aria-label={translate("Dismiss message", lang)}
        onClick={() => M("")}
      >
        ×
      </button>
    </aside>
  );
  if (!home || !Layout)
    return (
      <>
        {toast}
        {home === undefined ? (
          <main className="skeleton">
            <Text>{"Connecting…"}</Text>
          </main>
        ) : (
          <Hindi.Provider value={lang}>
            <Landing
              lang={lang}
              language={language}
              Logo={Logo}
              Login={Login}
              login={(v) => send("auth", v)}
            />
          </Hindi.Provider>
        )}
      </>
    );
  const { businesses, services, mine } = home;
  const current = businesses.find((b) => b.id === bid);
  const managed = (b) => admin || b.owner === u.id;
  const active = mine.filter((z) => ["active", "reserved"].includes(z.state));
  const list = businesses.filter(
    (b) =>
      (page === "Explore"
        ? b.status === "approved" &&
          (!category || (b.category || "Other") === category) &&
          (sort === "Saved"
            ? home.favourites.includes(b.id)
            : sort === "Visited"
              ? mine.some((t) => t.bid === b.id)
              : sort === "Assigned"
                ? b.team
                : true)
        : managed(b)) &&
      [
        b.name,
        b.area,
        ...services.filter((z) => z.bid === b.id).map((z) => z.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  if (sort === "Nearest")
    list.sort((a, b) => distance(origin, a) - distance(origin, b));
  if (sort === "Name") list.sort((a, b) => a.name.localeCompare(b.name));
  const unread = w?.unread || 0;
  return (
    <Hindi.Provider value={lang}>
      <div className={"shell " + (compact ? "compact" : "")}>
        <header>
          <nav>
            <div className="rail">
              <Logo />
              <button
                aria-expanded={!compact}
                aria-label={translate("Collapse menu", lang)}
                onClick={() => collapse(!compact)}
              >
                <PanelLeft />
              </button>
              <small className="roleName">{translate(roles[role], lang)}</small>
              <div className="tabs">
                {nav.map(({ id: n, Icon: I, label, hi }) => (
                  <button
                    key={n}
                    title={lang ? hi : label}
                    aria-label={lang ? hi : label}
                    aria-current={page === n ? "page" : undefined}
                    className={page === n ? "selected" : ""}
                    onClick={() => go(n)}
                  >
                    <I />
                    <span>{lang ? hi : label}</span>
                  </button>
                ))}
              </div>
            </div>
            <small className="crumb">
              {home.demo ? "DEMO / " : ""}
              <Text>{"QueueSwap /"}</Text>　{lang ? route?.hi : route?.label}
            </small>
            <div className="tools">
              <Hindi.Provider value={lang}>
                <Finder findBranch={F} key={u.id} {...{ home, w, go }} />
              </Hindi.Provider>
              <button
                onClick={() => {
                  localStorage.lang = lang ? "en" : "hi";
                  language(!lang);
                }}
              >
                {lang ? "EN" : "हिंदी"}
              </button>
              <button
                aria-pressed={dark}
                aria-label={translate("Toggle theme", lang)}
                onClick={() => theme(!dark)}
              >
                <Moon />
              </button>
              <button
                ref={notesButton}
                aria-expanded={panel === "notes"}
                aria-label={translate("Notifications", lang)}
                onClick={() => toggle(panel === "notes" ? "" : "notes")}
              >
                <Bell />
                {unread}
              </button>
              <button
                ref={profileButton}
                aria-expanded={panel === "profile"}
                aria-label={translate("Profile", lang)}
                onClick={() => toggle(panel === "profile" ? "" : "profile")}
              >
                {u.avatar ? (
                  <img width="28" src={u.avatar} alt="" />
                ) : (
                  <UserRound />
                )}
                <small>{u.name}</small>
              </button>
              {panel === "profile" && (
                <section className="popover">
                  <button onClick={() => go("Account")}>
                    <Text>{"Account settings"}</Text>
                  </button>
                  {role !== "customer" && (
                    <>
                      <button onClick={() => go("Explore")}>
                        <Text>{"Personal booking"}</Text>
                      </button>
                      <button onClick={() => go("Bookings")}>
                        <Text>{"My visits"}</Text>
                      </button>
                    </>
                  )}
                  <button
                    title="Sign out"
                    aria-label={translate("Sign out", lang)}
                    onClick={() =>
                      send("auth", { action: "logout" }, () => {
                        C("");
                        F("");
                        D(null);
                        detailSet(null);
                        sessionStorage.removeItem("recent" + u.id);
                        for (const role of [
                          "admin",
                          "owner",
                          "customer",
                          "staff",
                        ])
                          sessionStorage.removeItem("records" + u.id + role);
                        W(null);
                        previous.current = null;
                        position(null);
                        set(null);
                        order("All");
                        cat("");
                        if (location.pathname !== "/")
                          navigate("/", { replace: true });
                      })
                    }
                  >
                    <LogOut /> <Text>{"Sign out"}</Text>
                  </button>
                </section>
              )}
              {panel === "notes" && w && (
                <section className="popover">
                  <h3>
                    <Text>{"Notifications"}</Text>
                  </h3>
                  <button onClick={() => act("read")}>
                    <Text>Mark all read</Text>
                  </button>
                  {!w.inbox.length && (
                    <p>
                      <Text>{"All caught up."}</Text>
                    </p>
                  )}
                  {w.inbox.map((z) => (
                    <div className="line item" key={z.id}>
                      <span>
                        {!z.seen ? "● " : ""}
                        {notice(z.message, lang)}
                        <br />
                        {when(z.stamp)}
                      </span>
                      {!z.seen && (
                        <button onClick={() => act("read", { id: z.id })}>
                          <Text>Read</Text>
                        </button>
                      )}
                      <button
                        aria-label={translate("Delete", lang)}
                        onClick={() => act("dismiss", { id: z.id })}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </section>
              )}
            </div>
          </nav>
        </header>
        {toast}
        <Hindi.Provider value={lang}>
          <Layout>
            {w &&
              ![
                "Explore",
                "Bookings",
                "Queue",
                "Manage",
                "Account",
                "Businesses",
                "Insights",
                "Help",
              ].includes(page) && (
                <React.Suspense
                  fallback={
                    <section className="skeleton">
                      <Text>{"Loading…"}</Text>
                    </section>
                  }
                >
                  <Workspace
                    key={role + page}
                    {...{
                      page,
                      role,
                      home,
                      w,
                      go,
                      act,
                      lang,
                      detail,
                      setDesk,
                      Form,
                    }}
                    title={lang ? route?.hi : route?.label}
                  />
                </React.Suspense>
              )}
            {!w && (
              <section className="skeleton">
                <Text>{"Loading…"}</Text>
              </section>
            )}
            {page === "Insights" && w && (
              <React.Suspense
                fallback={
                  <section className="skeleton">
                    <Text>{"Loading reports…"}</Text>
                  </section>
                }
              >
                <Insights {...{ home, w, range, setRange }} />
              </React.Suspense>
            )}
            {page === "Help" && w && (
              <section className="space">
                <h1>
                  <Text>{"Help centre"}</Text>
                </h1>
                <p>
                  <Text>
                    {
                      "Open a service in Explore to book. Use Bookings to return to your ticket. Running late? Choose a checked-in partner behind you and request a swap."
                    }
                  </Text>
                </p>
                <Form
                  fields={[["message", "Feedback or complaint"]]}
                  label="Submit"
                  submit={(v) => act("complain", v)}
                />
                <PagedList home={home} kind="Complaints">
                  {(c) => (
                    <div key={c.id} className="line item">
                      {c.message} · {c.resolved ? "Resolved" : "Open"}
                      {admin && !c.resolved && (
                        <button onClick={() => act("resolve", { id: c.id })}>
                          <Text>{"Resolve"}</Text>
                        </button>
                      )}
                    </div>
                  )}
                </PagedList>
              </section>
            )}
            {page !== "Dashboard" &&
              home.alerts
                .filter((z) => z.sid !== sid)
                .map((z) => {
                  const note = z.sender
                    ? "Swap request from A" + z.sender
                    : !z.ahead
                      ? "Your turn"
                      : !z.arrived && z.ahead * z.minutes <= z.travel + u.buffer
                        ? "Leave now"
                        : z.ahead <= 2
                          ? "Almost your turn"
                          : "";
                  return note ? (
                    <button
                      className="space primary"
                      key={z.id}
                      onClick={() => go("Queue", z.sid)}
                    >
                      A{z.id} · {note} <ArrowRight />
                    </button>
                  ) : null;
                })}
            {["Explore", "Businesses"].includes(page) && (
              <>
                <div className="line title">
                  <div>
                    <h1>
                      {page === "Explore"
                        ? lang
                          ? "व्यवसाय खोजें"
                          : "Explore businesses"
                        : admin
                          ? "Business approvals"
                          : "My businesses"}
                    </h1>
                    <div className="meta">
                      <MapPin />
                      <Text>{"Search by area, business or service"}</Text>
                    </div>
                  </div>
                  <div className="search">
                    <Search />
                    <input
                      aria-label="Search"
                      value={search}
                      placeholder="Search queues"
                      onChange={(e) => F(e.target.value)}
                    />
                  </div>
                </div>
                {page === "Explore" && (
                  <div className="flex flex-wrap gap-3 mb-5">
                    <select
                      aria-label={translate("Category", lang)}
                      value={category}
                      onChange={(e) => cat(e.target.value)}
                    >
                      <option value="">
                        <Text>{"All categories"}</Text>
                      </option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          <Text>{c}</Text>
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label={translate("Show businesses", lang)}
                      value={sort}
                      onChange={(e) => order(e.target.value)}
                    >
                      {[
                        "All",
                        "Name",
                        "Saved",
                        "Visited",
                        ...(origin ? ["Nearest"] : []),
                        ...(businesses.some((b) => b.team) ? ["Assigned"] : []),
                      ].map((c) => (
                        <option key={c} value={c}>
                          <Text>{c}</Text>
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() =>
                        locate((coords) => {
                          position(coords);
                          order("Nearest");
                        })
                      }
                    >
                      <MapPin /> <Text>{"Nearby"}</Text>
                    </button>
                    <small>
                      {list.length} <Text>{"branches"}</Text>
                    </small>
                    {sort === "Nearest" &&
                      !list.some((b) => b.latitude != null) && (
                        <small>
                          <Text>
                            {"No coordinates shared yet. Search by area."}
                          </Text>
                        </small>
                      )}
                  </div>
                )}
                {page === "Businesses" && (
                  <section>
                    <details>
                      <summary>
                        <Plus />
                        <Text>{"Register business or branch"}</Text>
                      </summary>
                      <Form
                        fields={[
                          ["name", "Business"],
                          ["area", "Area and city"],
                        ]}
                        label="Register business"
                        submit={(v) => act("create", v)}
                      />
                    </details>
                  </section>
                )}
                {page === "Explore" &&
                  active.map((z) => (
                    <button
                      key={z.id}
                      className="primary space"
                      onClick={() => go("Queue", z.sid)}
                    >
                      A{z.id} · {z.business} · {z.state} <ArrowRight />
                    </button>
                  ))}
                <div className="grid">
                  {list.slice(0, limit).map((b) => (
                    <section key={b.id}>
                      <div className="line">
                        <h3>
                          {b.logo ? (
                            <img width="40" alt="" src={b.logo} />
                          ) : (
                            <ShieldCheck />
                          )}
                          {b.name}
                        </h3>
                        {page === "Explore" ? (
                          <button
                            aria-label="Favourite"
                            onClick={() =>
                              act("save", {
                                bid: b.id,
                                saved: !home.favourites.includes(b.id),
                              })
                            }
                          >
                            <Heart
                              fill={
                                home.favourites.includes(b.id)
                                  ? "#0d9488"
                                  : "none"
                              }
                            />
                          </button>
                        ) : (
                          <b>{b.status}</b>
                        )}
                      </div>
                      <p>
                        {origin &&
                          b.latitude != null &&
                          distance(origin, b).toFixed(1) + " km · "}
                        {b.area} · {b.category || b.plan} {b.contact}{" "}
                        {b.team ? "· Staff access" : ""}
                      </p>
                      {services
                        .filter((z) => z.bid === b.id)
                        .map((z) => (
                          <div key={z.id} className="line item">
                            <div>
                              <strong>
                                {z.name} · {money(z.price, z.currency)}
                              </strong>
                              <p>
                                {z.desk} · {z.waiting}{" "}
                                <Text>{"active · ~"}</Text>
                                {z.minutes * z.waiting} <Text>{"min"}</Text>{" "}
                                {z.opened ? "" : "· Paused"}
                              </p>
                            </div>
                            {b.status === "approved" && (
                              <button onClick={() => go("Queue", z.id)}>
                                <Text>{"Open"}</Text> <ArrowRight />
                              </button>
                            )}
                          </div>
                        ))}
                      {managed(b) && (
                        <button onClick={() => go("Manage", b.id)}>
                          <Settings />
                          <Text>{"Manage"}</Text>
                        </button>
                      )}
                      {admin && (
                        <>
                          <button
                            onClick={() =>
                              (b.status !== "approved" ||
                                confirm(
                                  translate("Suspend", lang) +
                                    " " +
                                    b.name +
                                    "?",
                                )) &&
                              act("status", {
                                bid: b.id,
                                status:
                                  b.status === "approved"
                                    ? "suspended"
                                    : "approved",
                              })
                            }
                          >
                            {translate(
                              b.status === "approved" ? "Suspend" : "Approve",
                              lang,
                            )}
                          </button>
                          <button
                            onClick={() =>
                              act("plan", {
                                bid: b.id,
                                plan: b.plan === "Free" ? "Pro" : "Free",
                              })
                            }
                          >
                            <Text>{"Set"}</Text>{" "}
                            {b.plan === "Free" ? "Pro" : "Free"}
                          </button>
                        </>
                      )}
                    </section>
                  ))}
                </div>
                {list.length > limit && (
                  <button onClick={() => more(limit + 8)}>
                    <Text>{"Show more"}</Text>
                  </button>
                )}
                {!list.length && (
                  <section>
                    <Text>{"No matching businesses yet."}</Text>{" "}
                    {u.kind === "owner"
                      ? "Register a branch under Businesses for admin approval."
                      : "Approved businesses appear here."}
                  </section>
                )}
              </>
            )}
            {page === "Account" && (
              <section className="space">
                <h1>{u.name}</h1>
                {w && <Profile {...{ u, act, w, Form }} />}
                <p>
                  {u.email} · {translate(roles[role], lang)}
                </p>
                <Form
                  fields={[
                    ["old", "Current password", "password"],
                    ["password", "New password", "password"],
                  ]}
                  label="Update password"
                  submit={(v) => act("password", v, () => C(""))}
                />
                <details>
                  <summary>
                    <Text>{"One-time recovery code"}</Text>
                  </summary>
                  <p>
                    <Text>
                      {
                        "Save privately before you forget your password. Generating a new code or changing your password invalidates earlier codes."
                      }
                    </Text>
                  </p>
                  <Form
                    fields={[["old", "Current password", "password"]]}
                    label="Generate code"
                    submit={(v) => act("recovery", v, (r) => C(r.code))}
                  />
                  {code && <code>{code}</code>}
                </details>
              </section>
            )}
            {page === "Bookings" && (
              <>
                <h1 className="title">
                  <Text>{"My bookings"}</Text>
                </h1>
                {w && (
                  <details>
                    <summary>
                      <Text>{"Swap history"}</Text>
                    </summary>
                    <PagedList home={home} kind="PersonalSwaps">
                      {(r) => (
                        <p key={r.id}>
                          A{r.sender} ↔ A{r.recipient} · {r.outcome} ·{" "}
                          {when(r.expires - 120000)}
                        </p>
                      )}
                    </PagedList>
                  </details>
                )}

                <PagedList home={home} kind="Bookings">
                  {(z) => (
                    <section key={z.id}>
                      <div className="line">
                        <h3>
                          A{z.id} · {z.business} / {z.service}
                        </h3>
                        <Receipt {...z} />
                        {w && (
                          <details>
                            <summary>
                              <Text>{"Timeline"}</Text>
                            </summary>
                            {z.history.map((a, j) => (
                              <p key={j}>
                                {when(a.stamp)} · {a.action}
                              </p>
                            ))}
                          </details>
                        )}
                        {z.state === "missed" &&
                          services.some((s) => s.id === z.sid) && (
                            <button onClick={() => go("Queue", z.sid)}>
                              <Text>{"Rejoin"}</Text>
                            </button>
                          )}
                        <b>{z.state}</b>
                      </div>
                      <p>
                        {when(z.slot || z.booked)} · {money(z.fee, z.currency)}{" "}
                        · {z.paid ? "Paid" : "No payment recorded"}
                      </p>
                      {["active", "reserved"].includes(z.state) && (
                        <button onClick={() => go("Queue", z.sid)}>
                          <Text>{"View queue"}</Text>
                        </button>
                      )}
                      {z.state === "done" &&
                        services.some((s) => s.id === z.sid) && (
                          <details>
                            <summary>
                              {z.stars
                                ? z.stars +
                                  " / 5 · " +
                                  translate("Edit review", lang)
                                : translate("Rate visit", lang)}
                            </summary>
                            <Form
                              key={z.review}
                              fields={[
                                [
                                  "stars",
                                  "Rating",
                                  [5, 4, 3, 2, 1],
                                  z.stars || 5,
                                ],
                                ["review", "Review", "text", z.review || ""],
                              ]}
                              label="Save review"
                              submit={(v) =>
                                act("review", {
                                  ...v,
                                  stars: +v.stars,
                                  bid: z.bid,
                                  sid: z.sid,
                                  id: z.id,
                                })
                              }
                            />
                          </details>
                        )}
                    </section>
                  )}
                </PagedList>
              </>
            )}
            {(page === "Manage" || page === "Queue") && !data && (
              <section className="skeleton">
                <Text>{"Loading…"}</Text>
              </section>
            )}
            {page === "Manage" && data && current && (
              <Manage
                home={home}
                b={current}
                services={services.filter((z) => z.bid === bid)}
                d={data}
                act={act}
              />
            )}
            {page === "Queue" && data?.s?.id === sid && (
              <Queue home={home} key={sid} d={data} act={act} u={u} />
            )}
          </Layout>
        </Hindi.Provider>
      </div>
    </Hindi.Provider>
  );
}
function Manage({ home, b, services, d, act }) {
  const { report, staff } = d;
  const fields = (z) => [
    ["name", "Service", "text", z?.name],
    ["desk", "Counter", "text", z?.desk],
    ["minutes", "Minutes per visit", "number", z?.minutes || 10],
    ["price", "Fee (" + b.currency + ")", "number", z?.price || 0],
  ];
  const done = report.filter((z) => z.state === "done");
  function download() {
    const csv = [
      "Token,Service ID,Status,Fee,Currency,Paid,Booked UTC",
      ...report.map((z) =>
        [
          z.id,
          z.sid,
          z.state,
          z.fee,
          z.currency,
          z.paid,
          new Date(z.booked).toISOString(),
        ].join(","),
      ),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "queue-report.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <>
      <div className="line title">
        <h1>{b.name}</h1>
        <button disabled={d.exports === false} onClick={download}>
          <Text>{"Export CSV"}</Text>
        </button>
      </div>
      <SettingsForm {...{ b, act, Form }} />
      <Schedule key={b.id + JSON.stringify(b.rules)} {...{ b, act }} />
      <Counters {...{ home, b, act }} />
      <section className="ticket">
        <label>
          <Text>{"LAST"}</Text> {report.length} <Text>{"TICKETS"}</Text>
        </label>
        <footer>
          {[
            ["Completed", done.length],
            ["No-shows", report.filter((z) => z.state === "missed").length],
            ["Collected", totals(done, (z) => z.paid * z.fee)],
          ].map(([k, v]) => (
            <div key={k}>
              <label>
                <Text>{k}</Text>
              </label>
              <strong>{v}</strong>
            </div>
          ))}
        </footer>
      </section>
      <div className="grid">
        <div>
          <section>
            <h3>
              <Settings />
              <Text>{"Services & counters"}</Text>
            </h3>
            {services.map((z) => (
              <details key={z.id}>
                <summary>
                  {z.name} · {z.desk} · {z.opened ? "Open" : "Paused"}
                </summary>
                <Form
                  key={z.name + z.minutes + z.desk + z.price}
                  fields={fields(z)}
                  label="Save service"
                  submit={(v) => act("service", { ...v, sid: z.id })}
                />
                <button onClick={() => act("toggle", { sid: z.id })}>
                  {z.opened ? "Pause bookings" : "Resume"}
                </button>{" "}
                <button
                  onClick={() =>
                    confirm(ui("Archive this service?")) &&
                    act("archive", { sid: z.id })
                  }
                >
                  <Text>{"Archive"}</Text>
                </button>
              </details>
            ))}
            <details>
              <summary>
                <Plus />
                <Text>{"Add service"}</Text>
              </summary>
              <Form
                fields={fields()}
                label="Create service"
                submit={(v) => act("service", v)}
              />
            </details>
          </section>
          <section>
            <h3>
              <Text>{"Team"}</Text>
            </h3>
            {staff.map((t) => (
              <div className="line item" key={t.id}>
                {t.name} · {t.email} {t.resting ? "· On break" : ""}
                <select
                  aria-label="Assign counter"
                  value={t.desk || ""}
                  onChange={(e) =>
                    act("assign", { uid: t.id, desk: e.target.value || null })
                  }
                >
                  <option value="">
                    <Text>{"Assign desk"}</Text>
                  </option>
                  {d.counters
                    .filter((c) => ["open", "break"].includes(c.mode))
                    .map((c) => c.name)
                    .map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                </select>
                <button
                  onClick={() =>
                    confirm(
                      document.documentElement.lang === "hi"
                        ? t.name + " को इस शाखा से हटाएँ?"
                        : "Remove " + t.name + " from this branch?",
                    ) && act("remove", { uid: t.id })
                  }
                >
                  <Text>{"Remove"}</Text>
                </button>
              </div>
            ))}
            <Form
              fields={[["email", "Registered customer email", "email"]]}
              label="Add staff"
              submit={(v) => act("invite", v)}
            />
          </section>
          <section>
            <details>
              <summary>
                <Text>{"Edit branch"}</Text>
              </summary>
              {b.status === "approved" && (
                <button
                  onClick={() =>
                    confirm(
                      ui(
                        "Suspend this branch and pause bookings? An admin must restore access.",
                      ),
                    ) && act("retire")
                  }
                >
                  <Text>{"Close branch"}</Text>
                </button>
              )}
              <Form
                key={b.name + b.area}
                fields={[
                  ["name", "Business", "text", b.name],
                  ["area", "Area", "text", b.area],
                ]}
                label="Save branch"
                submit={(v) => act("edit", v)}
              />
            </details>
          </section>
        </div>
        <div>
          <section>
            <h3>
              <Text>{"Payment register"}</Text>
            </h3>
            <p>
              <Text>{"Record money already received at the desk."}</Text>
            </p>
            {done.map((z) => (
              <div className="line item" key={z.id}>
                A{z.id} · {z.service} · {money(z.fee, z.currency)}
                {z.paid ? (
                  <b>
                    <Text>{"Paid"}</Text>
                  </b>
                ) : (
                  <button
                    onClick={() =>
                      confirm(ui("Confirm payment received?")) &&
                      act("paid", {
                        id: z.id,
                        sid: z.sid,
                        expected: Math.round(Number(z.fee) * 100),
                      })
                    }
                  >
                    <Text>{"Record cash"}</Text>
                  </button>
                )}
              </div>
            ))}
          </section>
          <section>
            <h3>
              <Text>Activity log</Text>
            </h3>
            <PagedList kind="BranchLog" home={home} params={"bid=" + b.id}>
              {(l) => (
                <p key={l.id}>
                  {when(l.stamp)} · {l.name} · {ui(l.action)}{" "}
                  {l.token ? "A" + l.token : ""}
                </p>
              )}
            </PagedList>
          </section>
        </div>
      </div>
    </>
  );
}
function Queue({ home, d, act, u }) {
  const { s, staff, offer: o, reserved } = d;
  const hindi = React.useContext(Hindi);
  const [clock, tick] = state(Date.now());
  effect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const now = Math.max(clock, d.now);
  const [desk, mode] = state(staff),
    [delay, D] = state(20),
    [partner, pick] = state(0),
    [issued, issue] = state(null),
    [search, F] = state(""),
    [hour, H] = state(10),
    [tv, T] = state(false);
  const [counter, chooseCounter] = state("");
  const options = home.counters.filter(
    (c) => c.sid === s.id && c.mode !== "archived",
  );
  const current =
    options.find((c) => c.name === counter) ||
    options.find((c) => c.name === d.shift?.desk) ||
    options.find((c) => c.occupancy) ||
    options[0];
  const mine = d.q.find((x) => x.mine);
  const q = desk
    ? d.q.filter((x) => x.cid === current?.id)
    : mine
      ? d.q.filter((x) => x.cid === mine.cid)
      : d.q;
  const i = q.findIndex((x) => x.mine),
    me = q[i],
    a = q[0],
    active = desk ? a : me,
    wait = s.forecast
      ? Math.max(0, Math.ceil((s.forecast.start - now) / 60000))
      : Math.max(
          0,
          i * s.speed -
            (a?.started
              ? Math.min(s.speed, Math.floor((now - a.started) / 60000))
              : 0),
        ),
    leave = wait - (me?.travel || 0) - u.buffer;
  const choices = q.filter(
    (x, j) =>
      j > i &&
      x.online &&
      x.arrived &&
      !x.special &&
      x.swapped < (s.swaps ?? 1),
  );
  const match = partner
    ? choices.find((x) => x.id === partner)
    : choices.find((x) => (q.indexOf(x) - i) * s.minutes >= delay) ||
      choices.at(-1);
  const grace = a
    ? Math.max(0, (s.grace ?? 3) * 60 - Math.floor((now - a.called) / 1000))
    : 0;
  const mySlot = reserved.find((z) => z.mine);
  const hours = Array.from({ length: 24 }, (_, j) =>
    Number(d.history.find((x) => Number(x.hr) === j)?.n || 0),
  );
  const peak = hours.indexOf(Math.max(...hours));
  const remove = (id) =>
    confirm(hindi ? "A" + id + " रद्द करें?" : "Cancel A" + id + "?") &&
    act("cancel", { id });
  effect(() => {
    if (!staff) {
      mode(false);
      T(false);
    }
  }, [staff]);
  if (tv && staff)
    return (
      <div className="tv">
        <button
          onClick={() => {
            T(false);
            if (document.fullscreenElement) document.exitFullscreen();
          }}
        >
          <Text>{"Exit display"}</Text>
        </button>
        <h1>
          {s.business} · {a?.counter || s.desk}
        </h1>
        <p>
          <Text>{"Now calling"}</Text>
        </p>
        <h2>{a ? "A" + a.id : "—"}</h2>
        <h1>
          <Text>{"Up next"}</Text>　
          {q
            .slice(1, 6)
            .map((x) => "A" + x.id)
            .join("　")}
        </h1>
      </div>
    );
  return (
    <>
      <div className="line title">
        <div>
          <h1>{s.business}</h1>
          <div className="meta">
            <MapPin />
            {s.area} · {s.name} · {s.desk} · {money(s.price, s.currency)}
          </div>
        </div>
        {staff && (
          <div>
            <button onClick={() => mode(!desk)}>
              {desk ? "Customer view" : "Staff desk"}
            </button>{" "}
            <button
              onClick={() => {
                T(true);
                document.documentElement.requestFullscreen?.().catch(() => {});
              }}
            >
              <Monitor />
              <Text>{"TV display"}</Text>
            </button>
          </div>
        )}
      </div>
      {o && me && (
        <section className="notice">
          A{o.sender} → A{o.recipient} ·{" "}
          {Math.max(0, Math.ceil((o.expires - now) / 1000))}
          <Text>{"s left"}</Text>　
          {(me.id === o.sender ? ["withdraw"] : ["accept", "decline"]).map(
            (op) => (
              <button
                key={op}
                onClick={() => act(op, { id: me.id, expires: o.expires })}
              >
                {op}
              </button>
            ),
          )}
        </section>
      )}
      <article>
        <div className="stack">
          <section className="ticket">
            <svg className="waves" viewBox="0 0 300 170">
              {Array.from({ length: 22 }, (_, k) => (
                <path
                  key={k}
                  d={
                    "M0 " +
                    (145 + k * 4) +
                    " C140 " +
                    (162 - k * 4) +
                    " 86 " +
                    (15 + k * 9) +
                    " 310 " +
                    (k * 5 - 38)
                  }
                  fill="none"
                  stroke="#56dfce"
                  strokeWidth=".8"
                />
              ))}
            </svg>
            <div className="line">
              <label>
                <Ticket />
                {desk
                  ? "NOW CALLING"
                  : me
                    ? "YOUR TOKEN"
                    : mySlot
                      ? "APPOINTMENT"
                      : "NEXT AVAILABLE"}
              </label>
              <b>
                {active
                  ? active.arrived
                    ? "Checked in"
                    : "En route"
                  : s.opened
                    ? "Open"
                    : "Paused"}
              </b>
            </div>
            <h2>
              {active
                ? "A" + active.id
                : mySlot
                  ? "A" + mySlot.id
                  : q.length * s.minutes + " min"}
            </h2>
            <div>
              {active?.name || (mySlot ? when(mySlot.slot) : "Estimated wait")}{" "}
              · {s.minutes} <Text>{"min per visit"}</Text>{" "}
              {active?.counter && " · " + active.counter}
            </div>
            <footer>
              <div>
                <label>
                  <Users />
                  {!desk && me ? "People ahead" : "In queue"}
                </label>
                <strong>{!desk && me ? i : q.length}</strong>
              </div>
              <div>
                <label>
                  <Clock3 />
                  {!desk && me ? "Est. wait" : "Next opening"}
                </label>
                <strong>
                  {!desk && me ? (s.paused ? "—" : wait) : q.length * s.minutes}{" "}
                  <Text>{"min"}</Text>
                </strong>
              </div>
            </footer>
          </section>
          {desk && staff ? (
            <>
              <section>
                <h3>
                  <Monitor />
                  <Text>{"Counter controls"}</Text>
                </h3>
                <p>{a ? "Current token · A" + a.id : "No one waiting"}</p>
                {!d.owner && (
                  <button
                    onClick={() => act("break", { resting: !d.shift?.resting })}
                  >
                    {d.shift?.resting ? "End break" : "Take break"}{" "}
                    {d.shift?.desk}
                  </button>
                )}
                {d.misses.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      const reason = prompt(ui("Reason for lifting cooldown"));
                      if (reason) act("override", { id: m.id, reason });
                    }}
                  >
                    <Text>{"Lift A"}</Text>
                    {m.id} <Text>{"cooldown"}</Text>{" "}
                    {m.appeal && " · " + m.appeal}
                  </button>
                ))}
                {a && (
                  <div className="flex flex-wrap gap-2 my-3">
                    <Receipt id={a.id} />
                    <button onClick={() => act("recall", { id: a.id })}>
                      <Text>{"Recall"}</Text>
                    </button>
                    <button
                      disabled={!!a.started || q.length < 2}
                      onClick={() => act("hold", { id: a.id })}
                    >
                      <Text>{"Move to back"}</Text>
                    </button>
                    {!!a.arrived && !a.started && (
                      <button onClick={() => act("start", { id: a.id })}>
                        <Text>{"Start service"}</Text>
                      </button>
                    )}
                    {!a.started && (
                      <select
                        aria-label="Transfer customer"
                        value=""
                        onChange={(e) =>
                          act("transfer", { id: a.id, desk: e.target.value })
                        }
                      >
                        <option value="" disabled>
                          <Text>{"Transfer ·"}</Text> {a.counter}
                        </option>
                        {options
                          .filter(
                            (c) =>
                              c.mode === "open" &&
                              !c.resting &&
                              c.occupancy < c.capacity &&
                              c.id !== a.cid,
                          )
                          .map((c) => (
                            <option key={c.id}>{c.name}</option>
                          ))}
                      </select>
                    )}
                  </div>
                )}
                {a &&
                  (a.arrived ? (
                    <button
                      className="primary"
                      onClick={() => act("finish", { id: a.id })}
                    >
                      <Text>{"Finish A"}</Text>
                      {a.id} <Text>{"& call next"}</Text>
                    </button>
                  ) : (
                    <>
                      <button onClick={() => act("here", { id: a.id })}>
                        <Text>{"Check in A"}</Text>
                        {a.id}
                      </button>
                      <button
                        disabled={!!grace}
                        onClick={() => act("miss", { id: a.id })}
                      >
                        <Text>{"No-show"}</Text> {grace ? grace + "s" : ""}
                      </button>
                    </>
                  ))}
                <details>
                  <summary>
                    <Text>{"QR check-in"}</Text>
                  </summary>
                  <Scanner act={act} />
                  <Form
                    fields={[
                      ["pin", "Scan with a USB QR reader or paste token code"],
                    ]}
                    label="Verify token"
                    submit={(v) => act("scan", v)}
                  />
                </details>
              </section>
              <section>
                <h3>
                  <Plus />
                  <Text>{"Walk-in token"}</Text>
                </h3>
                <Form
                  fields={[["name", "Customer name"]]}
                  label="Issue token"
                  submit={(v) =>
                    act("walk", { ...v, desk: current?.name }, issue)
                  }
                >
                  <label>
                    <Text>{"Mobile (optional)"}</Text>
                    <input name="mobile" type="tel" maxLength="20" />
                  </label>
                </Form>
                {issued && <Receipt id={issued.id} />}
              </section>
            </>
          ) : me ? (
            <>
              <section>
                <h3>
                  <Navigation />
                  <Text>{"Leave home alert"}</Text>
                </h3>
                <Receipt id={me.id} />
                <progress max={q.length} value={q.length - i} />
                <p aria-live="polite">
                  {s.paused
                    ? "Counter paused"
                    : me.arrived
                      ? "Checked in"
                      : !i
                        ? "Your turn!"
                        : leave <= 0
                          ? "Leave now to reach on time."
                          : "Leave in " +
                            leave +
                            " minutes. Includes a " +
                            u.buffer +
                            " min buffer."}
                </p>
                {!me.arrived && (
                  <>
                    {s.latitude != null && (
                      <button
                        onClick={() =>
                          locate((pos) => {
                            const km = distance(pos, s),
                              minutes = Math.ceil(km * 12);
                            if (
                              minutes <= 180 &&
                              confirm(
                                km.toFixed(1) +
                                  " km straight-line. Use " +
                                  minutes +
                                  " min walking at 5 km/h?",
                              )
                            )
                              act("travel", { id: me.id, minutes });
                          })
                        }
                      >
                        <Text>{"Estimate walking time"}</Text>
                      </button>
                    )}
                    <select
                      aria-label="Travel minutes"
                      value={me.travel}
                      onChange={(e) =>
                        act("travel", { id: me.id, minutes: +e.target.value })
                      }
                    >
                      {[
                        ...new Set([
                          0,
                          5,
                          10,
                          15,
                          20,
                          30,
                          45,
                          60,
                          90,
                          me.travel,
                        ]),
                      ].map((n) => (
                        <option key={n} value={n}>
                          {n} <Text>{"min trip"}</Text>
                        </option>
                      ))}
                    </select>{" "}
                    <button onClick={() => act("here", { id: me.id })}>
                      <Text>{"I’ve arrived"}</Text>
                    </button>
                  </>
                )}
                <details>
                  <summary>
                    <Text>{"Show check-in QR"}</Text>
                  </summary>
                  <img width="160" src={d.code} alt="Private check-in code" />
                  <p>{d.pin}</p>
                </details>
              </section>
              {i > 0 && !me.special && me.swapped < (s.swaps ?? 1) && (
                <section>
                  <h3>
                    <ArrowLeftRight />
                    <Text>{"Smart swap"}</Text>
                  </h3>
                  <p>
                    {match
                      ? "A" +
                        match.id +
                        " is here. Gain " +
                        (q.indexOf(match) - i) * s.minutes +
                        " minutes if they accept."
                      : "Waiting for a checked-in customer behind you."}
                  </p>
                  <div className="line">
                    <input
                      aria-label="Custom delay"
                      type="number"
                      min="1"
                      max="180"
                      value={delay}
                      onChange={(e) => D(+e.target.value)}
                    />
                    <select
                      aria-label="Partner"
                      value={partner}
                      onChange={(e) => pick(+e.target.value)}
                    >
                      <option value="0">
                        <Text>{"Recommended"}</Text>
                      </option>
                      {choices.map((x) => (
                        <option value={x.id} key={x.id}>
                          A{x.id} · {q.indexOf(x) * s.minutes}{" "}
                          <Text>{"min"}</Text>
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Delay"
                      value={delay}
                      onChange={(e) => D(+e.target.value)}
                    >
                      {[5, 10, 15, 20, 30, 45, 60].map((n) => (
                        <option key={n} value={n}>
                          +{n} <Text>{"min"}</Text>
                        </option>
                      ))}
                    </select>
                    <button
                      disabled={!match || !!o || delay < 1 || delay > 180}
                      className="primary grow"
                      onClick={() =>
                        confirm(
                          hindi
                            ? "A" +
                                match.id +
                                " से अनुरोध करें? अनुमानित नई प्रतीक्षा " +
                                q.indexOf(match) * s.minutes +
                                " मिनट।"
                            : "Request A" +
                                match.id +
                                "? New wait approximately " +
                                q.indexOf(match) * s.minutes +
                                " min.",
                        ) &&
                        act("late", {
                          id: me.id,
                          minutes: delay,
                          partner: match.id,
                        })
                      }
                    >
                      <Text>{"Running late"}</Text> <ArrowRight />
                    </button>
                  </div>
                </section>
              )}
              <button onClick={() => remove(me.id)}>
                <Text>{"Cancel token"}</Text>
              </button>
            </>
          ) : (
            !mySlot && (
              <section>
                <h3>
                  <Ticket />
                  <Text>{"Book a visit"}</Text>
                </h3>
                {d.cooldown > now ? (
                  <p role="timer">
                    <Text>{"Missed turn · Rejoin in"}</Text>{" "}
                    {Math.ceil((d.cooldown - now) / 1000)}
                    {ui("s")}
                  </p>
                ) : s.opened ? (
                  <>
                    <Form
                      fields={[
                        ["name", "Your name or family member", "text", u.name],
                      ]}
                      submit={(v) => act("join", v)}
                      label="Join queue"
                    />
                    <details>
                      <summary>
                        <CalendarDays />
                        <Text>{"Schedule arrival"}</Text>
                      </summary>
                      <p>
                        <Text>
                          {
                            "Reserve a check-in time within 30 days. Join the live line from 10 minutes before arrival. Service time may vary."
                          }
                        </Text>
                      </p>
                      <Slots {...{ s, now, act }} />
                      <Form
                        fields={[
                          ["slot", "Arrival (local time)", "datetime-local"],
                        ]}
                        label="Reserve"
                        submit={(v) => act("reserve", v)}
                      />
                    </details>
                  </>
                ) : (
                  <p>
                    <Text>{"Bookings paused"}</Text>
                  </p>
                )}
              </section>
            )
          )}
          {(desk || mySlot) && (
            <section>
              <h3>
                <Text>{"Scheduled arrivals"}</Text>
              </h3>
              {reserved
                .filter((z) => desk || z.mine)
                .map((z) => (
                  <div className="line item" key={z.id}>
                    <p>
                      A{z.id} · {z.name} · {when(z.slot)}
                    </p>
                    <button
                      disabled={!z.approved || now < z.slot - 600000}
                      onClick={() => act("activate", { id: z.id })}
                    >
                      <Text>{"Check in"}</Text>
                    </button>
                    {desk && !z.approved && (
                      <button onClick={() => act("approve", { id: z.id })}>
                        <Text>{"Approve"}</Text>
                      </button>
                    )}
                    {!!z.approved && (
                      <b>
                        <Text>{"Approved"}</Text>
                      </b>
                    )}
                    <details>
                      <summary>
                        <Text>{"Reschedule"}</Text>
                      </summary>
                      <Form
                        fields={[["slot", "New time", "datetime-local"]]}
                        submit={(v) => act("reschedule", { ...v, id: z.id })}
                        label="Move"
                      />
                    </details>
                    <button onClick={() => remove(z.id)}>
                      <Text>{"Cancel"}</Text>
                    </button>
                  </div>
                ))}
            </section>
          )}
        </div>
        <div className="stack">
          <Crowd patterns={d.patterns} />
          <section className="table">
            <div className="line">
              <h3>
                <Activity />
                <Text>{"Live queue"}</Text>{" "}
                <b>
                  {q.length} <Text>{"active"}</Text>
                </b>
              </h3>
              <small>
                <Text>{"Live updates"}</Text>
              </small>
            </div>
            {desk && (
              <>
                <select
                  aria-label="Queue counter"
                  value={current?.name || ""}
                  onChange={(e) => chooseCounter(e.target.value)}
                >
                  {options.map((c) => (
                    <option key={c.id}>{c.name}</option>
                  ))}
                </select>
                <input
                  placeholder="Find a token or customer"
                  onChange={(e) => F(e.target.value)}
                />
              </>
            )}
            <div className="row head">
              <span>
                <Text>{"Token"}</Text>
              </span>
              <span>
                <Text>{"Customer"}</Text>
              </span>
              <span>
                <Text>{"Status"}</Text>
              </span>
              <span>
                <Text>{"Wait"}</Text>
              </span>
            </div>
            <div className="scroll">
              {q.map((x, j) =>
                desk &&
                !("A" + x.id + " " + x.name)
                  .toLowerCase()
                  .includes(search.toLowerCase()) ? null : (
                  <div key={x.id} className={"row " + (x.mine ? "mine" : "")}>
                    <strong>
                      A{x.id}
                      {x.special
                        ? " ★"
                        : desk && (
                            <button
                              className="link"
                              title="Exclude priority or emergency visit from swaps"
                              onClick={() =>
                                confirm(
                                  hindi
                                    ? "प्राथमिकता दें और जगह बदलने से बाहर रखें?"
                                    : "Mark priority and exclude from swapping?",
                                ) && act("priority", { id: x.id })
                              }
                            >
                              ☆
                            </button>
                          )}
                    </strong>
                    <span>{x.mine ? ui("You") : x.name}</span>
                    <span>
                      {desk && !x.arrived ? (
                        <button
                          className="link"
                          onClick={() => act("here", { id: x.id })}
                        >
                          <Text>{"Check in"}</Text>
                        </button>
                      ) : (
                        <b
                          className={j ? (x.arrived ? "" : "away") : "serving"}
                        >
                          {!j
                            ? x.arrived
                              ? "Serving"
                              : "Called"
                            : x.arrived
                              ? "Here"
                              : "En route"}
                        </b>
                      )}
                    </span>
                    <span>{j ? j * s.minutes + " min" : "Now"}</span>
                  </div>
                ),
              )}
              {!q.length && (
                <p>
                  <Text>{"Queue is empty."}</Text>
                </p>
              )}
            </div>
          </section>
          <section>
            <h3>
              <ChartColumn />
              <Text>{"Crowd forecast"}</Text>
            </h3>
            <p>
              {d.history.length
                ? "Peak booking hour · " + peak + ":00 " + s.rules.tz
                : "No booking history yet"}
            </p>
            <small>
              <Text>{"Last 28 days ·"}</Text> {hour}:00 {s.rules.tz} ·{" "}
              {hours[hour]} <Text>{"bookings"}</Text>
            </small>
            {[0, 12].map((start) => (
              <div className="bars space" key={start}>
                {hours.slice(start, start + 12).map((v, j) => (
                  <button
                    key={j}
                    onClick={() => H(j + start)}
                    onMouseEnter={() => H(j + start)}
                  >
                    <div
                      style={{
                        height: 3 + (40 * v) / Math.max(...hours, 1),
                        background: hour === j + start ? "#008577" : "#bae4df",
                      }}
                    />
                    {j + start}
                  </button>
                ))}
              </div>
            ))}
          </section>
          <section>
            <h3>
              <Text>{"Recent reviews"}</Text>
            </h3>
            {d.reviews.length ? (
              d.reviews.map((v, j) => (
                <p key={j}>
                  ★ {v.stars} · {v.review}
                </p>
              ))
            ) : (
              <p>
                <Text>{"No ratings yet."}</Text>
              </p>
            )}
          </section>
        </div>
      </article>
    </>
  );
}
export default App;
