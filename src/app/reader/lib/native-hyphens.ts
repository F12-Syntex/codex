let supported: boolean | null = null;

/** Whether the engine can hyphenate English itself (`hyphens: auto`). It accepts the property
 *  everywhere, but ships no dictionary for it on Windows and Linux, so this lays out a word. */
export function hasNativeHyphens(): boolean {
  if (supported !== null) return supported;
  if (typeof document === "undefined" || !document.body) return false;
  const el = document.createElement("div");
  el.lang = "en";
  el.textContent = "representation";
  el.style.cssText = "position:absolute;visibility:hidden;width:4em;font:16px/20px serif;letter-spacing:0;hyphens:auto";
  document.body.appendChild(el);
  supported = el.offsetHeight > 20;
  el.remove();
  return supported;
}
