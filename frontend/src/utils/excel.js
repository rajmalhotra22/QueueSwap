// Excel XML Spreadsheet 2003 keeps user-provided strings as text.
import { ui } from "../context/Language";
export function exportTable(rows) {
  const keys = Object.keys(rows[0]);
  return [
    keys.map(ui),
    ...rows.map((row) =>
      keys.map((k) => (["metric", "state"].includes(k) ? ui(row[k]) : row[k])),
    ),
  ];
}
export function exportExcel(rows) {
  const escape = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replace(/[\u0000-\u0008\u000b-\u001f]/g, "");
  const table = exportTable(rows)
    .map(
      (row) =>
        "<Row>" +
        row
          .map(
            (v) =>
              '<Cell><Data ss:Type="' +
              (typeof v === "number" ? "Number" : "String") +
              '">' +
              escape(v) +
              "</Data></Cell>",
          )
          .join("") +
        "</Row>",
    )
    .join("");
  const ns = "urn:schemas-microsoft-com:office:spreadsheet";
  const xml =
    '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="' +
    ns +
    '" xmlns:ss="' +
    ns +
    '"><Worksheet ss:Name="Visits"><Table>' +
    table +
    "</Table></Worksheet></Workbook>";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([xml], { type: "application/vnd.ms-excel" }),
  );
  a.download = "QueueSwap.xml";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
