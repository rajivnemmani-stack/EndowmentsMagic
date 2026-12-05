import { Suspense } from "react";
import { AccountsScreen } from "@/modules/finance/client";
import { AppFrame } from "@/modules/shell/client";

export default function AccountsPage() {
  return (
    <AppFrame title="navGroupAccounts">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <AccountsScreen />
      </Suspense>
    </AppFrame>
  );
}
