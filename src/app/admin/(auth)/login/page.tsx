import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoginForm } from "@/components/admin/AuthForms";
import { getAdmin } from "@/server/auth";
import { needsSetup } from "@/server/admin-state";

export const metadata: Metadata = { title: "Log in" };

async function Gate({ searchParams }: { searchParams: Promise<{ ended?: string }> }) {
  await connection(); // always ask the database at request time, never while building
  if (await needsSetup()) redirect("/admin/setup");
  if (await getAdmin()) redirect("/admin/my-day");
  const { ended } = await searchParams;
  return (
    <>
      {ended && <p role="status" className="mb-5 rounded-xl border-2 border-ink bg-yellow p-3 text-[15px] font-bold">Your login has ended. Log in again to use this site.</p>}
      <LoginForm />
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Promise<{ ended?: string }> }) {
  return (
    <>
      <p className="chip !bg-pink !text-white">Admin</p>
      <h1 className="pw-h2 mt-4">Log in</h1>
      <p className="meta mt-2 !text-[15px]">For the Pouchwale Mini team only.</p>
      <div className="mt-7">
        <Suspense fallback={<div className="h-[260px]" />}><Gate searchParams={searchParams} /></Suspense>
      </div>
    </>
  );
}
