import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import LandingPage from "@/components/landing/LandingPage";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  if (process.env.NEXUS_CASE_DEMO === "1") redirect(user ? "/app" : "/demo");
  return <LandingPage user={user} />;
}
