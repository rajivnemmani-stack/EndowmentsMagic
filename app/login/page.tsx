import { Suspense } from "react";
import { LoginScreen } from "@/modules/identity/client";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="h-dvh bg-neutral-50" />}>
      <LoginScreen />
    </Suspense>
  );
}
