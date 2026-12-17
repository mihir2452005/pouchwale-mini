import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireAdminPage } from "@/server/auth";
import { CONTENT } from "@/content/registry";
import { PageHeader } from "@/components/admin/ui";

export const metadata: Metadata = { title: "Website content" };

export default async function ContentIndex() {
  await requireAdminPage("content.edit");
  return (
    <>
      <PageHeader eyebrow="Website" title="Website content"
        intro="Change any text, the logo, the FAQ, the steps and the policies. A saved change shows on the live site straight away. Product names, sizes, prices and company details are under Products & prices." />
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(CONTENT).map(([key, s]) => (
          <li key={key}>
            <Link href={`/admin/content/${key}`} className="stamp group flex h-full items-center justify-between gap-4 p-5 transition-transform hover:-translate-y-0.5">
              <span><span className="block text-[17px] font-extrabold">{s.label}</span><span className="meta">{Object.keys(s.fields).length} fields</span></span>
              <ArrowRight size={20} strokeWidth={2.6} aria-hidden className="shrink-0 group-hover:text-pink-shade" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
