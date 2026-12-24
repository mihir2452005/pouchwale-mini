/** The short customer ID shown in Admin and the Excel files, for example CUS-3F9A21BC: the start of the internal id, so it never changes. */
export const customerNo = (id: string) => `CUS-${id.slice(0, 8).toUpperCase()}`;
