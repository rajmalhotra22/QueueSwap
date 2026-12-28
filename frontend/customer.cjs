// State changes are confined to the disposable loopback demo.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const host = "http://127.0.0.1:5078";
async function run() {
  const browser =
    process.env.QS_ENGINE === "webkit"
      ? await webkit.launch()
      : await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(8000);
    p.on("dialog", (d) => d.accept());
    const api = async (page, url, data) => {
      const r = await page.request.fetch(host + "/api/" + url, {
        method: data ? "POST" : "GET",
        data,
        maxRedirects: 0,
      });
      assert.equal(r.status(), 200, url + " " + r.status());
      return r.json();
    };
    assert.equal((await api(p, "public")).demo, true);
    const login = async (role) => {
      const page = role === "customer" ? p : await browser.newPage();
      await api(page, "auth", { action: "demo", role });
      return page;
    };
    await login("customer");
    const owner = await login("owner"),
      admin = await login("admin");
    const tag = "check" + Date.now();
    const action = (page, op, args) => api(page, "action", { op, ...args });
    const list = (kind, q, page = 1) =>
      api(p, "list/" + kind + "?" + new URLSearchParams({ q, page }));
    const directory = await api(owner, "home");
    const branch = directory.businesses.find(
      (b) => b.owner === directory.u.id && b.status === "approved",
    );
    const qr = await owner.request.get(host + "/api/qr/" + branch.id);
    assert.equal(qr.status(), 200);
    assert.equal((await qr.body()).subarray(1, 4).toString(), "PNG");
    await p.goto(host + "/?branch=" + branch.id);
    const queues = p.getByPlaceholder("Search queues");
    await queues.waitFor();
    assert.equal(await queues.inputValue(), branch.name);
    await p
      .getByRole("button", { name: "Open", exact: true })
      .first()
      .waitFor();
    assert.equal(new URL(p.url()).pathname, "/customer/explore-businesses");
    await p.goto(host + "/customer/help-centre");
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first();
    const filter = p.locator(".listFilter input");
    await filter.fill(tag);
    await p.getByText("No matching records").first().waitFor();
    await p.locator("main input[name=message]").fill(tag + " हिंदी & +");
    await button("Submit").click();
    await p.locator(".item").filter({ hasText: tag }).first().waitFor();
    const first = await list("Complaints", tag);
    assert.equal(first.total, 1);
    await action(admin, "resolve", { id: first.rows[0].id });
    await p.locator(".item").filter({ hasText: "Resolved" }).first().waitFor();
    await p.reload();
    await filter.fill("हिंदी & +");
    await p.locator(".item").filter({ hasText: tag }).first().waitFor();
    await filter.fill(tag.toUpperCase());
    for (let i = 1; i <= 100; i++)
      await action(p, "complain", {
        message: tag + " " + i + " " + "x".repeat(170),
      });
    const last = await list("Complaints", tag, 11);
    assert.equal(last.total, 101);
    assert.equal(last.rows.length, 1);
    assert.equal(last.rows[0].resolved, 1);
    await p.getByText("1 / 11", { exact: true }).waitFor();
    await button("Next").click();
    await p.getByText("2 / 11", { exact: true }).waitFor();
    await button("Previous").click();
    await p.getByText("1 / 11", { exact: true }).waitFor();
    console.log(
      "Complaint submit, resolution, refresh, searches and pagination passed",
    );
    const h = await api(owner, "home"),
      bid = h.businesses.find(
        (b) => b.owner === h.u.id && b.status === "approved",
      ).id;
    await action(p, "save", { bid, saved: true });
    await p.locator('.rail [title="Notifications"]').click();
    const search = p.getByLabel("Search Notification centre");
    await search.fill(tag);
    for (let i = 0; i < 11; i++)
      await action(owner, "announce", {
        bid,
        message: tag + " " + i,
        reference: tag + "-" + i,
      });
    await p.locator("tbody").getByText(new RegExp(tag)).first().waitFor();
    await button("Next").click();
    await p.getByText(/11–11/).waitFor();
    await button("Previous").click();
    const category = p.getByLabel("Notification filter");
    for (const name of [
      "Announcement",
      "Queue",
      "Swap",
      "Appointment",
      "Billing",
      "Rewards",
      "Subscription",
      "Unread",
      "",
    ]) {
      const result = p.waitForResponse(
        (r) =>
          r.url().includes("/api/list/Inbox?") &&
          new URL(r.url()).searchParams.get("category") === name,
      );
      await category.selectOption(name);
      const response = await result;
      assert.equal(response.status(), 200);
      assert.equal(
        (await response.json()).total,
        ["Announcement", "Unread", ""].includes(name) ? 11 : 0,
      );
    }
    const act = async (name) => {
      const done = p.waitForResponse((r) => r.url().endsWith("/api/action"));
      await button(name).click();
      assert.equal((await done).status(), 200);
    };
    await act("Read");
    assert.equal(
      (await list("Inbox", tag)).rows.filter((x) => x.seen).length,
      1,
    );
    await act("Mark all read");
    await category.selectOption("Unread");
    await p.getByText("No matching records").first().waitFor();
    await category.selectOption("");
    await act("Delete");
    await p.reload();
    await search.fill(tag);
    await p.locator("tbody tr").nth(9).waitFor();
    const remaining = await list("Inbox", tag);
    assert.equal(remaining.total, 10);
    assert(remaining.rows.every((x) => x.seen));
    await action(p, "save", { bid, saved: false });
    assert(!(await api(p, "home")).favourites.includes(bid));
    console.log(
      "Live announcements, category totals, pages, read, read all, delete, refresh and favourites passed",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.stack.slice(0, 520));
  process.exitCode = 1;
});
