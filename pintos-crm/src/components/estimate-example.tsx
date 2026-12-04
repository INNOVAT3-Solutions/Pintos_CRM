"use client";

import { useEffect, useRef } from "react";
import type { EstimateLine, PriceUnit } from "@/lib/db/schema";
import { DevicePreview } from "@/components/device-preview";
import { EXAMPLE_MESSAGE, EXAMPLE_READY, type ExampleInput } from "@/components/estimate-example-types";

/** A price-list service, for building example estimates in Settings. */
export interface SampleService {
  id: string;
  name: string;
  unit: PriceUnit;
  price: number;
  minPrice: number;
  planEligible: boolean;
}

/** Sizes used for the example house, so prices come from the real price list. */
export const SAMPLE_QTY: Record<PriceUnit, number> = { sqft: 1000, linear_ft: 150, each: 10, flat: 1 };
export const SAMPLE_NOTE = "Example house: 1,000 sq ft for each area, 150 ft of gutters, 10 windows. Prices come from your price list.";

export const sampleLine = (s: SampleService): EstimateLine => ({
  serviceId: s.id,
  name: s.name,
  unit: s.unit,
  qty: SAMPLE_QTY[s.unit],
  unitPrice: s.price,
  minPrice: s.minPrice,
  description: "",
});

/**
 * The real customer estimate page (same logo, layout, terms & conditions), filled
 * with example data from the settings on screen, in a real phone- or computer-sized
 * window, so Nick sees exactly what a homeowner gets. It updates as settings change
 * (before saving); accepting is turned off.
 */
export function EstimateExample({ input, caption }: { input: ExampleInput; caption?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(input);
  latest.current = input;
  const send = () => frame.current?.contentWindow?.postMessage({ type: EXAMPLE_MESSAGE, input: latest.current }, window.location.origin);

  // The frame asks for the example when it (re)loads, e.g. after switching phone/computer.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === EXAMPLE_READY && e.source === frame.current?.contentWindow) send();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(send, [input]);

  return (
    <div data-testid="estimate-example">
      <DevicePreview ref={frame} src="/estimate-example" title="Example of the customer's estimate page" caption={caption ?? SAMPLE_NOTE} />
    </div>
  );
}
