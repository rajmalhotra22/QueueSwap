export function money(value, currency = "INR") {
  return new Intl.NumberFormat(
    document.documentElement.lang === "hi" ? "hi-IN" : "en-IN",
    { style: "currency", currency },
  ).format(Number(value));
}
export function totals(rows, amount) {
  const sums = new Map();
  for (const r of rows) {
    const currency = r.currency || "INR";
    sums.set(currency, (sums.get(currency) || 0) + Number(amount(r)));
  }
  return Array.from(sums, ([code, sum]) => money(sum, code)).join(" · ") || "—";
}
