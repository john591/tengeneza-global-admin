"use client";

import type { GeoJSONSource, Map as MapboxMap, Popup } from "mapbox-gl/esm";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAPBOX_STYLE } from "@/lib/mapbox";
import {
  FALLBACK_STATUS_COLOR,
  STATUS_COLORS,
  type CoverageArea,
  type InstitutionMarker,
} from "@/lib/institutions/map-types";
import { loadInstitutionCoverage } from "../map-actions";

/** Up to this many institutions, coverage polygons load automatically. */
const AUTO_COVERAGE_LIMIT = 20;
const COVERAGE_BATCH_SIZE = 50;

type Position = [number, number];
type PolygonGeometry =
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

type MapboxModule = typeof import("mapbox-gl/esm");
type RenderedFeature = {
  properties?: Record<string, unknown> | null;
  geometry: { coordinates: [number, number] };
};

const STATUS_COLOR_EXPRESSION = [
  "match",
  ["get", "status"],
  ...Object.entries(STATUS_COLORS).flat(),
  FALLBACK_STATUS_COLOR,
] as never;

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

function isValidCoordinate(institution: InstitutionMarker) {
  return Number.isFinite(institution.latitude) && Number.isFinite(institution.longitude) &&
    institution.latitude >= -90 && institution.latitude <= 90 &&
    institution.longitude >= -180 && institution.longitude <= 180;
}

function buildPopupContent(institution: InstitutionMarker) {
  const content = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = institution.name;
  const country = document.createElement("div");
  country.textContent = institution.countryName;
  const status = document.createElement("div");
  status.textContent = `Status: ${institution.status}`;
  status.style.cssText = `color:${STATUS_COLORS[institution.status] ?? FALLBACK_STATUS_COLOR};font-weight:600`;
  const accuracy = document.createElement("div");
  accuracy.textContent = institution.locationSource === "exact"
    ? "Exact saved location"
    : `Approximate ${institution.locationSource} center`;
  accuracy.style.cssText = institution.locationSource === "exact"
    ? "color:#047857;font-weight:600"
    : "color:#0369a1;font-weight:600";
  const coordinates = document.createElement("div");
  coordinates.textContent = `${institution.latitude.toFixed(5)}, ${institution.longitude.toFixed(5)}`;
  const link = document.createElement("a");
  link.href = `/dashboard/institutions/${encodeURIComponent(institution.id)}`;
  link.textContent = "View institution";
  link.className = "mt-2 inline-block font-medium text-teal-700 underline";
  content.append(title, country, status, accuracy, coordinates, link);
  return content;
}

