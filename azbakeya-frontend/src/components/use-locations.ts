"use client";

import { useEffect, useState } from "react";
import { liveLocations, type Locations } from "@/lib/live-locations";

const EMPTY: Locations = { governorates: [], districts: [] };

/** The governorates and districts the API actually stores, for client-side pickers. */
export function useLocations(): { locations: Locations; ready: boolean } {
  const [locations, setLocations] = useState<Locations>(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    liveLocations().then((next) => {
      if (cancelled) return;
      setLocations(next);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return { locations, ready };
}

/** Every district of one governorate, by governorate name. */
export function districtsOf(locations: Locations, governorate: string) {
  const match = locations.governorates.find((item) => item.name === governorate);
  return match ? locations.districts.filter((d) => d.governorateId === match.id) : [];
}
