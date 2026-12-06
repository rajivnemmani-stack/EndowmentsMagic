import { Suspense } from "react";
import { PaymentsScreen } from "@/modules/payments/client";
import { RequirePermission } from "@/modules/identity/client";
import { AppFrame } from "@/modules/shell/client";

export default function PaymentsPage() {
  return (
    <AppFrame title="navGroupPayments">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <RequirePermission permission="payments.view">
          <PaymentsScreen />
        </RequirePermission>
      </Suspense>
    </AppFrame>
  );
}
