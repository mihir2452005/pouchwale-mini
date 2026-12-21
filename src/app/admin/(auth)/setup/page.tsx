import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { SetupForm } from "@/components/admin/AuthForms";
import { needsSetup, setupNeedsToken } from "@/server/admin-state";

export const metadata: Metadata = { title: "First-time setup" };

/** Works only until the first admin exists; after that it sends everyone to the login page. */
async function Gate() {
  await connection(); // always ask the database at request time, never while building
  if (!(await needsSetup())) redirect("/admin/login");
  return (
    <>
      <p className="chip !bg-blue !text-white">First-time setup</p>
      <h1 className="pw-h2 mt-4">Create the first admin</h1>
      <p className="meta mt-2 !text-[15px]">This account can do everything, including adding the rest of the team. This page closes for good once it is created.</p>
      <div className="mt-7"><SetupForm needToken={setupNeedsToken()} /></div>
    </>
  );
}

export default function SetupPage() {
  // the whole page waits for the check, so once setup is done nothing of it is sent, not even the heading
  return <Suspense fallback={<div className="h-[480px]" />}><Gate /></Suspense>;
}
