"use client";

import { useSyncExternalStore } from "react";
import { MAX_CART, variantsOf, type Config } from "@/lib/catalog";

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
type State = { items: CartItem[]; orders: DemoOrder[]; ready: boolean; /** lines were taken out because their quantity is no longer sold */ dropped?: boolean };

const CART_KEY = "pwm-cart";
const ORDERS_KEY = "pwm-orders";
const ATTEMPT_KEY = "pwm-attempt";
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
  // private browsing or a full storage can refuse to save: the cart still works for this visit
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(next.items));
    localStorage.setItem(ORDERS_KEY, JSON.stringify(next.orders));
  } catch {}
  listeners.forEach(l => l());
}

// the cart changed in another tab of this site: show the same cart here
if (typeof window !== "undefined") {
  window.addEventListener("storage", e => {
    if (e.key !== CART_KEY && e.key !== ORDERS_KEY) return;
    state = { items: read<CartItem>(CART_KEY), orders: read<DemoOrder>(ORDERS_KEY), ready: true };
    listeners.forEach(l => l());
  });
}

/** A unique id for a cart line. crypto.randomUUID only exists on https and localhost, so plain-http addresses
 *  (like opening the site by its LAN IP on a phone) need a fallback, or "Add to cart" silently fails there. */
const newKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * The number of this try to order. It stays the same, across reloads too, until an order from this cart went through, so our
 * server can tell "the same order again" (already paid: nobody is charged twice) from a customer who wants a second one.
 */
let attempt: string | null = null;
export function orderAttempt() {
  try { attempt = localStorage.getItem(ATTEMPT_KEY) ?? attempt; } catch {}
  attempt ??= newKey();
  try { localStorage.setItem(ATTEMPT_KEY, attempt); } catch {}
  return attempt;
}
function endAttempt() {
  attempt = null;
  try { localStorage.removeItem(ATTEMPT_KEY); } catch {}
}

const actions = {
  /** false: the cart is full (one order holds MAX_CART lines) */
  add: (c: Config, artworkName?: string) => {
    if (getSnapshot().items.length >= MAX_CART) return false;
    update(s => ({ dropped: false, items: [...s.items, { product: c.product, finish: c.finish, size: c.size, qty: c.qty, variants: variantsOf(c), artworkName, key: newKey() }] }));
    return true;
  },
  remove: (key: string) => update(s => ({ items: s.items.filter(i => i.key !== key) })),
  /** drop lines whose quantity is no longer offered (Admin → Prices & sizes), so the cart can still be priced */
  keepQuantities: (quantities: number[]) => {
    if (getSnapshot().items.every(i => quantities.includes(i.qty))) return;
    update(s => ({ dropped: true, items: s.items.filter(i => quantities.includes(i.qty)) }));
  },
  clear: () => { endAttempt(); update(() => ({ items: [], dropped: false })); },
  // the same order number again (a retried order the server matched to the first one) replaces its entry
  saveOrder: (o: DemoOrder) => update(s => ({ orders: [o, ...s.orders.filter(x => x.id !== o.id)] })),
};

export function useCart() {
  const s = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_STATE);
  return { ...s, ...actions };
}
