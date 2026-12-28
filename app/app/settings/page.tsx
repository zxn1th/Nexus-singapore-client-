import AccountEditor from "@/components/auth/AccountEditor";
import DesktopStorage from "@/components/auth/DesktopStorage";
import { desktopProfileDir } from "@/lib/storage/desktop";
// Read at request time: the desktop app sets NEXUS_DESKTOP when it starts the server, not at build.
export const dynamic = "force-dynamic";
export default function Settings() {
  return (
    <AccountEditor
      mode="settings"
      settingsExtra={desktopProfileDir() ? <DesktopStorage /> : null}
      localOnly={
        process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1"
      }
    />
  );
}
