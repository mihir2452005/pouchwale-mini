"use client";

import { useSyncExternalStore } from "react";
import { maxVariants, variantsOf, type Config } from "@/lib/catalog";

export type CartItem = Config & { key: string; artworkName?: string };
export type DemoOrder = {
  id: string; total: number; placedAt: string; items: CartItem[]; mobile: string;
  /** lets this browser send the order's artwork without signing in (none on the live site, which keeps no orders) */
  artworkPass?: string;
};

/**
 * Cart + demo orders kept in localStorage (staging prototype).
 * In Phase 5/8 orders live in PostgreSQL and the account page reads them from the server.
 */
type State = { items: CartItem[]; orders: DemoOrder[]; ready: boolean };

const CART_KEY = "pwm-cart";
const ORDERS_KEY = "pwm-orders";
const SERVER_STATE: State = { items: [], orders: [], ready: false };
let state: State | null = null;
const listeners = new Set<() => void>();

const read = <T,>(key: string): T[] => {
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
};
const getSnapshot = () => (state ??= { items: read<CartItem>(CART_KEY), orders: read<DemoOrder>(ORDERS_KEY), ready: true });
const subscribe = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };

function update(fn: (s: State) => Partial<State>) {
  const next = { ...getSnapshot(), ...fn(getSnapshot()) };
  state = next;
  localStorage.setItem(CART_KEY, JSON.stringify(next.items));
  localStorage.setItem(ORDERS_KEY, JSON.stringify(next.orders));
  listeners.forEach(l => l());
}

/** A unique id for a cart line. crypto.randomUUID only exists on https and localhost, so plain-http addresses
 *  (like opening the site by its LAN IP on a phone) need a fallback, or "Add to cart" silently fails there. */
const newKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const actions = {
  add: (c: Config, artworkName?: string) =>
    update(s => ({ items: [...s.items, { product: c.product, finish: c.finish, size: c.size, qty: c.qty, variants: variantsOf(c), artworkName, key: newKey() }] })),
  remove: (key: string) => update(s => ({ items: s.items.filter(i => i.key !== key) })),
  /** drop lines whose quantity is no longer offered (Admin → Prices & sizes), and cut designs down to what the
   *  quantity allows now, so the cart can still be priced */
  keepQuantities: (quantities: number[], variantPcs: number) => {
    const fits = (i: CartItem) => quantities.includes(i.qty) && variantsOf(i) <= maxVariants(i.qty, variantPcs);
    if (getSnapshot().items.every(fits)) return;
    update(s => ({ items: s.items.filter(i => quantities.includes(i.qty)).map(i => ({ ...i, variants: Math.min(variantsOf(i), maxVariants(i.qty, variantPcs)) })) }));
  },
  clear: () => update(() => ({ items: [] })),
  saveOrder: (o: DemoOrder) => update(s => ({ orders: [o, ...s.orders] })),
};

export function useCart() {
  const s = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_STATE);
  return { ...s, ...actions };
}
