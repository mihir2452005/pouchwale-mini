/** Until when a customer can change an order's delivery address in Your orders: until it is dispatched. Shared by the page and the server. */
export const ADDRESS_OPEN = ["placed", "artwork_pending", "artwork_approved", "in_production", "quality_check"] as const;
export const addressOpen = (status: string) => (ADDRESS_OPEN as readonly string[]).includes(status);

/** How the order's history says the customer did it (the admin's order page looks for it). */
export const ADDRESS_CHANGED = "Delivery address changed by the customer";
/** The start of the line the order's history gets when the team changes its details; then what was changed. */
export const DETAILS_CHANGED = "Details changed by the team";
