import type { NextConfig } from "next";

const produccion = process.env.NODE_ENV === "production";

// Política de seguridad de contenido (CSP).
// - 'unsafe-inline' en script-src es necesario porque Next.js inserta scripts en línea para la hidratación y esta app
//   usa renderizado parcial (PPR), incompatible con CSP basada en nonces. Es un riesgo residual documentado: se
//   compensa con el escape automático de React, ausencia de HTML de usuario y el resto de directivas estrictas.
// - La aplicación solo habla con su propio origen (Supabase y Telegram se consumen desde el servidor).
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${produccion ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${produccion ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(produccion ? ["upgrade-insecure-requests"] : []),
].join("; ");

const cabecerasSeguridad = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" }, // clickjacking (compatibilidad; la CSP ya lo cubre con frame-ancestors)
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  // HSTS solo en producción (exige HTTPS en el dominio; no se activa en localhost)
  ...(produccion ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false, // no anunciar la tecnología del servidor
  experimental: {
    agentFeedback: true,
    serverActions: { bodySizeLimit: "6mb" }, // comprobantes adjuntos (máx. 5 MB)
  },
  // En Vercel solo se despliegan los archivos que el código importa: el asistente /instalacion lee el SQL del esquema en tiempo de ejecución
  outputFileTracingIncludes: { "/instalacion": ["./database/schema.sql"] },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: cabecerasSeguridad }];
  },
};

export default nextConfig;
