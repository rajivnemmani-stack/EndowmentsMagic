import { Suspense } from "react";
import { SalesScreen } from "@/modules/sales/client";
import { AppFrame } from "@/modules/shell/client";

export default function SalesPage() {
  return (
    <AppFrame title="navSales">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <SalesScreen />
      </Suspense>
    </AppFrame>
  );
}
