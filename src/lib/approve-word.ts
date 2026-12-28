/** What the customer types to approve our print design. Phones write it in small letters or add a space, so both count. */
export const APPROVE_WORD = "APPROVE";
export const isApproveWord = (v: string) => v.trim().toUpperCase() === APPROVE_WORD;
