import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, MapPin } from 'lucide-react';
import { buildGoogleMapsUrl } from '../utils/format';

export interface MapUnitPoint {
  id: string;
  kodeUnit: string;
  namaUnit: string;
  customerNama?: string;
  lokasi: string;
  lat: number;
  lng: number;
  status: string;
}

interface UnitMapProps {
  points: MapUnitPoint[];
  height?: number;
}

function safeInvalidateSize(map: L.Map | null) {
  if (!map) return;
  try {
    const container = map.getContainer();
    if (!container || !container.isConnected) return;
    if (!(map as unknown as { _mapPane?: HTMLElement })._mapPane) return;
    map.invalidateSize({ animate: false });
  } catch {
    // Ignore invalidateSize errors on unmounted/detached Leaflet map
  }
}

export const UnitMap: React.FC<UnitMapProps> = ({ points, height = 280 }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    if (!mapRef.current) {
      // Solo Raya default center (Surakarta)
      mapRef.current = L.map(containerRef.current, {
        center: [-7.5666, 110.8167],
        zoom: 12,
        scrollWheelZoom: false,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(mapRef.current);
    }

    const map = mapRef.current;
    if (!(map as unknown as { _mapPane?: HTMLElement })._mapPane) return;

    // Clear existing markers
    map.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker || layer instanceof L.Marker) {
        map.removeLayer(layer);
      }
    });

    const validPoints = points.filter(
      (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
    );

    if (validPoints.length > 0) {
      const bounds = L.latLngBounds([]);
      for (const p of validPoints) {
        const marker = L.circleMarker([p.lat, p.lng], {
          radius: 9,
          color: '#0A2540',
          weight: 2,
          fillColor: '#0284C7',
          fillOpacity: 0.9,
        }).addTo(map);

        const gmaps = buildGoogleMapsUrl(p.lat, p.lng);
        const safePopup = document.createElement('div');
        safePopup.className = 'text-xs space-y-1';

        const titleEl = document.createElement('div');
        titleEl.className = 'font-bold text-[#0A2540]';
        titleEl.textContent = `${p.kodeUnit} · ${p.namaUnit}`;
        safePopup.appendChild(titleEl);

        if (p.customerNama) {
          const custEl = document.createElement('div');
          custEl.textContent = `Penyewa: ${p.customerNama}`;
          safePopup.appendChild(custEl);
        }

        const locEl = document.createElement('div');
        locEl.textContent = p.lokasi || 'Solo Raya';
        safePopup.appendChild(locEl);

        const linkEl = document.createElement('a');
        linkEl.href = gmaps;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
        linkEl.className = 'inline-block mt-1 font-semibold text-[#0284C7] underline';
        linkEl.textContent = 'Buka di OpenStreetMap →';
        safePopup.appendChild(linkEl);

        marker.bindPopup(safePopup);
        bounds.extend([p.lat, p.lng]);
      }

      if (validPoints.length === 1) {
        map.setView([validPoints[0].lat, validPoints[0].lng], 15);
      } else {
        map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
      }
    } else {
      map.setView([-7.5666, 110.8167], 12);
    }

    const timer = window.setTimeout(() => {
      if (mapRef.current === map) {
        safeInvalidateSize(map);
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
    };
  }, [points]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Ignore cleanup errors if map already removed
        }
        mapRef.current = null;
      }
    };
  }, []);

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        style={{ height: `${height}px` }}
        className="w-full rounded-xl border border-sky-400/25 overflow-hidden z-0 relative bg-[#091226]"
      />

      {points.length === 0 ? (
        <p className="text-xs text-slate-400">
          Belum ada unit sewa aktif dengan koordinat GPS. Rekam GPS melalui menu <strong className="text-slate-200">Lokasi Penggunaan Freezer</strong> atau saat menambah transaksi.
        </p>
      ) : (
        <div className="divide-y divide-white/10 border border-sky-400/20 rounded-xl bg-[#091329]/85">
          {points.map((p) => (
            <div key={p.id} className="p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {p.kodeUnit} · {p.namaUnit}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  {p.customerNama ? `${p.customerNama} · ` : ''}
                  {p.lokasi || 'Koordinat GPS aktif'}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                  {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                </div>
              </div>
              <a
                href={buildGoogleMapsUrl(p.lat, p.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-sky-400/30 bg-sky-500/15 text-xs font-semibold text-cyan-200 hover:bg-sky-500/25 inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5" />
                Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
