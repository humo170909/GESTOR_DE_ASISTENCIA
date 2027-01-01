import "server-only";

type Respuesta<T> = { data: T[] | null; error: { message: string } | null };

/** Lee todas las filas paginando (PostgREST limita a 1000 por solicitud). La consulta debe tener un orden estable. */
export async function todas<T>(pagina: (desde: number, hasta: number) => PromiseLike<unknown>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 50; i++) {
    const { data, error } = (await pagina(i * 1000, i * 1000 + 999)) as Respuesta<T>;
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
