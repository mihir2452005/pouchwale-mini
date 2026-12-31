import type { Metadata } from "next";
import { connection } from "next/server";
import { requireAdminPage } from "@/server/auth";
import { getHolidays } from "@/server/order-timer";
import { indiaDate } from "@/lib/catalog";
import { SUGGESTED_HOLIDAYS, holidayDay, type Holiday } from "@/lib/holidays";
import { PageHeader } from "@/components/admin/ui";
import { HolidaysEditor } from "@/components/admin/HolidaysEditor";

export const metadata: Metadata = { title: "Holidays" };

const shown = (h: Holiday) => ({ ...h, text: holidayDay(h.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) });

export default async function HolidaysPage() {
  await requireAdminPage("orders.update");
  await connection(); // "today" moves on by itself
  const list = await getHolidays(), today = indiaDate(new Date());
  return (
    <>
      <PageHeader eyebrow="Orders" title="Holidays"
        intro="Days the factory is closed. The dispatch timer does not count them. Sundays are never counted, so you don't need to add them." />
      <HolidaysEditor today={today} coming={list.filter(h => h.date >= today).map(shown)} over={list.filter(h => h.date < today).reverse().map(shown)}
        suggested={SUGGESTED_HOLIDAYS.filter(s => s.date >= today && !list.some(h => h.date === s.date)).map(shown)} />
    </>
  );
}
