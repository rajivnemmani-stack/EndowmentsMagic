import { redirect } from "next/navigation";

// Projections is the only module for now; later modules (actuals, approvals, forecasts) get a home page.
export default function Home() {
  redirect("/projections");
}
