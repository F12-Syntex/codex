import { spaceActivates } from "@/lib/shortcuts";

/** `:focus-visible` turns true on the very key press, so a button that was only clicked is told apart here. */
let clicked = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => { clicked = true; }, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key.startsWith("Arrow")) clicked = false; }, true);
}

/** Space presses this control: the keyboard brought the focus here. */
export const spacePresses = (target: EventTarget | null): boolean => !clicked && spaceActivates(target);
