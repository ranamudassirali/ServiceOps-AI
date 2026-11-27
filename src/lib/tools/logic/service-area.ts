import type { AddressInput } from "@/lib/validation/address";
import type { ServiceAreaConfig } from "@/types/database";

const DALLAS_CENTER = { lat: 32.7767, lng: -96.797 };

function haversineMiles(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function defaultTexasComfortServiceArea(): ServiceAreaConfig {
  return {
    center: DALLAS_CENTER,
    radiusMiles: 45,
    coveredZipPrefixes: ["752", "750", "751", "760", "761", "762"],
  };
}

export function validateServiceAreaPure(
  address: AddressInput,
  area: ServiceAreaConfig,
): { inArea: boolean; reason?: string } {
  const zipPrefix = address.postalCode.slice(0, 3);
  if (area.coveredZipPrefixes.includes(zipPrefix)) {
    return { inArea: true };
  }

  if (address.latitude != null && address.longitude != null) {
    const miles = haversineMiles(area.center, {
      lat: address.latitude,
      lng: address.longitude,
    });
    if (miles <= area.radiusMiles) {
      return { inArea: true };
    }
    return {
      inArea: false,
      reason: `Address is ${miles.toFixed(1)} miles outside the ${area.radiusMiles}-mile service radius.`,
    };
  }

  return {
    inArea: false,
    reason: "Postal code not in Dallas–Fort Worth coverage and no coordinates provided.",
  };
}