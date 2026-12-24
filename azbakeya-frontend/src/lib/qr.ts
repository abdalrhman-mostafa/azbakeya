import qrcode from "qrcode-generator";

/**
 * The QR a shop prints.
 *
 * A bookstore's page is the thing it puts on a sticker by the till and on a flyer, so the code has to
 * be generated here rather than fetched from some other service: it is the shop's own address, drawn
 * from the shop's own page, and nothing leaves the site to make it.
 *
 * The error-correction level is M: enough damage tolerance for a printed sticker that gets scuffed,
 * without the density that makes a code hard to scan from a phone at arm's length.
 */
export function qrSvg(text: string, cellSize = 8, margin = 2): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  // Scalable: the SVG fills whatever box it is put in, so the same code serves the page and the
  // download without being re-encoded at two sizes.
  return qr.createSvgTag({ cellSize, margin, scalable: true });
}

/** The modules per side, which is what a caller needs to size a quiet zone around the code. */
export function qrModuleCount(text: string): number {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.getModuleCount();
}
