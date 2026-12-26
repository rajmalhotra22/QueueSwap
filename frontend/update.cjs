// Isolated synthetic earlier cache on an ephemeral loopback origin.
const express = require("../backend/node_modules/express");
const { chromium } = require("playwright");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
async function check() {
  const app = express(),
    dist = path.join(__dirname, "dist");
  let old = true;
  const sw = fs.readFileSync(path.join(dist, "sw.js"), "utf8");
  const version = sw.match(/"queueswap-static-[^"]+"/)[0].slice(1, -1);
  app.get("/sw.js", (_, res) =>
    res
      .set("Cache-Control", "no-store")
      .type("js")
      .send(old ? sw.replace(version, "queueswap-static-old") : sw),
  );
  app.get("/api/public", (_, res) =>
    res.json({ places: [], settings: {}, demo: false }),
  );
  app.get("/api/home", (_, res) => res.status(401).json({ error: "Sign in" }));
  app.use(express.static(dist));
  const server = app.listen(0, "127.0.0.1");
  let browser;
  try {
    await once(server, "listening");
    browser = await chromium.launch(
      process.env.QS_CHROME
        ? { executablePath: process.env.QS_CHROME }
        : { channel: "chrome" },
    );
    const p = await browser.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const base = "http://127.0.0.1:" + server.address().port;
    await p.goto(base);
    await p.getByText("Get started").waitFor();
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null);
    const manifest = await p.evaluate(async () =>
      (await fetch(document.querySelector("link[rel=manifest]").href)).json(),
    );
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, "/");
    for (const size of [192, 512]) {
      const icon = manifest.icons.find((x) => x.sizes === size + "x" + size);
      const bytes = await (await p.request.get(base + icon.src)).body();
      assert.equal(bytes.readUInt32BE(16), size);
      assert.equal(bytes.readUInt32BE(20), size);
    }
    assert.ok(
      (await p.evaluate(() => caches.keys())).includes("queueswap-static-old"),
    );
    old = false;
    await p.evaluate(async () => {
      await caches.open("unrelated");
      await (await navigator.serviceWorker.ready).update();
    });
    await p.getByRole("button", { name: "Update app" }).waitFor();
    await Promise.all([
      p.waitForEvent("load"),
      p.getByRole("button", { name: "Update app" }).click(),
    ]);
    const keys = await p.evaluate(() => caches.keys());
    assert.ok(
      keys.includes(version) &&
        keys.includes("unrelated") &&
        !keys.includes("queueswap-static-old"),
    );
    await p.context().setOffline(true);
    await p.goto(base + "/customer/dashboard");
    await p.getByText(/You’re offline/).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Manifest, icon dimensions, update button, cache isolation and offline navigation passed",
    );
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
