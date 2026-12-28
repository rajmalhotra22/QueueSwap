// Run only against start.js --demo --qa-web.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const engines = require("playwright");
const host = "http://127.0.0.1:5078";
const engine = process.env.QS_ENGINE || "chromium";
const out = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "queueswap-"),
);
const widths = [
  320, 360, 375, 390, 414, 430, 480, 768, 820, 1024, 1280, 1366, 1440, 1920,
];
const failures = new Set(),
  actions = {};
function inspect() {
  const errors = [];
  const main = document.querySelector("main");
  if (
    /database error|please retry|something went wrong|failed to fetch|unable to load|internal server error|\b(undefined|null|NaN)\b|invalid date|unexpected error/i.test(
      document.body.innerText,
    )
  )
    errors.push("visible error");
  if (document.documentElement.scrollWidth > innerWidth + 1)
    errors.push("overflow");
  if (document.querySelectorAll('.rail [aria-current="page"]').length !== 1)
    errors.push("selection");
  const visible = (el) => el.getClientRects().length && el.offsetWidth;
  const controls = [];
  for (const el of main.querySelectorAll(
    "button,label,input,textarea,select,a,summary,img,[role=button]",
  )) {
    if (!visible(el)) continue;
    if (el.matches("img")) {
      if (!el.naturalWidth) errors.push("image");
      continue;
    }
    const name =
      el.getAttribute("aria-label") ||
      el.innerText ||
      el.placeholder ||
      el.type;
    controls.push(el.tagName + " " + name);
    if (!el.matches("button,label")) continue;
    if (
      (el.clientWidth && el.scrollWidth > el.clientWidth + 2) ||
      (el.clientHeight && el.scrollHeight > el.clientHeight + 2)
    )
      errors.push("clip " + name);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (const match of node.data.matchAll(/[A-Za-z]{2,}/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()];
        if (
          rects.length > 1 &&
          rects.some((r) => r.width < parseFloat(getComputedStyle(el).fontSize))
        )
          errors.push("split " + match[0]);
      }
    }
  }
  for (const label of main.querySelectorAll(".listFilter")) {
    const span = label.querySelector("span"),
      input = label.querySelector("input");
    const range = document.createRange();
    range.selectNodeContents(span);
    const a = span.getBoundingClientRect(),
      b = input.getBoundingClientRect();
    if (
      range.getClientRects().length !== 1 ||
      (a.bottom > b.top &&
        (a.right > b.left || Math.abs(a.top + a.bottom - b.top - b.bottom) > 4))
    )
      errors.push("filter wrap or alignment");
  }
  return { errors, controls: [...new Set(controls)] };
}
async function run() {
  console.log(out);
  const browser = await engines[engine].launch(
    engine === "chromium" && !process.env.QS_BUNDLED ? { channel: "chrome" } : {},
  );
  try {
    await Promise.all(
      ["customer", "owner", "staff", "admin"].map(async (role) => {
        const p = await browser.newPage({
          viewport: { width: 1440, height: 960 },
          reducedMotion: "reduce",
        });
        p.setDefaultTimeout(12000);
        assert((await (await p.request.get(host + "/api/public")).json()).demo);
        let key = role;
        const fail = (message) => failures.add(key + " " + message);
        p.on("pageerror", () => fail("exception"));
        let anonymous = true;
        p.on("console", (m) => {
          if (m.type() !== "error") return;
          if (
            anonymous &&
            m.location().url === host + "/api/home" &&
            /401/.test(m.text())
          )
            return;
          fail("console error");
        });
        p.on("websocket", (ws) => ws.on("socketerror", () => fail("socket")));
        p.on("requestfailed", (r) => {
          if (!/aborted|cancelled|canceled/i.test(r.failure()?.errorText))
            fail("network " + new URL(r.url()).pathname);
        });
        p.on("response", (r) => {
          if (anonymous && r.status() === 401 && r.url() === host + "/api/home")
            return;
          if (r.status() >= 400)
            fail(r.status() + " " + new URL(r.url()).pathname);
        });
        await p.addInitScript(() =>
          addEventListener("unhandledrejection", () =>
            console.error("rejection"),
          ),
        );
        await p.goto(host);
        await p.getByLabel("Demo role").selectOption(role);
        await p.waitForURL("**/" + role + "/dashboard");
        anonymous = false;
        const nav = p.locator(".rail .tabs button");
        await nav.first().waitFor();
        for (const item of await nav.all()) {
          const title = await item.getAttribute("title");
          key = role + "-" + title;
          await item.click();
          await p.waitForFunction(
            title => document.querySelector('.rail [aria-current="page"]')?.title === title,
            title,
          );
          if (title === "Dashboard") {
            const other = nav.nth(1);
            await other.hover();
            await p.waitForTimeout(300);
            const background = (el) => getComputedStyle(el).backgroundColor;
            assert.notEqual(
              await item.evaluate(background),
              await other.evaluate(background),
            );
          }
          await p.waitForFunction(() => document.querySelector("main h1"));
          await p.waitForTimeout(450);
          await p.waitForFunction(
            () =>
              ![...document.querySelectorAll('main [role="status"]')].some(
                (el) => el.innerText.trim() === "…",
              ),
          );
          await p
            .locator(".skeleton:visible")
            .first()
            .waitFor({ state: "hidden" });
          await p.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
              [...document.images].map((i) => i.decode().catch(() => {})),
            );
          });
          if (title === "Help Centre") {
            await p
              .locator(".listFilter span")
              .getByText("Filter", { exact: true })
              .first()
              .waitFor();
          }
          for (const width of widths) {
            await p.setViewportSize({ width, height: width < 768 ? 844 : 960 });
            await p.evaluate(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                  ),
                ),
            );
            const { errors, controls } = await p.evaluate(inspect);
            for (const error of errors) fail(width + " " + error);
            if (width === 1440 || width === 320) {
              actions[key + "-" + width] = controls;
              await p.screenshot({
                path: path.join(out, key + "-" + width + ".png"),
                fullPage: true,
                animations: "disabled",
              });
            }
          }
          await p.setViewportSize({ width: 1440, height: 960 });
        }
      }),
    );
  } finally {
    fs.writeFileSync(
      path.join(out, "actions.json"),
      JSON.stringify(actions, null, 2),
    );
    await browser.close();
  }
  console.log(
    Object.keys(actions).length / 2,
    "destinations",
    failures.size,
    "findings",
  );
  for (const failure of failures) console.log(failure);
  assert.equal(failures.size, 0);
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
