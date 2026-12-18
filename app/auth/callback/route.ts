import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Intercambia el código de recuperación de contraseña por una sesión.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const destino = new URL("/restablecer", request.url);
  if (!code) return NextResponse.redirect(new URL("/recuperar", request.url));
  try {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL("/recuperar", request.url));
  } catch {
    return NextResponse.redirect(new URL("/recuperar", request.url));
  }
  return NextResponse.redirect(destino);
}
