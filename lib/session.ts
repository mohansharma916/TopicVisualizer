import { createServerAuth, getSessionCookie } from "@aws-amplifygen3/auth-js/server";
import { cookies } from "next/headers";

/** Who sent this request. Only for server code. `isUnsure`: they have a session, but the backend cannot be asked about it now. */
export async function readSession() {
  const baseUrl = `${process.env.AMPLIFY_BACKEND_URL}/auth`;
  const store = await cookies();
  // On our own computer there is no https, and Safari then keeps the cookie under a plain name. Never accepted on the real site.
  const secureCookies = baseUrl.startsWith("https:") || store.getAll().some(({ name }) => name.startsWith("__Host-backend-"));
  const { data, error } = await createServerAuth({ baseUrl, publishableKey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!, cookies: store, secureCookies }).getUser();
  const isDown = Boolean(error && (!error.status || error.status >= 500));
  return { user: data.user, isUnsure: isDown && getSessionCookie(store, { baseUrl, secureCookies }) !== null };
}
