const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const host = "http://127.0.0.1:5078";
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first();
const click = (p, name) => button(p, name).click();
const roles = ["admin", "owner", "staff", "customer"];
(async () => {
  const browser = await chromium.launch(
    process.env.QS_CHROME
      ? { executablePath: process.env.QS_CHROME }
      : { channel: "chrome" },
  );
  const inventory = [];
  const errors = [],
    pages = {};
  try {
    await Promise.all(
      roles.map(async (role, i) => {
        const p = (pages[role] = await browser.newPage({
          viewport: { width: 1440, height: 960 },
        }));
        p.setDefaultTimeout(9000);
        p.on("pageerror", (err) => {
          errors.push(role + " " + err.message);
          console.error(role, err.message);
        });
        p.on("response", (r) => {
          if (r.status() >= 400 && r.status() !== 401)
            errors.push([role, r.status(), r.url().split("?")[0]]);
        });
        p.on("dialog", (dialog) => dialog.accept());
        await p.goto(host);
        if (role === "customer") {
          await click(p, "Try an agreed swap");
          await p
            .getByText(/Swap accepted/)
            .first()
            .waitFor();
          await click(p, "Reset sample");
          await click(p, "Salon");
          await p
            .getByText(/Willow Salon/)
            .first()
            .waitFor();
          await p.getByLabel("Find nearby businesses").fill("Willow");
          await p.getByText("Taking bookings").first().waitFor();
        }
        await p.getByLabel("Demo role").selectOption(role);
        await p.waitForURL("**/" + role + "/dashboard");
        await p.locator("main h1").first().waitFor();
        await p.waitForTimeout(900);
        if (role === "admin") {
          assert.equal(await p.locator(".stat").count(), 4);
          await p.getByLabel("Booking period").selectOption("7");
          assert.equal(
            await p.locator(".stat>strong").first().innerText(),
            "100",
          );
        }
        if (role === "owner") {
          await p
            .getByLabel("Branch", { exact: true })
            .selectOption({ index: 1 });
          assert.equal(
            await p.locator(".ledger").first().locator("tbody tr").count(),
            1,
          );
          await p
            .getByLabel("Branch", { exact: true })
            .selectOption({ index: 0 });
        }
        await p.keyboard.press("Control+k");
        const dialog = p.locator("dialog[open]").first();
        await dialog.getByLabel("Search records").fill("Willow");
        await dialog.locator(".suggest").first().waitFor();
        await click(dialog, "Filter & export visits");
        await dialog.getByLabel("Page size").selectOption("10");
        await dialog
          .getByText(/Showing/)
          .last()
          .waitFor();
        const exported = await p.request.get(
          await dialog
            .locator('a[href*="export=1"]')
            .evaluate((link) => link.href),
        );
        assert.equal(exported.status(), 200);
        assert.match(await exported.text(), /^Token,Name,Branch/);
        await p.keyboard.press("Escape");
        await click(p, "Appointments");
        await click(p, "Week");
        assert.equal(await p.locator(".month button").count(), 7);
        await click(p, "Day");
        await click(p, "Today");
        await click(p, "Month");
        await click(p, "Later");
        await click(p, "Earlier");
        assert.equal(await p.locator(".month button").count(), 42);
        await click(p, "Dashboard");
        await click(p, "Collapse menu");
        await p.locator(".shell.compact").waitFor();
        await click(p, "Collapse menu");
        const nav = p.locator(".rail .tabs button"),
          n = await nav.count();
        assert.equal(n, [17, 15, 10, 10][i]);
        if (process.env.CAPTURE)
          await p.screenshot({ path: "/private/tmp/role-" + role + ".png" });
        console.log(
          role,
          n,
          "routes",
          await p.locator("main h1").first().innerText(),
        );
        for (let j = 0; j < n; j++) {
          const link = nav.nth(j);
          await link.click();
          await p.waitForFunction(
            (j) =>
              document
                .querySelectorAll(".rail .tabs button")
                [j]?.getAttribute("aria-current") === "page",
            j,
          );
          await p.waitForFunction(
            () =>
              document.querySelector("main")?.innerText.trim().length > 5 &&
              !document.querySelector(".skeleton"),
          );
          const title = await link.getAttribute("title");
          const controls = await p
            .locator(
              "main :is(button,input,textarea,select,a[href],summary,[role=button]):visible",
            )
            .count();
          inventory.push({ role, title, controls });
          if (
            new URL(p.url()).pathname !==
            "/" + role + "/" + title.toLowerCase().replaceAll(" ", "-")
          )
            errors.push([role, title, p.url()]);
        }
        await nav.first().click();
        await p.locator("main h1").first().waitFor();
        await click(p, "Toggle theme");
        await p.locator("body.dark").waitFor();
        await click(p, "हिंदी");
        assert.equal(await nav.first().innerText(), "डैशबोर्ड");
        for (const [width, height] of [
          [820, 1024],
          [320, 740],
          [360, 800],
          [390, 844],
          [430, 932],
          [768, 1024],
          [1024, 900],
          [1280, 900],
          [1440, 960],
          [1920, 1080],
        ]) {
          await nav.first().click();
          await p.setViewportSize({ width, height });
          await p.waitForTimeout(500);
          if (
            await p.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            )
          )
            errors.push([role, width, "viewport overflow"]);

          await p.waitForTimeout(500);
          if (process.env.CAPTURE)
            await p.screenshot({ path: "/private/tmp/small-" + role + ".png" });
          const overflow = await p.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          );
          if (overflow) errors.push([role, "overflow", overflow]);
          for (let j = 1; j < n; j++) {
            await nav.nth(j).click();
            await p.waitForFunction(
              (j) =>
                document
                  .querySelectorAll(".rail .tabs button")
                  [j]?.getAttribute("aria-current") === "page" &&
                !document.querySelector(".skeleton") &&
                document.querySelector("main")?.innerText.trim().length > 5,
              j,
            );
            await p.waitForTimeout(140);
            const size = await p.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            );
            if (size)
              errors.push([
                role,
                width,
                await nav.nth(j).getAttribute("title"),
                size,
              ]);
          }
          if (width === 820) await click(p, "EN");
        }
        await click(p, "Toggle theme");
        await p.setViewportSize({ width: 1440, height: 960 });
        await p.goto(host + "/" + roles[(i + 1) % 4] + "/dashboard");
        await p.waitForURL("**/" + role + "/dashboard");
        await p.locator("main h1").first().waitFor();
        console.log(role, "sidebar, language, theme, mobile, role guard");
      }),
    );
    console.log("UI findings", errors);
    console.log(
      "Desktop inventory",
      JSON.stringify(
        inventory.sort(
          (a, b) =>
            a.role.localeCompare(b.role) || a.title.localeCompare(b.title),
        ),
      ),
    );
    if (process.env.NAV_ONLY) {
      assert.deepEqual(errors, []);
      return;
    }
    const { admin, owner, staff, customer } = pages;
    const queue = (p) =>
      p.locator("tbody tr").filter({ hasText: "Willow Salon" }).first();
    const state = async (p) => await queue(p).locator("td").nth(2).innerText();
    const base = await state(owner);
    assert.equal(base, "0");
    await click(customer, "Explore Businesses");
    await customer.getByPlaceholder("Search queues").fill("Willow");
    await click(customer, "Open");
    await click(customer, "Join queue");
    await customer.getByText("Leave home alert").waitFor();
    await click(customer, "Dashboard");
    await customer.locator(".digital img").waitFor();
    await customer.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await customer.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
      0,
    );
    const token = await customer.locator(".digital h2").innerText();
    await Promise.all(
      [admin, owner].map((p) =>
        queue(p)
          .locator("td")
          .nth(2)
          .getByText("1", { exact: true })
          .waitFor({ timeout: 5500 }),
      ),
    );
    await staff
      .locator(".tokenHero h2")
      .getByText(token, { exact: true })
      .waitFor({ timeout: 5500 });
    await click(customer, "Check In");
    await click(staff, "Start Service");
    await click(staff, "Complete Service");
    await customer.getByText("No active ticket").waitFor({ timeout: 5500 });
    await Promise.all(
      [admin, owner].map((p) =>
        queue(p)
          .locator("td")
          .nth(2)
          .getByText("0", { exact: true })
          .waitFor({ timeout: 5500 }),
      ),
    );
    await click(customer, "Notifications");
    await customer
      .getByText(token + " · Completed")
      .first()
      .waitFor();
    console.log(
      "live booking, check-in, start, completion and notification passed",
    );
    await click(staff, "Walk-in Token");
    await staff.getByLabel("Customer name").fill("Dashboard QA");
    await click(staff, "Issue walk-in token");
    await staff.getByText("Ticket PDF").first().waitFor();
    await click(staff, "Dashboard");
    await staff
      .getByText(/Dashboard QA/)
      .first()
      .waitFor();
    await click(staff, "Start Service");
    await click(staff, "Complete Service");
    await staff.getByText("Ready for a visitor").waitFor();
    console.log("walk-in passed");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 640));
  process.exitCode = 1;
});
