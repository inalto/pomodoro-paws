// What kind of device the app runs on, where the answer changes what the app offers.

/** Phones and tablets: no floating window, and apps are updated by the stores. */
export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return true;
  // iPadOS presents itself as a Mac; a real Mac has no touch points.
  return /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}
