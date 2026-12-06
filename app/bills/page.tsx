import { Suspense } from "react";
import { BillsScreen } from "@/modules/billing/client";
import { RequirePermission } from "@/modules/identity/client";
import { AppFrame } from "@/modules/shell/client";

export default function BillsPage() {
  return (
    <AppFrame title="navBills">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <RequirePermission permission="billing.view">
          <BillsScreen />
        </RequirePermission>
      </Suspense>
    </AppFrame>
  );
}
