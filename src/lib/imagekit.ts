// ImageKit resizes and compresses a picture when its address asks for it, which keeps the monthly
// bandwidth low. Any other address (local file, another site) is returned as it is.
export function sized(src: string, width: number): string {
  if (!src.startsWith("https://ik.imagekit.io/") || /[?&]tr=/.test(src)) return src;
  return `${src}${src.includes("?") ? "&" : "?"}tr=w-${width},c-at_max`;
}
