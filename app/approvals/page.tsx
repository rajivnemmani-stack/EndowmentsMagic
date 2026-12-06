import { Suspense } from "react";
import { ApprovalsScreen } from "@/modules/approvals/client";
import { AppFrame } from "@/modules/shell/client";

export default function ApprovalsPage() {
  return (
    <AppFrame title="navApprovals">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <ApprovalsScreen />
      </Suspense>
    </AppFrame>
  );
}
