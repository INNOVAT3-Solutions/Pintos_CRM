"use client";

/// <reference types="google.maps" />
import { useEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { loadGoogleMaps } from "@/app/(crm)/measure/load-maps";

export interface PickedAddress {
  /** "7420 SW 62nd Ct, Miami, FL 33143, USA" */
  formatted: string;
  /** Street line, short form as Google writes it ("7420 SW 62nd Ct"). */
  line1: string;
  city: string;
  state: string;
  zip: string;
  location: { lat: number; lng: number } | null;
}

interface Suggestion {
  id: string;
  main: string;
  secondary: string;
  prediction: google.maps.places.PlacePrediction;
}

/** South Florida, where Pinto's works: suggestions near here rank first (a bias, not a limit). */
const BIAS = { center: { lat: 25.85, lng: -80.25 }, radius: 50_000 };

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/**
 * Address box that suggests full addresses as you type (Google Places), then
 * returns the parsed address and its map location. Typing without picking still
 * works: the parent gets the raw text through onChange and can press Enter.
 */
export function AddressAutocomplete({
  mapsKey,
  value,
  onChange,
  onSelect,
  onEnter,
  placeholder = "Start typing the address…",
  label,
  inputClassName,
  autoFocus,
  name,
  disabled,
}: {
  mapsKey: string;
  value: string;
  onChange: (text: string) => void;
  onSelect: (a: PickedAddress) => void;
  /** Enter pressed without picking a suggestion. */
  onEnter?: (text: string) => void;
  placeholder?: string;
  /** Visible label; when omitted the placeholder doubles as the accessible name. */
  label?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  /** Also submits the raw text with a surrounding form. */
  name?: string;
  disabled?: boolean;
}) {
  const listId = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const lib = useRef<google.maps.PlacesLibrary | null>(null);
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const seq = useRef(0);
  const skipNext = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!mapsKey) return setUnavailable(true);
    let live = true;
    loadGoogleMaps(mapsKey, () => setUnavailable(true))
      .then(() => google.maps.importLibrary("places") as Promise<google.maps.PlacesLibrary>)
      .then((l) => {
        if (live) lib.current = l;
      })
      .catch(() => live && setUnavailable(true));
    return () => {
      live = false;
    };
  }, [mapsKey]);

  // Ask Google for suggestions shortly after typing stops.
  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = value.trim();
    // Only while they're typing here: an address filled in for them shouldn't pop the list open (or cost a lookup).
    if (q.length < 3 || (typeof document !== "undefined" && document.activeElement !== inputRef.current)) {
      setItems([]);
      setOpen(false);
      return;
    }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const l = lib.current;
      if (!l) return;
      token.current ??= new l.AutocompleteSessionToken();
      try {
        const { suggestions } = await l.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: q,
          sessionToken: token.current,
          includedRegionCodes: ["us"],
          locationBias: BIAS,
        });
        if (n !== seq.current) return; // a newer keystroke won
        const next = suggestions
          .map((s) => s.placePrediction)
          .filter((p): p is google.maps.places.PlacePrediction => !!p)
          .slice(0, 5)
          .map((p) => ({ id: p.placeId, main: p.mainText?.text ?? p.text.text, secondary: p.secondaryText?.text ?? "", prediction: p }));
        setItems(next);
        setOpen(next.length > 0);
        setActive(-1);
      } catch {
        if (n === seq.current) {
          setItems([]);
          setOpen(false);
        }
      }
    }, 180);
    return () => clearTimeout(t);
  }, [value]);

  async function pick(s: Suggestion) {
    setOpen(false);
    setItems([]);
    setBusy(true);
    skipNext.current = true;
    onChange(s.main + (s.secondary ? `, ${s.secondary}` : ""));
    try {
      const place = s.prediction.toPlace();
      await place.fetchFields({ fields: ["formattedAddress", "location", "addressComponents"] });
      token.current = null; // a pick ends Google's billing session
      const part = (type: string, short = false) => {
        const c = place.addressComponents?.find((x) => x.types.includes(type));
        return c ? ((short ? c.shortText : c.longText) ?? "") : "";
      };
      const picked: PickedAddress = {
        formatted: place.formattedAddress ?? s.main,
        line1: [part("street_number"), part("route", true)].filter(Boolean).join(" ") || s.main,
        city: part("locality") || part("sublocality") || part("postal_town"),
        state: part("administrative_area_level_1", true),
        zip: part("postal_code"),
        location: place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null,
      };
      skipNext.current = true;
      onChange(picked.formatted);
      onSelect(picked);
    } catch {
      onEnter?.(s.main + (s.secondary ? `, ${s.secondary}` : ""));
    } finally {
      setBusy(false);
    }
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && items.length) void pick(items[Math.max(0, active)]);
      else onEnter?.(value);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      {label && (
        <span id={`${listId}-label`} className="mb-1.5 block text-[12px] font-extrabold text-ink-2">
          {label}
        </span>
      )}
      <div className="relative">
        <MapPin size={16} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={label ? undefined : placeholder}
          aria-labelledby={label ? `${listId}-label` : undefined}
          name={name}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey}
          onFocus={() => items.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          className={cx(
            "min-h-11 w-full rounded-[10px] border border-line-field bg-surface py-2.5 pr-3 pl-9 text-[14px] font-semibold text-ink focus:border-sky focus:outline-none",
            inputClassName,
          )}
        />
        {busy && <span className="absolute top-1/2 right-3 -translate-y-1/2 text-[11.5px] font-bold text-faint">Finding…</span>}
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-[0_12px_32px_rgba(16,42,67,0.16)]"
        >
          {items.map((s, i) => (
            <li
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, so the pick happens before the input's blur closes the list
              onMouseDown={(e) => {
                e.preventDefault();
                void pick(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={cx("flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2", i === active ? "bg-hover" : "")}
            >
              <MapPin size={15} aria-hidden className="shrink-0 text-brand" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-extrabold text-ink">{s.main}</span>
                {s.secondary && <span className="block truncate text-[12px] font-semibold text-muted">{s.secondary}</span>}
              </span>
            </li>
          ))}
          <li aria-hidden className="px-3 pt-1 pb-0.5 text-right text-[10.5px] font-semibold text-faint">
            Powered by Google
          </li>
        </ul>
      )}
      {unavailable && <span className="mt-1 block text-[11.5px] font-semibold text-faint">Address suggestions are unavailable; type the full address.</span>}
    </div>
  );
}
