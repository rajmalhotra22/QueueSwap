// Read-only dashboard checks. Launch only with a disposable demo fixture.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const host = "http://127.0.0.1:5078";
async function run() {
  const browser = await chromium.launch(
    process.env.QS_CHROME
      ? { executablePath: process.env.QS_CHROME }
      : { channel: "chrome" },
  );
  const failures = [],
    issues = [],
    tested = [],
    english = new Set();
  try {
    await Promise.all(
      ["admin", "owner", "staff", "customer"].map(async (role) => {
        const page = await browser.newPage({
          viewport: { width: 1280, height: 840 },
          reducedMotion: "reduce",
        });
        page.setDefaultTimeout(8000);
        page.on("pageerror", (e) => failures.push([role, e.message]));
        const data = await (
          await page.request.get(host + "/api/public")
        ).json();
        assert(data.demo);
        await page.goto(host);
        await page.getByLabel("Demo role").selectOption(role);
        await page.waitForURL("**/" + role + "/dashboard");
        await page.locator("main h1").first().waitFor();
        const button = (name) =>
          page.getByRole("button", { name, exact: true }).first();
        const pass = (control) => tested.push(role + " / " + control);
        if (!process.env.SCAN_ONLY) {
          for (const name of ["Profile", "Notifications"]) {
            const trigger = page
              .locator('.tools button[aria-label="' + name + '"]')
              .first();
            await trigger.focus();
            await page.keyboard.press("Enter");
            await page.locator(".popover").waitFor();
            assert.equal(await trigger.getAttribute("aria-expanded"), "true");
            await page.keyboard.press("Escape");
            await page.locator(".popover").waitFor({ state: "hidden" });
            assert(
              await trigger.evaluate((el) => el === document.activeElement),
            );
            pass(name);
          }
          await button("Global search").click();
          const input = page.getByLabel("Search records");
          await input.fill("Willow");
          await page.locator(".suggest").first().waitFor();
          pass("Search records");
          await button("Clear").click();
          assert.equal(await input.inputValue(), "");
          pass("Clear");
          await page
            .locator("dialog[open]")
            .getByRole("button", { name: "Close", exact: true })
            .click();
          await page.locator("dialog[open]").waitFor({ state: "hidden" });
          pass("Close");
          pass("Global search");
          async function checkTab() {
            const result = await page
              .locator('.rail .tabs [aria-current="page"]')
              .first()
              .evaluate((el) => {
                const style = getComputedStyle(el),
                  box = el.getBoundingClientRect();
                const luminance = (color) =>
                  color
                    .match(/\d+/g)
                    .slice(0, 3)
                    .map(Number)
                    .reduce((n, c, i) => {
                      const x = c / 255;
                      return (
                        n +
                        [0.2126, 0.7152, 0.0722][i] *
                          (x <= 0.04045
                            ? x / 12.92
                            : ((x + 0.055) / 1.055) ** 2.4)
                      );
                    }, 0);
                const light = luminance(style.color),
                  dark = luminance(style.backgroundColor);
                return {
                  width: box.width,
                  height: box.height,
                  ratio:
                    (Math.max(light, dark) + 0.05) /
                    (Math.min(light, dark) + 0.05),
                };
              });
            assert.ok(
              result.width >= 24 && result.height >= 24 && result.ratio >= 4.5,
              role + JSON.stringify(result),
            );
            console.log(
              role,
              "selected navigation contrast",
              result.ratio.toFixed(2),
              "height",
              result.height,
            );
          }
          await page.mouse.move(0, 0);
          await page.waitForTimeout(300);
          await checkTab();
          await button("Toggle theme").click();
          await page.locator("body.dark").waitFor();
          await page.waitForTimeout(300);
          await checkTab();
          await button("Toggle theme").click();
          await page.locator("body.dark").waitFor({ state: "detached" });
          pass("Toggle theme");
          await button("Collapse menu").click();
          await page.locator(".shell.compact").waitFor();
          await button("Collapse menu").click();
          await page.locator(".shell.compact").waitFor({ state: "detached" });
          pass("Collapse menu");
        }
        await button("हिंदी").click();
        await page.reload();
        await page.locator("html[lang=hi] main h1").first().waitFor();
        pass("हिंदी");
        const nav = page.locator(".rail .tabs button");
        const count = await nav.count();
        for (let i = 0; i < count; i++) {
          const item = nav.nth(i),
            title = await item.getAttribute("title");
          await item.focus();
          await page.keyboard.press("Enter");
          await page.waitForFunction(
            (i) =>
              document
                .querySelectorAll(".rail .tabs button")
                [i]?.getAttribute("aria-current") === "page" &&
              !document.querySelector(".skeleton"),
            i,
          );
          await page.waitForTimeout(380);
          const found = await page.evaluate(() => {
            const nodes = [
              ...document.querySelectorAll(
                "main :is(button,a[href],select,input,textarea,summary)",
              ),
            ].filter(
              (x) =>
                x.checkVisibility({ visibilityProperty: true }) &&
                x.getBoundingClientRect().width > 0 &&
                !x.closest("details:not([open]) > :not(summary)"),
            );
            const labels = nodes.map(
              (x) =>
                x.getAttribute("aria-label") ||
                x.getAttribute("aria-labelledby") ||
                x.labels?.[0]?.textContent.trim() ||
                x.innerText.trim() ||
                x.title ||
                x.querySelector("img")?.alt ||
                "",
            );
            return {
              missing: nodes
                .filter((x, i) => !labels[i])
                .map(
                  (x) => x.tagName + " " + (x.name || x.type || x.className),
                ),
              english: nodes
                .map((x) =>
                  x.tagName === "SELECT"
                    ? x.options[x.selectedIndex]?.text
                    : x.textContent.trim(),
                )
                .filter((x) => x && /^[A-Za-z][A-Za-z &-]{1,42}$/.test(x)),
            };
          });
          if (found.missing.length) issues.push([role, title, found.missing]);
          found.english.forEach((v) => english.add(v));
        }
        if (role === "owner") {
          await nav.nth(0).click();
          await page.keyboard.press("Control+k");
          const dialog = page.locator("dialog[open]");
          await dialog
            .locator("button")
            .filter({ hasText: /निर्यात/ })
            .first()
            .click();
          const url = await dialog
            .locator('a[href*="export=1"]')
            .evaluate((el) => el.href);
          assert(url.includes("lang=hi"));
          const csv = await page.request.get(url);
          assert(csv.ok());
          const lines = (await csv.text()).trim().split("\n");
          assert.match(lines[0], /^टोकन,नाम/);
          const records = new URL(url);
          records.searchParams.delete("export");
          const listed = await (await page.request.get(records.href)).json();
          assert.equal(lines.length - 1, listed.total);
          console.log("Hindi visit CSV", listed.total, "rows");
          await page.keyboard.press("Escape");
          await button("रिपोर्ट").click();
          const pdf = await page.locator(".trends a").evaluate((a) => a.href);
          const reportUrl = new URL(pdf);
          reportUrl.searchParams.delete("pdf");
          const report = await (await page.request.get(reportUrl.href)).json();
          const [download] = await Promise.all([
            page.waitForEvent("download"),
            button("तुलना एक्सेल").click(),
          ]);
          const xml = require("node:fs").readFileSync(
            await download.path(),
            "utf8",
          );
          const sheet = await page.evaluate(
            (s) =>
              Array.from(
                new DOMParser()
                  .parseFromString(s, "application/xml")
                  .getElementsByTagName("Row"),
                (row) =>
                  Array.from(
                    row.getElementsByTagName("Data"),
                    (cell) => cell.textContent,
                  ),
              ),
            xml,
          );
          assert.equal(sheet[0][0], "मापदंड");
          assert.equal(sheet.length, Object.keys(report.metrics).length + 1);
          const paid = sheet.find(
            (row) => row[0] === require("./src/context/hi.json")["Paid (INR)"],
          );
          assert.equal(Number(paid[1]), report.metrics["Paid (INR)"]);
          assert.equal(Number(paid[2]), report.previous["Paid (INR)"]);
          pass("Comparison Excel");
          const document = await page.request.get(pdf);
          assert(document.ok());
          assert.equal(
            (await document.body()).subarray(0, 4).toString(),
            "%PDF",
          );
          console.log(
            "Hindi comparison XML",
            sheet.length - 1,
            "metrics, both payment totals matched and PDF returned",
          );
        }
        await button("EN").click();
        await page.locator("html[lang=en]").waitFor();
        pass("EN");
        await page.close();
      }),
    );
    console.log("Control checks", tested.length, JSON.stringify(tested.sort()));
    console.log("Name findings", JSON.stringify(issues));
    console.log("English candidates", JSON.stringify([...english].sort()));
    assert.deepEqual(failures, []);
    assert.deepEqual(issues, []);
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 420));
  process.exitCode = 1;
});
