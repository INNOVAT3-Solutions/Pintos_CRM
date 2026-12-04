/** Areas Nick photographs on the walkthrough, in the order they're shown. */
export const PHOTO_AREAS = ["roof", "gutters", "windows", "sidewalk", "driveway", "patio", "backyard", "other"] as const;
export type PhotoArea = (typeof PHOTO_AREAS)[number];

export const AREA_LABEL: Record<PhotoArea, string> = {
  roof: "Roof",
  gutters: "Gutters",
  windows: "Windows",
  sidewalk: "Sidewalk",
  driveway: "Driveway",
  patio: "Patio",
  backyard: "Backyard",
  other: "Other",
};

/** What staff screens know about a photo (never the image bytes). */
export interface PhotoInfo {
  id: string;
  area: PhotoArea;
  caption: string;
  estimateId: string | null;
  estimateNumber: number | null;
  sent: boolean;
  createdByName: string;
  /** ISO time. */
  createdAt: string;
}

/** Staff image URL (signed-in only). */
export const photoUrl = (id: string, size: "full" | "thumb" = "full") => `/api/photos/${id}${size === "thumb" ? "?size=thumb" : ""}`;
/** Image URL on the homeowner's estimate link (works only for photos on that estimate). */
export const publicPhotoUrl = (token: string, id: string, size: "full" | "thumb" = "full") =>
  `/api/public/estimate-photo/${token}/${id}${size === "thumb" ? "?size=thumb" : ""}`;

/** Group photos by area in PHOTO_AREAS order, skipping empty areas. */
export function byArea<T extends { area: PhotoArea }>(list: T[]): { area: PhotoArea; label: string; photos: T[] }[] {
  return PHOTO_AREAS.map((area) => ({ area, label: AREA_LABEL[area], photos: list.filter((p) => p.area === area) })).filter((g) => g.photos.length);
}

/** Words in a service name that point to a part of the property ("Driveway Cleaning" → driveway). */
const AREA_WORDS: [PhotoArea, RegExp][] = [
  ["roof", /\broof/i],
  ["gutters", /\bgutter/i],
  ["windows", /\bwindow/i],
  ["sidewalk", /\b(side|walk)\s?walk|\bentry\s?way|\bfront entry/i],
  ["driveway", /\bdrive\s?way|\bpaver|\boil stain/i],
  ["patio", /\bpatio|\bpool\b|\bdeck|\benclosure/i],
  ["backyard", /\bback\s?yard|\bfence|\bwall\b/i],
];

/** The part of the property a service is about, if its name says so. */
export function areaForService(name: string): PhotoArea | null {
  return AREA_WORDS.find(([, re]) => re.test(name))?.[0] ?? null;
}
