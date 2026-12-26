const mysql = require("mysql2/promise");
const assert = require("node:assert/strict");
const { inspect } = require("./database/inspect");
let stage = "reading backend/.env.cloud";

async function checkConnection(db) {
  stage = "TLS and database identity";
  const socket = db.connection.stream;
  assert(socket.encrypted && socket.authorized);
  const [[info]] = await db.query(
    "SELECT DATABASE() db, VERSION() v, @@foreign_key_checks fk",
  );
  assert.equal(info.db, "queueswap");
  const version = /TiDB-v(\d+)\.(\d+)\.(\d+)/i.exec(info.v);
  assert(
    version &&
      (Number(version[1]) > 6 ||
        (Number(version[1]) === 6 && Number(version[2]) >= 6)),
  );
  assert.equal(Number(info.fk), 1);
  console.log(
    "Verified TLS, queueswap, foreign key checks and TiDB",
    version.slice(1).join("."),
  );
  stage = "transaction and permissions";
  await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  await db.beginTransaction();
  const [[row]] = await db.query("SELECT 1 AS ok");
  assert.equal(row.ok, 1);
  await db.rollback();
  const [grants] = await db.query("SHOW GRANTS");
  const privileges = new Set();
  for (const grant of grants) {
    const m = /^GRANT (.+?) ON (?:\*|queueswap)\.\* TO /i.exec(
      Object.values(grant)[0].replaceAll("`", ""),
    );
    if (m) for (const p of m[1].toUpperCase().split(/,\s*/)) privileges.add(p);
  }
  const allowed = (p) => privileges.has("ALL PRIVILEGES") || privileges.has(p);
  const missing = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "CREATE",
    "REFERENCES",
  ].filter((p) => !allowed(p));
  console.log(
    "SELECT 1 and rollback passed. Missing direct grants:",
    missing.join(", ") || "none",
  );
  return allowed;
}

async function main() {
  const mode = process.argv[2];
  assert(["check", "migrate", "start"].includes(mode));
  const env = require("./services/tidb").load();
  const config = {
    MYSQL_URL: env.MYSQL_URL,
    MYSQL_TLS: "1",
    QS_CLOUD: "1",
    NODE_ENV:
      process.env.NODE_ENV === "production"
        ? "production"
        : env.NODE_ENV || "development",
    HOST: "127.0.0.1",
    PORT: env.PORT || "5090",
    SECURE_COOKIE: env.SECURE_COOKIE || "0",
    QS_MIGRATIONS: "manual",
  };
  if (env.MYSQL_CA) config.MYSQL_CA = env.MYSQL_CA;
  const options = require("./services/runtime")(config);
  stage = "connecting to TiDB";
  const db = await mysql.createConnection(options.database);
  try {
    const allowed = await checkConnection(db);
    stage = "schema inspection (unexpected or incomplete schema)";
    let count = await inspect(db);
    console.log("Existing tables:", count);
    if (mode === "migrate" && !count) {
      stage = "checking migration permissions and Singapore endpoint";
      assert(["SELECT", "CREATE", "INSERT", "REFERENCES"].every(allowed));
      assert(
        /(?:^|[.-])(?:ap-southeast-1|asia-southeast1|southeastasia)(?:[.-]|$)/i.test(
          new URL(env.MYSQL_URL).hostname,
        ),
      );
      const email = env.ADMIN_EMAIL?.trim().toLowerCase();
      const pass = env.ADMIN_PASSWORD;
      stage = "validating bootstrap ADMIN_EMAIL and ADMIN_PASSWORD";
      assert(email && email.length <= 190 && /^\S+@\S+\.\S+$/.test(email));
      assert(pass && pass.length >= 12 && Buffer.byteLength(pass) <= 72);
      const hash = await require("bcrypt").hash(pass, 11);
      stage = "initializing empty schema";
      const transaction = async (fn) => {
        await db.beginTransaction();
        try {
          await fn(db);
          await db.commit();
        } catch (err) {
          await db.rollback();
          throw err;
        }
      };
      // Fail on a concurrent CREATE, even though normal local replay uses IF NOT EXISTS.
      const fresh = {
        query: (sql, ...args) =>
          db.query(
            sql.replace(/^\s*CREATE TABLE IF NOT EXISTS /i, "CREATE TABLE "),
            ...args,
          ),
      };
      await require("./database/base")(fresh);
      await require("./database/migrate")(fresh, transaction);
      stage = "checking initialized schema";
      count = await inspect(db);
      assert(count);
      stage = "administrator bootstrap";
      const [[users]] = await db.query("SELECT COUNT(*) n FROM users");
      assert.equal(Number(users.n), 0);
      await db.execute(
        "INSERT INTO users(name,email,pass,kind) VALUES('Administrator',?,?,'admin')",
        [email, hash],
      );
    }
    if (count) {
      stage = "verifying administrator";
      const [admins] = await db.query(
        "SELECT 1 FROM users WHERE kind='admin' LIMIT 1",
      );
      assert(admins.length);
      console.log(
        "Validated tables, columns, indexes, foreign keys and migrations 002–013:",
        count,
      );
    } else assert.equal(mode, "check");
  } finally {
    await db.end();
  }
  if (mode === "start") {
    Object.assign(process.env, config);
    stage = "server startup";
    const { start, shutdown } = require("./server");
    const server = await start();
    for (const sig of ["SIGINT", "SIGTERM"])
      process.once(sig, () => shutdown(server).catch(() => process.exit(1)));
  }
}

main().catch((err) => {
  console.error(
    "Cloud operation stopped during",
    stage,
    /^[A-Z0-9_]+$/.test(err.code) ? err.code : "",
  );
  process.exit(1);
});
