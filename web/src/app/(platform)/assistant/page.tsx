import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AssistantForm } from "@/features/assistant/components/assistant-form";
import { PERMISSIONS } from "@/server/auth/permissions";
import { requireView } from "@/server/auth/session";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Asistente" };

async function Assistant() {
  await connection();
  await requireView(PERMISSIONS.assistant);
  if (env().CHAT_ENABLED !== "true") {
    return <p className="text-sm text-muted-foreground">El asistente está apagado.</p>;
  }
  return <AssistantForm />;
}

export default function AssistantPage() {
  return (
    <>
      <PageHeader
        title="Asistente"
        description="Preguntas sobre los datos que ya puedes ver. Cada respuesta indica de dónde salen sus cifras y puede equivocarse."
      />
      <Suspense fallback={<Skeleton className="h-64 w-full max-w-3xl rounded-2xl" />}>
        <Assistant />
      </Suspense>
    </>
  );
}
