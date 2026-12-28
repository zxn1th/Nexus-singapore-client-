import { redirect } from "next/navigation";
import AuthForm from "@/components/auth/AuthForm";

export const dynamic = "force-dynamic";

export default function Signup() {
  // In the desktop app the owner account is made on first start; there is no online sign-up.
  if (process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1") redirect("/login");
  return <AuthForm mode="signup" requireVerifiedEmail={process.env.NODE_ENV === "production" || process.env.AUTH_REQUIRE_VERIFIED_EMAIL === "true"} />;
}
