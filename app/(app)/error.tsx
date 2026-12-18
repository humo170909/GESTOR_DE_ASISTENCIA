"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card card-pad mx-auto mt-10 max-w-md text-center">
      <h2 className="text-lg font-bold">No se pudo cargar esta sección</h2>
      <p className="mt-1 text-muted">Ocurrió un error. Verifica la conexión con la base de datos e inténtalo nuevamente.</p>
      <button className="btn btn-primary mt-4" onClick={reset}>Reintentar</button>
    </div>
  );
}
