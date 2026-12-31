/** A day the factory is closed (Admin → Holidays): `date` is the day in India, 2027-01-14. It is not a working day. */
export type Holiday = { date: string; name: string };

/** The day itself, for showing its date and weekday. */
export const holidayDay = (date: string) => new Date(`${date}T12:00:00+05:30`);

/**
 * Offered in Admin → Holidays, and counted only once the team adds them. Gujarat's public holidays of 2027 (General
 * Administration Department, 4 Nov 2026), and the festivals it leaves out because offices are closed on that Saturday.
 */
export const SUGGESTED_HOLIDAYS: Holiday[] = [
  ["2027-01-14", "Uttarayan"], ["2027-01-15", "Vasi Uttarayan"], ["2027-01-26", "Republic Day"], ["2027-03-06", "Maha Shivratri"],
  ["2027-03-10", "Ramzan Eid"], ["2027-03-23", "Holi, Dhuleti"], ["2027-03-26", "Good Friday"], ["2027-04-07", "Cheti Chand"],
  ["2027-04-14", "Dr. Ambedkar Jayanti"], ["2027-04-15", "Ram Navami"], ["2027-04-19", "Mahavir Jayanti"], ["2027-05-17", "Bakri Eid"],
  ["2027-06-16", "Muharram"], ["2027-08-17", "Raksha Bandhan"], ["2027-08-25", "Janmashtami"], ["2027-09-04", "Samvatsari"],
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
  /** the holidays between the approval and the dispatch date */
  holidays: Holiday[];
};
