import { Text, translate } from "../context/Language";
import React, { useState, useEffect } from "react";
import {
  ArrowRight,
  Clock3,
  MapPin,
  CheckCircle2,
  ArrowLeftRight,
  Store,
  Scissors,
  Stethoscope,
  Landmark,
  Microscope,
  Car,
  Building2,
  Utensils,
  Smartphone,
  Shapes,
} from "lucide-react";
import { motion } from "framer-motion";
import axios from "axios";
export const categories = [
  "Salon",
  "Clinic",
  "Bank",
  "Diagnostic centre",
  "Vehicle service centre",
  "Government office",
  "Restaurant",
  "Mobile repair shop",
  "Other",
];
export default function Landing({ Logo, Login, login, lang, language }) {
  const [mode, set] = useState(""),
    [swap, toggle] = useState(false),
    [query, search] = useState(""),
    [data, load] = useState({ places: [] });
  useEffect(() => {
    const refresh = () =>
      axios
        .get("/api/public")
        .then((r) => {
          load(r.data);
          if (!localStorage.lang) language(r.data.settings?.language === "hi");
        })
        .catch(() => load({ places: [], error: true }));
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, []);
  const open = (m) => {
    set(m);
    window.scrollTo(0, 0);
  };
  const places = data.places.filter((p) =>
    [p.name, p.area, p.category]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  if (mode)
    return (
      <>
        <nav>
          <button onClick={() => open("")}>
            <Text>{"← QueueSwap"}</Text>
          </button>
        </nav>
        <Login login={login} initial={mode} />
      </>
    );
  return (
    <main className="landing">
      <nav>
        {data.settings?.logo ? (
          <img
            height="40"
            width="40"
            alt={data.settings.name}
            src={data.settings.logo}
          />
        ) : (
          <Logo />
        )}
        <div className="grow" />
        <button
          onClick={() => {
            localStorage.lang = lang ? "en" : "hi";
            language(!lang);
          }}
        >
          {lang ? "EN" : "हिंदी"}
        </button>
        {data.demo && (
          <select
            className="demoPick"
            aria-label="Demo role"
            value=""
            onChange={(e) => login({ action: "demo", role: e.target.value })}
          >
            <option disabled value="">
              <Text>{"Demo login"}</Text>
            </option>
            {["admin", "owner", "staff", "customer"].map((role) => (
              <option key={role} value={role}>
                {role === "admin"
                  ? "Super Admin"
                  : role === "owner"
                    ? "Business Owner"
                    : role === "staff"
                      ? "Staff"
                      : "Customer"}
              </option>
            ))}
          </select>
        )}
        <a href="#find">
          <Text>Find a business</Text>
        </a>
        <a href="#guide">
          <Text>How it works</Text>
        </a>
        <a href="#teams">
          <Text>For businesses</Text>
        </a>
        <button onClick={() => open("login")}>
          <Text>Sign in</Text>
        </button>
        <button className="primary" onClick={() => open("customer")}>
          <Text>Get started</Text>
        </button>
      </nav>
      {data.settings && (
        <>
          <p>
            {data.settings.name} · {data.settings.support}{" "}
            {data.settings.announcement}
          </p>
          {data.settings.maintenance && (
            <p role="alert">
              <Text>{"Under maintenance"}</Text>
            </p>
          )}
          {(data.settings.terms || data.settings.privacy) && (
            <details>
              <summary>
                <Text>Terms & privacy</Text>
              </summary>
              <p>{data.settings.terms}</p>
              <p>{data.settings.privacy}</p>
            </details>
          )}
        </>
      )}
      <div className="hero grid">
        <div>
          <small>
            <Text>YOUR TIME. YOUR TURN. YOUR CHOICE.</Text>
          </small>
          <h1>
            <Text>Keep your place.</Text>
            <br />
            <span>
              <Text>Free your time.</Text>
            </span>
          </h1>
          <p>
            <Text>
              Join a local queue from anywhere. Track your turn, know when to
              leave and swap places if plans change.
            </Text>
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              className="primary"
              onClick={() => document.getElementById("find").scrollIntoView()}
            >
              <Text>Explore queues</Text> <ArrowRight />
            </button>
            <button onClick={() => open("owner")}>
              <Store /> <Text>Register your business</Text>
            </button>
          </div>
        </div>
        <div className="stage">
          <section>
            <div className="line">
              <h3>
                <Text>{"Willow Studio"}</Text>
              </h3>
              <b>
                <Text>Sample queue</Text>
              </b>
            </div>
            <p>
              <Text>{"Haircut · Counter 01"}</Text>
            </p>
            {["A102", ...(swap ? ["A104", "A103"] : ["A103", "A104"])].map(
              (id, i) => (
                <motion.div
                  layout
                  key={id}
                  className={"line visitor " + (id === "A103" ? "you" : "")}
                >
                  <strong>
                    {id}
                    {id === "A103" ? " · You" : ""}
                  </strong>
                  {i ? (
                    <span>
                      <Clock3 /> {i * 10} <Text>{"min"}</Text>
                    </span>
                  ) : (
                    <span>
                      <CheckCircle2 /> <Text>{"Serving"}</Text>
                    </span>
                  )}
                </motion.div>
              ),
            )}
            <div className="demoExplanation" aria-live="polite">
              <Text>
                {swap
                  ? "Swap accepted. You have 10 extra minutes, and A104 goes first."
                  : "Running late? A104 is already here. See what happens if you both agree."}
              </Text>
            </div>
            <button className="primary" onClick={() => toggle(!swap)}>
              <ArrowLeftRight />
              <Text>{swap ? "Reset sample" : "Try an agreed swap"}</Text>
            </button>
          </section>
        </div>
      </div>
      <section id="find">
        <div className="line findHeading">
          <h2>
            <Text>Find a queue nearby</Text>
          </h2>
          {!data.error && (
            <small>
              <Text>Updated every 15 seconds</Text>
            </small>
          )}
        </div>
        <input
          type="search"
          aria-label="Find nearby businesses"
          placeholder={translate("Enter your city, locality or business", lang)}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <div className="flex flex-wrap gap-2 my-4">
          {categories.map((c, i) => (
            <button key={c} onClick={() => search(c === query ? "" : c)}>
              {React.createElement(
                [
                  Scissors,
                  Stethoscope,
                  Landmark,
                  Microscope,
                  Car,
                  Building2,
                  Utensils,
                  Smartphone,
                  Shapes,
                ][i],
              )}
              <Text>{c}</Text>
            </button>
          ))}
        </div>
        {!places.length && (
          <p>
            <Text>
              {data.error
                ? "Directory unavailable. Reload to retry."
                : "No matching businesses yet."}
            </Text>
          </p>
        )}
        {places.map((p) => (
          <div key={p.id} className="line item">
            <strong>
              <MapPin /> {p.name} · {p.area}
            </strong>
            <span className={"stamp " + (p.available ? "open" : "paused")}>
              <Text>{p.available ? "Taking bookings" : "Unavailable"}</Text>
            </span>
            <button
              disabled={!p.available}
              onClick={() => {
                sessionStorage.branch = p.id;
                open("login");
              }}
            >
              <Text>Join</Text> <ArrowRight />
            </button>
          </div>
        ))}
      </section>
      <h2 id="guide">
        <Text>How it works</Text>
      </h2>
      <div className="grid">
        {[
          [
            "01   Choose a service",
            "Compare queues and prices, then book for yourself or a family member.",
          ],
          [
            "02   Follow your token",
            "Use your estimated wait and travel time to plan when to leave.",
          ],
          [
            "03   Running late?",
            "Request a later place from someone already there. Positions change only after acceptance.",
          ],
          [
            "04   At the counter",
            "Show your private QR to check in. Staff can manage walk-ins and online visits together.",
          ],
        ].map(([title, body]) => (
          <section key={title}>
            <h3>
              <Text>{title}</Text>
            </h3>
            <p>
              <Text>{body}</Text>
            </p>
          </section>
        ))}
      </div>
      <div className="pair audiences" id="teams">
        <section>
          <Clock3 />
          <h2>
            <Text>{"Plan the trip around your turn"}</Text>
          </h2>
          <p>
            <Text>
              {
                "Set your travel time, see how many people are ahead and keep a check-in QR on your phone. If plans change, request a later place."
              }
            </Text>
          </p>
          <button onClick={() => open("customer")}>
            <Text>{"Create a customer account"}</Text> <ArrowRight />
          </button>
        </section>
        <section>
          <Store />
          <h2>
            <Text>{"Bring the whole desk together"}</Text>
          </h2>
          <p>
            <Text>
              {
                "Manage appointments and walk-ins in one line. Assign staff to counters, show calls on a reception screen and review each branch’s performance."
              }
            </Text>
          </p>
          <button onClick={() => open("owner")}>
            <Text>{"Create a business account"}</Text> <ArrowRight />
          </button>
        </section>
      </div>
      <h2>
        <Text>Common questions</Text>
      </h2>
      <details>
        <summary>
          <Text>{"Can I sell a place?"}</Text>
        </summary>
        <p>
          <Text>
            {"No. A swap only exchanges positions within one service."}
          </Text>
        </p>
      </details>
      <details>
        <summary>
          <Text>{"Do businesses need special hardware?"}</Text>
        </summary>
        <p>
          <Text>
            {
              "A browser runs the staff desk and reception display. Staff can type check-in codes."
            }
          </Text>
        </p>
      </details>
      <details>
        <summary>
          <Text>{"Can I book for a family member?"}</Text>
        </summary>
        <p>
          <Text>
            {
              "Yes. Choose a service and enter their name when joining the queue. You control the ticket from your account."
            }
          </Text>
        </p>
      </details>
      <footer className="line publicFoot">
        {data.settings?.logo ? (
          <img
            height="40"
            width="40"
            alt={data.settings.name}
            src={data.settings.logo}
          />
        ) : (
          <Logo />
        )}
        <span>
          <Text>{"Your Time. Your Turn. Your Choice."}</Text>
        </span>
        <a href="#guide">
          <Text>How it works</Text>
        </a>
        <a href="#teams">
          <Text>For businesses</Text>
        </a>
        <a href="#find">
          <Text>{"Find a queue ↑"}</Text>
        </a>
      </footer>
    </main>
  );
}
