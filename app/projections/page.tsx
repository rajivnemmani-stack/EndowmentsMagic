import { Suspense } from "react";
import { ProjectionScreen } from "@/components/ProjectionScreen";

export default function ProjectionsPage() {
  return (
    <>
      {/* useSearchParams (month in the URL) needs a Suspense boundary */}
      <Suspense fallback={<div className="h-dvh bg-neutral-50" />}>
        <ProjectionScreen />
      </Suspense>
    </>
  );
}
