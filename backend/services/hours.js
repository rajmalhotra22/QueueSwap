const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const formats = new Map();
function local(ms, tz = zone) {
  if (!formats.has(tz))
    formats.set(
      tz,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: tz,
        dateStyle: "short",
        timeStyle: "short",
        hourCycle: "h23",
      }),
    );
  const str = formats.get(tz).format(ms),
    date = str.slice(0, 10);
  return {
    date,
    day: new Date(date).getUTCDay(),
    minute: Number(str.slice(-5, -3)) * 60 + Number(str.slice(-2)),
  };
}
function rulesFor(p = {}) {
  return (
    p.rules || {
      tz: zone,
      days: Array.from({ length: 7 }, (_, i) =>
        i === p.holiday ? null : [p.opening ?? 0, p.closing ?? 1440],
      ),
      holidays: [],
      interval: 1,
      daily: 0,
      manual: false,
      closure: "open",
    }
  );
}
function valid(r, check, num) {
  check(
    r && typeof r.tz === "string" && r.tz.length <= 80,
    "Invalid timezone",
    400,
  );
  try {
    local(Date.now(), r.tz);
  } catch {
    check(false, "Invalid timezone", 400);
  }
  check(
    typeof r.tz === "string" &&
      ["open", "temporary", "emergency"].includes(r.closure) &&
      typeof r.manual === "boolean" &&
      Array.isArray(r.days) &&
      r.days.length === 7 &&
      Array.isArray(r.holidays) &&
      r.holidays.every(
        (d) =>
          typeof d === "string" &&
          /^\d{4}-\d\d-\d\d$/.test(d) &&
          Number.isFinite(Date.parse(d)) &&
          new Date(d).toISOString().startsWith(d),
      ),
    "Invalid schedule",
    400,
  );
  num(r.interval, 1, 240);
  num(r.daily, 0, 100000);
  for (const day of r.days)
    if (day !== null) {
      check(
        Array.isArray(day) && [2, 4].includes(day.length),
        "Invalid hours",
        400,
      );
      const [a, b, c, d] = day;
      day.forEach((v) => num(v, 0, 1440));
      check(
        a < b && (day.length === 2 || (a <= c && c < d && d <= b)),
        "Invalid hours or lunch",
        400,
      );
    }
  return {
    tz: r.tz,
    days: r.days,
    holidays: r.holidays,
    interval: r.interval,
    daily: r.daily,
    manual: r.manual,
    closure: r.closure,
  };
}
function allowed(r, ms, duration = 0) {
  const { day, date, minute: m } = local(ms, r.tz),
    hours = r.days[day];
  if (!hours || r.closure !== "open" || r.holidays.includes(date)) return false;
  const [a, b, c, d] = hours;
  if (
    m < a ||
    m + Math.max(duration, 1) > b ||
    (c != null && m < d && m + Math.max(duration, 1) > c)
  )
    return false;
  if (!duration) return true;
  const end = local(ms + (duration - 1) * 60000, r.tz);
  return (
    end.date === date &&
    end.minute === m + duration - 1 &&
    (r.interval === 1 || ((m - a) % r.interval === 0 && ms % 60000 === 0))
  );
}
function boundary(ms, tz) {
  const date = local(ms, tz).date;
  let lo = Math.floor(ms / 60000) - 1600,
    hi = lo + 1600;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (local(mid * 60000, tz).date < date) lo = mid + 1;
    else hi = mid;
  }
  return lo * 60000;
}
async function belowLimit(first, bid, rules, now) {
  if (!rules.daily) return true;
  const start = boundary(now, rules.tz);
  const { n } = await first(
    "SELECT COUNT(*) n FROM allocations a JOIN counters c ON c.id=a.cid WHERE c.bid=? AND a.issued>=? AND a.issued<?",
    bid,
    start,
    boundary(start + 36 * 3600000, rules.tz),
  );
  return n < rules.daily;
}
module.exports = { local, rulesFor, valid, allowed, boundary, belowLimit };
