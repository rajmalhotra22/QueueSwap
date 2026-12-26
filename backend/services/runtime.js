const fs = require("node:fs");
function config(env) {
  const production = env.NODE_ENV === "production";
  const port = Number(env.PORT || 5077);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid PORT");
  if (!env.MYSQL_URL) throw Error("MYSQL_URL required");
  let url;
  try {
    url = new URL(env.MYSQL_URL);
  } catch {
    throw Error("Invalid MYSQL_URL");
  }
  if (env.QS_MIGRATIONS && !["manual", "auto"].includes(env.QS_MIGRATIONS))
    throw Error("Invalid migration mode");
  if (
    url.protocol !== "mysql:" ||
    !url.hostname ||
    url.pathname.length < 2 ||
    url.search ||
    url.hash
  )
    throw Error("Use a mysql URL with a database and no query parameters");
  if (production && env.SECURE_COOKIE !== "1")
    throw Error("Production requires SECURE_COOKIE=1");
  if (production && (env.QS_DIR === ".demo" || env.QS_TEST))
    throw Error("Invalid production mode");
  const proxy = Number(env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(proxy) || proxy < 0 || proxy > 8)
    throw Error("Invalid proxy hop count");
  const cloud = url.hostname.endsWith(".tidbcloud.com") || env.QS_CLOUD === "1";
  if (cloud) {
    require("./tidb").validate(env);
    if (env.QS_DIR === ".demo" || env.QS_TEST)
      throw Error("Invalid cloud mode");
  }
  const tls = production || env.MYSQL_TLS === "1" || !!env.MYSQL_CA;
  return {
    production,
    cloud,
    port,
    proxy,
    host: env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
    database: {
      uri: env.MYSQL_URL,
      ...(cloud
        ? {
            connectionLimit: 4,
            maxIdle: 1,
            idleTimeout: 30000,
            queueLimit: 32,
            maxPreparedStatements: 128,
          }
        : {}),
      enableKeepAlive: true,
      connectTimeout: 10000,
      ...(tls
        ? {
            ssl: {
              rejectUnauthorized: true,
              verifyIdentity: true,
              ...(env.MYSQL_CA ? { ca: fs.readFileSync(env.MYSQL_CA) } : {}),
            },
          }
        : {}),
      ...(env.MYSQL_KEY
        ? { serverPublicKey: fs.readFileSync(env.MYSQL_KEY) }
        : {}),
    },
  };
}
module.exports = config;
