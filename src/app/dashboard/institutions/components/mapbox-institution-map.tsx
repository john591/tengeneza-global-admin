"use client";

import type { Map as MapboxMap } from "mapbox-gl/esm";
import type { GeoJSONSource } from "mapbox-gl/esm";
import { useEffect, useMemo, useRef, useState } from "react";

type InstitutionMarker = {
  id: string;
  name: string;
  countryName: string;
  latitude: number;
  longitude: number;
  locationSource: "exact" | "commune" | "province" | "country";
};

type CoverageArea = {
  id: string;
  name: string;
  countryName: string;
  kind: "province" | "commune";
  geometry: unknown;
};

type Position = [number, number];
type PolygonGeometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

function normalizeGeometry(value: unknown): PolygonGeometry | null {
  let geometry = value;
  if (typeof geometry === "string") {
    try {
      geometry = JSON.parse(geometry);
    } catch {
      return null;
    }
  }
  if (!geometry || typeof geometry !== "object") return null;
  const candidate = geometry as { type?: unknown; coordinates?: unknown };
  const isPosition = (point: unknown): point is Position =>
    Array.isArray(point) && point.length >= 2 &&
    typeof point[0] === "number" && Number.isFinite(point[0]) &&
    typeof point[1] === "number" && Number.isFinite(point[1]);
  if (candidate.type === "Polygon" && Array.isArray(candidate.coordinates)) {
    const coordinates = candidate.coordinates.filter((ring): ring is Position[] =>
      Array.isArray(ring) && ring.every(isPosition)
    );
    return coordinates.length ? { type: "Polygon", coordinates } : null;
  }
  if (candidate.type === "MultiPolygon" && Array.isArray(candidate.coordinates)) {
    const coordinates = candidate.coordinates.map((polygon) =>
      Array.isArray(polygon)
        ? polygon.filter((ring): ring is Position[] => Array.isArray(ring) && ring.every(isPosition))
        : []
    ).filter((polygon) => polygon.length > 0);
    return coordinates.length ? { type: "MultiPolygon", coordinates } : null;
  }
  return null;
}

