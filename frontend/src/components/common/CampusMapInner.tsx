'use client';

import React, { useEffect, useRef } from 'react';
import {
  Map,
  MapMarker,
  MarkerContent,
  MarkerPopup,
  MarkerTooltip,
  MapControls,
  useMap,
} from '@/components/ui/map';
import { LocationData } from '@/types';
import { Phone, MessageCircle, MapPin, Briefcase, Clock, ShieldCheck } from 'lucide-react';

interface CampusMapInnerProps {
  locations: LocationData[];
  center: [number, number]; // [lng, lat] or [lat, lng]
  zoom: number;
  selectedId?: number;
  onSelectMember?: (loc: LocationData) => void;
  recenterTrigger?: number;
  zoomInTrigger?: number;
  zoomOutTrigger?: number;
  onRefresh?: () => void;
  refreshing?: boolean;
  // Popup ringkas untuk map pendek (mis. dashboard): semua informasi tetap
  // ditampilkan, tetapi dipadatkan agar tidak terpotong tepi map.
  compactPopup?: boolean;
}

// Helper to normalize coordinates to [longitude, latitude] for MapLibre GL
function toLngLat(coord: [number, number]): [number, number] {
  // If first number is negative (Indonesia lat ~ -5) and second is positive (lng ~ 105)
  if (coord[0] < 0 && coord[1] > 0) {
    return [coord[1], coord[0]];
  }
  return coord;
}

function formatWhatsAppUrl(phone?: string) {
  if (!phone) return undefined;
  let clean = phone.replace(/[^\d]/g, '');
  if (clean.startsWith('0')) {
    clean = '62' + clean.slice(1);
  }
  return `https://wa.me/${clean}`;
}

function MapController({
  center,
  zoom,
  recenterTrigger,
  zoomInTrigger,
  zoomOutTrigger,
  focusOffset,
}: {
  center: [number, number];
  zoom: number;
  recenterTrigger?: number;
  zoomInTrigger?: number;
  zoomOutTrigger?: number;
  focusOffset?: [number, number];
}) {
  const { map } = useMap();
  const prevRecenterRef = useRef<number | undefined>(recenterTrigger);
  const prevZoomInRef = useRef<number | undefined>(zoomInTrigger);
  const prevZoomOutRef = useRef<number | undefined>(zoomOutTrigger);

  useEffect(() => {
    if (!map) return;
    const [lng, lat] = toLngLat(center);

    // 1. Explicit Recenter Action (Pusatkan Kampus / Kembali ke Posisi Awal)
    if (recenterTrigger !== undefined && recenterTrigger !== prevRecenterRef.current) {
      prevRecenterRef.current = recenterTrigger;
      map.flyTo({
        center: [lng, lat],
        zoom: zoom ?? 16,
        bearing: 0,
        pitch: 0,
        duration: 900,
        essential: true,
        ...(focusOffset ? { offset: focusOffset } : {}),
      });
      return;
    }

    // 2. Explicit Zoom In Action
    if (zoomInTrigger !== undefined && zoomInTrigger !== prevZoomInRef.current) {
      prevZoomInRef.current = zoomInTrigger;
      map.zoomIn({ duration: 300 });
      return;
    }

    // 3. Explicit Zoom Out Action
    if (zoomOutTrigger !== undefined && zoomOutTrigger !== prevZoomOutRef.current) {
      prevZoomOutRef.current = zoomOutTrigger;
      map.zoomOut({ duration: 300 });
      return;
    }

    // 4. Prop update: Check actual distance from map's current camera center/zoom
    const currentCenter = map.getCenter();
    const currentZoom = map.getZoom();
    const centerDiff = Math.abs(lng - currentCenter.lng) + Math.abs(lat - currentCenter.lat);
    const zoomDiff = Math.abs((zoom ?? 16) - currentZoom);

    if (centerDiff > 0.0002 || zoomDiff > 0.2) {
      map.flyTo({
        center: [lng, lat],
        zoom: zoom ?? 16,
        duration: 800,
        essential: true,
        ...(focusOffset ? { offset: focusOffset } : {}),
      });
    }
  }, [center, zoom, recenterTrigger, zoomInTrigger, zoomOutTrigger, focusOffset, map]);

  return null;
}

