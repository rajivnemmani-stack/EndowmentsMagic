import { Suspense } from "react";
import { MessagesScreen } from "@/modules/assistant/client";
import { AppFrame } from "@/modules/shell/client";

export default function MessagesPage() {
  return (
    <AppFrame title="navMessages">
      <Suspense fallback={<div className="flex-1 animate-pulse bg-neutral-50" />}>
        <MessagesScreen />
      </Suspense>
    </AppFrame>
  );
}
