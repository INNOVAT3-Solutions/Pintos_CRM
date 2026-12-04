/**
 * Shown inside the app shell the moment a page is opened, while its data loads.
 * Also lets Next prefetch this much of every linked page, so taps feel instant.
 */
export default function Loading() {
  const bar = "animate-pulse rounded-lg bg-hover";
  return (
    <div className="mx-auto max-w-[1240px] px-4 pt-6 pb-11 md:px-7" aria-busy="true">
      <span className="sr-only" role="status">
        Loading…
      </span>
      <div className={`${bar} h-3 w-20`} />
      <div className={`${bar} mt-3 h-7 w-64 max-w-full`} />
      <div className={`${bar} mt-2 h-4 w-96 max-w-full`} />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[74px] animate-pulse rounded-[14px] border border-line bg-surface" />
        ))}
      </div>
      <div className="mt-4 grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
        {[0, 1].map((col) => (
          <div key={col} className="flex flex-col gap-3.5">
            {[0, 1].map((i) => (
              <div key={i} className="rounded-2xl border border-line bg-surface p-5">
                <div className={`${bar} h-4 w-32`} />
                <div className={`${bar} mt-4 h-10`} />
                <div className={`${bar} mt-2 h-10 w-4/5`} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
