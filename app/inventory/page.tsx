import { Suspense } from "react";
import { InventoryScreen } from "@/modules/inventory/client";
import { AppFrame } from "@/modules/shell/client";

export default function InventoryPage() {
  return (
    <AppFrame title="navInventory">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <InventoryScreen />
      </Suspense>
    </AppFrame>
  );
}
