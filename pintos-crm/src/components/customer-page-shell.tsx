import Image from "next/image";

/**
 * The frame around the homeowner's estimate page (/e/<token>): logo, background and footer.
 * Shared with the staff previews so they show exactly what the customer gets.
 */
export function CustomerPageShell({ children, footer = true }: { children: React.ReactNode; footer?: boolean }) {
  return (
    // Without the footer (the estimate puts it above its bottom bar), nothing sits under the bar on a phone.
    <main className={`min-h-dvh bg-canvas px-4 pt-6 ${footer ? "pb-6" : "pb-0"} sm:py-10`}>
      <div className="mx-auto max-w-[1040px]">
        <div className="mb-4 flex justify-center sm:mb-5">
          <Image src="/logo.png" alt="Pinto's Pressure Washing" width={140} height={93} priority className="h-[72px] w-auto sm:h-[93px]" />
        </div>
        {children}
        {footer && <CustomerHelp />}
      </div>
    </main>
  );
}

export function CustomerHelp() {
  return <p className="mt-6 text-center text-[12px] font-semibold text-muted">Questions? Just reply to the message this link came in, or give us a call.</p>;
}
