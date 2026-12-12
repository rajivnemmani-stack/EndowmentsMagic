import { Suspense } from "react";
import { SpendScreen } from "@/modules/finance/client";
import { RequirePermission } from "@/modules/identity/client";
import { AppFrame } from "@/modules/shell/client";

export default function MoneySpentPage() {
  return (
    <AppFrame title="navMoneySpent">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <RequirePermission permission="accounts.view">
          <SpendScreen />
        </RequirePermission>
      </Suspense>
    </AppFrame>
  );
}
