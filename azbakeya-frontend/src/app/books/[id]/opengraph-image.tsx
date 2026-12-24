import { ImageResponse } from "next/og";
import { liveListing } from "@/lib/live";
import { listingCard, OG_SIZE } from "@/lib/og-card";

/**
 * The card for one English listing. The page's own metadata points at this route, so a link to a
 * book that is shared in a group shows the cover, the title, the price and the condition instead of
 * a grey rectangle.
 */
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "A second-hand book listed on Azbakeya";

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
          Azbakeya
        </div>
      ),
      OG_SIZE,
    );
  }
  return listingCard(book, "en");
}
