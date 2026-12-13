"use client";

import { MAPBOX_STYLE } from "@/lib/mapbox";
import type { GeoJSONSource, Map as MapboxMap, Popup } from "mapbox-gl/esm";
import { useEffect, useMemo, useRef, useState } from "react";

type Position = [number, number];
type Geometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };
type MapArea = { code: string; name: string; geometry: unknown };
type MapboxModule = typeof import("mapbox-gl/esm");
type RenderedFeature = { properties?: Record<string, unknown> | null };

const COLORS = {
  otherCountry: "#E8EEEC",
  registeredCountry: "#D3E7DC",
  selectedCountry: "#B9E8CC",
  province: "#DCEFE4",
  provinceHover: "#BFE3CF",
  provinceWithInstitution: "#008F4C",
  subdivisionWithInstitution: "#F2B705",
  subdivisionBorder: "#145B3C",
  countryOutline: "#006B3D",
};

/**
 * The Mapbox country-boundaries tileset ships one feature per worldview;
 * without this filter several copies are drawn on top of each other.
 */
const WORLDVIEW_FILTER = [
  "all",
  ["==", ["get", "disputed"], "false"],
  ["any", ["==", "all", ["get", "worldview"]], ["in", "US", ["get", "worldview"]]],
] as never;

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

function toCollection(areas: MapArea[], highlighted: Set<string>) {
  return {
    type: "FeatureCollection" as const,
    features: areas.flatMap((area) => {
      const geometry = normalizeGeometry(area.geometry);
      if (!geometry) return [];
      const code = area.code.trim();
      return [{
        type: "Feature" as const,
        properties: { code, name: area.name, hasInstitution: highlighted.has(code) },
        geometry,
      }];
    }),
  };
}

