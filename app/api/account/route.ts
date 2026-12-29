import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { readSession } from "@/lib/session";

/** Deletes the account of the person who asks. The database deletes everything that belongs to them with it. */
export async function DELETE(request: Request) {
  // Only our own pages may ask for this.
  const fetchSite = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const expectedOrigin = new URL(request.url).origin;
  const isSameOrigin = fetchSite === "same-origin" || (!fetchSite && origin === expectedOrigin);
  if (!isSameOrigin) return Response.json({ error: "Not from here" }, { status: 403 });
  const { user } = await readSession();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { error } = await createServerAdmin({ baseUrl: `${process.env.AMPLIFY_BACKEND_URL}/auth` }).deleteUser({ userId: user.id });
  if (error) {
    console.error("Deleting an account failed", error);
    return Response.json({ error: "Not deleted" }, { status: 502 });
  }
  return new Response(null, { status: 204 });
}
