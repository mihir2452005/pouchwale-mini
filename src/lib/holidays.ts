/** A day the factory is closed (Admin → Holidays): `date` is the day in India, 2027-01-14. It is not a working day. */
export type Holiday = { date: string; name: string };

/** What counts as a working day: the weekdays the factory works, 0 = Sunday to 6 = Saturday, without the holidays. */
export type WorkCalendar = { workdays: number[]; holidays: Holiday[] };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** the order a week is shown in */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5, 6];

/** "Monday to Saturday", or "Monday, Tuesday and Friday" when the days don't follow each other. */
export function weekdaysText(workdays: number[]) {
  const at = WEEK.flatMap((d, i) => (workdays.includes(d) ? [i] : [])), names = at.map(i => WEEKDAYS[WEEK[i]]);
  if (at.length > 2 && at[at.length - 1] - at[0] === at.length - 1) return `${names[0]} to ${names[names.length - 1]}`;
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The day itself, for showing its date and weekday. */
export const holidayDay = (date: string) => new Date(`${date}T12:00:00+05:30`);

/**
 * Offered in Admin → Holidays, and counted only once the team adds them. Gujarat's public holidays of 2027 (General
 * Administration Department, 4 Nov 2026), and the ones it leaves out because offices are closed on that Saturday or Sunday.
 */
export const SUGGESTED_HOLIDAYS: Holiday[] = [
  ["2027-01-14", "Uttarayan"], ["2027-01-15", "Vasi Uttarayan"], ["2027-01-26", "Republic Day"], ["2027-03-06", "Maha Shivratri"],
  ["2027-03-10", "Ramzan Eid"], ["2027-03-23", "Holi, Dhuleti"], ["2027-03-26", "Good Friday"], ["2027-04-07", "Cheti Chand"],
  ["2027-04-14", "Dr. Ambedkar Jayanti"], ["2027-04-15", "Ram Navami"], ["2027-04-19", "Mahavir Jayanti"], ["2027-05-17", "Bakri Eid"],
  ["2027-06-16", "Muharram"], ["2027-08-15", "Independence Day"], ["2027-08-17", "Raksha Bandhan"], ["2027-08-25", "Janmashtami"], ["2027-09-04", "Samvatsari"],
  ["2027-10-02", "Gandhi Jayanti"], ["2027-10-29", "Diwali"], ["2027-10-30", "Bestu Varas"], ["2027-12-25", "Christmas"],
].map(([date, name]) => ({ date, name }));

/** What Your orders shows about the timer of an order that is being made. */
export type OrderTimer = {
  /** stopped by the team since then */
  stoppedAt: string | null;
  /** the working days it stood still before */
  pausedDays: number;
  /** the dispatch date was picked by the team */
  edited: boolean;
  /** working days left after today (or after the day it was stopped) */
  left: number;
  /** the weekdays that count; missing while v1 runs older code than the live website */
  workdays?: number[];
  /** the holidays between the approval and the dispatch date */
  holidays: Holiday[];
};
