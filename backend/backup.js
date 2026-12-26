const fs = require("node:fs"),
  path = require("node:path"),
  mysql = require("mysql2/promise"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const id = mysql.escapeId;
const privateRoot = path.join(
  require("node:os").homedir(),
  "QueueSwap-Backups",
);
const fingerprint = (list) =>
  digest(JSON.stringify(list.map((r) => digest(JSON.stringify(r))).sort()));

const digest = (s) => crypto.createHash("sha256").update(s).digest("hex");
async function connect(root, port) {
  const c = await mysql.createConnection({
    host: "127.0.0.1",
    port,
    user: "qsapp",
    database: "queueswap",
    password: JSON.parse(fs.readFileSync(path.join(root, "credentials.json")))
      .app,
    serverPublicKey: fs.readFileSync(
      path.join(root, "data/public_key.pem"),
      "utf8",
    ),
    dateStrings: true,
    jsonStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  await c.query("SET time_zone='+00:00'");
  return c;
}
async function capture(c, env, folder) {
  await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await c.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  const tables = [];
  try {
    for (const [name] of (
      await c.query({ sql: "SHOW TABLES", rowsAsArray: true })
    )[0]) {
      const ddl = (await c.query("SHOW CREATE TABLE " + id(name)))[0][0][
        "Create Table"
      ];
      const [rows] = await c.query("SELECT * FROM " + id(name));
      tables.push({ name, ddl, rows });
    }
    for (const name of ["users", "businesses", "tickets", "services"])
      assert(tables.some((t) => t.name === name));
  } finally {
    await c.rollback();
  }
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = path.join(
    folder,
    env + "-" + new Date().toISOString().replaceAll(":", "-") + ".json",
  );
  const payload = JSON.stringify({ env, tables });
  fs.writeFileSync(file, JSON.stringify({ payload, sha256: digest(payload) }), {
    flag: "wx",
    mode: 0o600,
  });
  verify(file);
  return file;
}
function verify(file) {
  const { payload, sha256 } = JSON.parse(fs.readFileSync(file));
  assert(digest(payload) === sha256);
  const { tables, env } = JSON.parse(payload);
  assert(
    tables.length &&
      tables.every(
        (t) =>
          Array.isArray(t.rows) &&
          t.ddl.startsWith("CREATE TABLE " + id(t.name)),
      ),
  );
  console.log(
    env,
    tables.length,
    "tables",
    tables.reduce((n, t) => n + t.rows.length, 0),
    "rows verified",
  );
  return tables;
}
async function restore(root) {
  assert(
    path.dirname(root) === __dirname && path.basename(root).startsWith(".qa-"),
  );
  const c = await connect(root, 33573);
  try {
    assert.equal((await c.query("SHOW TABLES"))[0].length, 0);
    const fileIndex = process.argv.indexOf("--archive");
    if (fileIndex !== -1) {
      const archive = process.argv[fileIndex + 1];
      assert(archive);
      const sourcePath = fs.realpathSync(archive);
      assert(
        [path.join(__dirname, "backups"), privateRoot].some((dir) =>
          sourcePath.startsWith(dir + path.sep),
        ),
      );
      const tables = verify(archive);
      await replay(c, tables);
      if (process.argv.includes("--check-upgrade")) {
        await upgrade(c);
        await checkKeys(c);
        const inventory = async () => {
          const out = {};
          for (const [name] of (
            await c.query({ sql: "SHOW TABLES", rowsAsArray: true })
          )[0])
            out[name] = fingerprint(
              (await c.query("SELECT * FROM " + id(name)))[0],
            );
          return out;
        };
        const first = await inventory();
        for (const t of tables)
          if (t.name !== "migrations")
            assert.equal(first[t.name], fingerprint(t.rows), t.name);
        await upgrade(c);
        assert.deepEqual(await inventory(), first);
        console.log(
          "Original content preserved and replay stable",
          Object.keys(first).length,
          "tables",
        );
      }
      return;
    }
    const env = process.argv.includes("--demo-source") ? "demo" : "main";
    const qa = process.env.QS_RESTORE_FIXTURE;
    if (qa) assert(/^\.qa-[a-zA-Z0-9]+$/.test(qa));
    const source = await connect(
      path.join(__dirname, qa || (env === "demo" ? ".demo" : ".local")),
      qa ? 33575 : env === "demo" ? 33572 : 33571,
    );
    let file;
    try {
      file = await capture(source, qa ? "fixture" : env, root);
    } finally {
      await source.end();
    }
    await replay(c, verify(file));
  } finally {
    await c.end();
  }
}
async function replay(c, tables) {
  assert.equal((await c.query("SHOW TABLES"))[0].length, 0);
  await c.query("SET FOREIGN_KEY_CHECKS=0");
  try {
    for (const { ddl, name, rows } of tables) {
      await c.query(ddl);
      for (const row of rows)
        await c.query("INSERT INTO " + id(name) + " SET ?", [row]);
      const [actual] = await c.query("SELECT * FROM " + id(name));
      assert.equal(
        fingerprint(actual),
        fingerprint(rows),
        "Restored content mismatch in " + name,
      );
    }
  } finally {
    await c.query("SET FOREIGN_KEY_CHECKS=1");
  }
  await checkKeys(c);
}
async function upgrade(c) {
  for (const stmt of fs
    .readFileSync(path.join(__dirname, "schema.sql"), "utf8")
    .split(";"))
    if (stmt.trim()) await c.query(stmt);
  await require("./database/migrate")(c, async (fn) => {
    await c.beginTransaction();
    try {
      await fn(c);
      await c.commit();
    } catch (e) {
      await c.rollback();
      throw e;
    }
  });
  const versions = (
    await c.query("SELECT version FROM migrations ORDER BY version")
  )[0].map((r) => Number(r.version));
  assert.deepEqual(
    versions,
    Array.from({ length: 12 }, (_, i) => i + 2),
  );
  console.log("Migration versions", versions.join(","));
}
async function checkKeys(c) {
  const [keys] = await c.query(
    "SELECT TABLE_NAME t,COLUMN_NAME k,REFERENCED_TABLE_NAME p,REFERENCED_COLUMN_NAME r FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL",
  );
  for (const { t, k, p, r } of keys) {
    const [bad] = await c.query(
      "SELECT 1 FROM " +
        id(t) +
        " a LEFT JOIN " +
        id(p) +
        " b ON a." +
        id(k) +
        "=b." +
        id(r) +
        " WHERE a." +
        id(k) +
        " IS NOT NULL AND b." +
        id(r) +
        " IS NULL LIMIT 1",
    );
    assert.equal(bad.length, 0);
  }
  console.log("Restored counts matched,", keys.length, "foreign keys checked");
}
async function main() {
  if (process.argv[2] === "verify") return verify(process.argv[3]);
  const demo = process.argv.includes("--demo-source"),
    env = demo ? "demo" : "main";
  const c = await connect(
    path.join(__dirname, demo ? ".demo" : ".local"),
    demo ? 33572 : 33571,
  );
  try {
    console.log(await capture(c, env, privateRoot));
  } finally {
    await c.end();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.code || "Backup verification failed");
    process.exitCode = 1;
  });
module.exports = {
  fingerprint,
  upgrade,
  checkKeys,
  restore,
  capture,
  verify,
  replay,
  connect,
};
