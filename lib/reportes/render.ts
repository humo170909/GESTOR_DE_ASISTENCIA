import "server-only";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Reporte, Tabla } from "./build";

// Evita inyección de fórmulas en Excel
const seguro = (v: string | number) => (typeof v === "string" && /^[=+\-@]/.test(v) ? `'${v}` : v);

export async function aExcel(r: Reporte): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KRD IMPORTACIONES S.A.C.";
  const ws = wb.addWorksheet(r.titulo.slice(0, 31));
  ws.addRow(["KRD IMPORTACIONES S.A.C."]).font = { bold: true, size: 13 };
  ws.addRow([`${r.titulo} — ${r.subtitulo}`]).font = { bold: true };
  ws.addRow([]);
  if (r.resumen?.length) {
    for (const [k, v] of r.resumen) ws.addRow([k, seguro(v)]);
    ws.addRow([]);
  }
  const tabla = (t: Tabla) => {
    const cab = ws.addRow(t.columnas);
    cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cab.eachCell((c) => {
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B3FD6" } };
    });
    for (const f of t.filas) ws.addRow(f.map(seguro));
  };
  tabla(r);
  if (r.extra?.filas.length) {
    ws.addRow([]);
    ws.addRow([r.extra.titulo]).font = { bold: true };
    tabla(r.extra);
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
  let y = 74;
  const tabla = (head: string[] | null, filas: (string | number)[][]) => {
    autoTable(doc, {
      startY: y,
      head: head ? [head] : undefined,
      body: filas.map((f) => f.map(String)),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [91, 63, 214] },
      margin: { left: 40, right: 40 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  };
  if (r.resumen?.length) tabla(null, r.resumen);
  tabla(r.columnas, r.filas);
  if (r.extra?.filas.length) {
    doc.setFontSize(11).setFont("helvetica", "bold").text(r.extra.titulo, 40, y);
    y += 8;
    tabla(r.extra.columnas, r.extra.filas);
  }
  return Buffer.from(doc.output("arraybuffer"));
}
