export function BookCardSkeleton() {
  return (
    <div className="rounded-none bg-white p-3.5 border border-rule">
      <div className="animate-pulse">
        <div className="mx-3 mt-3 aspect-3/4 rounded-none bg-oatmeal" />
        <div className="mt-4 h-4 w-4/5 rounded-none bg-oatmeal" />
        <div className="mt-2 h-3 w-2/5 rounded-none bg-oatmeal" />
        <div className="mt-3 flex gap-1.5">
          <div className="h-5 w-16 rounded-none bg-oatmeal" />
          <div className="h-5 w-20 rounded-none bg-oatmeal" />
        </div>
        <div className="mt-3 h-4 w-24 rounded-none bg-oatmeal" />
        <div className="mt-3 h-3 w-3/5 rounded-none bg-oatmeal" />
      </div>
    </div>
  );
}

export function BookGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => (
        <BookCardSkeleton key={index} />
      ))}
    </div>
  );
}
