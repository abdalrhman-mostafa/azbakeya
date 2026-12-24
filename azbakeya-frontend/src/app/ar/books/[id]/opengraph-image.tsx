import { ImageResponse } from "next/og";
import { liveListing } from "@/lib/live";
import { listingCard, OG_SIZE } from "@/lib/og-card";

/** The card for one Arabic listing, in the Arabic fonts and reading right to left. */
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "كتاب مستعمل معروض على أزبكية";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const book = await liveListing(id);
  if (!book) {
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#f1e9db",
            color: "#241a13",
            fontSize: 46,
          }}
        >
          أزبكية
        </div>
      ),
      OG_SIZE,
    );
  }
  return listingCard(book, "ar");
}
