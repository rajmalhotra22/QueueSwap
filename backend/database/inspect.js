const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const versions = Array.from({ length: 12 }, (_, i) => i + 2);
const files = [
  "../schema.sql",
  ...versions.map((v) => String(v).padStart(3, "0") + ".sql"),
];
const compact = (value) => value.replace(/\s/g, "").toLowerCase();

// Read the limited CREATE TABLE syntax used by the checked-in schema.
// Compare ordered key columns, not engine-generated constraint names.
function expected() {
  const tables = new Map();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(__dirname, file), "utf8");
    for (const stmt of sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)) {
      assert(
        !/\b(drop|truncate|alter|replace|update|delete(?!\s+CASCADE))\b/i.test(
          stmt,
        ),
      );
      if (/^INSERT IGNORE INTO plans\(/i.test(stmt) && file === "005.sql")
        continue;
      if (/^INSERT INTO counter_history\(/i.test(stmt) && file === "013.sql")
        continue;
      const match =
        /^CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*)\)(?: ENGINE=InnoDB(?: AUTO_INCREMENT=101)?)?$/i.exec(
          stmt,
        );
      assert(match);
      const [, name, body] = match;
      const columns = [],
        indexes = [],
        refs = [];
      for (const item of body.split(/,(?![^()]*\))/).map((s) => s.trim())) {
        const fk =
          /^FOREIGN KEY\s*\(([^)]+)\) REFERENCES (\w+)\(([^)]+)\)( ON DELETE CASCADE)?$/i.exec(
            item,
          );
        const key = /^(PRIMARY KEY|UNIQUE|INDEX)\(([^)]+)\)$/i.exec(item);
        if (fk)
          refs.push(
            compact(
              fk[1] + ">" + fk[2] + "." + fk[3] + (fk[4] ? ":cascade" : ""),
            ),
          );
        else if (key) indexes.push(compact(key[1] + ":" + key[2]));
        else {
          const col =
            /^(\w+)\s+(INT|DOUBLE|BIGINT|BOOLEAN|VARCHAR|CHAR|TIMESTAMP|DATE|ENUM|JSON|MEDIUMTEXT)\b/i.exec(
              item,
            );
          assert(col, item);
          columns.push(compact(col[1]));
          const inline = /\b(PRIMARY KEY|UNIQUE)\b/i.exec(item);
          if (inline) indexes.push(compact(inline[1] + ":" + col[1]));
        }
      }
      tables.set(name, { columns, indexes, refs });
    }
  }
  return tables;
}

async function inspect(db) {
  const rows = async (sql) => (await db.query(sql))[0];
  const schema = expected();
  const tables = await rows(
    "SELECT TABLE_NAME n, TABLE_TYPE t FROM information_schema.tables WHERE table_schema=DATABASE()",
  );
  if (!tables.length) return 0;
  assert(tables.every((row) => row.t === "BASE TABLE"));
  assert.deepEqual(
    tables.map((row) => row.n).sort(),
    [...schema.keys()].sort(),
  );
  const history = await rows("SELECT version FROM migrations ORDER BY version");
  assert.deepEqual(
    history.map((r) => r.version),
    versions,
  );
  const cols = await rows(
    "SELECT TABLE_NAME n,COLUMN_NAME c FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY ordinal_position",
  );
  const idx = await rows(`SELECT TABLE_NAME n, INDEX_NAME i, NON_UNIQUE u,
    GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) c
    FROM information_schema.statistics WHERE table_schema=DATABASE()
    GROUP BY TABLE_NAME, INDEX_NAME, NON_UNIQUE`);
  const keys =
    await rows(`SELECT k.TABLE_NAME n,k.REFERENCED_TABLE_NAME parent_name,r.DELETE_RULE d,
    GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION) c,
    GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION) target_cols
    FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r
    ON r.constraint_schema=k.constraint_schema AND r.table_name=k.table_name AND r.constraint_name=k.constraint_name
    WHERE k.table_schema=DATABASE() AND k.referenced_table_schema=DATABASE()
    GROUP BY k.TABLE_NAME,k.CONSTRAINT_NAME,k.REFERENCED_TABLE_NAME,r.DELETE_RULE`);
  for (const [name, spec] of schema) {
    const here = (r) => r.n === name;
    assert.deepEqual(
      cols.filter(here).map((r) => compact(r.c)),
      spec.columns,
    );
    const actual = idx
      .filter(here)
      .map((r) =>
        compact(
          (r.i === "PRIMARY"
            ? "primarykey"
            : Number(r.u)
              ? "index"
              : "unique") +
            ":" +
            r.c,
        ),
      );
    for (const key of spec.indexes) assert(actual.includes(key));
    const refs = keys
      .filter(here)
      .map((r) =>
        compact(
          r.c +
            ">" +
            r.parent_name +
            "." +
            r.target_cols +
            (r.d === "CASCADE" ? ":cascade" : ""),
        ),
      );
    assert.deepEqual(refs.sort(), spec.refs.sort());
  }
  return tables.length;
}
module.exports = { expected, inspect };
