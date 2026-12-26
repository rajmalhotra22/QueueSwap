import words from "./hi.json";
import React, { useContext } from "react";
export const Hindi = React.createContext(false);
export function translate(s, hi) {
  if (!hi || typeof s !== "string") return s;
  if (Object.hasOwn(words, s)) return words[s];
  const limit = s.match(/^Enter valid text \(max (\d+)\)$/);
  if (limit) return "मान्य पाठ दर्ज करें (अधिकतम " + limit[1] + " अक्षर)";
  const amount = s.match(/^(.+) · (INR|USD|EUR|GBP|AED)$/);
  if (amount && Object.hasOwn(words, amount[1]))
    return words[amount[1]] + " · " + amount[2];
  return s;
}
export function Text({ children }) {
  const hi = useContext(Hindi);
  return hi && typeof children === "string"
    ? translate(children, hi)
    : children;
}

export const ui = (s) => translate(s, document.documentElement.lang === "hi");
export function notice(message, hi) {
  if (!hi) return message;
  return message
    .replace(
      /^Appointment A(\d+) · (approve|reject|reschedule)$/,
      (_, id, action) => "अपॉइंटमेंट A" + id + " · " + translate(action, true),
    )
    .replace(
      /^Swap (A\d+ \/ A\d+) · (accept|decline|withdraw|expired|void)$/,
      (_, ids, event) =>
        "जगह बदलना " +
        ids +
        " · " +
        {
          accept: "स्वीकृत",
          decline: "अस्वीकृत",
          withdraw: "वापस लिया गया",
          expired: "समाप्त",
          void: "निरस्त",
        }[event],
    )
    .replace(/^Review requested · A(\d+)$/, "समीक्षा का अनुरोध · A$1")
    .replace(/^A(\d+) cancelled$/, "A$1 रद्द हुआ")
    .replace(
      / · Subscription expires within 7 days$/,
      " · सदस्यता 7 दिनों के भीतर समाप्त होगी",
    )
    .replace(/ · Plan request declined$/, " · योजना का अनुरोध अस्वीकृत हुआ")
    .replace(/ · ([+-]?\d+) points$/, " · $1 अंक")
    .replace(/ · Reward #(\d+)$/, " · पुरस्कार #$1")
    .replace(/ · Subscription payment · INR /, " · सदस्यता भुगतान · INR ")
    .replace(
      /^(A\d+|Invoice #\d+) · (.+)$/,
      (_, token, event) => token + " · " + translate(event, hi),
    )
    .replace(/^Swap request from A(\d+)$/, "A$1 से जगह बदलने का अनुरोध")
    .replace(/Missed · Rejoin in (\d+) min/, "बारी छूटी · $1 मिनट बाद फिर जुड़ें");
}
