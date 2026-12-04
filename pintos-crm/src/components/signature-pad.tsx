"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";

/**
 * Sign with a finger (or mouse). Calls onChange with a PNG data URL once something
 * is drawn, and null when cleared. The canvas doesn't scroll the page while signing.
 */
export function SignaturePad({ onChange, disabled, label = "Sign here with your finger" }: { onChange: (png: string | null) => void; disabled?: boolean; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  // Size the drawing surface to the element, sharp on high-density screens.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const fit = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (c.width === Math.round(r.width * dpr) && c.height === Math.round(r.height * dpr)) return;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      const ctx = c.getContext("2d")!;
      ctx.scale(dpr, dpr);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#14283C";
      setEmpty(true);
      onChange(null);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up once
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = pos(e);
    const ctx = e.currentTarget.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#14283C";
    ctx.fill();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const p = pos(e);
    const ctx = e.currentTarget.getContext("2d")!;
    const mid = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.quadraticCurveTo(last.current.x, last.current.y, mid.x, mid.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    setEmpty(false);
    onChange(canvas.current!.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvas.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[12.5px] font-extrabold text-ink-2">{label}</span>
        <button
          type="button"
          onClick={clear}
          disabled={empty || disabled}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[12px] font-extrabold text-blue hover:bg-hover disabled:opacity-40"
        >
          <Eraser size={14} aria-hidden /> Clear
        </button>
      </div>
      <div className="relative">
        <canvas
          ref={canvas}
          role="img"
          aria-label={empty ? "Empty signature box" : "Your signature"}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className={`block h-[150px] w-full rounded-xl border-2 border-dashed bg-white ${disabled ? "cursor-not-allowed border-line-field" : "cursor-crosshair border-[#B9C7D6]"}`}
          style={{ touchAction: "none" }}
        />
        {empty && (
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-9 text-center text-[13px] font-semibold text-faint">
            ✍️ Sign here
          </span>
        )}
        <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-7 border-b border-[#D8E1EA]" />
      </div>
    </div>
  );
}
