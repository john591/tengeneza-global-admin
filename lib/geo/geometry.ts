import type { GeoBoundaryFeature } from "@/lib/geo/boundaries";

export type Coordinate = { latitude: number; longitude: number };
type RingCentroid = Coordinate & { area: number };

function isPosition(value: unknown): value is number[] {
  return Array.isArray(value) && value.length >= 2 &&
    typeof value[0] === "number" && Number.isFinite(value[0]) &&
    typeof value[1] === "number" && Number.isFinite(value[1]);
}

function centroidOfRing(value: unknown): RingCentroid | null {
  if (!Array.isArray(value)) return null;
  const positions = value.filter(isPosition);
  if (positions.length < 3) return null;

  const unwrapped: [number, number][] = [];
  for (const position of positions) {
    let longitude = position[0];
    const reference = unwrapped.at(-1)?.[0] ?? longitude;
    while (longitude - reference > 180) longitude -= 360;
    while (longitude - reference < -180) longitude += 360;
    unwrapped.push([longitude, position[1]]);
  }

  let twiceArea = 0;
  let longitudeSum = 0;
  let latitudeSum = 0;
  for (let index = 0; index < unwrapped.length; index += 1) {
    const [longitude, latitude] = unwrapped[index];
    const [nextLongitude, nextLatitude] = unwrapped[(index + 1) % unwrapped.length];
    const cross = longitude * nextLatitude - nextLongitude * latitude;
    twiceArea += cross;
    longitudeSum += (longitude + nextLongitude) * cross;
    latitudeSum += (latitude + nextLatitude) * cross;
  }

  const area = Math.abs(twiceArea) / 2;
  if (area > 0.0000001) {
    const longitude = longitudeSum / (3 * twiceArea);
    const latitude = latitudeSum / (3 * twiceArea);
    return {
      latitude,
      longitude: ((longitude + 540) % 360) - 180,
      area,
    };
  }

  return {
    latitude: positions.reduce((sum, position) => sum + position[1], 0) / positions.length,
    longitude: positions.reduce((sum, position) => sum + position[0], 0) / positions.length,
    area: 0,
  };
}

function outerRings(feature: GeoBoundaryFeature): unknown[] {
  const geometry = feature.geometry;
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates[0]];
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as unknown[]).flatMap((polygon) =>
      Array.isArray(polygon) ? [polygon[0]] : []
    );
  }
  return [];
}

export function centroidOfFeature(feature: GeoBoundaryFeature): RingCentroid | null {
  const parts = outerRings(feature)
    .map(centroidOfRing)
    .filter((part): part is RingCentroid => part !== null);
  if (parts.length === 0) return null;

  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  if (totalArea === 0) {
    return {
      latitude: parts.reduce((sum, part) => sum + part.latitude, 0) / parts.length,
      longitude: parts.reduce((sum, part) => sum + part.longitude, 0) / parts.length,
      area: 0,
    };
  }
  return {
    latitude: parts.reduce((sum, part) => sum + part.latitude * part.area, 0) / totalArea,
    longitude: parts.reduce((sum, part) => sum + part.longitude * part.area, 0) / totalArea,
    area: totalArea,
  };
}

export function centroidOfFeatures(features: GeoBoundaryFeature[]): Coordinate | null {
  const parts = features
    .map(centroidOfFeature)
    .filter((part): part is RingCentroid => part !== null);
  if (parts.length === 0) return null;
  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  if (totalArea === 0) {
    return {
      latitude: parts.reduce((sum, part) => sum + part.latitude, 0) / parts.length,
      longitude: parts.reduce((sum, part) => sum + part.longitude, 0) / parts.length,
    };
  }
  return {
    latitude: parts.reduce((sum, part) => sum + part.latitude * part.area, 0) / totalArea,
    longitude: parts.reduce((sum, part) => sum + part.longitude * part.area, 0) / totalArea,
  };
}

export function roundCoordinate(value: number) {
  return Number(value.toFixed(6));
}


type Ring = [number, number][];

function polygonsOf(geometry: GeoBoundaryFeature["geometry"]): Ring[][] {
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  const toRing = (value: unknown): Ring =>
    Array.isArray(value) ? value.filter(isPosition).map((position) => [position[0], position[1]] as [number, number]) : [];
  const toPolygon = (value: unknown): Ring[] =>
    Array.isArray(value) ? value.map(toRing).filter((ring) => ring.length >= 3) : [];
  if (geometry.type === "Polygon") return [toPolygon(geometry.coordinates)].filter((polygon) => polygon.length > 0);
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as unknown[]).map(toPolygon).filter((polygon) => polygon.length > 0);
  }
  return [];
}

function ringContains(ring: Ring, longitude: number, latitude: number) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > latitude) !== (y2 > latitude) && longitude < ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1) {
      inside = !inside;
    }
  }
  return inside;
}

/** True when the point lies inside the polygon (outer ring, outside its holes). */
export function geometryContains(geometry: GeoBoundaryFeature["geometry"], point: Coordinate) {
  return polygonsOf(geometry).some(([outer, ...holes]) =>
    ringContains(outer, point.longitude, point.latitude) &&
    !holes.some((hole) => ringContains(hole, point.longitude, point.latitude))
  );
}

function distanceKm(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Finds the parent area of a point: the area whose polygon contains it, or,
 * when none does (centroid of a concave shape, coastline simplification),
 * the area with the nearest centre.
 */
export function findParentArea<T extends { geometry: GeoBoundaryFeature["geometry"] | null; center: Coordinate | null }>(
  point: Coordinate,
  areas: T[]
): T | null {
  const container = areas.find((area) => area.geometry && geometryContains(area.geometry, point));
  if (container) return container;
  let nearest: T | null = null;
  let best = Number.POSITIVE_INFINITY;
  for (const area of areas) {
    if (!area.center) continue;
    const distance = distanceKm(point, area.center);
    if (distance < best) {
      best = distance;
      nearest = area;
    }
  }
  return nearest;
}
