const fs = require("node:fs");
const words = require("../../frontend/src/context/hi.json");
module.exports = function labels(doc, lang) {
  const fonts = [
    [process.env.QS_PDF_FONT],
    [
      "/System/Library/Fonts/Supplemental/Devanagari Sangam MN.ttc",
      "DevanagariSangamMN",
    ],
    ["/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf"],
  ];
  for (const [file, family] of fonts) {
    if (!file || !fs.existsSync(file)) continue;
    try {
      doc.font(file, family);
      return (label) =>
        lang === "hi" && Object.hasOwn(words, label) ? words[label] : label;
    } catch {
      continue;
    }
  }
  return (label) => label;
};
