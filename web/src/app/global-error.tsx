"use client";

/** Replaces the root layout when it fails, so it cannot rely on its styles. */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="es">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
        <title>Error · Red Santiago Data</title>
        <h1>Algo salió mal</h1>
        <p>Vuelve a intentarlo en unos minutos.</p>
        <button type="button" onClick={reset}>Reintentar</button>
      </body>
    </html>
  );
}
