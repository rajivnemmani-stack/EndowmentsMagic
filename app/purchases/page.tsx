import { Suspense } from "react";
import { PurchasesScreen } from "@/modules/procurement/client";
import { AppFrame } from "@/modules/shell/client";

export default function PurchasesPage() {
  return (
    <AppFrame title="navGroupPurchases">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <PurchasesScreen />
      </Suspense>
    </AppFrame>
  );
}
