"use client";

import type { GeoJSONSource, Map as MapboxMap } from "mapbox-gl/esm";
import { useEffect, useMemo, useRef, useState } from "react";

type Position = [number, number];
type Geometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };
type MapArea = { code: string; name: string; geometry: unknown };

function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length >= 2 &&
    typeof value[0] === "number" && Number.isFinite(value[0]) &&
    typeof value[1] === "number" && Number.isFinite(value[1]);
}

function normalizeGeometry(value: unknown): Geometry | null {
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

function normalizeName(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase();
}

export default function WorldCountryMap({
  countryCode,
  countryName,
  countryLatitude,
  countryLongitude,
  features,
  subdivisionFeatures,
  institutionProvinceCodes,
  institutionProvinceNames,
}: {
  countryCode: string;
  countryName: string;
  countryLatitude: number | null;
  countryLongitude: number | null;
  features: MapArea[];
  subdivisionFeatures: MapArea[];
  institutionProvinceCodes: string[];
  institutionProvinceNames: string[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";
  const countryCodeNormalized = countryCode.trim().toUpperCase();
  const institutionCodes = useMemo(
    () => new Set(institutionProvinceCodes.map((code) => code.trim().toLowerCase())),
    [institutionProvinceCodes]
  );
  const institutionNames = useMemo(
    () => new Set(institutionProvinceNames.map(normalizeName)),
    [institutionProvinceNames]
  );
  const divisions = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: features.flatMap((feature) => {
      const geometry = normalizeGeometry(feature.geometry);
      if (!geometry) return [];
      const hasInstitution = institutionCodes.has(feature.code.trim().toLowerCase()) ||
        institutionNames.has(normalizeName(feature.name));
      return [{
        type: "Feature" as const,
        id: feature.code,
        properties: { name: feature.name, hasInstitution },
        geometry,
      }];
    }),
  }), [features, institutionCodes, institutionNames]);
  const subdivisionDivisions = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: subdivisionFeatures.flatMap((feature) => {
      const geometry = normalizeGeometry(feature.geometry);
      if (!geometry) return [];
      return [{
        type: "Feature" as const,
        id: feature.code,
        properties: { name: feature.name },
        geometry,
      }];
    }),
  }), [subdivisionFeatures]);

  useEffect(() => {
    if (!accessToken || !containerRef.current) return;
    let cancelled = false;
    let mapInstance: MapboxMap | null = null;
    setMap(null);
    setError("");

    async function initializeMap() {
      try {
        const mapboxgl = await import("mapbox-gl/esm");
        if (cancelled || !containerRef.current) return;
        if (!mapboxgl.supported()) {
          setError("Mapbox requires WebGL. Enable hardware acceleration in your browser and reload the page.");
          return;
        }

        mapInstance = new mapboxgl.Map({
          accessToken,
          container: containerRef.current,
          style: "mapbox://styles/mapbox/standard",
          projection: "globe",
          center: [countryLongitude ?? 0, countryLatitude ?? 20],
          zoom: 0.8,
          attributionControl: true,
        });
        mapInstance.addControl(new mapboxgl.NavigationControl(), "top-right");
        mapInstance.once("load", () => {
          if (cancelled || !mapInstance) return;
          mapInstance.resize();
          setMap(mapInstance);
        });
        mapInstance.on("error", (event) => {
          if (!cancelled && event.error) setError(event.error.message);
        });
      } catch (mapError) {
        if (!cancelled) {
          setError(mapError instanceof Error ? mapError.message : "Could not load world country boundaries.");
        }
      }
    }

    void initializeMap();
    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, [accessToken, retry]);

  useEffect(() => {
    if (!map || !map.isStyleLoaded()) return;

    try {
      if (!map.getSource("world-countries")) {
        map.addSource("world-countries", {
          type: "vector",
          url: "mapbox://mapbox.country-boundaries-v1",
        });
      }
      if (!map.getLayer("world-country-fill")) {
        map.addLayer({
          id: "world-country-fill",
          type: "fill",
          source: "world-countries",
          "source-layer": "country_boundaries",
          slot: "middle",
          paint: {
            "fill-color": [
              "case",
              ["==", ["get", "iso_3166_1"], countryCodeNormalized],
              "#B9E8CC",
              "#E8EEEC",
            ],
            "fill-opacity": 0.88,
            "fill-outline-color": "#9AADA5",
          },
          filter: ["==", ["get", "disputed"], "false"],
        });
      } else {
        map.setPaintProperty("world-country-fill", "fill-color", [
          "case",
          ["==", ["get", "iso_3166_1"], countryCodeNormalized],
          "#B9E8CC",
          "#E8EEEC",
        ]);
      }

      const divisionSource = map.getSource("selected-country-divisions") as GeoJSONSource | undefined;
      if (divisionSource) {
        divisionSource.setData(divisions as never);
      } else {
        map.addSource("selected-country-divisions", {
          type: "geojson",
          data: divisions as never,
        });
      }
      if (!map.getLayer("selected-country-provinces")) {
        map.addLayer({
          id: "selected-country-provinces",
          type: "fill",
          source: "selected-country-divisions",
          slot: "middle",
          paint: {
            "fill-color": [
              "case",
              ["==", ["get", "hasInstitution"], true],
              "#008F4C",
              "#DCEFE4",
            ],
            "fill-opacity": 0.92,
            "fill-outline-color": "#FFFFFF",
          },
        });
      }
      if (!map.getLayer("selected-country-outline")) {
        map.addLayer({
          id: "selected-country-outline",
          type: "line",
          source: "world-countries",
          "source-layer": "country_boundaries",
          slot: "middle",
          filter: [
            "all",
            ["==", ["get", "iso_3166_1"], countryCodeNormalized],
            ["==", ["get", "disputed"], "false"],
          ],
          paint: {
            "line-color": "#006B3D",
            "line-width": 2.5,
          },
        });
      } else {
        map.setFilter("selected-country-outline", [
          "all",
          ["==", ["get", "iso_3166_1"], countryCodeNormalized],
          ["==", ["get", "disputed"], "false"],
        ]);
      }
      const subdivisionSource = map.getSource("selected-country-subdivisions") as GeoJSONSource | undefined;
      if (subdivisionSource) {
        subdivisionSource.setData(subdivisionDivisions as never);
      } else {
        map.addSource("selected-country-subdivisions", {
          type: "geojson",
          data: subdivisionDivisions as never,
        });
      }
      if (!map.getLayer("selected-country-subdivision-borders")) {
        map.addLayer({
          id: "selected-country-subdivision-borders",
          type: "line",
          source: "selected-country-subdivisions",
          slot: "top",
          paint: {
            "line-color": "#145B3C",
            "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.45, 4, 1.1, 8, 1.6],
            "line-opacity": 0.88,
          },
        });
      }
      map.setCenter([countryLongitude ?? 0, countryLatitude ?? 20]);
    } catch (layerError) {
      setError(layerError instanceof Error ? layerError.message : "Could not draw world countries.");
    }
  }, [map, countryCodeNormalized, countryLatitude, countryLongitude, divisions, subdivisionDivisions]);

  if (!accessToken) {
    return (
      <div role="alert" className="flex min-h-[420px] items-center justify-center rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
        Add <code className="mx-1 rounded bg-white px-1.5 py-0.5">NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN</code> to the environment and redeploy to load the Mapbox world map.
      </div>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-emerald-100 bg-[#E8F0ED]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 bg-white px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-800">World map</h3>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-900">
              Selected: {countryName}
            </span>
          </div>
            <p className="mt-0.5 text-xs text-slate-500">The globe centers on the selected country.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#E8EEEC] ring-1 ring-slate-300" />Other countries</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#B9E8CC] ring-1 ring-emerald-700" />Selected country</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#008F4C]" />Province with institution</span>
          <span className="inline-flex items-center gap-2"><span className="h-0.5 w-4 bg-[#145B3C]" />Communes / subdivisions</span>
        </div>
      </div>
      <div className="relative h-[600px] w-full">
        <div
          ref={containerRef}
          role="region"
          aria-label={`World map with ${countryName} highlighted`}
          className="h-full w-full"
        />
        {!map && !error && (
          <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-[#E8F0ED]/70 text-sm text-slate-700">
            Loading world map...
          </div>
        )}
        {error && (
          <div role="alert" className="absolute inset-x-4 top-4 z-20 rounded-lg border border-red-200 bg-white/95 p-3 text-sm text-red-800 shadow">
            <p>World map error: {error}</p>
            <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-2 font-semibold underline">
              Retry
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
