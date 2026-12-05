import { Suspense } from "react";
import { ProjectionScreen } from "@/modules/planning/client";
import { AppFrame } from "@/modules/shell/client";

export default function ProjectionsPage() {
  return (
    <AppFrame>
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <ProjectionScreen />
      </Suspense>
    </AppFrame>
  );
}
