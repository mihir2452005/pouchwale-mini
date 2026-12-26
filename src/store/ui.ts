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
export const isCartOpen = () => cartOpen;
export const openCart = () => setCartOpen(true);
export const closeCart = () => setCartOpen(false);

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const useCartOpen = () => useSyncExternalStore(subscribe, () => cartOpen, () => false);

/** Whether the full-screen checkout panel is open. Checkout is not a slide: it opens over the page from the cart or the account icon. */
let checkoutOpen = false;
const checkoutListeners = new Set<() => void>();

export function setCheckoutOpen(open: boolean) {
  if (checkoutOpen === open) return;
  checkoutOpen = open;
  checkoutListeners.forEach(l => l());
}
export const openCheckout = () => setCheckoutOpen(true);
export const isCheckoutOpen = () => checkoutOpen;
export const closeCheckout = () => setCheckoutOpen(false);

const subscribeCheckout = (l: () => void) => { checkoutListeners.add(l); return () => { checkoutListeners.delete(l); }; };

export const useCheckoutOpen = () => useSyncExternalStore(subscribeCheckout, () => checkoutOpen, () => false);
