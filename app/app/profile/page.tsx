import AccountEditor from "@/components/auth/AccountEditor";
// Read at request time: the desktop app sets NEXUS_DESKTOP when it starts the server, not at build.
export const dynamic = "force-dynamic";
export default function Profile() {
  return (
    <AccountEditor
      mode="profile"
      localOnly={
        process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1"
      }
    />
  );
}
