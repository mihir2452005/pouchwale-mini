/** The customer ID shown in Admin and the Excel files: C-0001, C-0002, … in the order the customers came. It never changes. */
export const customerNo = (number: number | null) => (number ? `C-${String(number).padStart(4, "0")}` : "");
