import type { Metadata } from "next";
import { connection } from "next/server";
import { requireAdminPage } from "@/server/auth";
import { closedOn, getCalendar } from "@/server/order-timer";
import { indiaDate } from "@/lib/catalog";
import { isWorkingDay } from "@/lib/pipeline";
import { SUGGESTED_HOLIDAYS, holidayDay, type Holiday } from "@/lib/holidays";
import { PageHeader } from "@/components/admin/ui";
import { HolidaysEditor } from "@/components/admin/HolidaysEditor";

export const metadata: Metadata = { title: "Holidays" };

const shown = (h: Holiday) => ({ ...h, text: holidayDay(h.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) });

export default async function HolidaysPage() {
  await requireAdminPage("orders.update");
  await connection(); // "today" moves on by itself
  const calendar = await getCalendar(), { holidays: list, workdays } = calendar, closed = closedOn(calendar), today = indiaDate(new Date());
  return (
    <>
      <PageHeader eyebrow="Orders" title="Working days and holidays"
        intro="The dispatch timer counts only the days your factory works. Holidays are not counted." />
      <HolidaysEditor workdays={workdays} today={today} coming={list.filter(h => h.date >= today).map(shown)} over={list.filter(h => h.date < today).reverse().map(shown)}
        suggested={SUGGESTED_HOLIDAYS.filter(s => s.date >= today && isWorkingDay(holidayDay(s.date), closed)).map(shown)} />
    </>
  );
}
