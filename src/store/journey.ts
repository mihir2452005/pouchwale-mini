import type { Step } from "@/lib/journey";

/** Where somebody is inside the checkout panel (Checkout.tsx sets it); read by JourneyTime once a second. */
let checkoutStep: Step = "cart";
export const setCheckoutStep = (s: Step) => { checkoutStep = s; };
export const getCheckoutStep = () => checkoutStep;
