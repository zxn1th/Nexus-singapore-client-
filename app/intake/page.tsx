import { notFound } from "next/navigation";
import { pilotOn } from "@/lib/nexus/immigration/policy";
import ApplicantPortal from "@/components/nexus/immigration/ApplicantPortal";
export const metadata = {
  title: "Private upload",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export const dynamic = "force-dynamic";
export default function UploadPage() {
  if (!pilotOn()) notFound();
  return <ApplicantPortal />;
}
