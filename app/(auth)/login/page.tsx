import AuthForm from "@/components/auth/AuthForm";

// Read at request time: the desktop app sets NEXUS_DESKTOP when it starts the server, not at build.
export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const demo = process.env.NEXUS_CASE_DEMO === "1";
  return <AuthForm mode="login" localOnly={demo || process.env.NEXUS_DESKTOP === "1"} demo={demo}
    expired={query.expired !== undefined} verified={query.verified !== undefined} />;
}
