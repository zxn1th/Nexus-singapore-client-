import { apiUser, failure, json } from "@/lib/auth/http";
import { renewSessionIfDue } from "@/lib/auth/server";
export const runtime = "nodejs";
// The app asks this when it opens and while it is in use. In the desktop app that is also what keeps
// the person signed in: once the request is accepted, a session older than a day is re-issued.
export async function GET() { try { const user = await apiUser(); await renewSessionIfDue(); return json({ user }); } catch (error) { return failure(error); } }