/** [west, south, east, north] of every polygon, or null when there is none. */
function boundsOf(collections: ReturnType<typeof toCollection>[]): [number, number, number, number] | null {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const visit = (position: Position) => {
    west = Math.min(west, position[0]);
    east = Math.max(east, position[0]);
    south = Math.min(south, position[1]);
    north = Math.max(north, position[1]);
  };
  for (const collection of collections) {
    for (const feature of collection.features) {
      const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
      polygons.forEach((polygon) => polygon[0]?.forEach(visit));
    }
  }
  return Number.isFinite(west) ? [west, south, east, north] : null;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function WorldCountryMap({
  countryCode,
  countryName,
  countryLatitude,
  countryLongitude,
  features,
  subdivisionFeatures,
  institutionProvinceCodes,
  institutionSubdivisionCodes,
  registeredCountryCodes,
  onSelectCountry,
  onSelectProvince,
}: {
  countryCode: string;
  countryName: string;
  countryLatitude: number | null;
  countryLongitude: number | null;
  features: MapArea[];
  subdivisionFeatures: MapArea[];
  institutionProvinceCodes: string[];
  institutionSubdivisionCodes: string[];
  /** Countries already in the database: tinted on the globe and clickable. */
  registeredCountryCodes: string[];
  onSelectCountry?: (code: string) => void;
  onSelectProvince?: (name: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapboxRef = useRef<MapboxModule | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const hoveredRef = useRef<{ source: string; id: string | number } | null>(null);
  const callbacksRef = useRef({ onSelectCountry, onSelectProvince, countryCode, registeredCountryCodes });
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ?? "";
  const countryCodeNormalized = countryCode.trim().toUpperCase();

  useEffect(() => {
    callbacksRef.current = { onSelectCountry, onSelectProvince, countryCode: countryCodeNormalized, registeredCountryCodes };
  }, [countryCodeNormalized, onSelectCountry, onSelectProvince, registeredCountryCodes]);

  const provinces = useMemo(
    () => toCollection(features, new Set(institutionProvinceCodes.map((code) => code.trim()))),
    [features, institutionProvinceCodes]
  );
  const subdivisions = useMemo(
    () => toCollection(subdivisionFeatures, new Set(institutionSubdivisionCodes.map((code) => code.trim()))),
    [subdivisionFeatures, institutionSubdivisionCodes]
  );
  const registeredKey = registeredCountryCodes.map((code) => code.trim().toUpperCase()).sort().join(",");
  const institutionProvinceCount = provinces.features.filter((feature) => feature.properties.hasInstitution).length;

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
        mapboxRef.current = mapboxgl;

        mapInstance = new mapboxgl.Map({
          accessToken,
          container: containerRef.current,
          style: MAPBOX_STYLE,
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
          setError(mapError instanceof Error ? mapError.message : "Could not load the world map.");
        }
      }
    }

    void initializeMap();
    return () => {
      cancelled = true;
      popupRef.current?.remove();
      popupRef.current = null;
      mapInstance?.remove();
    };
  // countryLatitude/countryLongitude only seed the initial camera; re-creating the map on change is unwanted.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, retry]);

  // Sources and layers. Retries once the style is idle when it is still loading,
  // instead of silently skipping the update.
  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    const registered = registeredKey ? registeredKey.split(",") : [];

    const countryFill = [
      "case",
      ["==", ["get", "iso_3166_1"], countryCodeNormalized], COLORS.selectedCountry,
      ["in", ["get", "iso_3166_1"], ["literal", registered]], COLORS.registeredCountry,
      COLORS.otherCountry,
    ] as never;
    const selectedOutlineFilter = ["all", WORLDVIEW_FILTER, ["==", ["get", "iso_3166_1"], countryCodeNormalized]] as never;

    const ensure = () => {
      if (cancelled) return;
      if (!map.isStyleLoaded()) {
        map.once("idle", ensure);
        return;
      }
      try {
        if (!map.getSource("world-countries")) {
          map.addSource("world-countries", { type: "vector", url: "mapbox://mapbox.country-boundaries-v1" });
        }
        if (!map.getLayer("world-country-fill")) {
          map.addLayer({
            id: "world-country-fill",
            type: "fill",
            source: "world-countries",
            "source-layer": "country_boundaries",
            slot: "middle",
            filter: WORLDVIEW_FILTER,
            paint: { "fill-color": countryFill, "fill-opacity": 0.88, "fill-outline-color": "#9AADA5" },
          });
        } else {
          map.setPaintProperty("world-country-fill", "fill-color", countryFill);
        }

        const setData = (id: string, data: unknown) => {
          const source = map.getSource(id) as GeoJSONSource | undefined;
          if (source) source.setData(data as never);
          else map.addSource(id, { type: "geojson", data: data as never, promoteId: "code" });
        };
        setData("selected-country-divisions", provinces);
        setData("selected-country-subdivisions", subdivisions);

        if (!map.getLayer("selected-country-provinces")) {
          map.addLayer({
            id: "selected-country-provinces",
            type: "fill",
            source: "selected-country-divisions",
            slot: "middle",
            paint: {
              "fill-color": [
                "case",
                ["==", ["get", "hasInstitution"], true], COLORS.provinceWithInstitution,
                ["boolean", ["feature-state", "hover"], false], COLORS.provinceHover,
                COLORS.province,
              ],
              "fill-opacity": 0.92,
              "fill-outline-color": "#FFFFFF",
            },
          });
        }
        if (!map.getLayer("selected-country-subdivision-fill")) {
          map.addLayer({
            id: "selected-country-subdivision-fill",
            type: "fill",
            source: "selected-country-subdivisions",
            slot: "middle",
            filter: ["==", ["get", "hasInstitution"], true],
            paint: { "fill-color": COLORS.subdivisionWithInstitution, "fill-opacity": 0.9 },
          });
        }
        if (!map.getLayer("selected-country-outline")) {
          map.addLayer({
            id: "selected-country-outline",
            type: "line",
            source: "world-countries",
            "source-layer": "country_boundaries",
            slot: "middle",
            filter: selectedOutlineFilter,
            paint: { "line-color": COLORS.countryOutline, "line-width": 2.5 },
          });
        } else {
          map.setFilter("selected-country-outline", selectedOutlineFilter);
        }
        if (!map.getLayer("selected-country-subdivision-borders")) {
          map.addLayer({
            id: "selected-country-subdivision-borders",
            type: "line",
            source: "selected-country-subdivisions",
            slot: "top",
            paint: {
              "line-color": COLORS.subdivisionBorder,
              "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.45, 4, 1.1, 8, 1.6],
              "line-opacity": 0.88,
            },
          });
        }
        if (!map.getLayer("selected-country-province-borders")) {
          map.addLayer({
            id: "selected-country-province-borders",
            type: "line",
            source: "selected-country-divisions",
            slot: "top",
            paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.8, 6, 2.2] },
          });
        }
      } catch (layerError) {
        setError(layerError instanceof Error ? layerError.message : "Could not draw the selected country.");
      }
    };

    map.on("style.load", ensure);
    ensure();
    return () => {
      cancelled = true;
      map.off("style.load", ensure);
      map.off("idle", ensure);
    };
  }, [map, countryCodeNormalized, registeredKey, provinces, subdivisions]);

  // Camera: fly to the whole selected country, not only its centre.
  useEffect(() => {
    if (!map) return;
    const duration = prefersReducedMotion() ? 0 : 1200;
    const bounds = boundsOf([provinces, subdivisions]);
    if (bounds) {
      map.fitBounds(bounds, { padding: 48, maxZoom: 7, duration });
    } else if (countryLatitude !== null && countryLongitude !== null) {
      map.flyTo({ center: [countryLongitude, countryLatitude], zoom: 3, duration });
    }
  }, [map, provinces, subdivisions, countryLatitude, countryLongitude]);

  // Interaction: hover tooltip on provinces/subdivisions, click to select.
  useEffect(() => {
    if (!map) return;
    const mapboxgl = mapboxRef.current;

    const clearHover = () => {
      if (hoveredRef.current) {
        map.setFeatureState(hoveredRef.current, { hover: false });
        hoveredRef.current = null;
      }
      popupRef.current?.remove();
      map.getCanvas().style.cursor = "";
    };

    const onMove = (event: { point: { x: number; y: number }; lngLat: { lng: number; lat: number } }) => {
      const point: [number, number] = [event.point.x, event.point.y];
      const subdivision = map.queryRenderedFeatures(point, { layers: ["selected-country-subdivision-fill"] })[0] as unknown as RenderedFeature | undefined;
      const province = map.queryRenderedFeatures(point, { layers: ["selected-country-provinces"] })[0] as unknown as RenderedFeature | undefined;
      const country = map.queryRenderedFeatures(point, { layers: ["world-country-fill"] })[0] as unknown as RenderedFeature | undefined;
      const { registeredCountryCodes: registered, countryCode: selected } = callbacksRef.current;
      const countryIso = typeof country?.properties?.iso_3166_1 === "string" ? country.properties.iso_3166_1 : "";
      const clickableCountry = countryIso && countryIso !== selected &&
        registered.some((code) => code.trim().toUpperCase() === countryIso);

      if (hoveredRef.current) map.setFeatureState(hoveredRef.current, { hover: false });
      hoveredRef.current = null;
      const code = province?.properties?.code;
      if (typeof code === "string") {
        hoveredRef.current = { source: "selected-country-divisions", id: code };
        map.setFeatureState(hoveredRef.current, { hover: true });
      }

      const lines: string[] = [];
      if (province?.properties?.name) {
        lines.push(String(province.properties.name));
        if (subdivision?.properties?.name) lines.push(`Subdivision: ${subdivision.properties.name} (institution)`);
        else if (province.properties.hasInstitution) lines.push("Institution assigned");
      } else if (clickableCountry) {
        lines.push(`${String(country?.properties?.name_en ?? countryIso)} — click to open`);
      }
      map.getCanvas().style.cursor = province || clickableCountry ? "pointer" : "";
      if (!lines.length || !mapboxgl) {
        popupRef.current?.remove();
        return;
      }
      const content = document.createElement("div");
      lines.forEach((line, index) => {
        const element = document.createElement(index === 0 ? "strong" : "div");
        element.textContent = line;
        content.append(element);
      });
      popupRef.current ??= new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 12 });
      popupRef.current.setLngLat(event.lngLat).setDOMContent(content).addTo(map);
    };

    const onClick = (event: { point: { x: number; y: number } }) => {
      const point: [number, number] = [event.point.x, event.point.y];
      const province = map.queryRenderedFeatures(point, { layers: ["selected-country-provinces"] })[0] as unknown as RenderedFeature | undefined;
      const { onSelectProvince: selectProvince, onSelectCountry: selectCountry, registeredCountryCodes: registered, countryCode: selected } = callbacksRef.current;
      if (province?.properties?.name) {
        selectProvince?.(String(province.properties.name));
        return;
      }
      const country = map.queryRenderedFeatures(point, { layers: ["world-country-fill"] })[0] as unknown as RenderedFeature | undefined;
      const iso = typeof country?.properties?.iso_3166_1 === "string" ? country.properties.iso_3166_1 : "";
      if (iso && iso !== selected && registered.some((code) => code.trim().toUpperCase() === iso)) selectCountry?.(iso);
    };

    map.on("mousemove", onMove);
    map.on("mouseout", clearHover);
    map.on("click", onClick);
    return () => {
      map.off("mousemove", onMove);
      map.off("mouseout", clearHover);
      map.off("click", onClick);
    };
  }, [map]);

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
          <p className="mt-0.5 text-xs text-slate-500">
            Hover a province for details, click it to filter the list. Click another registered country to open it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm ring-1 ring-slate-300" style={{ backgroundColor: COLORS.registeredCountry }} />Registered country</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm ring-1 ring-emerald-700" style={{ backgroundColor: COLORS.selectedCountry }} />Selected country</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: COLORS.provinceWithInstitution }} />Province with institution</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: COLORS.subdivisionWithInstitution }} />Subdivision with institution</span>
          <span className="inline-flex items-center gap-2"><span className="h-0.5 w-4" style={{ backgroundColor: COLORS.subdivisionBorder }} />Subdivision borders</span>
        </div>
      </div>
      <p className="sr-only">
        {countryName}: {provinces.features.length} provinces shown, {institutionProvinceCount} with an institution.
        The province list below gives the same information.
      </p>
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
