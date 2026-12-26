const fs = require("node:fs");
const path = require("node:path");

function validate(env) {
  const invalid = () => {
    throw Error("Invalid TiDB configuration");
  };
  if (env.MYSQL_TLS !== "1" || env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    invalid();
  // Check the raw authority before URL normalizes unescaped characters.
  const match =
    /^mysql:\/\/([^:@/\s?#]+):((?:[\w.!~*'()-]|%[\da-fA-F]{2})+)@([a-zA-Z0-9.-]+\.tidbcloud\.com):4000\/queueswap$/.exec(
      env.MYSQL_URL,
    );
  if (!match) invalid();
  try {
    const url = new URL(env.MYSQL_URL);
    for (const value of [url.username, url.password])
      if (/[\x00-\x1f\x7f]/.test(decodeURIComponent(value))) invalid();
  } catch {
    invalid();
  }
}

function load() {
  const file = path.join(__dirname, "../.env.cloud");
  const env = require("dotenv").parse(fs.readFileSync(file));
  validate(env);
  return env;
}

module.exports = { validate, load };
