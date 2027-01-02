/** Order numbers are one continuous series: ORD-0001, ORD-0002, … (src/server/order-code.ts gives them out). */
export const orderCode = (n: number) => `ORD-${String(n).padStart(4, "0")}`;

/** What an order number looks like. PWM-482913 is from before the series: those orders can still be found by it. */
export const ORDER_CODE = /^(?:ORD|PWM)-[A-Z0-9-]{3,40}$/i;
