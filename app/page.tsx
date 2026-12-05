"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/modules/identity/client";
import { homeFor } from "@/modules/shell/client";

/** Home: the first screen this person's role can open (EO → dashboard, counter staff → daily sales…). */
export default function Home() {
  const { me, can } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (me) router.replace(homeFor(can));
  }, [me, can, router]);
  return <div className="h-dvh bg-neutral-50" />;
}
