import { useMediaQuery } from "../../shared/lib/useMediaQuery";

/** A touch screen (a phone or tablet without a mouse): the camera leads the scan boxes there (MASTER 19.4, after Step C). */
export function useTouchScreen(): boolean {
  return useMediaQuery("(pointer: coarse)");
}
