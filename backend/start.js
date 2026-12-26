require("dotenv").config({ quiet: true });
const fs = require("node:fs"),
  path = require("node:path"),
  { spawn, execFileSync } = require("node:child_process"),
  crypto = require("node:crypto");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const token = () => crypto.randomBytes(22).toString("hex");
const demo = process.argv.includes("--demo");
if (demo && process.env.NODE_ENV !== "production")
  process.env.NODE_ENV = "development";
const restoring = process.argv.includes("--restore-test");
const testing = restoring || process.argv.includes("--test");
if (demo && testing) throw Error("Choose either --demo or --test");
const qaWeb = process.argv.includes("--qa-web");
if (
  process.env.NODE_ENV === "production" &&
  (demo || testing || qaWeb || !process.env.MYSQL_URL)
)
  throw Error(
    "Production requires an external MYSQL_URL and normal server mode",
  );
if (testing || qaWeb || demo) {
  delete process.env.QS_MIGRATIONS;
  delete process.env.MYSQL_CA;
  delete process.env.MYSQL_TLS;
  delete process.env.TRUST_PROXY_HOPS;
  process.env.SECURE_COOKIE = "0";
}
const qaRoot =
  testing || qaWeb ? fs.mkdtempSync(path.join(__dirname, ".qa-")) : null;
