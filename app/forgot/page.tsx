import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotScreen } from "@/modules/identity/client";

// the link carries a secret: never pass this address on to other sites
export const metadata: Metadata = { referrer: "no-referrer" };

export default function ForgotPage() {
  return (
    <Suspense fallback={<div className="h-dvh bg-neutral-50" />}>
      <ForgotScreen />
    </Suspense>
  );
}
