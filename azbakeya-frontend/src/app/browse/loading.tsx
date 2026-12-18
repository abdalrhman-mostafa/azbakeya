import { BookGridSkeleton } from "@/components/Skeletons";

export default function BrowseLoading() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <div className="h-9 w-56 animate-pulse rounded-none bg-oatmeal" />
      <div className="mt-3 h-4 w-96 max-w-full animate-pulse rounded-none bg-oatmeal" />
      <div className="mt-6 h-12 max-w-2xl animate-pulse rounded-none bg-oatmeal" />
      <div className="mt-6 grid gap-6 lg:grid-cols-[264px_1fr] lg:gap-8">
        <div className="hidden h-96 animate-pulse rounded-none bg-white border border-rule lg:block" />
        <BookGridSkeleton count={6} />
      </div>
    </div>
  );
}
