import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Página no encontrada" };

/** The only 404: for URLs that do not exist and for pages the user may not open. */
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Página no encontrada</h1>
      <p className="max-w-[42ch] text-muted-foreground">La dirección no existe. Revisa que esté bien escrita.</p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        Ir al inicio
      </Link>
    </main>
  );
}
