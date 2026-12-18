import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { valor } from "@/lib/config/store";
import { extraerIp } from "@/lib/ip-pura";
import { OPCIONES_COOKIE_SESION, cookieSegura } from "@/lib/supabase/cookies";

// Rutas accesibles sin sesión. La autorización real (rol) se valida en el servidor (lib/auth/dal.ts) en cada página,
// acción y route handler; este proxy solo (1) limita ráfagas por IP, (2) refresca la sesión y (3) evita mostrar
// pantallas privadas a visitantes anónimos.
const PUBLICAS = ["/login", "/recuperar", "/restablecer", "/auth/callback", "/instalacion"];

// ── Límite grueso por IP (en memoria de cada instancia) ─────────────────────────────────────────
// Los topes son holgados A PROPÓSITO: cada página genera ~12 peticiones (prefetch de enlaces) y una oficina puede compartir
// una sola IP (NAT). 3000/min (50 por segundo) y 240 POST/min por IP frenan bots y bucles sin afectar el uso normal.
// Es una capa extra contra ráfagas y bots simples. NO sustituye a un WAF/CDN (un ataque DDoS volumétrico debe
// absorberse antes de llegar aquí) ni a los límites compartidos de la base (consumir_limite).
const cubos = new Map<string, { n: number; hasta: number }>();
function espera(clave: string, max: number, ventanaMs: number, ahora: number): number {
  let c = cubos.get(clave);
  if (!c || c.hasta <= ahora) {
    c = { n: 0, hasta: ahora + ventanaMs };
    cubos.set(clave, c);
  }
  c.n++;
  if (cubos.size > 20_000) for (const [k, v] of cubos) if (v.hasta <= ahora) cubos.delete(k);
  return c.n > max ? Math.max(1, Math.ceil((c.hasta - ahora) / 1000)) : 0;
}
const TOPE_CUERPO = 7 * 1024 * 1024; // Server Actions aceptan 6 MB; nada legítimo supera esto

function rechazar(estado: 413 | 429, segundos = 0) {
  return new NextResponse(estado === 429 ? "Demasiadas solicitudes. Inténtalo de nuevo en unos segundos." : "Solicitud demasiado grande.", {
    status: estado,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...(segundos ? { "Retry-After": String(segundos) } : {}) },
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const metodo = request.method;

  // 1) Tamaño del cuerpo y ráfagas por IP
  if (metodo !== "GET" && metodo !== "HEAD" && Number(request.headers.get("content-length") ?? 0) > TOPE_CUERPO) return rechazar(413);
  const ip = extraerIp(request.headers.get("x-forwarded-for"), request.headers.get("x-real-ip"));
  if (ip) {
    const ahora = Date.now();
    const w = espera(`g:${ip}`, 3000, 60_000, ahora) || (metodo === "POST" ? espera(`p:${ip}`, 240, 60_000, ahora) : 0);
    if (w) return rechazar(429, w);
  }

  const url = valor("SUPABASE_URL");
  const anon = valor("SUPABASE_ANON_KEY");
  const publica = PUBLICAS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!url || !anon) {
    // Sin configurar: todo lleva al asistente de instalación.
    return publica ? NextResponse.next() : NextResponse.redirect(new URL("/instalacion", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anon, {
    cookieOptions: OPCIONES_COOKIE_SESION,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(lista) {
        lista.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        lista.forEach(({ name, value, options }) => response.cookies.set(name, value, cookieSegura(options)));
      },
    },
  });

  // getSession() lee la cookie y SOLO consulta a Supabase si el token venció (para renovarlo): evita una llamada de red
  // por cada navegación. Aquí es solo un filtro de experiencia; la identidad se VERIFICA con getUser() en el servidor
  // (lib/auth/dal.ts) antes de mostrar o modificar cualquier dato.
  const { data } = await supabase.auth.getSession();
  if (!data.session && !publica) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|logo-.*\\.png).*)"],
};
