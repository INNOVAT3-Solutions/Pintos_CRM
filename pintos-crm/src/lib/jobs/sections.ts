/** Shared by the job page (server) and the section timer (browser). */

/** Where on the property a section is. Kept short so the crew can tap one. */
export const PLACES = ["Front", "Back", "Left side", "Right side", "Top", "Whole property"] as const;

export interface SectionView {
  id: string;
  service: string;
  place: string;
  /** ISO; null when marked done without timing. */
  startedAt: string | null;
  endedAt: string | null;
  ms: number | null;
  staffName: string;
}

/** A service on the job, and what this house's record says about it. */
export interface ServiceTiming {
  service: string;
  /** Timed before at this house: total ms, the job it was timed on and per-place times. */
  record: { ms: number; jobNumber: number; date: string; places: { place: string; ms: number }[] } | null;
}
