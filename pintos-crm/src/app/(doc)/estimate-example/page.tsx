import { requireUser } from "@/lib/auth";
import { getAcceptanceSettings } from "@/lib/estimates/acceptance";
import { ExampleFrame } from "./example-frame";

export const metadata = { title: "Example estimate", robots: { index: false, follow: false } };

/**
 * The customer's estimate page with example data, loaded in a frame by Settings
 * (Maintenance plans, Service packages). The settings on screen arrive by message,
 * so the example updates before they're saved. Staff only.
 */
export default async function EstimateExamplePage() {
  await requireUser();
  const acceptance = await getAcceptanceSettings();
  return <ExampleFrame termsText={acceptance.termsText || null} />;
}
