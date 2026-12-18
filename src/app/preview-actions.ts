"use server";

import { draftMode } from "next/headers";
import { redirect } from "next/navigation";

/** Leaves preview: this browser sees the live shop again. */
export async function exitPreview() {
  (await draftMode()).disable();
  redirect("/");
}
