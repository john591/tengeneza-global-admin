"use client";

import type { Map as MapboxMap } from "mapbox-gl/esm";
import { useEffect, useRef, useState } from "react";

type InstitutionMarker = {
  id: string;
  name: string;
  countryName: string;
  latitude: number;
  longitude: number;
  locationSource: "exact" | "commune" | "province" | "country";
};

export default function MapboxInstitutionMap({
  accessToken,
  institutions,
}: {
  accessToken: string;
  institutions: InstitutionMarker[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapboxMap | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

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
    const currentMap = map;
    let cancelled = false;
    const markers: { remove: () => void }[] = [];

    async function updateMarkers() {
      try {
        const mapboxgl = await import("mapbox-gl/esm");
        if (cancelled) return;
        const bounds = new mapboxgl.LngLatBounds();
        for (const institution of institutions) {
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
        }

        if (institutions.length === 1) {
          currentMap.setCenter([institutions[0].longitude, institutions[0].latitude]);
          currentMap.setZoom(5);
        } else if (institutions.length > 1) {
          currentMap.fitBounds(bounds, { padding: 64, maxZoom: 6, duration: 0 });
        }
      } catch {
        if (!cancelled) setError("Institution locations could not be added to the map.");
      }
    }

    void updateMarkers();
    return () => {
      cancelled = true;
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
