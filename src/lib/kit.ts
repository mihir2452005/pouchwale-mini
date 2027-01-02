/** What a sample kit still needs before it can be Sent, or null. The courier's name has letters only, so a tracking number is never typed there. */
export function parcelProblem(courier: string, tracking: string): string | null {
  if (!courier || !tracking) return "Fill in the courier name and the tracking number first. Only then can the kit be set to Sent.";
  if (!/^\p{L}[\p{L} ]*$/u.test(courier)) return "The courier name can have letters only, for example: Blue Dart.";
  return null;
}
