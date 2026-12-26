const hours = require("./hours");
const { restriction } = require("./control");
async function message(first, t, now) {
  if (!t.uid) return "Missed";
  const until = await restriction(first, t.sid, t.uid, now);
  return until > now
    ? "Missed · Rejoin in " + Math.ceil((until - now) / 60000) + " min"
    : "Missed · Warning only";
}
function graceOpen(rules, now, grace) {
  for (let i = 0; i <= grace; i++)
    if (!hours.allowed(rules, now - i * 60000)) return false;
  return true;
}
function interrupted(last, now) {
  return !last || now < last || now - last > 30000;
}
module.exports = { interrupted, message, graceOpen };
