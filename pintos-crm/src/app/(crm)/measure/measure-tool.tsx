"use client";

/// <reference types="google.maps" />
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, Minus, Plus } from "lucide-react";
import type { LatLng, Surface } from "@/lib/db/schema";
import { getContactProperties, saveMeasurement, type PropertyOption } from "@/lib/measure/actions";
import { computeMeasurement, fmtQty, isCounted, isLength, needsName, pitchFactor, pitchFromDegrees, PITCHES, SURFACE_LABEL, type HouseMethod } from "@/lib/measure/calc";
import { AddressAutocomplete, type PickedAddress } from "@/components/address-autocomplete";
import { Notice } from "@/components/ui";
import { CustomerPicker } from "@/components/customer-picker";
import { loadGoogleMaps } from "./load-maps";

const DEFAULT_CENTER = { lat: 25.6668, lng: -80.3081 }; // Pinecrest / Miami

/** Map color for each kind of area (saved areas stay on the map in these). */
const SURFACE_COLOR: Record<Surface, string> = {
  roof: "#C2510A",
  house: "#6D4BA6",
  driveway: "#2E9BD6",
  patio: "#1F8A5B",
  walkway: "#B7791F",
  windows: "#0EA5E9",
  length: "#E11D48",
  count: "#14B8A6",
  other: "#94A3B8",
};
const AREA_EXAMPLE: Record<Surface, string> = {
  roof: "e.g. Main roof, Garage roof",
  house: "e.g. Main house",
  driveway: "e.g. Front driveway",
  patio: "e.g. Back patio, Pool deck",
  walkway: "e.g. Front walkway, Sidewalk",
  windows: "",
  length: "e.g. Fence, Gutters, Sea wall, Curb",
  count: "e.g. Solar panels, Screens, Light posts",
  other: "e.g. Screen enclosure, Dumpster pad",
};

/** The walkthrough Nick does on every new property, in order. Every step can be skipped. */
const CHECKLIST: Surface[] = ["roof", "driveway", "walkway", "patio", "windows"];
const STEP: Record<string, { short: string; ask: string; noun: string; how: string }> = {
  roof: { short: "Roof", ask: "Does this job include the roof?", noun: "roof", how: "Tap each corner of the roof on the map, then close the shape, or use Google Solar in the measuring panel. Then save it." },
  driveway: { short: "Driveway", ask: "Is there a driveway to clean?", noun: "driveway", how: "Tap each corner of the driveway on the map, close the shape, then save it." },
  walkway: { short: "Walkway", ask: "Any walkways or sidewalks?", noun: "walkway", how: "Tap each corner of the walkway on the map, close the shape, then save it." },
  patio: { short: "Patio", ask: "A patio or pool deck?", noun: "patio", how: "Tap each corner of the patio or pool deck on the map, close the shape, then save it." },
  windows: { short: "Windows", ask: "How many windows?", noun: "windows", how: "Count the windows and tap + for each one." },
};
const ORANGE = "#F26F1F";
const SKY = "#2E9BD6";

export type { Customer } from "@/components/customer-picker";
import type { Customer } from "@/components/customer-picker";

interface Address {
  formatted: string;
  line1: string;
  city: string;
  state: string;
  zip: string;
}

interface Solar {
  sqft: number;
  segments: number;
  pitch: number;
  box: google.maps.LatLngBoundsLiteral | null;
}

const EMPTY_ADDR: Address = { formatted: "", line1: "", city: "", state: "", zip: "" };

function addressFrom(r: google.maps.GeocoderResult): Address {
  const part = (type: string, short = false) => {
    const c = r.address_components.find((x) => x.types.includes(type));
    return c ? (short ? c.short_name : c.long_name) : "";
  };
  return {
    formatted: r.formatted_address,
    // Short form ("SW 62nd Ct"), matching how the formatted address writes the street.
    line1: [part("street_number"), part("route", true)].filter(Boolean).join(" "),
    city: part("locality") || part("sublocality") || part("postal_town"),
    state: part("administrative_area_level_1", true),
    zip: part("postal_code"),
  };
}

const field =
  "w-full rounded-lg border border-[#2A4A6C] bg-white px-2.5 py-2 text-[13px] font-bold text-ink focus:outline-none focus:ring-2 focus:ring-sky";
const darkLabel = "mb-1 block text-[11px] font-extrabold tracking-[0.6px] text-[#8FA9C2] uppercase";
const toolBtn =
  "min-h-11 cursor-pointer rounded-lg border border-[#C9D6E4] bg-white px-[13px] py-2 text-[12.5px] font-bold text-ink hover:bg-hover pointer-fine:min-h-0 disabled:cursor-not-allowed disabled:opacity-50";

