import { Suspense } from "react";
import { BomScreen } from "@/modules/bom/client";
import { AppFrame } from "@/modules/shell/client";

export default function BomPage() {
  return (
    <AppFrame title="navBom">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <BomScreen />
      </Suspense>
    </AppFrame>
  );
}
