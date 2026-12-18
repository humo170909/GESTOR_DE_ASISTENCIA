import "server-only";
import { headers } from "next/headers";
import { extraerIp } from "./ip-pura";

/** IP del cliente para auditoría y límites de uso (null si no se puede determinar de forma confiable). */
export async function ipCliente(): Promise<string | null> {
  try {
    const h = await headers();
    return extraerIp(h.get("x-forwarded-for"), h.get("x-real-ip"));
  } catch {
    return null;
  }
}