export default function MapboxInstitutionMap({
  accessToken,
  institutions,
  coverage,
}: {
  accessToken: string;
  institutions: InstitutionMarker[];
  coverage: CoverageArea[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const coverageData = useMemo(() => {
    const seen = new Set<string>();
    return {
      type: "FeatureCollection" as const,
      features: coverage.flatMap((area) => {
        if (seen.has(area.id)) return [];
        seen.add(area.id);
        const geometry = normalizeGeometry(area.geometry);
        if (!geometry) return [];
        return [{
          type: "Feature" as const,
          id: area.id,
          properties: {
            name: area.name,
            countryName: area.countryName,
            kind: area.kind,
          },
          geometry,
        }];
      }),
    };
  }, [coverage]);

  useEffect(() => {
    if (!accessToken || !containerRef.current) return;
    let cancelled = false;
    let mapInstance: MapboxMap | null = null;
    setMap(null);
    setReady(false);
    setError("");

    async function initializeMap() {
      try {
        const mapboxgl = await import("mapbox-gl/esm");
        if (cancelled || !containerRef.current) return;
        if (!mapboxgl.supported()) {
          setError("Mapbox requires WebGL. Enable hardware acceleration in your browser and reload the page.");
          return;
        }

        const createdMap = new mapboxgl.Map({
          accessToken,
          container: containerRef.current,
          style: "mapbox://styles/mapbox/standard",
          center: [20, 0],
          zoom: 1.2,
          attributionControl: true,
        });
        mapInstance = createdMap;
        createdMap.addControl(new mapboxgl.NavigationControl(), "top-right");

        createdMap.once("load", () => {
          if (cancelled) return;
          createdMap.resize();
          setMap(createdMap);
          setReady(true);
        });
        createdMap.on("error", (event) => {
          if (!cancelled && event.error) setError(event.error.message);
        });
      } catch {
        if (!cancelled) setError("Mapbox could not be loaded in this browser.");
      }
    }

    void initializeMap();
    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, [accessToken]);

  useEffect(() => {
    if (!map || !ready) return;
    let cancelled = false;

    const ensureCoverageLayers = () => {
      if (cancelled) return;

      try {
        // Mapbox temporarily clears its Style while a style is loading or
        // being replaced. getSource/getLayer dereference that Style internally,
        // so only access them after the style reports itself ready.
        if (!map.isStyleLoaded() || !map.getStyle()) return;

        const source = map.getSource("institution-coverage") as GeoJSONSource | undefined;
        if (source) {
          source.setData(coverageData as never);
        } else {
          map.addSource("institution-coverage", {
            type: "geojson",
            data: coverageData as never,
          });
        }

        if (!map.getLayer("institution-coverage-fill")) {
          map.addLayer({
            id: "institution-coverage-fill",
            type: "fill",
            source: "institution-coverage",
            paint: {
              "fill-color": ["match", ["get", "kind"], "commune", "#F2B705", "#00A86B"],
              "fill-opacity": ["match", ["get", "kind"], "commune", 0.9, 0.82],
              "fill-outline-color": ["match", ["get", "kind"], "commune", "#805D00", "#005C3B"],
            },
          });
        }
        if (!map.getLayer("institution-coverage-outline")) {
          map.addLayer({
            id: "institution-coverage-outline",
            type: "line",
            source: "institution-coverage",
            paint: {
              "line-color": ["match", ["get", "kind"], "commune", "#704D00", "#004D32"],
              "line-width": ["interpolate", ["linear"], ["zoom"], 0, 1.1, 5, 2.1, 9, 2.8],
              "line-opacity": 0.95,
            },
          });
        }
      } catch {
        // A style can be replaced between its readiness check and a Mapbox
        // operation. Its next style.load event retries source/layer setup.
      }
    };

    map.on("style.load", ensureCoverageLayers);
    ensureCoverageLayers();

    return () => {
      cancelled = true;
      map.off("style.load", ensureCoverageLayers);
    };
  }, [coverageData, map, ready]);

  useEffect(() => {
    if (!map || !ready) return;
    const currentMap = map;
    let cancelled = false;
    let markersAdded = false;
    const markers: { remove: () => void }[] = [];
    const normalizedInstitutions = institutions.map((institution) => ({
      ...institution,
      latitude: Number(institution.latitude),
      longitude: Number(institution.longitude),
    }));
    const validInstitutions = normalizedInstitutions.filter((institution) =>
      Number.isFinite(institution.latitude) &&
      Number.isFinite(institution.longitude) &&
      institution.latitude >= -90 && institution.latitude <= 90 &&
      institution.longitude >= -180 && institution.longitude <= 180
    );
    const invalidCount = institutions.length - validInstitutions.length;

    async function updateMarkers() {
      if (cancelled || markersAdded) return;
      try {
        const mapboxgl = await import("mapbox-gl/esm");
        if (cancelled || !currentMap.isStyleLoaded() || !currentMap.getContainer().isConnected) return;
        markersAdded = true;
        const bounds = new mapboxgl.LngLatBounds();
        const failedMarkers: string[] = [];
        for (const institution of validInstitutions) {
          try {
            const element = document.createElement("button");
            element.type = "button";
            element.setAttribute(
              "aria-label",
              `${institution.name}, ${institution.countryName}`
            );
            element.title = `${institution.name} · ${institution.latitude}, ${institution.longitude}`;
            element.style.cssText = [
              "width:20px",
              "height:20px",
              "border:3px solid white",
              "border-radius:50%",
              "background:#00A86B",
              "box-shadow:0 2px 8px rgba(15,23,42,.55)",
              "cursor:pointer",
            ].join(";");

            const popupContent = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = institution.name;
            const country = document.createElement("div");
            country.textContent = institution.countryName;
            const coordinates = document.createElement("div");
            coordinates.textContent = `${institution.latitude}, ${institution.longitude}`;
            const accuracy = document.createElement("div");
            accuracy.textContent = institution.locationSource === "exact"
              ? "Exact saved location"
              : `Approximate ${institution.locationSource} center`;
            accuracy.style.cssText = institution.locationSource === "exact"
              ? "color:#047857;font-weight:600"
              : "color:#0369a1;font-weight:600";
            popupContent.append(title, country, accuracy, coordinates);
            const link = document.createElement("a");
            link.href = `/dashboard/institutions/${encodeURIComponent(institution.id)}`;
            link.textContent = "View institution";
            link.className = "mt-2 inline-block font-medium text-teal-700 underline";
            popupContent.append(link);

            const marker = new mapboxgl.Marker({ element, anchor: "center" })
              .setLngLat([institution.longitude, institution.latitude])
              .setPopup(new mapboxgl.Popup({ offset: 14 }).setDOMContent(popupContent))
              .addTo(currentMap);
            markers.push(marker);
            bounds.extend([institution.longitude, institution.latitude]);
          } catch (markerError) {
            const reason = markerError instanceof Error ? markerError.message : String(markerError);
            failedMarkers.push(`${institution.name}: ${reason}`);
          }
        }

        if (validInstitutions.length === 1 && markers.length === 1) {
          currentMap.setCenter([validInstitutions[0].longitude, validInstitutions[0].latitude]);
          currentMap.setZoom(5);
        } else if (markers.length > 1) {
          currentMap.fitBounds(bounds, { padding: 64, maxZoom: 6, duration: 0 });
        }

        if (failedMarkers.length) {
          setError(`Could not place ${failedMarkers.length} institution marker(s). ${failedMarkers[0]}`);
        } else if (invalidCount > 0) {
          setError(`Skipped ${invalidCount} institution(s) with invalid coordinates. Latitude must be between -90 and 90 and longitude between -180 and 180.`);
        } else {
          setError("");
        }
      } catch (markerError) {
        if (!cancelled) {
          const reason = markerError instanceof Error ? markerError.message : String(markerError);
          setError(`Mapbox could not create institution markers: ${reason}`);
        }
      }
    }

    currentMap.on("style.load", updateMarkers);
    void updateMarkers();
    return () => {
      cancelled = true;
      currentMap.off("style.load", updateMarkers);
      markers.forEach((marker) => marker.remove());
    };
  }, [institutions, map, ready]);

  if (!accessToken) {
    return (
      <div className="flex aspect-[16/9] w-full items-center justify-center rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
        Mapbox is not configured. Add <code className="mx-1 rounded bg-white px-1.5 py-0.5">NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN</code> to the environment and redeploy.
      </div>
    );
  }

  return (
    <div className="relative h-[600px] w-full overflow-hidden rounded-xl border border-slate-200 bg-[#e8f2f3]">
      <div ref={containerRef} role="region" aria-label="Map of institution locations" className="h-full w-full" />
      {coverage.length > 0 && (
        <div className="absolute bottom-4 left-4 z-10 flex flex-wrap gap-3 rounded-lg bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow">
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#00A86B]" />Assigned province</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#FACC15]" />Assigned commune / subdivision</span>
        </div>
      )}
      {!ready && !error && (
        <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 text-sm text-slate-700">
          Loading Mapbox map...
        </div>
      )}
      {error && (
        <div role="alert" className="absolute inset-x-4 top-4 z-20 rounded-lg border border-red-200 bg-white/95 p-3 text-sm text-red-800 shadow">
          Mapbox map error: {error}
        </div>
      )}
    </div>
  );
}
