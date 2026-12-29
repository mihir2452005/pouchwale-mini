import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import { blockedFor2fa, can, getAdmin } from "@/server/auth";

/**
 * Opens the shop in preview: unpublished text, logo and prices show for this browser only.
 * Only a signed-in admin who can edit content or prices may turn it on. Leave with the banner's Exit button.
 */
export async function GET(req: Request) {
  const admin = await getAdmin();
  if (!admin || blockedFor2fa(admin) || !(can(admin, "content.edit") || can(admin, "catalog.edit"))) redirect("/admin/login");
  (await draftMode()).enable();
  const here = new URL(req.url);
  const to = here.searchParams.get("to") ?? "/";
  // only a path on this site: resolved the way a browser would (control characters refused), then same origin only
  if (/[\u0000-\u001f\u007f\\]/.test(to) || !to.startsWith("/")) redirect("/");
  const dest = new URL(to, here);
  // "/.//site" resolves to a path starting with "//", which a browser reads as another site
  redirect(dest.origin === here.origin && !dest.pathname.startsWith("//") ? dest.pathname + dest.search + dest.hash : "/");
}
