import type { CustomerEstimateProps } from "@/app/e/[token]/customer-estimate";

/** What the Settings pages send to the example estimate frame. */
export type ExampleInput = Pick<CustomerEstimateProps, "lines" | "planOffered" | "planItems" | "packageOffers" | "packagesLabel" | "terms" | "planName">;

export const EXAMPLE_MESSAGE = "pintos:estimate-example";
export const EXAMPLE_READY = "pintos:estimate-example-ready";