export default function MapboxInstitutionMap({
  accessToken,
  institutions,
}: {
  accessToken: string;
  institutions: InstitutionMarker[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapboxRef = useRef<MapboxModule | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const requestedCoverageRef = useRef<Set<string>>(new Set());
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [error, setError] = useState("");
  const [coverageError, setCoverageError] = useState("");
  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [coverageById, setCoverageById] = useState<Record<string, CoverageArea[]>>({});
  const [loadingCoverage, setLoadingCoverage] = useState(false);

  const validInstitutions = useMemo(
    () => institutions
      .map((institution) => ({
        ...institution,
        latitude: Number(institution.latitude),
        longitude: Number(institution.longitude),
      }))
      .filter(isValidCoordinate),
    [institutions]
  );
  const invalidCount = institutions.length - validInstitutions.length;
  // Changes only when the set of placed institutions (or a position) changes.
  const institutionsKey = useMemo(
    () => validInstitutions.map((item) => `${item.id}:${item.latitude}:${item.longitude}`).join("|"),
    [validInstitutions]
  );
  const institutionsRef = useRef(validInstitutions);
  useEffect(() => {
    institutionsRef.current = validInstitutions;
  }, [validInstitutions]);

  const institutionData = useMemo(() => ({
    type: "FeatureCollection" as const,
    features: validInstitutions.map((institution) => ({
      type: "Feature" as const,
      properties: {
        id: institution.id,
        name: institution.name,
        status: institution.status,
      },
      geometry: { type: "Point" as const, coordinates: [institution.longitude, institution.latitude] },
    })),
  }), [validInstitutions]);

  const coverageData = useMemo(() => {
    const seen = new Set<string>();
    return {
      type: "FeatureCollection" as const,
      features: Object.values(coverageById).flat().flatMap((area) => {
        if (seen.has(area.id)) return [];
        seen.add(area.id);
        const geometry = normalizeGeometry(area.geometry);
        if (!geometry) return [];
        return [{
          type: "Feature" as const,
          properties: { name: area.name, countryName: area.countryName, kind: area.kind },
          geometry,
        }];
      }),
    };
  }, [coverageById]);

  const loadCoverage = useCallback(async (ids: string[]) => {
    const pending = ids.filter((id) => !requestedCoverageRef.current.has(id));
    if (pending.length === 0) return;
    pending.forEach((id) => requestedCoverageRef.current.add(id));
    setLoadingCoverage(true);
    setCoverageError("");
    try {
      for (let index = 0; index < pending.length; index += COVERAGE_BATCH_SIZE) {
        const batch = pending.slice(index, index + COVERAGE_BATCH_SIZE);
        const result = await loadInstitutionCoverage(batch);
        if (!result.success) {
          batch.forEach((id) => requestedCoverageRef.current.delete(id));
          setCoverageError(result.message);
          continue;
        }
        setCoverageById((current) => ({ ...current, ...result.coverage }));
      }
    } catch {
      pending.forEach((id) => requestedCoverageRef.current.delete(id));
      setCoverageError("Could not load coverage areas.");
    } finally {
      setLoadingCoverage(false);
    }
  }, []);

  // Small deployments show every coverage area straight away.
  useEffect(() => {
    if (validInstitutions.length > 0 && validInstitutions.length <= AUTO_COVERAGE_LIMIT) {
      void loadCoverage(validInstitutions.map((institution) => institution.id));
    }
  }, [institutionsKey, loadCoverage, validInstitutions]);

  const openInstitution = useCallback((id: string) => {
    const institution = institutionsRef.current.find((item) => item.id === id);
    const mapboxgl = mapboxRef.current;
    if (!institution || !map || !mapboxgl) return;
    popupRef.current?.remove();
    popupRef.current = new mapboxgl.Popup({ offset: 14 })
      .setLngLat([institution.longitude, institution.latitude])
      .setDOMContent(buildPopupContent(institution))
      .addTo(map);
    map.easeTo({
      center: [institution.longitude, institution.latitude],
      zoom: Math.max(map.getZoom(), 5),
    });
    setSelectedId(id);
    void loadCoverage([id]);
  }, [loadCoverage, map]);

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
        mapboxRef.current = mapboxgl;

        const createdMap = new mapboxgl.Map({
          accessToken,
          container: containerRef.current,
          style: MAPBOX_STYLE,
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
      popupRef.current?.remove();
      popupRef.current = null;
      mapInstance?.remove();
    };
  }, [accessToken]);

  // Sources and layers: coverage polygons below clustered institution points.
  useEffect(() => {
    if (!map || !ready) return;
    let cancelled = false;

    const ensureLayers = () => {
      if (cancelled) return;
      try {
        // Mapbox clears its Style while it is loading or being replaced, so
        // only touch sources/layers once the style reports itself ready.
        if (!map.isStyleLoaded() || !map.getStyle()) return;

        const coverageSource = map.getSource("institution-coverage") as GeoJSONSource | undefined;
        if (coverageSource) coverageSource.setData(coverageData as never);
        else map.addSource("institution-coverage", { type: "geojson", data: coverageData as never });

        const pointSource = map.getSource("institutions") as GeoJSONSource | undefined;
        if (pointSource) pointSource.setData(institutionData as never);
        else {
          map.addSource("institutions", {
            type: "geojson",
            data: institutionData as never,
            cluster: true,
            clusterMaxZoom: 8,
            clusterRadius: 48,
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
        if (!map.getLayer("institution-clusters")) {
          map.addLayer({
            id: "institution-clusters",
            type: "circle",
            source: "institutions",
            filter: ["has", "point_count"],
            paint: {
              "circle-color": ["step", ["get", "point_count"], "#0f766e", 10, "#115e59", 50, "#134e4a"],
              "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
              "circle-stroke-width": 3,
              "circle-stroke-color": "#ffffff",
            },
          });
        }
        if (!map.getLayer("institution-cluster-count")) {
          map.addLayer({
            id: "institution-cluster-count",
            type: "symbol",
            source: "institutions",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["get", "point_count_abbreviated"],
              "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
              "text-size": 13,
            },
            paint: { "text-color": "#ffffff" },
          });
        }
        if (!map.getLayer("institution-point")) {
          map.addLayer({
            id: "institution-point",
            type: "circle",
            source: "institutions",
            filter: ["!", ["has", "point_count"]],
            paint: {
              "circle-color": STATUS_COLOR_EXPRESSION,
              "circle-radius": 9,
              "circle-stroke-width": 3,
              "circle-stroke-color": "#ffffff",
            },
          });
        }
      } catch {
        // The style can be replaced between the readiness check and a Mapbox
        // call; the next style.load event retries the setup.
      }
    };

    map.on("style.load", ensureLayers);
    ensureLayers();
    return () => {
      cancelled = true;
      map.off("style.load", ensureLayers);
    };
  }, [coverageData, institutionData, map, ready]);

  // Interaction: cluster zoom, institution popup, pointer cursor.
  useEffect(() => {
    if (!map || !ready) return;

    const onClusterClick = (event: { point: { x: number; y: number } }) => {
      const feature = map.queryRenderedFeatures([event.point.x, event.point.y], { layers: ["institution-clusters"] })[0] as unknown as RenderedFeature | undefined;
      const clusterId = feature?.properties?.cluster_id as number | undefined;
      const source = map.getSource("institutions") as GeoJSONSource | undefined;
      if (clusterId === undefined || !source) return;
      source.getClusterExpansionZoom(clusterId, (expansionError, zoom) => {
        if (expansionError || zoom === null || zoom === undefined) return;
        map.easeTo({ center: feature!.geometry.coordinates, zoom });
      });
    };
    const onPointClick = (event: { point: { x: number; y: number } }) => {
      const feature = map.queryRenderedFeatures([event.point.x, event.point.y], { layers: ["institution-point"] })[0] as unknown as RenderedFeature | undefined;
      const id = feature?.properties?.id;
      if (typeof id === "string") openInstitution(id);
    };
    const pointer = () => { map.getCanvas().style.cursor = "pointer"; };
    const reset = () => { map.getCanvas().style.cursor = ""; };

    map.on("click", "institution-clusters", onClusterClick);
    map.on("click", "institution-point", onPointClick);
    map.on("mouseenter", "institution-clusters", pointer);
    map.on("mouseenter", "institution-point", pointer);
    map.on("mouseleave", "institution-clusters", reset);
    map.on("mouseleave", "institution-point", reset);
    return () => {
      map.off("click", "institution-clusters", onClusterClick);
      map.off("click", "institution-point", onPointClick);
      map.off("mouseenter", "institution-clusters", pointer);
      map.off("mouseenter", "institution-point", pointer);
      map.off("mouseleave", "institution-clusters", reset);
      map.off("mouseleave", "institution-point", reset);
    };
  }, [map, openInstitution, ready]);

  // Re-frame the map whenever the placed institutions actually change.
  useEffect(() => {
    const mapboxgl = mapboxRef.current;
    const points = institutionsRef.current;
    if (!map || !ready || !mapboxgl || points.length === 0) return;
    if (points.length === 1) {
      map.jumpTo({ center: [points[0].longitude, points[0].latitude], zoom: 5 });
      return;
    }
    const bounds = new mapboxgl.LngLatBounds();
    points.forEach((point) => bounds.extend([point.longitude, point.latitude]));
    map.fitBounds(bounds, { padding: 64, maxZoom: 6, duration: 0 });
  }, [institutionsKey, map, ready]);

  if (!accessToken) {
    return (
      <div className="flex aspect-[16/9] w-full items-center justify-center rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
        Mapbox is not configured. Add <code className="mx-1 rounded bg-white px-1.5 py-0.5">NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN</code> to the environment and redeploy.
      </div>
    );
  }

  const statuses = [...new Set(validInstitutions.map((institution) => institution.status))];
  const hasUnloadedCoverage = validInstitutions.some((institution) => !(institution.id in coverageById));
  const hasCoverage = coverageData.features.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 font-medium text-slate-700">
          Focus on
          <select
            value={selectedId}
            onChange={(event) => event.target.value && openInstitution(event.target.value)}
            disabled={!ready || validInstitutions.length === 0}
            className="max-w-[16rem] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-normal outline-none focus:border-teal-600 disabled:opacity-50"
          >
            <option value="">Select an institution…</option>
            {validInstitutions.map((institution) => (
              <option key={institution.id} value={institution.id}>{institution.name}</option>
            ))}
          </select>
        </label>
        {validInstitutions.length > AUTO_COVERAGE_LIMIT && hasUnloadedCoverage && (
          <button
            type="button"
            onClick={() => void loadCoverage(validInstitutions.map((institution) => institution.id))}
            disabled={loadingCoverage}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Show all coverage areas
          </button>
        )}
        <span role="status" aria-live="polite" className="text-xs text-slate-500">
          {loadingCoverage ? "Loading coverage areas…" : ""}
        </span>
        {coverageError && <span role="alert" className="text-xs text-red-700">{coverageError}</span>}
      </div>
      <p className="sr-only">
        {validInstitutions.length} institutions are placed on the map. Use the Focus on menu or the table below to read their details.
      </p>
      {invalidCount > 0 && (
        <p className="text-xs text-amber-800">
          {invalidCount} institution(s) have invalid coordinates and are not shown on the map.
        </p>
      )}

      <div className="relative h-[600px] w-full overflow-hidden rounded-xl border border-slate-200 bg-[#e8f2f3]">
        <div ref={containerRef} role="region" aria-label="Map of institution locations" className="h-full w-full" />
        <div className="absolute bottom-4 left-4 z-10 flex max-w-[calc(100%-2rem)] flex-wrap gap-3 rounded-lg bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 shadow">
          {statuses.map((status) => (
            <span key={status} className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: STATUS_COLORS[status] ?? FALLBACK_STATUS_COLOR }} />
              {status.charAt(0) + status.slice(1).toLowerCase()}
            </span>
          ))}
          {hasCoverage && (
            <>
              <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#00A86B]" />Assigned province</span>
              <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#FACC15]" />Assigned commune / subdivision</span>
            </>
          )}
        </div>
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
    </div>
  );
}
