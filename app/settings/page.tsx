import { Suspense } from "react";
import { SettingsScreen } from "@/modules/onboarding/client";
import { AppFrame } from "@/modules/shell/client";

export default function SettingsPage() {
  return (
    <AppFrame title="navSettings">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <SettingsScreen />
      </Suspense>
    </AppFrame>
  );
}
