import { NextResponse, type NextRequest } from "next/server";
import { AppError, assertModulo } from "@/lib/auth/dal";
import { auditar } from "@/lib/audit";
import { reporteAsistencia } from "@/lib/reportes/asistencia";
import { TIPOS_REPORTE, construirReporte } from "@/lib/reportes/build";
import { leerFiltroReporte } from "@/lib/reportes/periodo";
import { aExcel, aPdf } from "@/lib/reportes/render";
import { limitar, textoEspera } from "@/lib/limites";
import { hoyLima, mesLima } from "@/lib/time";

// Tope de ejecución de la función serverless (consultas + generación de Excel/PDF)
export const maxDuration = 60;

export async function GET(request: NextRequest, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  // El reporte filtrable de asistencia usa sus propios parámetros (periodo, colaborador, búsqueda)
  const filtrable = tipo === "asistencia_colaborador";
  const def = filtrable ? { modulo: "reportes" as const, usa: "mes" as const } : TIPOS_REPORTE[tipo];
  if (!def) return NextResponse.json({ error: "Reporte no encontrado" }, { status: 404 });

  try {
    // Permiso validado en servidor: los reportes financieros son solo del administrador.
    const user = await assertModulo(def.modulo);
    // Exportar es costoso (consultas + generación de archivo): máx. 15 por minuto y usuario
    const lim = await limitar(`rep:${user.id}`, 15, 60);
    if (!lim.permitido) {
      return NextResponse.json({ error: `Demasiadas exportaciones. Espera ${textoEspera(lim.reintentarSeg)}.` }, { status: 429, headers: { "Retry-After": String(lim.reintentarSeg) } });
    }
    const sp = request.nextUrl.searchParams;
    const mesParam = sp.get("mes") ?? "";
    const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesParam) ? mesParam : mesLima();
    const formato = sp.get("formato") === "pdf" ? "pdf" : "xlsx";

    const fechaParam = sp.get("fecha") ?? "";
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fechaParam) ? fechaParam : hoyLima();
    const supParam = sp.get("supervisor") ?? "";
    const supervisor = /^[0-9a-f-]{36}$/i.test(supParam) ? supParam : null;

    const filtro = filtrable ? leerFiltroReporte(Object.fromEntries(sp)) : null;
    const reporte = filtro ? await reporteAsistencia(filtro) : await construirReporte(tipo, { mes, fecha, supervisor });
    const cuerpo = formato === "pdf" ? aPdf(reporte) : await aExcel(reporte);
    await auditar({ usuario_id: user.id, accion: "exportar_reporte", entidad: "reportes", entidad_id: tipo, detalle: filtro ? { ...filtro, formato } : { mes, fecha, formato } });

    return new NextResponse(new Uint8Array(cuerpo), {
      headers: {
        "Content-Type": formato === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="krd-${tipo}-${filtro ? `${filtro.desde}_${filtro.hasta}` : def.usa === "fecha" ? fecha : mes}.${formato}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[reporte]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "No se pudo generar el reporte" }, { status: 500 });
  }
}
