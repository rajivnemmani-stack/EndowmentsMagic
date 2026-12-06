import { Suspense } from "react";
import { PlatformScreen } from "@/modules/onboarding/client";
import { AppFrame } from "@/modules/shell/client";

export default function PlatformPage() {
  return (
    <AppFrame title="navPlatform">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <PlatformScreen />
      </Suspense>
    </AppFrame>
  );
}