export function MeasureTool({
  mapsKey,
  initialCustomer,
  measured = {},
  walkthrough = false,
}: {
  mapsKey: string;
  initialCustomer: Customer | null;
  /** What's already on file for this customer: current total per surface. */
  measured?: Partial<Record<Surface, number>>;
  /** Arrived from "New job": lead with the checklist. */
  walkthrough?: boolean;
}) {
  const router = useRouter();

  /* ---------------- customer & property ---------------- */
  const [customer, setCustomer] = useState<Customer | null>(initialCustomer);
  const [props, setProps] = useState<{ list: PropertyOption[]; canLink: boolean; problem?: string } | null>(null);
  const [propertyId, setPropertyId] = useState("new");

  useEffect(() => {
    setProps(null);
    setPropertyId("new");
    if (!customer) return;
    let live = true;
    getContactProperties(customer.id).then((r) => {
      if (!live) return;
      setProps({ list: r.properties, canLink: r.canLink, problem: r.problem });
      if (r.properties[0]) setPropertyId(r.properties[0].id);
    });
    return () => {
      live = false;
    };
  }, [customer]);

  /* ---------------- map ---------------- */
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const shape = useRef<google.maps.Polygon | google.maps.Polyline | null>(null);
  const solarBox = useRef<google.maps.Rectangle | null>(null);
  const [ready, setReady] = useState(false);
  const [mapErr, setMapErr] = useState("");

  const [query, setQuery] = useState(initialCustomer?.address ?? "");
  const [address, setAddress] = useState<Address>(EMPTY_ADDR);
  const [center, setCenter] = useState<LatLng | null>(null);
  const [busy, setBusy] = useState(false);

  const [points, setPoints] = useState<LatLng[]>([]);
  const [closed, setClosed] = useState(false);

  // No default: Nick picks what he's measuring (driveway, back patio, roof…) each time.
  const [surface, setSurface] = useState<Surface | null>(null);
  const [areaLabel, setAreaLabel] = useState("");
  const [windowCount, setWindowCount] = useState(0);
  // Walkthrough: one question at a time, starting at the first thing not yet on file.
  const [step, setStep] = useState(() => {
    const i = CHECKLIST.findIndex((x) => !measured[x]);
    return i === -1 ? CHECKLIST.length : i;
  });
  const [skipped, setSkipped] = useState<Surface[]>([]);
  const [justSaved, setJustSaved] = useState<Surface | null>(null);
  // Areas saved during this visit stay on the map so he can measure the next one.
  const [sessionAreas, setSessionAreas] = useState<{ surface: Surface; label: string; sqft: number; points: LatLng[] }[]>([]);
  const savedShapes = useRef<(google.maps.Polygon | google.maps.Polyline)[]>([]);
  const [pitch, setPitch] = useState(6);
  const [stories, setStories] = useState(1);
  const [houseMethod, setHouseMethod] = useState<HouseMethod>("siding");
  const [solar, setSolar] = useState<Solar | null>(null);
  const [useSolar, setUseSolar] = useState(false);
  const [solarBusy, setSolarBusy] = useState(false);
  const [solarErr, setSolarErr] = useState("");

  // Keep latest values reachable from Google's event listeners.
  const closedRef = useRef(closed);
  closedRef.current = closed;
  // A length (fence, gutters) is an open line: it never closes into a shape.
  const lineOnly = !!surface && isLength(surface);
  const lineOnlyRef = useRef(lineOnly);
  lineOnlyRef.current = lineOnly;

  useEffect(() => {
    if (!mapsKey) return;
    let cancelled = false;
    loadGoogleMaps(mapsKey, () =>
      setMapErr(
        "Google rejected the Maps key for this address. In Google Cloud → Credentials, add http://localhost:3100/* (and the live site later) to the key's website restrictions.",
      ),
    )
      .then((gm) => {
        if (cancelled || !mapEl.current || map.current) return;
        map.current = new gm.Map(mapEl.current, {
          center: DEFAULT_CENTER,
          zoom: 12,
          mapTypeId: "satellite",
          tilt: 0,
          heading: 0,
          rotateControl: false,
          streetViewControl: false,
          clickableIcons: false,
          fullscreenControl: true,
          mapTypeControl: true,
          mapTypeControlOptions: { mapTypeIds: ["satellite", "hybrid", "roadmap"] },
          gestureHandling: "greedy",
          draggableCursor: "crosshair",
        });
        map.current.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (!e.latLng || closedRef.current) return;
          const p = { lat: e.latLng.lat(), lng: e.latLng.lng() };
          setPoints((ps) => [...ps, p]);
          setUseSolar(false);
        });
        setReady(true);
      })
      .catch((e: Error) => setMapErr(e.message));
    return () => {
      cancelled = true;
    };
  }, [mapsKey]);

  // Redraw the outline whenever points/closed change.
  useEffect(() => {
    const gm = typeof google !== "undefined" ? google.maps : null;
    if (!gm || !map.current) return;
    if (shape.current) {
      gm.event.clearInstanceListeners(shape.current.getPath());
      gm.event.clearInstanceListeners(shape.current);
      shape.current.setMap(null);
      shape.current = null;
    }
    if (!points.length) return;
    const isClosed = closed && points.length >= 3;
    const opts = { map: map.current, path: points, strokeColor: ORANGE, strokeOpacity: 1, strokeWeight: 3, editable: true, clickable: true };
    const s = isClosed ? new gm.Polygon({ ...opts, fillColor: ORANGE, fillOpacity: 0.28 }) : new gm.Polyline(opts);
    shape.current = s;
    const path = s.getPath();
    if (!isClosed) {
      s.addListener("click", (e: google.maps.PolyMouseEvent) => {
        if (e.vertex === 0 && path.getLength() >= 3 && !lineOnlyRef.current) setClosed(true);
        else if (e.vertex == null && e.latLng) {
          const ll = e.latLng;
          setPoints((ps) => [...ps, { lat: ll.lat(), lng: ll.lng() }]);
        }
      });
    }
    // Right-click a corner to delete it.
    s.addListener("contextmenu", (e: google.maps.PolyMouseEvent) => {
      if (e.vertex != null && path.getLength() > (isClosed ? 3 : 1)) path.removeAt(e.vertex);
    });
    // Dragging corners edits the outline.
    const sync = () => setPoints(path.getArray().map((p) => ({ lat: p.lat(), lng: p.lng() })));
    (["set_at", "insert_at", "remove_at"] as const).forEach((ev) => path.addListener(ev, sync));
  }, [points, closed, ready]);

  // Areas already saved this visit, each in its surface's color.
  useEffect(() => {
    savedShapes.current.forEach((p) => p.setMap(null));
    savedShapes.current = [];
    if (!map.current || typeof google === "undefined") return;
    for (const a of sessionAreas) {
      if (isLength(a.surface) && a.points.length >= 2) {
        savedShapes.current.push(
          new google.maps.Polyline({ map: map.current, path: a.points, clickable: false, strokeColor: SURFACE_COLOR[a.surface], strokeWeight: 4 }),
        );
        continue;
      }
      if (a.points.length < 3) continue;
      savedShapes.current.push(
        new google.maps.Polygon({
          map: map.current,
          paths: a.points,
          clickable: false,
          strokeColor: SURFACE_COLOR[a.surface],
          strokeWeight: 2,
          fillColor: SURFACE_COLOR[a.surface],
          fillOpacity: 0.25,
        }),
      );
    }
  }, [sessionAreas, ready]);

  // Google Solar's building box.
  useEffect(() => {
    solarBox.current?.setMap(null);
    solarBox.current = null;
    if (!map.current || !solar?.box || typeof google === "undefined") return;
    solarBox.current = new google.maps.Rectangle({
      map: map.current,
      bounds: solar.box,
      clickable: false,
      strokeColor: SKY,
      strokeWeight: 2,
      fillColor: SKY,
      fillOpacity: 0.12,
    });
  }, [solar, ready]);

  const measureRoofWithSolar = useCallback(
    async (at: LatLng | null) => {
      const c =
        points.length > 0
          ? { lat: points.reduce((a, p) => a + p.lat, 0) / points.length, lng: points.reduce((a, p) => a + p.lng, 0) / points.length }
          : at;
      if (!c) {
        setSolarErr("Find the property first.");
        return;
      }
      setSolarBusy(true);
      setSolarErr("");
      try {
        const r = await fetch(
          `https://solar.googleapis.com/v1/buildingInsights:findClosest?location.latitude=${c.lat}&location.longitude=${c.lng}&requiredQuality=LOW&key=${encodeURIComponent(mapsKey)}`,
        );
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message ?? "request failed");
        const sp = j.solarPotential ?? {};
        const whole = sp.wholeRoofStats ?? {};
        const segs: { stats?: { areaMeters2?: number }; pitchDegrees?: number }[] = sp.roofSegmentStats ?? [];
        if (!whole.areaMeters2) throw new Error("no roof data for this building");
        let w = 0;
        let p = 0;
        for (const s of segs) {
          const a = s.stats?.areaMeters2 ?? 0;
          w += a;
          p += a * (s.pitchDegrees ?? 0);
        }
        const bb = j.boundingBox;
        const next: Solar = {
          sqft: Math.round(whole.areaMeters2 * 10.7639),
          segments: Math.max(1, segs.length),
          pitch: pitchFromDegrees(w ? p / w : 0),
          box: bb ? { south: bb.sw.latitude, west: bb.sw.longitude, north: bb.ne.latitude, east: bb.ne.longitude } : null,
        };
        setSolar(next);
        setPitch(next.pitch);
        if (!closedRef.current) setUseSolar(true);
      } catch (e) {
        setSolar(null);
        setUseSolar(false);
        setSolarErr(`Google Solar couldn't measure this roof (${(e as Error).message}). Outline it by hand instead.`);
      } finally {
        setSolarBusy(false);
      }
    },
    [mapsKey, points],
  );

  // Fly to the property and start fresh there.
  const goTo = (c: LatLng, a: Address) => {
    map.current?.setCenter(c);
    map.current?.setZoom(20);
    setCenter(c);
    setAddress(a);
    setPoints([]);
    setClosed(false);
    setSolar(null);
    setUseSolar(false);
    setSolarErr("");
    setMapErr("");
    if (surface === "roof") void measureRoofWithSolar(c);
  };

  // A picked suggestion already has its location; typed text is looked up instead.
  const onPick = (p: PickedAddress) => {
    if (p.location) goTo(p.location, { formatted: p.formatted, line1: p.line1, city: p.city, state: p.state, zip: p.zip });
    else locate(p.formatted);
  };

  const locate = (text = query) => {
    const q = text.trim();
    if (!q || typeof google === "undefined") return;
    setBusy(true);
    setMapErr("");
    new google.maps.Geocoder().geocode({ address: q, region: "us" }, (res, status) => {
      setBusy(false);
      if (status !== "OK" || !res?.length) {
        setMapErr(
          status === "ZERO_RESULTS"
            ? "No match for that address. Add the city and state."
            : `Address lookup failed (${status}). Make sure the Geocoding API is enabled for the key.`,
        );
        return;
      }
      const loc = res[0].geometry.location;
      goTo({ lat: loc.lat(), lng: loc.lng() }, addressFrom(res[0]));
    });
  };

  // Look up the customer's address automatically once the map is ready.
  const autoLocated = useRef(false);
  useEffect(() => {
    if (ready && !autoLocated.current && query.trim()) {
      autoLocated.current = true;
      locate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* ---------------- live numbers ---------------- */
  const usingSolar = surface === "roof" && useSolar && !!solar && !closed;
  const result = useMemo(
    () =>
      computeMeasurement({
        surface: surface ?? "other",
        points: closed || lineOnly ? points : [],
        pitch,
        stories,
        houseMethod,
        solar: usingSolar && solar ? { sqft: solar.sqft, segments: solar.segments } : null,
        count: windowCount,
      }),
    [surface, points, closed, lineOnly, pitch, stories, houseMethod, usingSolar, solar, windowCount],
  );

  const counting = !!surface && isCounted(surface);
  const hint = !surface && ready && mapsKey
    ? customer && center
      ? step < CHECKLIST.length
        ? "Answer the question in the walkthrough"
        : "All set: draft the estimate, or measure something else"
      : customer
        ? "Find the property first"
        : "First pick what you're measuring"
    : counting
    ? surface === "windows" ? "Windows are counted, not drawn" : "Counted, not drawn: enter the number"
    : lineOnly
    ? points.length
      ? "Keep tapping along it · drag points to adjust"
      : "Tap the start of the fence / gutter line, then each corner along it"
    : solarBusy
    ? "Google is measuring the roof…"
    : !mapsKey
      ? "No Google Maps key configured"
      : !ready
        ? "Loading satellite map…"
        : closed
          ? "Drag corners to fine-tune · right-click a corner to delete it"
          : points.length
            ? "Tap each corner · tap the first point to close"
            : usingSolar
              ? "Blue box = building Google measured · click corners to outline it yourself instead"
              : center
                ? "Zoom in and click the first corner of the surface"
                : "Search an address, or pan to the property";

  /* ---------------- save ---------------- */
  const [saving, startSave] = useTransition();
  const [saved, setSaved] = useState<{ ok?: string; warning?: string; error?: string } | null>(null);

  // A "saved" message belongs to the measurement it was for; clear it once anything changes
  // (except the reset that follows a save, so the confirmation stays visible).
  const keepMessage = useRef(false);
  useEffect(() => {
    if (keepMessage.current) {
      keepMessage.current = false;
      return;
    }
    setSaved(null);
  }, [surface, points, closed, pitch, stories, houseMethod, useSolar, customer, windowCount]);

  const named = !surface || !needsName(surface) || !!areaLabel.trim();
  const canSave = !!customer && !!surface && result.sqft > 0 && named && (counting || closed || usingSolar || (lineOnly && points.length >= 2));
  const save = () => {
    if (!customer) return;
    setSaved(null);
    startSave(async () => {
      if (!surface) return;
      const r = await saveMeasurement({
        contactId: customer.id,
        propertyId,
        surface,
        label: areaLabel.trim(),
        points: closed || lineOnly ? points : [],
        pitch,
        stories,
        houseMethod,
        solar: usingSolar && solar ? { sqft: solar.sqft, segments: solar.segments } : null,
        address,
        center,
        count: counting ? windowCount : undefined,
      });
      setSaved(r);
      if (!r.error) {
        // Keep it on the map, then get ready for the next area.
        setSessionAreas((xs) => [...xs, { surface, label: areaLabel.trim(), sqft: result.sqft, points: (closed || lineOnly) && !counting ? points : [] }]);
        if (CHECKLIST.includes(surface)) setJustSaved(surface);
        setWindowCount(0);
        keepMessage.current = true;
        setPoints([]);
        setClosed(false);
        setUseSolar(false);
        setAreaLabel("");
        setSurface(null);
      }
      if (r.propertyId && propertyId === "new") {
        setPropertyId(r.propertyId);
        getContactProperties(customer.id).then((p) => setProps({ list: p.properties, canLink: p.canLink, problem: p.problem }));
      }
      router.refresh();
    });
  };

  const resetShape = () => {
    setPoints([]);
    setClosed(false);
    setUseSolar(false);
  };

  /* ---------------- checklist ---------------- */
  // On file (refreshed from the server after each save) first; this visit's saves until then.
  const valueFor = (s: Surface): number => {
    if (measured[s]) return measured[s]!;
    const mine = sessionAreas.filter((a) => a.surface === s);
    if (!mine.length) return 0;
    return isCounted(s) ? mine[mine.length - 1].sqft : mine.reduce((n, a) => n + a.sqft, 0);
  };
  const chooseSurface = (s: Surface) => {
    setSurface(s);
    if (s === "windows" && !windowCount && measured[s]) setWindowCount(measured[s]!);
    if (s === "count") setWindowCount(0);
    if (isLength(s)) setClosed(false);
    // Phones and portrait tablets: bring the map into view to draw (windows are counted in the step itself).
    if (!isCounted(s) && typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px)").matches) {
      setTimeout(() => document.getElementById("measure-map")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }
  };

  /* ---------------- walkthrough ---------------- */
  const found = !!center;
  const current = CHECKLIST[step] as Surface | undefined;
  const goStep = (i: number) => {
    setJustSaved(null);
    setSurface(null);
    resetShape();
    setStep(Math.max(0, Math.min(CHECKLIST.length, i)));
  };
  const startStep = (x: Surface) => {
    setJustSaved(null);
    resetShape();
    chooseSurface(x);
  };
  const skip = (x: Surface) => {
    setSkipped((xs) => (xs.includes(x) ? xs : [...xs, x]));
    goStep(step + 1);
  };
  // The windows step is answered right in the step: get the counter ready.
  useEffect(() => {
    if (current === "windows" && found && justSaved !== "windows") {
      setSurface("windows");
      setWindowCount((c) => c || measured.windows || 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, found]);

  const wizBtn = "flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl px-4 text-[14.5px] font-extrabold";
  const wizPrimary = `${wizBtn} bg-gradient-to-b from-brand-hi to-brand text-white shadow-[var(--shadow-brand)] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50`;
  const wizSecondary = `${wizBtn} border border-line-field bg-surface text-ink-2 hover:bg-hover`;

  const renderWalkthrough = (where: "top" | "side") => {
    if (!customer) return null;
    const v = current ? valueFor(current) : 0;
    const nextName = current ? (STEP[CHECKLIST[step + 1]]?.short ?? "Review") : "";
    return (
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]" data-testid={`walkthrough-${where}`}>
        <ol className="mb-3.5 flex gap-1.5" aria-label="Walkthrough steps">
          {CHECKLIST.map((x, i) => {
            const xv = valueFor(x);
            const sk = skipped.includes(x) && !xv;
            return (
              <li key={x} className="min-w-0 flex-1">
                <button
                  type="button"
                  disabled={!found}
                  onClick={() => goStep(i)}
                  aria-current={i === step ? "step" : undefined}
                  aria-label={`${STEP[x].short}: ${xv ? fmtQty(x, xv) : sk ? "skipped" : "not done"}`}
                  className="block w-full cursor-pointer text-left disabled:cursor-default"
                >
                  <span className={`block h-1.5 rounded-full ${xv ? "bg-good" : i === step && found ? "bg-brand" : sk ? "bg-subtle" : "bg-line"}`} />
                  <span className={`mt-1 block truncate text-[10.5px] font-extrabold ${i === step && found ? "text-ink" : "text-faint"}`}>
                    {xv ? "✓ " : ""}
                    {STEP[x].short}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {!found ? (
          <>
            <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">{walkthrough ? "New job · start here" : "Start here"}</div>
            <div className="mt-0.5 font-display text-[22px] leading-tight font-extrabold text-ink">Find the property</div>
            <p className="mt-1 text-[13px] font-semibold text-muted">
              Type the address in the box {where === "top" ? "above" : "over the map"} and pick it from the list. Then we&apos;ll go through the roof, driveway,
              walkway, patio and windows one at a time. Skip anything the house doesn&apos;t have.
            </p>
          </>
        ) : current ? (
          <>
            <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">
              Step {step + 1} of {CHECKLIST.length}
            </div>
            <div className="mt-0.5 font-display text-[22px] leading-tight font-extrabold text-ink">{STEP[current].ask}</div>
            {v > 0 && justSaved !== current && (
              <div className="mt-1.5 inline-flex rounded-full bg-good-tint px-2.5 py-1 text-[12px] font-extrabold text-good">On file: {fmtQty(current, v)}</div>
            )}

            {justSaved === current ? (
              <>
                <div role="status" className="mt-2.5 rounded-xl bg-good-tint px-3 py-2.5 text-[13.5px] font-extrabold text-good">
                  ✓ Saved: {fmtQty(current, v)} on {customer.name}&apos;s profile.
                </div>
                <div className="mt-3 grid gap-2">
                  <button type="button" className={wizPrimary} onClick={() => goStep(step + 1)}>
                    Next: {nextName} →
                  </button>
                  {!isCounted(current) && (
                    <button type="button" className={wizSecondary} onClick={() => startStep(current)}>
                      Add another {STEP[current].noun}
                    </button>
                  )}
                </div>
              </>
            ) : isCounted(current) ? (
              <>
                <p className="mt-1 text-[13px] font-semibold text-muted">{STEP[current].how}</p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={surface === "windows" ? "One fewer window" : "One fewer"}
                    onClick={() => setWindowCount((c) => Math.max(0, c - 1))}
                    className="flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line-field bg-surface text-ink hover:bg-hover"
                  >
                    <Minus size={22} aria-hidden />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={2000}
                    value={windowCount || ""}
                    placeholder="0"
                    aria-label={surface === "windows" ? "Number of windows" : "How many"}
                    onChange={(e) => setWindowCount(Math.max(0, Math.min(2000, Math.floor(Number(e.target.value) || 0))))}
                    className="h-14 w-full min-w-0 rounded-xl border border-line-field bg-surface text-center font-display !text-[28px] font-extrabold text-ink focus:border-sky focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label={surface === "windows" ? "One more window" : "One more"}
                    onClick={() => setWindowCount((c) => Math.min(2000, c + 1))}
                    className="flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-navy text-white hover:bg-blue"
                  >
                    <Plus size={22} aria-hidden />
                  </button>
                </div>
                <div className="mt-3 grid gap-2">
                  <button type="button" className={wizPrimary} disabled={!windowCount || saving} onClick={save}>
                    {saving ? "Saving…" : windowCount ? `Save ${fmtQty("windows", windowCount)}` : "Tap + to count"}
                  </button>
                  <button type="button" className={wizSecondary} onClick={() => skip(current)}>
                    No windows to clean, skip
                  </button>
                </div>
                {saved?.error && <div className="mt-2.5"><Notice tone="error">{saved.error}</Notice></div>}
              </>
            ) : surface === current ? (
              <>
                <p className="mt-1 text-[13px] font-semibold text-muted">{STEP[current].how}</p>
                <div className="mt-2 rounded-xl bg-brand-tint px-3 py-2.5 text-[12.5px] font-bold text-brand-deep">
                  {closed || usingSolar
                    ? `${result.sqft.toLocaleString("en-US")} sq ft. Press Save in the measuring panel.`
                    : points.length
                      ? `${points.length} corner${points.length > 1 ? "s" : ""} so far. Tap the first corner to close the shape.`
                      : "Measuring now: tap the first corner on the map."}
                </div>
                <button type="button" className={`${wizSecondary} mt-2`} onClick={() => skip(current)}>
                  Skip the {STEP[current].noun}
                </button>
              </>
            ) : (
              <div className="mt-3 grid gap-2">
                <button type="button" className={wizPrimary} onClick={() => startStep(current)}>
                  {v ? `Measure the ${STEP[current].noun} again` : `Yes, measure the ${STEP[current].noun}`}
                </button>
                <button type="button" className={wizSecondary} onClick={() => (v ? goStep(step + 1) : skip(current))}>
                  {v ? `Keep it, next: ${nextName} →` : "No, skip it"}
                </button>
              </div>
            )}

            {step > 0 && (
              <button type="button" onClick={() => goStep(step - 1)} className="mt-3 text-[12.5px] font-extrabold text-blue hover:text-brand">
                ← Back
              </button>
            )}
          </>
        ) : (
          <>
            <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Walkthrough done</div>
            <div className="mt-0.5 font-display text-[22px] leading-tight font-extrabold text-ink">Here&apos;s the property</div>
            <ul className="mt-2 divide-y divide-line-soft">
              {CHECKLIST.map((x, i) => {
                const xv = valueFor(x);
                return (
                  <li key={x} className="flex items-center justify-between gap-2 py-2">
                    <span className="text-[13.5px] font-extrabold text-ink">{SURFACE_LABEL[x]}</span>
                    <span className="flex items-center gap-2">
                      <span className={`text-[13px] font-extrabold ${xv ? "text-good" : "text-faint"}`}>{xv ? fmtQty(x, xv) : skipped.includes(x) ? "Skipped" : "Not measured"}</span>
                      <button type="button" onClick={() => goStep(i)} className="text-[12px] font-extrabold text-blue hover:text-brand">
                        {xv ? "Redo" : "Measure"}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
            <Link href={`/estimates/new?contact=${customer.id}&from=measure`} className={`${wizPrimary} mt-3`}>
              Draft the estimate →
            </Link>
            <p className="mt-2 text-[12px] font-semibold text-muted">Need the house walls or another area too? Pick it in the measuring panel.</p>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
      {/* ---- map card ---- */}
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            locate();
          }}
        >
          <AddressAutocomplete
            mapsKey={mapsKey}
            value={query}
            onChange={setQuery}
            onSelect={onPick}
            onEnter={(t) => locate(t)}
            placeholder="Property address, e.g. 7420 SW 62nd Ct"
          />
          <button
            type="submit"
            disabled={!ready || busy}
            className="min-h-11 cursor-pointer self-start rounded-[10px] bg-blue px-4 py-2 text-[13px] font-extrabold whitespace-nowrap text-white hover:bg-sky disabled:opacity-60"
          >
            {busy ? "Finding…" : "Go"}
          </button>
        </form>

        {/* Phones and upright tablets: the walkthrough sits above the map, where Nick is looking. */}
        {customer && <div className="mb-3 lg:hidden">{renderWalkthrough("top")}</div>}
        <div role="group" aria-label="What are you measuring?" className={`mb-3 grid grid-cols-2 gap-1.5 min-[380px]:grid-cols-3 sm:grid-cols-4 lg:hidden ${customer ? "hidden" : ""}`}>
          {[...CHECKLIST, ...(Object.keys(SURFACE_LABEL) as Surface[]).filter((x) => !CHECKLIST.includes(x))].map((s) => {
            const v = customer ? valueFor(s) : 0;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={surface === s}
                onClick={() => chooseSurface(s)}
                className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] font-extrabold ${
                  surface === s ? "border-ink bg-ink text-white" : v ? "border-good/40 bg-good-tint text-ink" : "border-line-field bg-surface text-ink-2"
                }`}
              >
                {v ? (
                  <Check size={14} strokeWidth={3} className="shrink-0 text-good" aria-hidden />
                ) : (
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: SURFACE_COLOR[s] }} aria-hidden />
                )}
                <span className="truncate">{SURFACE_LABEL[s]}</span>
                {v ? <span className="sr-only">, done: {fmtQty(s, v)}</span> : null}
              </button>
            );
          })}
        </div>

        <div id="measure-map" className="relative h-[55svh] min-h-[320px] scroll-mt-3 overflow-hidden rounded-[10px] bg-[#0F2740] md:h-[560px] lg:h-[calc(100dvh-230px)] lg:min-h-[460px]">
          <div ref={mapEl} className="absolute inset-0" data-testid="map" />
          <div className="pointer-events-none absolute top-[62px] left-1/2 z-[1] max-w-[92%] -translate-x-1/2 truncate md:top-3 md:right-16 md:left-auto md:max-w-[55%] md:translate-x-0 rounded-[7px] bg-navy/85 px-2.5 py-[5px] text-[11px] font-bold text-[#CDDDEE]">
            {hint}
          </div>
          {mapErr && (
            <div role="alert" className="absolute top-14 right-14 left-2.5 z-[1] rounded-[7px] bg-[#B42318] px-2.5 py-[7px] text-[12px] font-bold text-white">
              {mapErr}
            </div>
          )}
          {address.formatted && (
            <div className="pointer-events-none absolute bottom-6 left-2.5 z-[1] max-w-[80%] truncate rounded-[7px] bg-brand px-2.5 py-[5px] text-[11px] font-extrabold text-white">
              {address.formatted}
            </div>
          )}
          {!mapsKey && (
            <div className="absolute inset-0 z-[2] flex items-center justify-center bg-gradient-to-br from-navy to-[#16406B] p-6 text-center text-[13px] font-semibold text-[#CDDDEE]">
              Add GOOGLE_MAPS_API_KEY to the .env file and restart the CRM to use satellite measuring.
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={toolBtn} disabled={!points.length} onClick={() => { setPoints((p) => p.slice(0, -1)); setClosed(false); }}>
            Undo point
          </button>
          <button type="button" className={toolBtn} disabled={!points.length} onClick={resetShape}>
            Clear
          </button>
          <button
            type="button"
            hidden={lineOnly}
            disabled={points.length < 3 || closed}
            onClick={() => setClosed(true)}
            className="min-h-11 cursor-pointer rounded-lg bg-ink px-[13px] py-2 text-[12.5px] font-bold text-white pointer-fine:min-h-0 hover:bg-blue disabled:cursor-not-allowed disabled:opacity-40"
          >
            Close shape
          </button>
          <span className="text-[12px] font-bold text-[#8AA0B8]">
            {points.length ? `${points.length} point${points.length > 1 ? "s" : ""}${closed ? " · closed" : ""}` : ""}
          </span>
          <span className="ml-auto text-[11.5px] font-semibold text-[#8AA0B8] max-sm:hidden">Live satellite · geodesic area</span>
          {(closed || (lineOnly && points.length >= 2)) && (
            <a
              href="#measure-result"
              className="flex min-h-11 w-full items-center justify-center rounded-lg bg-gradient-to-b from-brand-hi to-brand text-[14px] font-extrabold text-white shadow-[var(--shadow-brand)] lg:hidden"
            >
              {result.sqft > 0 && surface ? `${fmtQty(surface, result.sqft)} · review & save ↓` : "Review & save ↓"}
            </a>
          )}
        </div>
      </div>

      {/* ---- results panel ---- */}
      <div className="flex flex-col gap-3.5">
        <CustomerPicker customer={customer} onChange={setCustomer} />

        {customer && <div className="hidden lg:block">{renderWalkthrough("side")}</div>}

        <div
          id="measure-result"
          // The walkthrough asks the questions; this panel appears for the measuring itself (and stays for any save message).
          hidden={!!customer && ((surface === "windows" && !saved?.error) || (!surface && step < CHECKLIST.length && !saved))}
          className="brand-texture scroll-mt-3 rounded-2xl bg-gradient-to-br from-navy to-[#16406B] p-[18px] shadow-[0_10px_28px_rgba(10,27,46,0.22)]">
          <div className="text-[11px] font-extrabold tracking-[1px] text-[#8FA9C2]">{surface === "windows" ? "WINDOW COUNT" : counting ? "COUNT" : lineOnly ? "MEASURED LENGTH" : "MEASURED AREA"}</div>
          <div className="my-1 font-display text-[32px] font-extrabold text-[#F9A03F]" data-testid="measured-area">
            {result.sqft > 0 && surface ? fmtQty(surface, result.sqft) : "—"}
          </div>
          {result.method && (
            <div className="mb-3 rounded-lg bg-white/[0.06] px-2.5 py-[7px] text-[11.5px] leading-snug font-bold text-[#CDDDEE]">{result.method}</div>
          )}

          {/* During the walkthrough the steps choose; afterwards this is how to add the house or another area. */}
          <fieldset className="mb-2.5" hidden={!!customer && step < CHECKLIST.length}>
            <legend className={darkLabel}>{customer ? "Measure something else" : "What are you measuring?"}</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(SURFACE_LABEL) as Surface[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={surface === s}
                  onClick={() => setSurface(s)}
                  className={`flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[12px] pointer-fine:min-h-0 font-extrabold ${
                    surface === s ? "border-[#F9A03F] bg-white text-ink" : "border-[#2A4A6C] text-[#CDDDEE] hover:bg-white/5"
                  }`}
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: SURFACE_COLOR[s] }} aria-hidden />
                  {SURFACE_LABEL[s]}
                </button>
              ))}
            </div>
          </fieldset>
          {counting && (
            <div className="mb-2.5">
              <span className={darkLabel}>{surface === "windows" ? "How many windows?" : "How many?"}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={surface === "windows" ? "One fewer window" : "One fewer"}
                  onClick={() => setWindowCount((c) => Math.max(0, c - 1))}
                  className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#2A4A6C] text-white hover:bg-white/5"
                >
                  <Minus size={20} aria-hidden />
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={2000}
                  value={windowCount || ""}
                  placeholder="0"
                  aria-label={surface === "windows" ? "Number of windows" : "How many"}
                  onChange={(e) => setWindowCount(Math.max(0, Math.min(2000, Math.floor(Number(e.target.value) || 0))))}
                  className="h-12 w-full min-w-0 rounded-xl border border-[#2A4A6C] bg-white text-center font-display text-[24px] font-extrabold text-ink focus:outline-none focus:ring-2 focus:ring-sky"
                />
                <button
                  type="button"
                  aria-label={surface === "windows" ? "One more window" : "One more"}
                  onClick={() => setWindowCount((c) => Math.min(2000, c + 1))}
                  className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-white text-ink hover:bg-[#EAF4FB]"
                >
                  <Plus size={20} aria-hidden />
                </button>
              </div>
            </div>
          )}
          {surface && surface !== "windows" && (
            <label className="mb-2.5 block">
              <span className={darkLabel}>{needsName(surface) ? "What is it?" : "Name this area (optional)"}</span>
              <input
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                maxLength={60}
                placeholder={AREA_EXAMPLE[surface]}
                className={field}
              />
            </label>
          )}

          {surface === "roof" && (
            <>
              <label className="mb-2.5 block">
                <span className={darkLabel}>Roof pitch</span>
                <select value={pitch} onChange={(e) => setPitch(Number(e.target.value))} className={field}>
                  {PITCHES.map((p) => (
                    <option key={p} value={p}>
                      {p === 0 ? "Flat / low slope" : `${p}/12`} (×{pitchFactor(p).toFixed(3)})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!ready || solarBusy}
                onClick={() => measureRoofWithSolar(center)}
                className="mb-2.5 w-full cursor-pointer rounded-lg border border-[#2A4A6C] py-2 text-[12.5px] font-extrabold text-[#CDDDEE] hover:bg-white/5 disabled:opacity-50"
              >
                {solarBusy ? "Measuring with Google Solar…" : solar ? "Re-measure with Google Solar" : "Measure roof with Google Solar"}
              </button>
              {solar && (
                <div className="mb-2.5 rounded-lg border border-brand/35 bg-brand/12 px-2.5 py-2">
                  <div className="mb-1.5 text-[11.5px] leading-snug font-bold text-[#F9C08A]">
                    Google Solar: {solar.sqft.toLocaleString("en-US")} sq ft across {solar.segments} roof planes, ~{solar.pitch}/12 pitch.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      resetShape();
                      setUseSolar(true);
                    }}
                    disabled={usingSolar}
                    className="w-full cursor-pointer rounded-[7px] bg-brand py-[7px] text-[12px] font-extrabold text-white disabled:cursor-default disabled:bg-good"
                  >
                    {usingSolar ? "Using Google's roof number ✓" : "Use Google's roof number"}
                  </button>
                </div>
              )}
              {solarErr && <div className="mb-2.5 text-[11.5px] leading-snug font-bold text-[#F0A9B8]">{solarErr}</div>}
            </>
          )}

          {surface === "house" && (
            <>
              <label className="mb-2.5 block">
                <span className={darkLabel}>House measure</span>
                <select value={houseMethod} onChange={(e) => setHouseMethod(e.target.value as HouseMethod)} className={field}>
                  <option value="siding">Wall area (perimeter × wall height)</option>
                  <option value="living">Living area (footprint × stories)</option>
                </select>
              </label>
              <label className="mb-2.5 block">
                <span className={darkLabel}>Stories</span>
                <select value={stories} onChange={(e) => setStories(Number(e.target.value))} className={field}>
                  <option value={1}>1 story</option>
                  <option value={2}>2 stories</option>
                  <option value={3}>3 stories</option>
                </select>
              </label>
            </>
          )}

          {sessionAreas.length > 0 && (
            <div className="mb-2.5 rounded-lg bg-white/[0.06] px-2.5 py-2" data-testid="session-areas">
              <div className="mb-1 text-[11px] font-extrabold tracking-[0.6px] text-[#8FA9C2] uppercase">Saved this visit</div>
              {sessionAreas.map((a, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[12px] font-bold text-[#CDDDEE]">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: SURFACE_COLOR[a.surface] }} aria-hidden />
                    {a.label || SURFACE_LABEL[a.surface]}
                  </span>
                  <span className="text-white">{fmtQty(a.surface, a.sqft)}</span>
                </div>
              ))}
            </div>
          )}


          {customer && props && (
            <label className="mb-2.5 block">
              <span className={darkLabel}>Save to property</span>
              <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={field}>
                {props.list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
                <option value="new">+ New property{address.formatted ? ` at ${address.line1 || address.formatted}` : ""}</option>
              </select>
            </label>
          )}
          {customer && props && !props.canLink && (
            <div className="mb-2.5 text-[11.5px] leading-snug font-bold text-[#F9C08A]">{props.problem}</div>
          )}

          <button
            type="button"
            onClick={save}
            disabled={!canSave || saving}
            className="w-full cursor-pointer rounded-lg bg-gradient-to-b from-brand-hi to-brand py-2.5 text-[13px] font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving
              ? "Saving to GHL…"
              : !customer
                ? "Pick a customer to save"
                : !surface
                  ? "Pick what you're measuring"
                  : !named
                    ? "Name what you measured"
                    : counting
                    ? `Save ${fmtQty(surface, windowCount)}${surface === "count" ? ` ${areaLabel.trim().toLowerCase()}` : ""} to ${customer.name}`
                    : `Save ${areaLabel.trim() || SURFACE_LABEL[surface].toLowerCase()} to ${customer.name}`}
          </button>
          {saved?.error && <div className="mt-2.5"><Notice tone="error">{saved.error}</Notice></div>}
          {saved?.ok && <div className="mt-2.5"><Notice tone="ok">{saved.ok}</Notice></div>}
          {saved?.warning && (
            <div role="status" className="mt-2.5 rounded-[10px] bg-warn-tint px-3 py-2.5 text-[12.5px] font-bold text-warn">
              {saved.warning}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
