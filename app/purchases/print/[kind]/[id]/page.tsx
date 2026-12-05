import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PrintDoc } from "@/modules/procurement/client";

export default function PrintPage({ params }: PageProps<"/purchases/print/[kind]/[id]">) {
  return (
    <Suspense fallback={null}>
      <Inner params={params} />
    </Suspense>
  );
}

async function Inner({ params }: { params: PageProps<"/purchases/print/[kind]/[id]">["params"] }) {
  const { kind, id } = await params;
  if ((kind !== "order" && kind !== "receipt") || !/^\d+$/.test(id)) notFound();
  return <PrintDoc kind={kind} id={Number(id)} />;
}
