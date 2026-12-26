const { local } = require("./hours");
const minute = 60000;
function estimate(history, line, minutes, tz, now) {
  const here = local(now, tz);
  // Bound rare long interruptions by the observed typical visit.
  const durations = history
    .filter(
      (h) =>
        h.state === "done" &&
        h.started &&
        h.closed > h.started &&
        h.closed <= now,
    )
    .map((h) => (h.closed - h.started) / minute)
    .sort((a, b) => a - b);
  const cap =
    durations.length >= 10
      ? Math.min(minutes * 3, 2 * durations[Math.floor(durations.length / 2)])
      : minutes * 3;
  const errors = [];
  let weight = 0,
    sum = 0,
    samples = 0,
    error = 0,
    measured = 0,
    losses = 0;
  for (const h of history) {
    if (h.state !== "done") {
      losses++;
      continue;
    }
    if (!h.started || h.closed <= h.started || h.closed > now) continue;
    const when = local(h.started, tz);
    const w =
      1 +
      Number(when.day === here.day) +
      Number(Math.floor(when.minute / 60) === Math.floor(here.minute / 60));
    weight += w;
    sum += w * Math.min(cap, (h.closed - h.started) / minute);
    samples++;
    if (h.predicted) {
      const delta = Math.abs(h.started - h.predicted);
      errors.push(delta);
      error += delta;
      measured++;
    }
  }
  const duration =
    samples >= 5 ? Math.max(1, Math.round(sum / weight)) : minutes;
  const survival = samples >= 5 ? samples / (samples + losses) : 1;
  const wait = line.reduce(
    (n, t) =>
      n +
      (t.started
        ? Math.max(0, duration - (now - t.started) / minute)
        : duration * (t.arrived || t.special ? 1 : survival)),
    0,
  );
  const start = now + Math.ceil(wait) * minute;
  return {
    start,
    end: start + duration * minute,
    duration,
    samples,
    measured,
    p90:
      measured >= 10
        ? Math.ceil(
            errors.sort((a, b) => a - b)[Math.ceil(0.9 * measured) - 1] /
              minute,
          )
        : null,
    mae: measured ? Math.round(error / measured / minute) : null,
  };
}
async function forecast(sql, s, line, tz, now) {
  const history = await sql(
    "SELECT t.state,t.closed,h.started,f.predicted FROM tickets t LEFT JOIN handling h ON h.token=t.id LEFT JOIN forecasts f ON f.token=t.id WHERE t.sid=? AND t.state IN ('done','cancelled','missed') AND t.closed>? ORDER BY t.closed DESC LIMIT 250",
    s.id,
    now - 90 * 86400000,
  );
  return estimate(history, line, s.minutes, tz, now);
}
module.exports = { estimate, forecast };

function demand(rows, tz, now) {
  const byHour = new Map(),
    week = new Map();
  for (const t of rows) {
    const { day, minute } = local(t.booked, tz),
      hr = Math.floor(minute / 60),
      dow = (day + 6) % 7;
    if (t.booked > now - 28 * 86400000)
      byHour.set(hr, (byHour.get(hr) || 0) + 1);
    if (!t.closed) continue;
    const key = dow * 24 + hr;
    const bucket = week.get(key) || {
      dow,
      hr,
      n: 0,
      cancelled: 0,
      sum: 0,
      count: 0,
    };
    bucket.n++;
    if (t.state === "cancelled") bucket.cancelled++;
    if (t.state === "done" && t.called) {
      bucket.sum += Math.max(0, t.called - (t.slot || t.booked)) / 60000;
      bucket.count++;
    }
    week.set(key, bucket);
  }
  return {
    history: Array.from(byHour, ([hr, n]) => ({ hr, n })),
    patterns: Array.from(week.values(), ({ sum, count, ...rest }) => ({
      ...rest,
      waitMin: count ? sum / count : null,
    })),
  };
}
module.exports.demand = demand;
