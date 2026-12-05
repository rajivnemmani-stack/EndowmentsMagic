import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SECTIONS, type Section } from "@/modules/catalog/client";
import { MastersWithPanels } from "./MastersWithPanels";
import { AppFrame } from "@/modules/shell/client";

export function generateStaticParams() {
  return Object.keys(SECTIONS).map((section) => ({ section }));
}

export default function MastersPage({ params }: PageProps<"/masters/[section]">) {
  return (
    <AppFrame title="navGroupSetup">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <Section params={params} />
      </Suspense>
    </AppFrame>
  );
}

async function Section({ params }: { params: PageProps<"/masters/[section]">["params"] }) {
  const { section } = await params;
  if (!Object.hasOwn(SECTIONS, section)) notFound();
  return <MastersWithPanels section={section as Section} />;
}
