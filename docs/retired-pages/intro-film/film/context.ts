import { createContext, useContext, type RefObject } from "react";
import type { Kit } from "./kit";

export type Quality = "high" | "mid" | "low";
export type Film = { clock: RefObject<number>; kit: Kit; quality: Quality };
export const FilmCtx = createContext<Film | null>(null);
export const useFilm = () => useContext(FilmCtx)!;

/** which factory area a component belongs to, so it can skip its work while that area is off screen */
export const AreaCtx = createContext(0);
export const useArea = () => useContext(AreaCtx);
