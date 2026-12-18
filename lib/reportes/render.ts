import "server-only";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Reporte } from "./build";

export async function aExcel(r: Reporte): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KRD IMPORTACIONES S.A.C.";
  const ws = wb.addWorksheet(r.titulo.slice(0, 31));
  ws.addRow(["KRD IMPORTACIONES S.A.C."]).font = { bold: true, size: 13 };
  ws.addRow([`${r.titulo} — ${r.subtitulo}`]).font = { bold: true };
  ws.addRow([]);
  const cab = ws.addRow(r.columnas);
  cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cab.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B3FD6" } };
  });
  for (const f of r.filas) {
    // Evita inyección de fórmulas en Excel
    ws.addRow(f.map((v) => (typeof v === "string" && /^[=+\-@]/.test(v) ? `'${v}` : v)));
  }
  ws.columns.forEach((col, i) => {
    const max = Math.max(r.columnas[i]?.length ?? 8, ...r.filas.slice(0, 200).map((f) => String(f[i] ?? "").length));
    col.width = Math.min(45, max + 3);
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function aPdf(r: Reporte): Buffer {
  const doc = new jsPDF({ orientation: r.columnas.length > 6 ? "landscape" : "portrait", unit: "pt", format: "a4" });
  doc.setFontSize(14).setFont("helvetica", "bold").text("KRD IMPORTACIONES S.A.C.", 40, 40);
  doc.setFontSize(11).setFont("helvetica", "normal").text(`${r.titulo} — ${r.subtitulo}`, 40, 58);
  autoTable(doc, {
    startY: 74,
    head: [r.columnas],
    body: r.filas.map((f) => f.map(String)),
    styles: { fontSize: 8, cellPadding: 4 },
    headStyles: { fillColor: [91, 63, 214] },
    margin: { left: 40, right: 40 },
  });
  return Buffer.from(doc.output("arraybuffer"));
}
