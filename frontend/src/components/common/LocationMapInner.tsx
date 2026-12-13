'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Map,
  MapMarker,
  MarkerContent,
  MapControls,
  useMap,
} from '@/components/ui/map';
import {
  MapPin,
  Locate,
  Loader2,
  Search,
  X,
  Navigation,
  Compass,
  Check,
  Lightbulb,
} from 'lucide-react';
import { toast } from 'sonner';

export interface LocationMapInnerProps {
  latitude: number;
  longitude: number;
  radius: number;
  onLocationChange: (lat: number, lng: number) => void;
  onAddressResolved?: (address: string) => void;
  hideInternalSearch?: boolean;
  hideBottomGuide?: boolean;
  pinLabel?: string;
}

// Helper component to handle map click events
function MapClickHandler({
  onMapClick,
}: {
  onMapClick: (coords: { lng: number; lat: number }) => void;
}) {
  const { map } = useMap();

  useEffect(() => {
    if (!map) return;
    const handler = (e: any) => {
      onMapClick({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    };

    map.on('click', handler);
    return () => {
      map.off('click', handler);
    };
  }, [map, onMapClick]);

  return null;
}

// Helper to smoothly fly map to new coordinates
function MapFlyTo({
  center,
  zoom = 16,
}: {
  center: [number, number];
  zoom?: number;
}) {
  const { map } = useMap();
  const prevCenterRef = useRef<[number, number]>(center);

  useEffect(() => {
    if (!map) return;
    const [lng, lat] = center;
    const [prevLng, prevLat] = prevCenterRef.current;

    const diff = Math.abs(lng - prevLng) + Math.abs(lat - prevLat);
    if (diff > 0.00002) {
      prevCenterRef.current = center;
      map.flyTo({
        center: [lng, lat],
        zoom,
        duration: 800,
        essential: true,
      });
    }
  }, [map, center, zoom]);

  return null;
}

const GOOGLE_MAP_STYLES = {
  light: {
    version: 8,
    sources: {
      'google-maps': {
        type: 'raster',
        tiles: [
          'https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
          'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
          'https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
          'https://mt3.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
        ],
        tileSize: 256,
        // Tile Google vt hanya berisi data jalan s/d z19 di area kampus.
        // Batasi source di z19: MapLibre akan meng-overzoom (memperbesar)
        // tile terakhir ini saat di-zoom lebih dekat, bukan meminta tile
        // kosong z20+ yang membuat jalan hilang.
        maxzoom: 19,
      },
    },
    layers: [
      {
        id: 'google-maps-layer',
        type: 'raster',
        source: 'google-maps',
        minzoom: 0,
        // Jangan sembunyikan layer di zoom dalam; batasnya mengikuti maxZoom peta.
        maxzoom: 22,
      },
    ],
  } as any,
};

// Component to render a meter-accurate geofence circle synced with MapLibre projection
function RadiusGeofenceLayer({
  longitude,
  latitude,
  radius,
}: {
  longitude: number;
  latitude: number;
  radius: number;
}) {
  const { map } = useMap();
  const [circle, setCircle] = useState<{ cx: number; cy: number; r: number } | null>(null);

  useEffect(() => {
    if (!map) return;

    const lng = Number(longitude);
    const lat = Number(latitude);
    const rad = Number(radius);

    if (!Number.isFinite(lng) || !Number.isFinite(lat) || !Number.isFinite(rad) || rad <= 0) {
      setCircle(null);
      return;
    }

    const updateCircle = () => {
      try {
        const centerPx = map.project([lng, lat]);
        const deltaLng = rad / (111320 * Math.cos((lat * Math.PI) / 180));
        const edgePx = map.project([lng + deltaLng, lat]);
        const r = Math.hypot(edgePx.x - centerPx.x, edgePx.y - centerPx.y);
        if (Number.isFinite(centerPx.x) && Number.isFinite(centerPx.y) && Number.isFinite(r) && r > 0) {
          setCircle({ cx: centerPx.x, cy: centerPx.y, r });
        }
      } catch {
        // Ignore if map is unmounting
      }
    };

    updateCircle();
    map.on('move', updateCircle);
    map.on('zoom', updateCircle);
    map.on('resize', updateCircle);
    map.on('load', updateCircle);

    return () => {
      map.off('move', updateCircle);
      map.off('zoom', updateCircle);
      map.off('resize', updateCircle);
      map.off('load', updateCircle);
    };
  }, [map, longitude, latitude, radius]);

  if (!circle) return null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 w-full h-full z-[1] overflow-hidden"
      aria-hidden="true"
    >
      <circle
        cx={circle.cx}
        cy={circle.cy}
        r={circle.r}
        fill="rgba(53, 198, 212, 0.22)"
        stroke="#007985"
        strokeWidth={2.5}
        strokeDasharray="6 4"
      />
    </svg>
  );
}

export default function LocationMapInner({
  latitude,
  longitude,
  radius,
  onLocationChange,
  onAddressResolved,
  hideInternalSearch = false,
  hideBottomGuide = false,
  pinLabel = 'Titik Lokasi',
}: LocationMapInnerProps) {
  const [isLocating, setIsLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [showResults, setShowResults] = useState(false);

  // Debounced search via Google Places Text Search + Nominatim / Photon Indonesia Fallback
  useEffect(() => {
    if (hideInternalSearch || !searchQuery.trim() || searchQuery.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const trimmed = searchQuery.trim();
        // 1. Google Places Text Search (New)
        const textRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': 'AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location',
          },
          body: JSON.stringify({
            textQuery: trimmed,
            languageCode: 'id',
            regionCode: 'ID',
            locationBias: {
              circle: {
                center: { latitude: -5.3585, longitude: 105.2345 },
                radius: 50000.0,
              },
            },
          }),
        });

        if (textRes.ok) {
          const data = await textRes.json();
          const items = (data.places || [])
            .filter((p: any) => p.location?.latitude && p.location?.longitude)
            .map((p: any) => ({
              placeId: p.id,
              name: p.displayName?.text || trimmed,
              display_name: p.formattedAddress
                ? `${p.displayName?.text || trimmed}, ${p.formattedAddress}`
                : p.displayName?.text || trimmed,
              lat: String(p.location.latitude),
              lon: String(p.location.longitude),
            }));
          if (items.length > 0) {
            setSearchResults(items);
            setShowResults(true);
            return;
          }
        }

        // 2. Fallback to Photon bounded strictly to Indonesia
        const pRes = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(
            trimmed
          )}&lat=-5.3585&lon=105.2345&bbox=94.5,-11.2,141.1,6.2&limit=5`
        );
        if (pRes.ok) {
          const pData = await pRes.json();
          const items = (pData.features || []).map((f: any) => {
            const p = f.properties || {};
            const coords = f.geometry?.coordinates || [0, 0];
            const parts = [p.street, p.city, p.country].filter(Boolean);
            return {
              display_name: parts.length > 0 ? `${p.name || ''}, ${parts.join(', ')}` : p.name,
              name: p.name,
              lat: String(coords[1]),
              lon: String(coords[0]),
            };
          });
          setSearchResults(items);
          setShowResults(true);
        }
      } catch (err) {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, hideInternalSearch]);

  // Handle GPS location click
  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Browser Anda tidak mendukung geolokasi GPS.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude: lat, longitude: lng } = pos.coords;
        onLocationChange(lat, lng);

        // Reverse geocode optionally
        reverseGeocode(lat, lng);
      },
      (err) => {
        setIsLocating(false);
        toast.error('Gagal mendeteksi lokasi: ' + (err.message || 'Izin akses lokasi ditolak.'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Reverse geocoding helper via Photon
  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`);
      if (res.ok) {
        const data = await res.json();
        const first = data.features?.[0]?.properties;
        if (first && onAddressResolved) {
          const parts = [first.name, first.street, first.city, first.state].filter(Boolean);
          const cleanName = parts.join(', ');
          onAddressResolved(cleanName || first.name);
          return;
        }
      }
    } catch (_) {}
  };

  const handleSelectSearchResult = async (item: any) => {
    let lat = parseFloat(item.lat);
    let lon = parseFloat(item.lon);

    if (item.placeId && (isNaN(lat) || isNaN(lon))) {
      try {
        const detailRes = await fetch(
          `https://places.googleapis.com/v1/places/${item.placeId}?fields=id,displayName,formattedAddress,location`,
          {
            headers: {
              'X-Goog-Api-Key': 'AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g',
            },
          }
        );
        if (detailRes.ok) {
          const detail = await detailRes.json();
          if (detail.location) {
            lat = detail.location.latitude;
            lon = detail.location.longitude;
          }
          if (detail.formattedAddress && onAddressResolved) {
            onAddressResolved(detail.formattedAddress);
          }
        }
      } catch (_) {}
    }

    if (!isNaN(lat) && !isNaN(lon)) {
      onLocationChange(lat, lon);
      if (onAddressResolved && !item.placeId) {
        const parts = (item.display_name || '').split(',');
        const cleanName = parts.slice(0, 3).join(',').trim();
        onAddressResolved(cleanName || item.display_name);
      }
    }
    setShowResults(false);
    setSearchQuery('');
  };

  return (
    <div className="w-full h-full relative rounded-2xl overflow-hidden border border-slate-200">
      {/* ── Search Bar Overlay (Only when not hidden) ── */}
      {!hideInternalSearch && (
        <div className="absolute top-3 left-3 right-14 z-20">
          <div className="relative shadow-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => searchResults.length > 0 && setShowResults(true)}
              placeholder="Cari jalan / gedung / alamat di peta..."
              className="w-full bg-white/95 backdrop-blur-md border border-slate-200/80 rounded-xl pl-9 pr-8 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 shadow-sm transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setShowResults(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {isSearching && (
              <div className="absolute right-8 top-1/2 -translate-y-1/2">
                <Loader2 className="w-3.5 h-3.5 text-[#003D58] animate-spin" />
              </div>
            )}

            {/* Search Dropdown Results */}
            {showResults && searchResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100 z-50">
                {searchResults.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectSearchResult(item)}
                    className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-blue-50 text-slate-700 hover:text-blue-900 flex items-start gap-2.5 transition-colors"
                  >
                    <MapPin className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <div className="truncate">
                      <p className="font-semibold text-slate-800 truncate">
                        {item.display_name?.split(',')[0]}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {item.display_name}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Main MapLibre Map ── */}
      <Map
        center={[longitude, latitude]}
        zoom={16}
        maxZoom={20}
        theme="light"
        styles={GOOGLE_MAP_STYLES}
        className="w-full h-full cursor-crosshair"
      >
        <MapFlyTo center={[longitude, latitude]} zoom={16} />
        <MapClickHandler
          onMapClick={({ lng, lat }) => {
            onLocationChange(lat, lng);
            reverseGeocode(lat, lng);
          }}
        />
        <RadiusGeofenceLayer longitude={longitude} latitude={latitude} radius={radius} />

        <MapControls
          position="bottom-left"
          showZoom={true}
          showCompass={true}
          showFullscreen={false}
        />

        {/* ── Shopee-Style Draggable Pin ── */}
        <MapMarker
          longitude={longitude}
          latitude={latitude}
          draggable={true}
          onDragEnd={({ lng, lat }) => {
            onLocationChange(lat, lng);
            reverseGeocode(lat, lng);
          }}
        >
          <MarkerContent>
            <div className="relative flex flex-col items-center group -translate-y-full cursor-grab active:cursor-grabbing select-none">
              {/* Badge label above pin */}
              {pinLabel && (
                <div className="bg-slate-900/90 backdrop-blur-md text-white text-[10px] font-bold px-2.5 py-1 rounded-full shadow-lg border border-slate-700/60 mb-1 flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping" />
                  <span>{pinLabel}</span>
                </div>
              )}

              {/* Pin Head & Icon */}
              <div className="relative filter drop-shadow-md">
                <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-rose-600 via-rose-500 to-red-500 border-2 border-white shadow-xl flex items-center justify-center text-white font-bold transition-transform group-hover:scale-110">
                  <MapPin className="w-5 h-5 fill-white text-rose-600" />
                </div>
                <div className="w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[8px] border-t-rose-600 mx-auto -mt-0.5" />
              </div>

              {/* Ground target shadow */}
              <div className="w-4 h-1.5 bg-black/40 rounded-full blur-[1px] -mt-1 group-hover:scale-125 transition-transform" />
            </div>
          </MarkerContent>
        </MapMarker>
      </Map>

      {/* ── Floating Locate Me Button ── */}
      <button
        type="button"
        onClick={handleGetLocation}
        disabled={isLocating}
        title="Gunakan Lokasi GPS Saya Saat Ini"
        className="absolute top-3 right-3 z-20 bg-white/95 hover:bg-white text-slate-700 hover:text-teal-700 border border-slate-200/90 p-2.5 rounded-xl shadow-md transition-all active:scale-95 flex items-center justify-center disabled:opacity-50"
      >
        {isLocating ? (
          <Loader2 className="w-4 h-4 text-[#003D58] animate-spin" />
        ) : (
          <Locate className="w-4 h-4 text-[#003D58]" />
        )}
      </button>

      {/* ── Floating Helper Guide (Only when not hidden) ── */}
      {!hideBottomGuide && (
        <div className="absolute bottom-2.5 left-14 right-3 z-10 pointer-events-none">
          <div className="bg-white/90 backdrop-blur-md border border-slate-200/80 px-3 py-1.5 rounded-xl shadow-sm flex items-center justify-between text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 truncate">
              <span className="text-[#003D58] font-bold inline-flex items-center gap-1">
                <Lightbulb className="w-3.5 h-3.5 shrink-0" /> Tips:
              </span>
              <span className="truncate">Klik peta atau geser pin merah untuk memindahkan titik.</span>
            </div>
            <span className="hidden sm:inline-block font-mono font-medium text-slate-500 shrink-0 text-[10px] pl-2">
              Radius: {radius}m
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
