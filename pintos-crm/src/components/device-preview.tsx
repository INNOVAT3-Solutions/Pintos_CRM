"use client";

import { forwardRef, useEffect, useRef, useState } from "react";
import { Monitor, Smartphone } from "lucide-react";

/** Screen sizes the page is really laid out at (the iframe is the browser window). */
const SCREENS = {
  phone: { width: 390, height: 760 },
  computer: { width: 1280, height: 820 },
} as const;
type Device = keyof typeof SCREENS;

/**
 * Shows a page inside a real phone- or computer-sized window (an iframe), so its
 * layout is exactly what a customer gets on that device. The computer screen is
 * scaled down to fit; the page scrolls inside the screen like it would for them.
 */
export const DevicePreview = forwardRef<HTMLIFrameElement, { src: string; title: string; caption?: React.ReactNode; onLoad?: () => void }>(
  function DevicePreview({ src, title, caption, onLoad }, ref) {
    const [device, setDevice] = useState<Device>("phone");
    const box = useRef<HTMLDivElement>(null);
    const [avail, setAvail] = useState(0);
    useEffect(() => {
      const el = box.current;
      if (!el) return;
      const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
      ro.observe(el);
      return () => ro.disconnect();
    }, []);
    const screen = SCREENS[device];
    const scale = avail ? Math.min(1, avail / screen.width) : 1;

    return (
      <div data-testid="device-preview">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12px] font-semibold text-muted">{caption}</div>
          <div className="flex rounded-full border border-line-field bg-surface p-0.5" role="radiogroup" aria-label="Show on">
            {(
              [
                ["phone", "Phone", Smartphone],
                ["computer", "Computer", Monitor],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={device === id}
                onClick={() => setDevice(id)}
                className={`flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-extrabold ${device === id ? "bg-navy text-white" : "text-ink-2 hover:bg-hover"}`}
              >
                <Icon size={14} aria-hidden /> {label}
              </button>
            ))}
          </div>
        </div>
        <div ref={box} className="flex justify-center rounded-2xl border border-line bg-hover/60 py-4">
          <div
            className={`overflow-hidden bg-canvas shadow-[0_20px_60px_rgba(16,42,67,0.22)] ${device === "phone" ? "rounded-[30px] border-[7px] border-ink" : "rounded-xl border-[5px] border-ink"}`}
            style={{ width: screen.width * scale + (device === "phone" ? 14 : 10), height: screen.height * scale + (device === "phone" ? 14 : 10) }}
          >
            <iframe
              ref={ref}
              src={src}
              title={title}
              onLoad={onLoad}
              className="block origin-top-left border-0 bg-canvas"
              style={{ width: screen.width, height: screen.height, transform: scale < 1 ? `scale(${scale})` : undefined }}
            />
          </div>
        </div>
      </div>
    );
  },
);
