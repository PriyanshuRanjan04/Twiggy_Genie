export interface Coordinates {
  lat: number;
  lng: number;
}

export interface EtaResult {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number | null;
  distanceKm: number | null;
  travelIncluded: boolean;
  note?: string;
}

const EARTH_RADIUS_KM = 6371;
const DEFAULT_DELIVERY_SPEED_KMH = 25;

/**
 * Calculates great-circle distance in kilometers between two lat/lng points.
 */
export function haversineDistanceKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_KM * c;
}

/**
 * Parses explicit "lat, lng" coordinates if stored directly in a user's address string.
 * Returns null when the address does not contain coordinates.
 */
export function parseCoordinatesFromAddress(address?: string | null): Coordinates | null {
  if (!address) return null;
  const match = address.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/**
 * Estimates delivery ETA = average prepMinutes + travel time at 25 km/h.
 * If userCoords is missing, travel time is skipped and documented in `note`.
 */
export function computeEta(
  avgPrepMinutes: number,
  restaurantCoords: Coordinates,
  userCoords?: Coordinates | null,
  speedKmh: number = DEFAULT_DELIVERY_SPEED_KMH,
): EtaResult {
  const prepMinutes = Math.max(0, Math.round(avgPrepMinutes));

  if (!userCoords) {
    return {
      etaMinutes: prepMinutes,
      prepMinutes,
      travelMinutes: null,
      distanceKm: null,
      travelIncluded: false,
      note: "User address has no lat/lng coordinates stored; travel time component skipped.",
    };
  }

  const distanceKm = haversineDistanceKm(restaurantCoords, userCoords);
  const travelMinutes = Math.max(1, Math.ceil((distanceKm / speedKmh) * 60));

  return {
    etaMinutes: prepMinutes + travelMinutes,
    prepMinutes,
    travelMinutes,
    distanceKm: Number(distanceKm.toFixed(2)),
    travelIncluded: true,
  };
}
