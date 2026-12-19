"use client";

import { useSyncExternalStore } from "react";

/** Whether the slide-in cart is open. Lives outside React so any button on any page can open it. */
let cartOpen = false;
const listeners = new Set<() => void>();

export function setCartOpen(open: boolean) {
  if (cartOpen === open) return;
  cartOpen = open;
  listeners.forEach(l => l());
}
export const openCart = () => setCartOpen(true);
export const closeCart = () => setCartOpen(false);

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const useCartOpen = () => useSyncExternalStore(subscribe, () => cartOpen, () => false);
