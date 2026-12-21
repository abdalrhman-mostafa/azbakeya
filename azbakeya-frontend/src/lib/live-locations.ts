import { apiGet } from "@/lib/api";

export interface LocationOption {
  id: number;
  name: string;
  /** The Arabic name the API stores alongside the English one. */
  nameAr?: string;
  governorateId?: number;
}

export interface Locations {
  governorates: LocationOption[];
  districts: LocationOption[];
}

/** The governorate and district lists the API actually stores, ids included. */
export async function liveLocations(): Promise<Locations> {
  const [governorates, districts] = await Promise.all([
    apiGet<{ items: { id: number; nameEn: string; nameAr?: string }[] }>(
      "/api/locations/governorates",
    ),
    apiGet<{ items: { id: number; nameEn: string; nameAr?: string; governorateId: number }[] }>(
      "/api/locations/districts",
    ),
  ]);

  return {
    governorates: (governorates?.items ?? []).map((item) => ({
      id: item.id,
      name: item.nameEn,
      nameAr: item.nameAr,
    })),
    districts: (districts?.items ?? []).map((item) => ({
      id: item.id,
      name: item.nameEn,
      nameAr: item.nameAr,
      governorateId: item.governorateId,
    })),
  };
}
