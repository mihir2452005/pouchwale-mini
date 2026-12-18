import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoginForm } from "@/components/admin/AuthForms";
import { getAdmin } from "@/server/auth";
import { needsSetup } from "@/server/admin-state";

export const metadata: Metadata = { title: "Log in" };

async function Gate() {
  await connection(); // always ask the database at request time, never while building
  if (await needsSetup()) redirect("/admin/setup");
  if (await getAdmin()) redirect("/admin");
  return <LoginForm />;
}

export default function LoginPage() {
  return (
    <>
      <p className="chip !bg-pink !text-white">Admin</p>
      <h1 className="pw-h2 mt-4">Log in</h1>
      <p className="meta mt-2 !text-[15px]">For the Pouchwale Mini team only.</p>
      <div className="mt-7">
        <Suspense fallback={<div className="h-[260px]" />}><Gate /></Suspense>
      </div>
    </>
  );
}
