import { StoreManager } from "@/components/StoreManager";
import type { Locations } from "@/lib/live-locations";

export const dynamic = "force-dynamic";

/** A store with one branch, so the manager can be looked at without a bookstore account. */
const locations: Locations = {
  governorates: [
    { id: 1, name: "القاهرة" },
    { id: 2, name: "الجيزة" },
  ],
  districts: [
    { id: 11, name: "مدينة نصر", governorateId: 1 },
    { id: 12, name: "مصر الجديدة", governorateId: 1 },
    { id: 21, name: "الدقي", governorateId: 2 },
  ],
};

export default function PreviewStoreManager() {
  return (
    <div className="mx-auto max-w-[900px] px-4 py-10">
      <h1 className="font-display text-[26px] font-semibold text-brown">بيانات المتجر</h1>
      <div className="mt-6">
        <StoreManager
          storeName="مكتبة الأزبكية"
          bio="مكتبة صغيرة في وسط القاهرة تبيع الكتب المستعملة والقديمة."
          contact="+201223608091"
          branches={[
            {
              id: "b1",
              storeUserId: "preview",
              label: "الفرع الرئيسي",
              streetAddress: "شارع الأزبكية",
              districtId: 11,
              lat: null,
              lng: null,
              phone: "+201223608091",
              workingHours: null,
              directions: "من ميدان العتبة، امشِ في شارع الأزبكية دقيقتين، والمحل على اليمين قبل المسجد.",
            },
          ]}
          locations={locations}
          activeListings={7}
        />
      </div>
    </div>
  );
}
