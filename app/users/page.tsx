import { Suspense } from "react";
import { UsersScreen } from "@/modules/identity/client";
import { AppFrame } from "@/modules/shell/client";

export default function UsersPage() {
  return (
    <AppFrame title="navUsers">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <UsersScreen />
      </Suspense>
    </AppFrame>
  );
}
