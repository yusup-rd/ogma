/** Production CSS minification can rewrite milliseconds as seconds. */
export const motionDuration = (element: Element, token: "--motion-panel") => {
  const value = getComputedStyle(element).getPropertyValue(token).trim();
  const amount = Number.parseFloat(value);
  return Number.isFinite(amount)
    ? amount * (value.endsWith("ms") ? 1 : 1000)
    : 0;
};
