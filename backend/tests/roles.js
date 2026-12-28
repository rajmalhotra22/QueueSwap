const { chromium } = require("../../frontend/node_modules/playwright");
const assert = require("node:assert/strict");
module.exports = async (db) => {
  assert.equal(process.env.QS_TEST, "1");
  const browser = await chromium.launch(
    process.env.QS_CHROME
      ? { executablePath: process.env.QS_CHROME }
      : { channel: "chrome" },
  );
  const failures = [],
    secrets = new WeakMap();
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const visible = (p, text) =>
    p.getByText(text, { exact: true }).first().waitFor();
  const fill = async (p, label, fields) => {
    const form = p
      .locator("form")
      .filter({ has: p.getByRole("button", { name: label, exact: true }) })
      .first();
    for (const [key, v] of Object.entries(fields))
      await form.locator('input[name="' + key + '"]').fill(String(v));
    await click(form, label);
  };
  const accept = (dialog) => dialog.accept();
  const join = async (kind) => {
    const p = await browser.newPage();
    p.setDefaultTimeout(7500);
    p.on("dialog", accept);
    p.on("pageerror", (e) => failures.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400 && r.status() !== 401)
        failures.push(kind + " " + r.status() + " " + r.url().split("?")[0]);
    });
    await p.goto("http://127.0.0.1:5088/");
    const admin = kind === "admin",
      owner = kind === "owner";
    await click(
      p,
      admin ? "Sign in" : owner ? "Register your business" : "Get started",
    );
    const fields = admin
      ? { email: "admin@queueswap.local", password: process.env.ADMIN_PASSWORD }
      : {
          name: kind,
          email: kind + "@example.invalid",
          password: require("crypto").randomUUID(),
        };
    secrets.set(p, fields.password);
    await fill(p, admin ? "Sign in" : "Create account", fields);
    await p.waitForURL(
      "**/" + (admin || owner ? kind : "customer") + "/dashboard",
    );
    return p;
  };
  try {
    const [admin, o, c, a, b] = await Promise.all(
      ["admin", "owner", "reception", "early", "later"].map(join),
    );
    console.log("Registration and role routes passed");
    await click(o, "Branches");
    await o.locator("summary").filter({ hasText: "Register business" }).click();
    await fill(o, "Register business", { name: "Clinic West", area: "East" });
    await visible(o, "pending");
    await click(admin, "Business Management");
    await click(
      admin.locator("section").filter({ hasText: "Clinic West" }).first(),
      "Approve",
    );
    await visible(o, "approved");
    const section = admin
      .locator("section")
      .filter({ hasText: "Clinic West" })
      .first();
    await click(section, "Suspend");
    await visible(o, "suspended");
    await click(section, "Approve");
    await visible(o, "approved");
    await click(o, "Manage");
    await o.locator("summary").filter({ hasText: "Add service" }).click();
    await fill(o, "Create service", {
      name: "Intake",
      desk: "Window 1",
      minutes: 12,
      price: 230,
    });
    await visible(o, "Intake · Window 1 · Open");
    await o.getByText("Branch profile, hours & queue rules").click();
    await fill(o, "Update rules", { contact: "Front desk", capacity: 25 });
    await o.getByText("Weekly hours & booking policy").click();
    // Keep both reservations within a single business day even near local midnight.
    const zone = new Date().getUTCHours() >= 22 ? "Asia/Kolkata" : "UTC";
    await o.getByLabel("Timezone").fill(zone);
    await o.getByLabel("Manual approval").check();
    await click(o, "Save schedule");
    await click(o, "Confirm");
    await o.getByText("Edit branch", { exact: true }).click();
    await fill(o, "Save branch", { area: "West" });
    await o.getByText("Intake · Window 1 · Open").click();
    await fill(o, "Save service", { price: 240 });
    await click(o, "Pause bookings");
    await click(o, "Resume");
    await visible(o, "Intake · Window 1 · Open");
    const redundant = [];
    const watch = (r) => {
      if (r.url().includes("/api/list/Swaps?")) redundant.push(r.url());
    };
    c.on("request", watch);
    await c.reload();
    await c.getByText("Swap requests", { exact: true }).first().waitFor();
    await fill(o, "Add staff", { email: "reception@example.invalid" });
    await visible(c, "Waiting for a counter assignment");
    c.off("request", watch);
    assert.deepEqual(redundant, []);
    await o.getByLabel("Assign counter").selectOption("Window 1");
    await visible(c, "Ready for a visitor");
    console.log("Approval, service, staff promotion and assignment passed");
    const api = async (page, route, body) => {
      const url = "http://127.0.0.1:5088/api/" + route;
      const res = body
        ? await page.request.post(url, { data: body })
        : await page.request.get(url);
      assert.equal(res.status(), 200, route);
      return res.json();
    };
    const branch = (await api(o, "home")).businesses.find(
      (v) => v.name === "Clinic West",
    );
    await api(o, "action", {
      op: "policy",
      bid: branch.id,
      points: 12,
      cost: 20,
      steps: [15, 15, 60, 1440],
      window: 30,
    });
    await click(c, "Break mode");
    await click(c, "Resume shift");
    await click(c, "Generate Walk-in Token");
    await fill(c, "Issue walk-in token", { name: "Walkup" });
    await c.getByText("Ticket PDF").first().waitFor();
    await click(c, "Dashboard");
    for (const p of [a, b]) {
      await click(p, "Explore Businesses");
      await p.getByPlaceholder("Search queues").fill("Clinic West");
      await click(p, "Favourite");
      await click(p, "Open");
      await click(p, "Join queue");
      await visible(p, "Leave home alert");
      await click(p, "Dashboard");
      await p.locator(".digital img").waitFor();
    }
    await click(c, "Call Next");
    await click(c, "Recall");
    await click(a, "Leave Home Alert");
    await a.getByLabel("Travel minutes").selectOption("5");
    await click(b, "Live queue ↗");
    await b.getByText("Show check-in QR").click();
    const pin = await b
      .locator("details")
      .filter({ hasText: "Show check-in QR" })
      .locator("p")
      .innerText();
    await click(c, "QR Scanner");
    await fill(c, "Verify & check in", { pin });
    await visible(b, "Checked in");
    await click(c, "Dashboard");
    await click(b, "Dashboard");
    await b.locator(".digital img").waitFor();
    await click(o, "Live Queues");
    await click(o, "Open Intake");
    const order = async (first, last) => {
      for (const [page, selector] of [
        [o, ".scroll .row"],
        [c, "tbody tr"],
      ]) {
        await page.waitForFunction(
          ({ selector, first, last }) => {
            const names = Array.from(
              document.querySelectorAll(selector),
              (r) => r.innerText,
            );
            const index = (name) => names.findIndex((v) => v.includes(name));
            return index(first) >= 0 && index(last) > index(first);
          },
          { selector, first, last },
          { timeout: 4500 },
        );
      }
    };
    await order("early", "later");
    await click(a, "Running Late");
    await a
      .getByRole("button", { name: /Request A/ })
      .first()
      .click();
    await click(b, "accept");
    await b
      .locator(".journey strong")
      .first()
      .getByText("1", { exact: true })
      .waitFor();
    await a
      .locator(".journey strong")
      .first()
      .getByText("2", { exact: true })
      .waitFor();
    await order("later", "early");
    console.log("Two-customer swap passed");
    const observer = await browser.newPage({
      storageState: await o.context().storageState(),
    });
    observer.setDefaultTimeout(7000);
    await observer.goto("http://127.0.0.1:5088/owner/reports");
    const metric = async (key, value) => {
      await observer.waitForFunction(
        ({ key, value }) =>
          Array.from(document.querySelectorAll(".trends tbody tr")).some(
            (r) =>
              r.cells[0].innerText === key && r.cells[1].innerText === value,
          ),
        { key, value },
      );
    };
    const chart = (title, value) =>
      observer.waitForFunction(
        ({ title, value }) => {
          const charts = Array.from(
            document.querySelectorAll("section > dl.sr-only"),
          );
          const matches = charts.filter(
            (dl) => dl.nextElementSibling?.textContent.trim() === title,
          );
          return (
            matches.length > 0 &&
            matches.every(
              (dl) =>
                Array.from(dl.querySelectorAll("dd")).reduce(
                  (n, x) => n + Number(x.textContent),
                  0,
                ) === value &&
                dl.parentElement.querySelector("svg.recharts-surface"),
            )
          );
        },
        { title, value },
      );
    await metric("Completed", "0");
    await click(c, "Start Service");
    await click(c, "Complete Service");
    await c.locator(".tokenHero").getByText(/later/).first().waitFor();
    await click(c, "Start Service");
    await click(c, "Complete Service");
    await metric("Completed", "2");
    for (const title of [
      "Completed by staff ID",
      "Completed by counter",
      "Completed by service",
    ])
      await chart(title, 2);
    await observer
      .locator(".trends .recharts-bar-rectangle")
      .first()
      .waitFor({ state: "attached" });
    await visible(b, "No active ticket");
    await click(a, "Cancel Booking");
    await visible(a, "No active ticket");
    await click(o, "Payments");
    await click(o, "Record cash");
    await o.getByText("Invoice PDF", { exact: false }).first().waitFor();
    await metric("Paid (INR)", "240");
    await chart("Net payments by service", 240);
    await chart("Net payments by booking day · INR", 240);
    await observer
      .locator(".trends .recharts-area")
      .first()
      .waitFor({ state: "attached" });
    assert.equal((await api(b, "control")).balances[branch.id], 12);
    await click(b, "Booking History");
    const receipt = await b
      .locator('a[href*="receipt"]')
      .first()
      .evaluate((a) => a.href);
    const invoice = await b.request.get(receipt);
    assert.equal(invoice.status(), 200);
    assert.equal((await invoice.body()).subarray(0, 4).toString(), "%PDF");
    await b.getByText("Rate visit", { exact: true }).first().click();
    await fill(b, "Save review", { review: "Quick service" });
    await b
      .getByText(/Edit review/)
      .first()
      .waitFor();
    assert.ok(
      (await api(o, "list/Reviews?page=1")).rows.some(
        (v) => v.review === "Quick service",
      ),
    );
    await metric("Rating", "5");
    await observer
      .locator(".summaryList div")
      .filter({ hasText: "Rating / 5" })
      .getByText("5.0", { exact: true })
      .waitFor();
    await observer.reload();
    await metric("Completed", "2");
    await metric("Paid (INR)", "240");
    await metric("Rating", "5");
    assert.ok((await observer.locator(".recharts-surface").count()) > 0);
    await observer.close();
    await click(o, "Reports");
    for (const name of ["Export CSV", "Excel XML"]) {
      const [download] = await Promise.all([
        o.waitForEvent("download"),
        click(o, name),
      ]);
      assert.equal(await download.failure(), null);
      const content = require("node:fs").readFileSync(
        await download.path(),
        "utf8",
      );
      if (name === "Excel XML") {
        const cells = await o.evaluate((text) => {
          const doc = new DOMParser().parseFromString(text, "application/xml");
          return doc.querySelector("parsererror")
            ? 0
            : doc.getElementsByTagName("Row").length;
        }, content);
        assert.ok(cells >= 2);
      } else assert.ok(content.trim().split("\n").length >= 2);
    }
    const pdf = await o.locator(".trends a").evaluate((link) => link.href);
    assert.equal(
      (await (await o.request.get(pdf)).body()).subarray(0, 4).toString(),
      "%PDF",
    );
    await click(o, "My Business");
    const org = o
      .locator(".control details")
      .filter({ hasText: "New organization" })
      .first();
    await org.locator("summary").click();
    await org.locator("input[name=name]").fill("Clinic Group");
    await click(org, "Save");
    await o.getByText("Clinic Group", { exact: true }).first().waitFor();
    await click(admin, "Subscriptions");
    await admin.locator(".control summary").first().click();
    await admin.locator(".control input[name=capacity]").first().waitFor();
    const editor = admin
      .locator(".control details")
      .filter({ hasText: "New plan" })
      .first();
    await editor.locator("summary").click();
    await editor.locator("[name=name]").fill("Weekday");
    for (const [key, value] of Object.entries({
      monthly: 20,
      yearly: 180,
      trial: 7,
      branches: 2,
      services: 4,
      counters: 3,
      staff: 5,
      daily: 50,
    })) {
      await editor.locator("[name=" + key + "]").fill(String(value));
    }
    await editor.locator("[name=exports]").uncheck();
    await click(editor, "Save");
    await admin.getByText("Weekday", { exact: true }).first().waitFor();
    const saved = (await api(admin, "control")).plans.find(
      (x) => x.name === "Weekday",
    );
    assert.deepEqual(saved.terms, {
      monthly: 20,
      yearly: 180,
      trial: 7,
      branches: 2,
      services: 4,
      counters: 3,
      staff: 5,
      daily: 50,
      analytics: true,
      rewards: true,
      exports: false,
    });
    const editPlan = admin
      .locator(".control details")
      .filter({
        has: admin.locator("summary").getByText("Weekday", { exact: true }),
      })
      .first();
    await editPlan.locator("summary").click();
    for (const archived of [true, false]) {
      for (const key of ["analytics", "rewards", "exports", "archived"])
        await editPlan
          .locator("[name=" + key + "]")
          .setChecked(key === "archived" ? archived : !archived);
      const response = admin.waitForResponse(
        (r) =>
          r.url().endsWith("/api/action") && r.request().method() === "POST",
      );
      await click(editPlan, "Save");
      assert.equal((await response).status(), 200);
      const plan = (await api(admin, "control")).plans.find(
        (p) => p.name === "Weekday",
      );
      assert.equal(!!plan.archived, archived);
      for (const key of ["analytics", "rewards", "exports"])
        assert.equal(plan.terms[key], !archived);
      assert.equal(
        (await api(o, "control")).plans.some((p) => p.name === "Weekday"),
        !archived,
      );
    }
    assert.equal(saved.terms.exports, false);
    await click(b, "Help Centre");
    await fill(b, "Submit", { message: "Check ticket details" });
    await click(admin, "Complaints");
    await click(admin, "Resolve");
    await admin
      .getByText(/Resolved/)
      .first()
      .waitFor();
    console.log(
      "Completion, cancellation, cash, invoice link, exports and complaints passed",
    );
    await click(a, "Explore Businesses");
    await a.getByPlaceholder("Search queues").fill("Clinic West");
    await click(a, "Open");
    const arrivals = a.locator("details").filter({ hasText: "Schedule arrival" }).last();
    const dateInput = arrivals.locator('input[type="date"]');
    await arrivals.waitFor();
    assert.equal(await dateInput.count(), 0);
    await a.getByText("Schedule arrival").click();
    const date = await dateInput.getAttribute("max");
    // Delay delivery of real responses so the loading state is observable.
    await a.evaluate(() => {
      const original = window.fetch;
      const gate = new Promise((resolve) => {
        window.releaseSlots = () => {
          window.fetch = original;
          resolve();
        };
      });
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (response.url.includes("/api/slots/")) await gate;
        return response;
      };
    });
    try {
      const pending = a.waitForResponse((r) =>
        r.url().includes("/api/slots/") && r.url().endsWith("date=" + date),
      );
      await dateInput.fill(date);
      assert.equal((await pending).status(), 200);
      await arrivals.locator('[role="status"]').waitFor();
      assert.equal(await arrivals.getByText("No available slots.").count(), 0);
      assert.equal(await arrivals.locator("div.flex.gap-2.flex-wrap > button").count(), 0);
    } finally {
      await a.evaluate(() => window.releaseSlots());
    }
    const localTime = (minutes) => {
      const date = new Date(Date.now() + minutes * 60000);
      return new Date(+date - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
    };
    await fill(a, "Reserve", { slot: localTime(60) });
    await click(o, "Live Queues");
    await click(o, "Open Intake");
    await click(o, "Approve");
    await visible(a, "Approved");
    await a.getByText("Reschedule").click();
    await fill(a, "Move", { slot: localTime(6) });
    await click(c, "Appointments");
    await click(c, "Open queue");
    await click(c, "Approve");
    await visible(a, "Approved");
    await click(a, "Check in");
    await visible(a, "Leave home alert");
    const bid = branch.id,
      sid = (await api(o, "home")).services.find((v) => v.bid === bid).id;
    const perform = (p, op, data = {}) =>
      api(p, "action", { op, bid, sid, ...data });
    const visit = (await api(a, "home")).mine.find(
      (t) => t.sid === sid && t.state === "active",
    );
    await perform(c, "start", { id: visit.id });
    await perform(c, "finish", { id: visit.id });
    assert.equal(
      (await api(a, "home")).mine.find((t) => t.id === visit.id).state,
      "done",
    );
    await click(c, "TV display");
    await click(c, "Exit display");
    console.log(
      "Review, appointment, rescheduling, appointment check-in and TV passed",
    );
    await click(a, "Appointments");
    await click(c, "Appointments");
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString(
      "sv-SE",
      { timeZone: zone },
    );
    for (const page of [a, c]) {
      const services = page.getByLabel("Calendar service");
      const value = await services
        .locator("option")
        .filter({ hasText: "Intake" })
        .first()
        .getAttribute("value");
      await services.selectOption(value);
      await click(page, "Day");
      await page.getByLabel("Selected date").fill(tomorrow);
    }
    await a.locator(".slots button:enabled").first().click();
    await click(c, "Reject visit");
    await click(c, "Confirm");
    await a.locator(".ops b.rejected").first().waitFor();
    await a.locator(".slots button:enabled").first().click();
    await click(a, "Move appointment");
    await a.locator(".slots button:enabled").nth(25).click();
    await click(a, "Cancel visit");
    await click(a, "Confirm");
    await a.locator(".ops b.cancelled").first().waitFor();
    await click(o, "Counters");
    await o.getByText("Add counter", { exact: true }).first().click();
    const add = o
      .locator("details[open]")
      .filter({ hasText: "Add counter" })
      .first();
    await add.getByLabel("Counter name").fill("Window 2");
    await add.getByLabel("Capacity").fill("3");
    await click(add, "Save counter");
    await o
      .locator("summary")
      .filter({ hasText: "Window 2" })
      .first()
      .waitFor();
    console.log(
      "Calendar booking, rejection, move, cancellation and counter creation passed",
    );
    const desks = (await api(o, "business/" + bid)).counters;
    const second = desks.find((d) => d.name === "Window 2");
    const desk = (d, mode) =>
      perform(o, "counter", {
        cid: d.id,
        name: d.name,
        services: [sid],
        capacity: 3,
        mode,
      });
    await desk(second, "break");
    const moved = await perform(a, "join");
    const waiting = await perform(b, "join");
    const source = desks.find((d) => d.name === "Window 1");
    for (const page of [a, b, c]) await click(page, "Dashboard");
    const position = async (page, desk, place) => {
      await page
        .locator(".digital small")
        .filter({ hasText: desk })
        .first()
        .waitFor();
      await page
        .locator(".journey strong")
        .nth(1)
        .getByText(place, { exact: true })
        .waitFor();
    };
    await position(a, source.name, "1 / 2");
    await position(b, source.name, "2 / 2");
    await desk(source, "closed");
    await c
      .locator(".profileBar small")
      .filter({ hasText: "Counter paused" })
      .waitFor();
    assert.ok(
      await c
        .getByRole("button", { name: "Call Next", exact: true })
        .isDisabled(),
    );
    await desk(second, "open");
    const transferred = c.waitForResponse(
      (r) =>
        r.url().endsWith("/api/action") &&
        r.request().postDataJSON().op === "transfer",
    );
    await c
      .getByLabel("Transfer customer")
      .selectOption({ label: second.name });
    assert.ok((await transferred).ok());
    await position(a, second.name, "1 / 1");
    await position(b, source.name, "1 / 1");
    assert.equal(
      (await api(a, "queue/" + sid)).q.find((t) => t.id === moved.id).counter,
      second.name,
    );
    assert.ok(
      (await api(a, "list/Inbox?page=1")).rows.some((n) =>
        n.message.includes("transfer"),
      ),
    );
    assert.equal(
      (await api(b, "queue/" + sid)).q.find((t) => t.id === waiting.id).counter,
      source.name,
    );
    await perform(o, "transfer", { id: waiting.id, desk: second.name });
    await position(a, second.name, "1 / 2");
    await position(b, second.name, "2 / 2");
    await Promise.all([a.reload(), b.reload()]);
    await position(a, second.name, "1 / 2");
    await position(b, second.name, "2 / 2");
    await perform(b, "cancel", { id: waiting.id });
    await perform(a, "cancel", { id: moved.id });
    await desk(source, "open");
    await desk(second, "break");
    const missed = await perform(a, "join");
    await perform(c, "call", { id: missed.id });
    // Advance only synthetic fixture timestamps, never the machine clock.
    await db.execute("UPDATE tickets SET called=? WHERE id=?", [
      Date.now() - 240000,
      missed.id,
    ]);
    await perform(c, "miss", { id: missed.id });
    assert.ok((await api(a, "queue/" + sid)).cooldown > Date.now());
    await db.execute("UPDATE tickets SET closed=? WHERE id=?", [
      Date.now() - 15 * 60000 + 8000,
      missed.id,
    ]);
    await click(a, "Explore Businesses");
    await a.getByPlaceholder("Search queues").fill("Clinic West");
    await click(a, "Open");
    const timer = a.getByRole("timer");
    const initial = await timer.innerText();
    await a.waitForFunction((v) => {
      const t = document.querySelector("[role=timer]");
      return t && t.innerText !== v;
    }, initial);
    await a
      .getByRole("button", { name: "Join queue", exact: true })
      .waitFor({ timeout: 12000 });
    assert.ok((await api(a, "queue/" + sid)).cooldown <= Date.now());
    await perform(o, "override", { id: missed.id, reason: "Transit delay" });
    assert.equal(
      (await api(a, "list/MissedVisits?page=1")).rows[0].resolution,
      "Transit delay",
    );
    const before = (await api(o, "list/Tokens?page=1")).total;
    await perform(o, "requestPlan", { plan: "Pro" });
    const request = (await api(admin, "control")).requests.find(
      (r) => r.bid === bid,
    );
    await perform(admin, "plan", { request: request.id });
    assert.equal(
      (await api(o, "control")).branches.find((r) => r.id === bid).plan,
      "Pro",
    );
    await perform(o, "requestPlan", { plan: "Free" });
    const downgrade = (await api(admin, "control")).requests.find(
      (r) => r.bid === bid && r.plan === "Free",
    );
    await perform(admin, "plan", { request: downgrade.id });
    assert.equal(
      (await api(o, "control")).branches.find((r) => r.id === bid).plan,
      "Free",
    );
    assert.equal((await api(o, "list/Tokens?page=1")).total, before);
    console.log(
      "Transfer, cooldown, override and subscription session checks passed",
    );
    await click(b, "My Profile");
    await fill(b, "Save preferences", { name: "Later visitor", buffer: 7 });
    await b.locator("main h1").getByText("Later visitor").waitFor();
    await click(b, "Sign out other sessions");
    const password = require("crypto").randomUUID();
    const updated = b.waitForResponse(
      (r) =>
        r.url().endsWith("/api/action") &&
        r.request().postDataJSON().op === "password",
    );
    await fill(b, "Update password", { old: secrets.get(b), password });
    assert.ok((await updated).ok());
    await b.getByText("One-time recovery code", { exact: true }).click();
    await fill(b, "Generate code", { old: password });
    const code = await b.locator("code").innerText();
    await click(b, "Profile");
    await click(b, "Sign out");
    await click(b, "Sign in");
    await click(b, "Forgot password?");
    await fill(b, "Reset and sign in", {
      email: "later@example.invalid",
      code,
      password: require("crypto").randomUUID(),
    });
    await b.waitForURL("**/customer/dashboard");
    console.log("Profile, password update and one-time recovery passed");
    await click(o, "Branches");
    await click(o, "Manage");
    await click(c, "Generate Walk-in Token");
    const draft = c
      .locator("form")
      .filter({ hasText: "Issue walk-in token" })
      .locator("[name=name]");
    const receptionist = (await api(c, "home")).u.id;
    const attempt = async (desk, status) => {
      const response = await c.request.post(
        "http://127.0.0.1:5088/api/action",
        {
          data: { op: "walk", bid, sid, desk, name: "Unsaved reception draft" },
        },
      );
      assert.equal(response.status(), status);
    };
    await draft.fill("Unsaved reception draft");
    await desk(second, "open");
    await perform(o, "assign", { uid: receptionist, desk: second.name });
    await c.waitForFunction(
      () => document.querySelector("input[name=name]")?.value === "",
    );
    await attempt(source.name, 403);
    await perform(o, "assign", { uid: receptionist, desk: null });
    await visible(c, "Waiting for a counter assignment");
    await attempt(second.name, 403);
    await perform(o, "assign", { uid: receptionist, desk: source.name });
    await draft.fill("Unsaved reception draft");
    await c
      .locator(".profileBar small")
      .filter({ hasText: "Window 1" })
      .waitFor();
    await perform(admin, "status", { status: "suspended" });
    await draft.waitFor({ state: "detached" });
    await attempt(source.name, 403);
    await perform(admin, "status", { status: "approved" });
    await draft.fill("Unsaved reception draft");
    o.off("dialog", accept);
    o.once("dialog", (dialog) => dialog.dismiss());
    await o
      .locator(".item")
      .filter({ hasText: "reception@example.invalid" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    assert.equal((await api(c, "home")).u.role, "staff");
    o.on("dialog", accept);
    await o
      .locator(".item")
      .filter({ hasText: "reception@example.invalid" })
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await c.waitForURL("**/customer/dashboard");
    await draft.waitFor({ state: "detached" });
    assert.equal(
      await c.locator('input[value="Unsaved reception draft"]').count(),
      0,
    );
    assert.equal(
      (
        await db.execute(
          "SELECT COUNT(*) n FROM tickets WHERE sid=? AND name=?",
          [sid, "Unsaved reception draft"],
        )
      )[0][0].n,
      0,
    );
    assert.equal((await api(c, "home")).u.role, "customer");
    const denied = await c.request.post("http://127.0.0.1:5088/api/action", {
      data: { bid, sid, op: "walk", name: "Former employee" },
    });
    assert.equal(denied.status(), 403);
    await click(admin, "Customer Management");
    const person = admin
      .locator("tbody tr")
      .filter({ hasText: "reception@example.invalid" })
      .first();
    await click(person, "Suspend");
    await person.getByRole("button", { name: "Restore" }).waitFor();
    assert.equal(
      (await c.request.get("http://127.0.0.1:5088/api/home")).status(),
      401,
    );
    await c.waitForURL("http://127.0.0.1:5088/", { timeout: 6000 });
    await click(person, "Restore");
    await person.getByRole("button", { name: "Suspend" }).waitFor();
    await c.goto("http://127.0.0.1:5088/");
    await click(c, "Sign in");
    await fill(c, "Sign in", {
      email: "reception@example.invalid",
      password: secrets.get(c),
    });
    await c.waitForURL("**/customer/dashboard");
    assert.equal((await api(c, "home")).u.role, "customer");
    console.log(
      "Branch suspension and reapproval, custom plan, removal, session invalidation and account restoration passed",
    );
    await click(a, "Dashboard");
    const intake = o
      .locator("summary")
      .filter({ hasText: "Intake · Window 1" });
    await intake.click();
    o.off("dialog", accept);
    o.once("dialog", (dialog) => dialog.dismiss());
    await click(o, "Archive");
    assert.ok((await api(a, "home")).services.some((v) => v.id === sid));
    o.on("dialog", accept);
    const invoices = async () =>
      (
        await db.execute(
          "SELECT i.id,i.total,i.snapshot FROM invoices i JOIN tickets t ON t.id=i.token WHERE t.sid=? ORDER BY i.id",
          [sid],
        )
      )[0];
    const original = await invoices();
    assert.ok(original.length);
    await click(o, "Archive");
    await intake.waitFor({ state: "detached" });
    await o.reload();
    await o.locator("summary").filter({ hasText: "Add service" }).waitFor();
    assert.equal(await intake.count(), 0);
    for (const p of [a, o])
      assert.ok(!(await api(p, "home")).services.some((v) => v.id === sid));
    assert.equal(
      (
        await db.execute("SELECT archived FROM services WHERE id=?", [sid])
      )[0][0].archived,
      1,
    );
    assert.deepEqual(await invoices(), original);
    assert.equal((await b.request.get(receipt)).status(), 200);
    console.log(
      "Archive dismissal, confirmation, visibility, invoice retention and receipt passed",
    );
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
};
