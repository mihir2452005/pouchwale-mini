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
  const to = new URL(req.url).searchParams.get("to") ?? "/";
  // only a path on this site
  redirect(/^\/(?![/\\])/.test(to) ? to : "/");
}
