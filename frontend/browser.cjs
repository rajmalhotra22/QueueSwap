const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch(
    process.env.QS_CHROME
      ? { executablePath: process.env.QS_CHROME }
      : { channel: "chrome" },
  );
  try {
    const main = await browser.newPage();
    await main.goto("http://127.0.0.1:5077/");
    await main.getByText("Get started").waitFor();
    const directory = await main.request.get(
      "http://127.0.0.1:5077/api/public",
    );
    assert.equal((await directory.json()).demo, false);
    const forbidden = await main.request.post(
      "http://127.0.0.1:5077/api/auth",
      { data: { action: "demo", role: "admin" } },
    );
    assert.equal(forbidden.status(), 403);
    await main.getByRole("button", { name: "हिंदी" }).focus();
    await main.keyboard.press("Enter");
    await main.getByText("शुरू करें", { exact: true }).waitFor();
    await main.reload();
    await main.getByText("शुरू करें", { exact: true }).waitFor();
    await main.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await main.context().setOffline(true);
    await main.goto("http://127.0.0.1:5077/customer/dashboard");
    await main.getByText(/You’re offline/).waitFor();
    await main.context().setOffline(false);
    await main.getByText("शुरू करें", { exact: true }).waitFor();
    assert.equal(
      await main.evaluate(async () => !!(await caches.match("/api/home"))),
      false,
    );
    await main.close();
    console.log("Main directory available, demo bypass disabled");
    for (const role of ["admin", "owner", "staff", "customer"]) {
      const page = await browser.newPage({
        viewport: { width: role === "customer" ? 390 : 1350, height: 845 },
      });
      const errors = [];
      page.setDefaultTimeout(6000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400 && r.status() !== 401)
          errors.push([r.url().split("?")[0], r.status()]);
      });
      const click = (name) =>
        page.getByRole("button", { name, exact: true }).first().click();
      await page.goto("http://127.0.0.1:5078/");
      await page.getByLabel("Demo role").selectOption(role);
      await page.waitForURL("**/" + role + "/dashboard");
      try {
        await page.locator(".shell").waitFor();
        if (["admin", "owner"].includes(role)) {
          await page
            .getByText(
              role === "admin" ? "Platform overview" : "Operations today",
            )
            .waitFor();
          await page.locator(".recharts-wrapper").first().waitFor();
          if (role === "admin") {
            const data = await (
              await page.request.get(
                "http://127.0.0.1:5078/api/workspace?report=1&days=90",
              )
            ).json();
            assert.equal(
              data.users.filter((u) => u.kind === "admin").length,
              1,
            );
            assert.equal(
              data.users.filter((u) => u.kind === "owner").length,
              5,
            );
            assert.equal(data.users.filter((u) => u.team).length, 20);
            assert.equal(
              data.users.filter((u) => u.kind === "customer" && !u.team).length,
              100,
            );
            assert.equal(new Set(data.rows.map((x) => x.bid)).size, 10);
            assert.ok(
              data.rows.some((x) => x.revenue) &&
                data.rows.some((x) => x.accepted) &&
                data.rows.some((x) => x.rejected) &&
                data.rows.some((x) => x.stars) &&
                data.rows.some((x) => x.slot),
            );
            console.log(
              "Demo roles, visits, branches, revenue, appointments, reviews and swap records present",
            );
          }
          await click(role === "admin" ? "Business Management" : "Branches");
          if (role === "owner") {
            await click("Manage");
            await page
              .getByText("Branch profile, hours & queue rules")
              .waitFor();
          }
        } else {
          await click(
            role === "customer"
              ? "Explore Businesses"
              : "Full desk & TV display ↗",
          );
          if (role === "customer")
            await page.getByPlaceholder("Search queues").fill("Willow");
          if (role === "customer") await click("Open");
          await page
            .getByText(
              role === "staff"
                ? "Counter controls"
                : /Book a visit|Leave home alert/,
            )
            .first()
            .waitFor();
          if (role === "customer") {
            if (await page.getByText("Join queue").count())
              await click("Join queue");
            await page.getByText("Leave home alert").waitFor();
            const receipt = await page
              .getByText("Ticket PDF")
              .first()
              .getAttribute("href");
            const pdf = await page.request.get(
              new URL(receipt, page.url()).href,
            );
            assert.equal((await pdf.body()).subarray(0, 4).toString(), "%PDF");
            assert.equal(
              await page.evaluate(
                () => document.documentElement.scrollWidth - innerWidth,
              ),
              0,
            );
            page.once("dialog", (dialog) => dialog.accept());
            await click("Cancel token");
            await page.getByText("Book a visit").waitFor();
            await click("Booking History");
            await page.getByText("Ticket PDF").first().waitFor();
          }
        }
        await page.waitForTimeout(400);
        const width = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        console.log(role, "overflow", width);
        assert.equal(width, 0);
        const cached = await page.evaluate(async () => {
          const keys = await caches.keys();
          return (
            await Promise.all(
              keys.map(async (key) =>
                (await (await caches.open(key)).keys()).map(
                  (r) => new URL(r.url).pathname,
                ),
              ),
            )
          ).flat();
        });
        assert.ok(
          !cached.some((path) =>
            /^\/(api|admin|owner|staff|customer|socket.io)\//.test(path),
          ),
        );
        await click("Profile");
        await click("Sign out");
        await page.getByText("Get started").waitFor();
        assert.deepEqual(errors, []);
      } catch (e) {
        console.log(
          role,
          errors,
          await page.locator("aside").allTextContents(),
        );
        throw e;
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 400));
  process.exitCode = 1;
});
