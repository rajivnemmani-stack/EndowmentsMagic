import { Suspense } from "react";
import { ReportsScreen } from "@/modules/insights/client";
import { AppFrame } from "@/modules/shell/client";

export default function ReportsPage() {
  return (
    <AppFrame title="navReports">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <ReportsScreen />
      </Suspense>
    </AppFrame>
  );
}
