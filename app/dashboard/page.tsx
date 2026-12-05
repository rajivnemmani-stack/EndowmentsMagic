import { Suspense } from "react";
import { DashboardScreen } from "@/modules/insights/client";
import { AppFrame } from "@/modules/shell/client";

export default function DashboardPage() {
  return (
    <AppFrame title="navDashboard">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <DashboardScreen />
      </Suspense>
    </AppFrame>
  );
}
