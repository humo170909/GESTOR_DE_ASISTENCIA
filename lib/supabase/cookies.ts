// Opciones de las cookies de sesión (las usan el proxy y el cliente de servidor).
// El navegador NUNCA habla con Supabase (todo pasa por el servidor), por lo que las cookies pueden ser HttpOnly:
// un XSS no podría leerlas ni robar la sesión.
export const OPCIONES_COOKIE_SESION = {
  httpOnly: true,
  sameSite: "lax" as const, // bloquea el envío en peticiones cruzadas (defensa CSRF adicional a la de Server Actions)
  secure: process.env.NODE_ENV === "production", // solo por HTTPS en producción
  path: "/",
  maxAge: 60 * 60 * 12, // la cookie caduca a las 12 h aunque el navegador siga abierto
};

/**
 * Fuerza los atributos de seguridad en CADA cookie que escribe Supabase, conservando su caducidad
 * (maxAge/expires): así el cierre de sesión (maxAge 0) sigue borrando las cookies.
 */
export function cookieSegura<T extends Record<string, unknown>>(options: T) {
  return { ...options, httpOnly: true, sameSite: "lax" as const, secure: OPCIONES_COOKIE_SESION.secure, path: "/" };
}
