import { createStore } from "@/lib/image/sessionStore";
import type { Rect } from "./engine/core";

/** The viewer's current zoom as a percentage of actual size (for the zoom menu). */
export const shownZoom = createStore(100);

/** Things outside the viewer can ask it to do; it fills these in while it's on screen. */
export const viewerBus: {
  scrollToPage: (position: number, smooth?: boolean) => void;
  /** Brings a box on a page (in the page's shown coordinates, points) into view. */
  reveal: (position: number, rect: Rect) => void;
  zoomBy: (factor: number) => void;
} = {
  scrollToPage: () => {},
  reveal: () => {},
  zoomBy: () => {},
};
