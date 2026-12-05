import { Suspense } from "react";
import { AccountScreen } from "@/modules/identity/client";
import { AppFrame } from "@/modules/shell/client";

export default function AccountPage() {
  return (
    <AppFrame title="navAccount">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <AccountScreen />
      </Suspense>
    </AppFrame>
  );
}
