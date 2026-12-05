"use client";
import { MastersScreen, type MasterPanels, type Section } from "@/modules/catalog/client";
import { PricesTab } from "@/modules/pricing/client";

/** Composition: the catalog's Setup screen with the sections other modules own. */
const PANELS: MasterPanels = { prices: (data) => <PricesTab data={data} /> };

export function MastersWithPanels({ section }: { section: Section }) {
  return <MastersScreen section={section} panels={PANELS} />;
}