export default function CampusMapInner({
  locations,
  center,
  zoom,
  selectedId,
  onSelectMember,
  recenterTrigger,
  zoomInTrigger,
  zoomOutTrigger,
  onRefresh,
  refreshing,
  compactPopup = false,
}: CampusMapInnerProps) {
  const normalizedCenter = toLngLat(center);

  return (
    <div className="w-full h-full relative">
      <Map
        center={normalizedCenter}
        zoom={zoom}
        maxZoom={20}
        cooperativeGestures={false}
        theme="light"
        styles={{
          light: {
            version: 8,
            sources: {
              "google-maps": {
                type: "raster",
                tiles: [
                  "https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g",
                  "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g",
                  "https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g",
                  "https://mt3.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&key=AIzaSyAspkC4V1-LjBsDLsWj06GrdkrPhXX2v8g",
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
                id: "google-maps-layer",
                type: "raster",
                source: "google-maps",
                minzoom: 0,
                // Jangan sembunyikan layer di zoom dalam; batasnya mengikuti maxZoom peta.
                maxzoom: 22,
              },
            ],
          } as any,
        }}
        className="w-full h-full"
      >
        <MapController
          center={normalizedCenter}
          zoom={zoom}
          recenterTrigger={recenterTrigger}
          zoomInTrigger={zoomInTrigger}
          zoomOutTrigger={zoomOutTrigger}
          focusOffset={compactPopup ? [0, -60] : undefined}
        />

        <MapControls
          position="top-right"
          showZoom={true}
          showCompass={true}
          showLocate={false}
          showFullscreen={true}
        />

        {locations.map((loc) => {
          const isSelected = selectedId === loc.id;
          const initials = loc.user?.fullName
            ? loc.user.fullName
                .split(' ')
                .map((n) => n[0])
                .join('')
                .substring(0, 2)
                .toUpperCase()
            : 'HM';

          const waUrl = formatWhatsAppUrl(loc.user?.phone);
          const addressText =
            !loc.address ||
            loc.address.trim().toLowerCase() === 'tidak aktif' ||
            loc.address.trim().toLowerCase() === 'offline'
              ? loc.isOnline
                ? 'Area Kampus Polinela'
                : 'Area Kampus Polinela (GPS Standby)'
              : loc.address;

          return (
            <MapMarker
              key={loc.id}
              longitude={loc.longitude}
              latitude={loc.latitude}
              onClick={() => onSelectMember?.(loc)}
            >
              <MarkerContent>
                <div
                  className={`relative flex items-center justify-center transition-all duration-300 ${
                    isSelected ? 'scale-125 z-30' : 'hover:scale-110 z-20'
                  }`}
                >
                  {/* Outer pulse effect for online users */}
                  {loc.isOnline && (
                    <span className="absolute -inset-1.5 rounded-full bg-[#35C6D4]/35 animate-ping pointer-events-none" />
                  )}

                  {/* Marker Circle */}
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shadow-lg border-2 transition-all ${
                      loc.isOnline
                        ? 'bg-gradient-to-tr from-[#007985] to-[#35C6D4] border-white shadow-[#35C6D4]/40'
                        : 'bg-slate-600 border-slate-200 shadow-slate-500/30'
                    } ${isSelected ? 'ring-4 ring-[#35C6D4] ring-offset-2' : ''}`}
                  >
                    {loc.user?.avatar ? (
                      <img
                        src={loc.user.avatar}
                        alt={loc.user.fullName}
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      <span>{initials}</span>
                    )}
                  </div>

                  {/* Online/Offline tiny badge */}
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                      loc.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </div>
              </MarkerContent>

              {/* Tooltip on hover */}
              <MarkerTooltip>
                <div className="font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      loc.isOnline ? 'bg-emerald-400' : 'bg-slate-400'
                    }`}
                  />
                  <span>{loc.user?.fullName || 'Petugas Humas'}</span>
                </div>
              </MarkerTooltip>

              {/* Popup on click - completely borderless */}
              <MarkerPopup
                closeButton
                className={
                  compactPopup
                    ? 'w-64 max-h-[168px] overflow-y-auto overscroll-contain p-3 rounded-2xl border-0 border-none shadow-[0_12px_40px_rgba(0,0,0,0.14)] bg-white text-[#202938]'
                    : 'w-72 sm:w-80 max-h-[260px] overflow-y-auto overscroll-contain p-4.5 rounded-2xl border-0 border-none shadow-[0_12px_40px_rgba(0,0,0,0.14)] bg-white text-[#202938]'
                }
              >
                {compactPopup ? (
                  <div className="space-y-2 text-xs">
                    {/* Header ringkas: avatar, nama, peran + nomor HP */}
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 overflow-hidden shadow-xs bg-gradient-to-tr from-[#007985] to-[#35C6D4]">
                        {loc.user?.avatar ? (
                          <img src={loc.user.avatar} alt={loc.user.fullName} className="w-full h-full rounded-full object-cover" />
                        ) : (
                          <span>{initials}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="font-bold text-sm truncate leading-snug" title={loc.user?.fullName}>{loc.user?.fullName || 'Petugas Humas'}</h4>
                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                          <span className="text-[9px] font-semibold text-[#007985] bg-[#E0F7F9] px-1.5 py-px rounded-md shrink-0">
                            {loc.user?.roleLabel || 'Anggota Humas'}
                          </span>
                          {loc.user?.phone && <span className="text-[10px] text-slate-500 truncate">{loc.user.phone}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Status + alamat dalam satu baris */}
                    <div className="bg-slate-50/90 rounded-lg px-2.5 py-1.5 flex items-center gap-2 min-w-0">
                      <span className={`inline-flex items-center gap-1 text-[10px] font-semibold shrink-0 ${loc.isOnline ? 'text-emerald-700' : 'text-slate-500'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${loc.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                        {loc.isOnline ? 'Online' : 'Offline'}
                      </span>
                      <span className="w-px h-3 bg-slate-200 shrink-0" />
                      <MapPin className="w-3.5 h-3.5 text-[#35C6D4] shrink-0" />
                      <span className="flex-1 min-w-0 line-clamp-2 break-words font-medium text-slate-700" title={addressText}>{addressText}</span>
                    </div>

                    {/* Tugas aktif dalam satu baris bila ada */}
                    {(loc as any).currentActivity && (
                      <div className="bg-[#E0F7F9] rounded-lg px-2.5 py-1.5 flex items-center gap-2 min-w-0">
                        <Briefcase className="w-3.5 h-3.5 text-[#007985] shrink-0" />
                        <span className="truncate font-medium text-[#102F37]" title={(loc as any).currentActivity.title}>
                          {(loc as any).currentActivity.title}
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-px rounded bg-white text-[#007985] shrink-0">
                          {(loc as any).currentActivity.userRoleInActivity}
                        </span>
                      </div>
                    )}

                    {/* Aksi: Pilih Personel + WhatsApp/Telp ikon */}
                    <div className="flex items-center gap-2">
                      {onSelectMember && (
                        <button
                          type="button"
                          onClick={() => onSelectMember(loc)}
                          className="flex-1 py-1.5 px-3 bg-[#003D58] hover:bg-[#002F44] text-white rounded-lg text-xs font-bold text-center transition-all cursor-pointer shadow-xs shadow-[#003D58]/25 border-0"
                        >
                          Pilih Personel
                        </button>
                      )}
                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-9 shrink-0 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center justify-center transition-colors cursor-pointer shadow-xs shadow-emerald-600/25 border-0"
                          title={`Hubungi WhatsApp ${loc.user?.fullName || ''}`}
                        >
                          <MessageCircle className="w-4 h-4 fill-current" />
                        </a>
                      ) : loc.user?.phone ? (
                        <a
                          href={`tel:${loc.user.phone}`}
                          className="w-9 shrink-0 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg flex items-center justify-center transition-colors cursor-pointer border-0"
                          title={loc.user.phone}
                        >
                          <Phone className="w-4 h-4" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                ) : (
                <div className="space-y-3 text-xs">
                  {/* Header: Avatar, Nama, Peran (borderless) */}
                  <div className="flex items-center gap-3 pb-2.5">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 overflow-hidden shadow-xs ${
                        loc.isOnline
                          ? 'bg-gradient-to-tr from-[#007985] to-[#35C6D4]'
                          : 'bg-gradient-to-tr from-slate-600 to-slate-500'
                      }`}
                    >
                      {loc.user?.avatar ? (
                        <img
                          src={loc.user.avatar}
                          alt={loc.user.fullName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{initials}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-[#202938] text-sm truncate leading-snug">
                        {loc.user?.fullName || 'Petugas Humas'}
                      </h4>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[10px] font-semibold text-[#007985] bg-[#E0F7F9] px-2 py-0.5 rounded-md">
                          {loc.user?.roleLabel || 'Anggota Humas'}
                        </span>
                        {loc.user?.phone && (
                          <span className="text-[11px] text-slate-500 font-normal truncate">
                            {loc.user.phone}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Status row: Online/Offline Badge & Timestamp (borderless) */}
                  <div className="flex items-center justify-between text-[11px]">
                    {loc.isOnline ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold bg-emerald-50 text-emerald-700">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Online di Lapangan</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold bg-slate-100 text-slate-600">
                        <span className="w-2 h-2 rounded-full bg-slate-400" />
                        <span>Offline (Standby)</span>
                      </span>
                    )}
                    <span className="text-[10px] text-slate-400 flex items-center gap-1 font-medium">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>
                        {new Date(loc.updatedAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        WIB
                      </span>
                    </span>
                  </div>

                  {/* Lokasi / Address Card (borderless) */}
                  <div className="bg-slate-50/90 p-2.5 rounded-xl text-[11px] text-slate-700 space-y-0.5">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#35C6D4] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">
                          {loc.isOnline ? 'Lokasi Presensi' : 'Posisi Terakhir'}
                        </span>
                        <span className="line-clamp-2 font-medium text-[#202938]">
                          {!loc.address ||
                          loc.address.trim().toLowerCase() === 'tidak aktif' ||
                          loc.address.trim().toLowerCase() === 'offline'
                            ? loc.isOnline
                              ? 'Area Kampus Polinela'
                              : 'Area Kampus Polinela (GPS Standby)'
                            : loc.address}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Current Activity if assigned (borderless) */}
                  {(loc as any).currentActivity && (
                    <div className="bg-[#E0F7F9] p-2.5 rounded-xl text-[11px] text-[#007985] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold flex items-center gap-1 text-[#007985] text-[10px]">
                          <Briefcase className="w-3 h-3 text-[#007985]" />
                          Tugas Lapangan Aktif
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white text-[#007985]">
                          {(loc as any).currentActivity.userRoleInActivity}
                        </span>
                      </div>
                      <p className="font-semibold text-[#102F37] truncate">
                        {(loc as any).currentActivity.title}
                      </p>
                    </div>
                  )}

                  {/* Action Buttons: Pilih Personel & Hubungi WhatsApp (borderless) */}
                  <div className="pt-1 flex items-center gap-2">
                    {onSelectMember && (
                      <button
                        type="button"
                        onClick={() => onSelectMember(loc)}
                        className="flex-1 py-2 px-3 bg-[#003D58] hover:bg-[#002F44] active:bg-[#00263A] text-white rounded-xl text-xs font-bold text-center transition-all cursor-pointer shadow-xs shadow-[#003D58]/25 border-0"
                      >
                        Pilih Personel
                      </button>
                    )}
                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${
                          onSelectMember ? 'px-3' : 'w-full'
                        } py-2 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-colors border-0`}
                        title={`Hubungi WhatsApp ${loc.user?.fullName || ''}`}
                      >
                        <MessageCircle className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Hubungi via WhatsApp</span>
                      </a>
                    ) : loc.user?.phone ? (
                      <a
                        href={`tel:${loc.user.phone}`}
                        className="w-full py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border-0"
                      >
                        <Phone className="w-3.5 h-3.5 text-slate-500" />
                        <span>{loc.user.phone}</span>
                      </a>
                    ) : null}
                  </div>
                </div>
                )}
              </MarkerPopup>
            </MapMarker>
          );
        })}
      </Map>
    </div>
  );
}
