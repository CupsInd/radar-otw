'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Navigation, X } from 'lucide-react';
import { buildRadarTileUrl } from '@/lib/rainviewer';
import { reverseGeocode } from '@/lib/routing';
import type { LatLng, RadarFrame, RouteAnalysis, RouteData } from '@/lib/types';

interface RadarMapProps {
  origin: LatLng;
  radarHost: string;
  activeFrame: RadarFrame | null;
  route: RouteData | null;
  analysis: RouteAnalysis | null;
  isLocating: boolean;
  onRequestLocate: () => void;
  onSelectMapDestination: (dest: { lat: number; lng: number; label: string; address: string }) => void;
}

interface DroppedPin {
  lat: number;
  lng: number;
  label: string;
  address: string;
  loading: boolean;
}

export default function RadarMap({
  origin,
  radarHost,
  activeFrame,
  route,
  analysis,
  isLocating,
  onRequestLocate,
  onSelectMapDestination,
}: RadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const radarLayerRef = useRef<L.TileLayer | null>(null);
  const originMarkerRef = useRef<L.CircleMarker | null>(null);
  const originPulseRef = useRef<L.CircleMarker | null>(null);
  const destMarkerRef = useRef<L.CircleMarker | null>(null);
  const droppedMarkerRef = useRef<L.CircleMarker | null>(null);
  const routeGroupRef = useRef<L.LayerGroup | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const hasCenteredOnceRef = useRef(false);

  const [droppedPin, setDroppedPin] = useState<DroppedPin | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [origin.lat, origin.lng],
      zoom: 9,
      zoomControl: false,
      attributionControl: false,
      minZoom: 5,
      maxZoom: 18,
    });

    // OpenStreetMap basemap styled into Dark Mode via CSS filter (Rp 0, tanpa API key)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'basemap-dark-tiles',
    }).addTo(map);

    // Compact attribution bottom-right above timeline
    L.control
      .attribution({ position: 'topright', prefix: false })
      .addAttribution('© OpenStreetMap · RainViewer')
      .addTo(map);

    routeGroupRef.current = L.layerGroup().addTo(map);

    const dropAt = async (latlng: L.LatLng) => {
      const { lat, lng } = latlng;
      setDroppedPin({
        lat,
        lng,
        label: 'Mencari alamat...',
        address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        loading: true,
      });

      const rev = await reverseGeocode(lat, lng);
      setDroppedPin((prev) => {
        if (!prev || Math.abs(prev.lat - lat) > 0.0001 || Math.abs(prev.lng - lng) > 0.0001) {
          return prev;
        }
        return {
          lat,
          lng,
          label: rev?.label || 'Titik Terpilih',
          address: rev?.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          loading: false,
        };
      });
    };

    // Single tap / click on map -> show "Cek Jalur ke Sini"
    map.on('click', (e: L.LeafletMouseEvent) => {
      void dropAt(e.latlng);
    });

    // Long press / contextmenu on map -> also show "Cek Jalur ke Sini"
    map.on('contextmenu', (e: L.LeafletMouseEvent) => {
      void dropAt(e.latlng);
    });

    map.on('mousedown', (e: L.LeafletMouseEvent) => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        void dropAt(e.latlng);
      }, 550);
    });

    map.on('mouseup dragstart zoomstart', () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    });

    mapRef.current = map;

    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update user origin marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!originPulseRef.current) {
      originPulseRef.current = L.circleMarker([origin.lat, origin.lng], {
        radius: 16,
        color: '#38BDF8',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#38BDF8',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(map);
    } else {
      originPulseRef.current.setLatLng([origin.lat, origin.lng]);
    }

    if (!originMarkerRef.current) {
      originMarkerRef.current = L.circleMarker([origin.lat, origin.lng], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: '#0EA5E9',
        fillOpacity: 1,
      })
        .bindTooltip('Posisi Kamu', { direction: 'top', offset: [0, -8] })
        .addTo(map);
    } else {
      originMarkerRef.current.setLatLng([origin.lat, origin.lng]);
    }

    if (!hasCenteredOnceRef.current && !route) {
      map.setView([origin.lat, origin.lng], 9, { animate: true });
      hasCenteredOnceRef.current = true;
    }
  }, [origin, route]);

  // Sync RainViewer radar tile layer to active timeline frame
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeFrame || !radarHost) return;

    const tileUrl = buildRadarTileUrl(radarHost, activeFrame.path);
    const nextLayer = L.tileLayer(tileUrl, {
      opacity: 0.85,
      zIndex: 200,
      maxNativeZoom: 7,
      maxZoom: 18,
      crossOrigin: 'anonymous',
      className: 'radar-rain-tiles',
    });

    nextLayer.addTo(map);
    const prevLayer = radarLayerRef.current;
    radarLayerRef.current = nextLayer;

    // Remove previous layer slightly after next begins painting for smoother scrubbing
    const cleanupTimer = window.setTimeout(() => {
      if (prevLayer && map.hasLayer(prevLayer)) {
        map.removeLayer(prevLayer);
      }
    }, 180);

    return () => {
      window.clearTimeout(cleanupTimer);
    };
  }, [radarHost, activeFrame]);

  // Draw segmented route polylines colored by dBZ
  useEffect(() => {
    const map = mapRef.current;
    const group = routeGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }

    if (!route) return;

    if (analysis && analysis.segments.length > 0) {
      // Dark outer casing for high contrast over radar tiles
      L.polyline(route.coordinates, {
        color: '#080D16',
        weight: 8,
        opacity: 0.85,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      // Colored segments per dBZ intensity
      for (const seg of analysis.segments) {
        L.polyline(seg.coords, {
          color: seg.color,
          weight: 4.5,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        })
          .bindTooltip(
            seg.dbz > 0 ? `Intensitas: ${seg.dbz} dBZ` : 'Segmen Cerah (0 dBZ)',
            { sticky: true, className: 'radar-tooltip' }
          )
          .addTo(group);
      }
    } else {
      // Fallback before dBZ sampling finishes
      L.polyline(route.coordinates, {
        color: '#38BDF8',
        weight: 5,
        opacity: 0.85,
        dashArray: '8 8',
      }).addTo(group);
    }

    destMarkerRef.current = L.circleMarker([route.destination.lat, route.destination.lng], {
      radius: 8,
      color: '#080D16',
      weight: 2.5,
      fillColor: '#FACC15',
      fillOpacity: 1,
    })
      .bindTooltip(route.destinationLabel, { direction: 'top', offset: [0, -10] })
      .addTo(map);
  }, [route, analysis]);

  // Fit bounds when a new route arrives (not on every slider scrub)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route || route.coordinates.length < 2) return;
    const bounds = L.latLngBounds(route.coordinates as L.LatLngExpression[]);
    map.fitBounds(bounds, {
      paddingTopLeft: [28, 150],
      paddingBottomRight: [28, 260],
      maxZoom: 15,
      animate: true,
    });
  }, [route]);

  // Show temporary marker for dropped pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (droppedMarkerRef.current) {
      map.removeLayer(droppedMarkerRef.current);
      droppedMarkerRef.current = null;
    }

    if (droppedPin) {
      droppedMarkerRef.current = L.circleMarker([droppedPin.lat, droppedPin.lng], {
        radius: 8,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#FACC15',
        fillOpacity: 1,
      }).addTo(map);
    }
  }, [droppedPin]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    onRequestLocate();
    map.flyTo([origin.lat, origin.lng], 13, { duration: 0.7 });
  };

  return (
    <div className="map-shell">
      <div ref={containerRef} className="leaflet-canvas" aria-label="Peta Radar Cuaca RadarOTW" />

      {/* Right-edge floating locate button */}
      <div className="map-side-controls">
        <button
          id="btn-locate-me"
          type="button"
          className={`icon-fab ${isLocating ? 'is-spinning' : ''}`}
          onClick={handleRecenter}
          title="Pusatkan ke lokasi saya"
          aria-label="Pusatkan ke lokasi saya"
        >
          <Crosshair size={19} />
        </button>
      </div>

      {/* Tap / Long-Press "Cek Jalur ke Sini" floating card */}
      {droppedPin && (
        <div className="dropped-pin-card" role="dialog" aria-label="Titik tujuan di peta">
          <div className="dropped-pin-header">
            <div className="dropped-pin-text">
              <span className="dropped-pin-kicker">TITIK DI PETA</span>
              <strong className="dropped-pin-title">{droppedPin.label}</strong>
              <span className="dropped-pin-sub">{droppedPin.address}</span>
            </div>
            <button
              type="button"
              className="btn-ghost-icon"
              onClick={() => setDroppedPin(null)}
              aria-label="Tutup titik peta"
            >
              <X size={16} />
            </button>
          </div>
          <button
            id="btn-check-dropped-pin"
            type="button"
            className="btn-primary-yellow"
            disabled={droppedPin.loading}
            onClick={() => {
              onSelectMapDestination({
                lat: droppedPin.lat,
                lng: droppedPin.lng,
                label: droppedPin.label,
                address: droppedPin.address,
              });
              setDroppedPin(null);
            }}
          >
            <Navigation size={15} />
            <span>Cek Jalur ke Sini</span>
          </button>
        </div>
      )}
    </div>
  );
}
