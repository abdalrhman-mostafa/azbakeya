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

/**
 * A district's name as a page prints it.
 *
 * The catalogue stores the administrative name, "قسم عين شمس", because that is what the list it was
 * imported from calls it. On a card or a row the word is noise: a reader scanning prices wants the
 * place, not the police district. The stored value is untouched; only the printed one loses the
 * prefix, so a filter, a link or a saved address still matches what the API holds.
 */
function printedDistrictName(nameAr: string | undefined): string | undefined {
  return nameAr?.replace(/^قسم\s+/, "");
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
      nameAr: printedDistrictName(item.nameAr),
      governorateId: item.governorateId,
    })),
  };
}

/**
 * The Arabic name of every place the API stores, and a function that looks one up. The storefront and
 * the seller profile both need it, and a second copy of this mapping is how two pages start calling
 * the same district by different names.
 */
export async function arabicPlaceNames(): Promise<{
  names: Map<string, string>;
  place: (name: string | null | undefined) => string | null;
}> {
  const places = await liveLocations();
  const names = new Map<string, string>();
  for (const district of places.districts) names.set(district.name, district.nameAr || district.name);
  for (const governorate of places.governorates) names.set(governorate.name, governorate.nameAr || governorate.name);
  return {
    names,
    place: (name) => (name ? (names.get(name) ?? name) : null),
  };
}
