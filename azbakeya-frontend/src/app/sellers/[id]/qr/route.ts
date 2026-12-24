import type { NextRequest } from "next/server";
import sharp from "sharp";
import { liveSeller } from "@/lib/live";
import { qrSvg } from "@/lib/qr";
import { SITE_URL } from "@/lib/seo";
import { localePath, type Locale } from "@/lib/i18n/locales";

/**
 * The shop's QR as a file it can print.
 *
 * PNG rather than SVG because the person downloading it is standing at a printer or a phone, not in
 * an editor: a raster at 1024px prints cleanly at sticker size and opens anywhere. The address comes
 * from the same helper the page uses, so the code on the sticker and the link on the page cannot
 * drift apart, and tomorrow's locale change moves both at once.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller || seller.type !== "Bookstore") {
    return new Response("No such shop", { status: 404 });
  }

  const locale: Locale = request.nextUrl.searchParams.get("locale") === "en" ? "en" : "ar";
  const size = Math.min(2048, Math.max(256, Number(request.nextUrl.searchParams.get("size")) || 1024));
  // The same address the page prints: the shop's short one when it has it, the id when it does not.
  const path = seller.slug ? `/s/${seller.slug}` : `/sellers/${id}`;
  const address = `${SITE_URL}${localePath(locale, path)}`;

  const png = await sharp(Buffer.from(qrSvg(address, 8, 2))).resize(size, size).png().toBuffer();
  const filename = `${seller.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "shop"}-qr.png`;

  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "public, max-age=86400",
    },
  });
}