const identity = qaRoot && fs.lstatSync(qaRoot);
if (demo || qaRoot) {
  process.env.QS_DIR = demo ? ".demo" : path.basename(qaRoot);
  process.env.PORT = demo ? "5078" : testing ? "5088" : "5077";
  process.env.HOST = "127.0.0.1";
  delete process.env.MYSQL_URL;
}
let child, web, pool, shutdown;
async function local() {
  const root =
    qaRoot || path.resolve(__dirname, process.env.QS_DIR || ".local");
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  process.env.TMPDIR = demo || qaRoot ? path.join(__dirname, ".local") : root;
  fs.mkdirSync(process.env.TMPDIR, { recursive: true, mode: 0o700 });
  const folder = "mysql-memory-server/dist/src/";
  const options = {
    ...require(folder + "constants").DEFAULT_OPTIONS,
    version: "8.4.9",
    downloadBinaryOnce: true,
  };
  const binary = require(folder + "libraries/Version").default(
    options.version,
    options.arch,
  );
  console.log(
    "Preparing free MySQL Community 8.4.9. First launch may take several minutes.",
  );
  const exe = await require(folder + "libraries/Downloader").downloadBinary(
    binary,
    options,
    new (require(folder + "libraries/Logger").default)("WARN"),
  );
  const dir = path.join(root, "data"),
    config = path.join(root, "credentials.json"),
    init = path.join(root, "bootstrap.sql");
  const args = ["--no-defaults", "--datadir=" + dir];
  if (!fs.existsSync(config)) {
    if (fs.existsSync(dir))
      throw Error(
        "Existing MySQL directory has no credentials. Restore the matching backup.",
      );
    fs.writeFileSync(
      config,
      JSON.stringify({ app: token(), root: token(), admin: token() }),
      { mode: 0o600, flag: "wx" },
    );
  }
  const keys = JSON.parse(fs.readFileSync(config));
  if (!fs.existsSync(dir)) {
    execFileSync(exe, [...args, "--initialize-insecure"], { stdio: "inherit" });
  }
  const port = qaWeb
    ? demo
      ? 33575
      : 33574
    : demo
      ? 33572
      : testing
        ? 33573
        : 33571;
  process.env.MYSQL_URL =
    "mysql://qsapp:" + keys.app + "@127.0.0.1:" + port + "/queueswap";
  process.env.ADMIN_PASSWORD = keys.admin;
  process.env.ADMIN_EMAIL = "admin@queueswap.local";
  process.env.MYSQL_KEY = path.join(dir, "public_key.pem");
  if (fs.existsSync(process.env.MYSQL_KEY)) {
    try {
      const conn = await require("mysql2/promise").createConnection({
        uri: process.env.MYSQL_URL,
        serverPublicKey: fs.readFileSync(process.env.MYSQL_KEY, "utf8"),
      });
      await conn.end();
      return root;
    } catch (err) {
      if (err.code !== "ECONNREFUSED") throw err;
    }
  }
  fs.writeFileSync(
    init,
    [
      "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + keys.root + "';",
      "CREATE DATABASE IF NOT EXISTS queueswap CHARACTER SET utf8mb4;",
      "CREATE USER IF NOT EXISTS 'qsapp'@'127.0.0.1' IDENTIFIED BY '" +
        keys.app +
        "';",
      "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, REFERENCES ON queueswap.* TO 'qsapp'@'127.0.0.1';",
    ].join("\n") + "\n",
    { mode: 0o600 },
  );
  child = spawn(
    exe,
    [
      ...args,
      "--bind-address=127.0.0.1",
      "--port=" + port,
      "--mysqlx=OFF",
      "--skip-name-resolve",
      "--socket=",
      "--init-file=" + init,
    ],
    { stdio: "inherit" },
  );
  if (qaRoot) {
    child.once("close", (code) => {
      try {
        if (code !== 0) throw Error("MySQL did not shut down cleanly");
        const current = fs.lstatSync(qaRoot);
        if (
          !current.isDirectory() ||
          current.dev !== identity.dev ||
          current.ino !== identity.ino
        )
          throw Error("Temporary directory changed");
        fs.rmSync(qaRoot, { recursive: true, maxRetries: 3 });
      } catch (error) {
        process.exitCode = 1;
        console.error("Test database cleanup failed", qaRoot, error.message);
      }
    });
  }
  child.once("error", (e) => console.error(e.message));
  for (let n = 0; n < 120; n++) {
    if (child.exitCode !== null || child.signalCode)
      throw Error("Local MySQL stopped. Check port 33571 and the log above.");
    try {
      process.env.MYSQL_KEY = path.join(dir, "public_key.pem");
      const c = await require("mysql2/promise").createConnection({
        uri: process.env.MYSQL_URL,
        serverPublicKey: fs.readFileSync(process.env.MYSQL_KEY, "utf8"),
      });
      await c.end();
      fs.unlinkSync(init);
      return root;
    } catch (e) {
      if (n === 60) throw e;
      await wait(500);
    }
  }
}
async function main() {
  const root = process.env.MYSQL_URL ? null : await local();
  if (restoring) {
    await require("./backup").restore(qaRoot);
    stop();
    return;
  }
  if (testing) {
    process.env.QS_TEST = "1";
    const runner = spawn(process.execPath, ["--test", "test.js"], {
      stdio: "inherit",
    });
    runner.on("exit", (code) => {
      process.exitCode = code ?? 1;
      stop();
    });
    return;
  }
  const { start, db } = require("./server");
  shutdown = require("./server").shutdown;
  pool = db;
  web = await start(Number(process.env.PORT) || 5077, demo);
  web.once("error", fail);
  web.once("listening", () => {
    if (qaWeb && demo && process.argv.includes("--measure"))
      require("./tests/load")(db, web).then(stop, fail);
    if (root) fs.writeFileSync(path.join(root, "started"), "ok");
    if (
      process.env.NODE_ENV !== "production" &&
      process.platform === "darwin" &&
      !qaWeb &&
      !process.env.NO_BROWSER
    )
      spawn("open", ["http://127.0.0.1:" + (process.env.PORT || 5077)]);
  });
}
let stopping;
function stop() {
  if (!stopping)
    stopping = (async () => {
      try {
        if (web) await shutdown(web);
        else await pool?.end();
      } catch (e) {
        console.error(e.code || "Shutdown failed");
        process.exitCode = 1;
      } finally {
        child?.kill("SIGTERM");
      }
    })();
  return stopping;
}
function fail(e) {
  console.error(e.code || "Launcher failed");
  process.exitCode = 1;
  stop();
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
main().catch(fail);
