import type { Metadata } from "next";
import { FavoritesClient } from "@/components/FavoritesClient";
import { liveFavoriteBooks } from "@/lib/live";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Favorites",
  description: "Books you saved for later.",
};

export default async function FavoritesPage() {
  const books = await liveFavoriteBooks();

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Favorites</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Saved copies stay here with their price and location. Contact the seller
        directly when you are ready.
      </p>
      <div className="mt-6">
        <FavoritesClient books={books} />
      </div>
    </div>
  );
}
