import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PinReferenceButton } from '../planner/PinReferenceButton';
import L from 'leaflet';
import type { Spot, SpotStatus } from '../../types';
import { REGIONS } from '../../data/regions';
import { getStatusBadgeInfo, getEffectiveSeasonalStatus } from '../../utils/season';
import { getSpotMarkerSymbol, isUpcomingCandidate } from '../../utils/upcomingSpots';
import { Compass, Layers, Key, Check, ExternalLink } from 'lucide-react';
import { type FilmLab } from '../../data/filmLabsData';
import { MapSpotLegend } from './MapSpotLegend';
import { useCatalogRevision } from '../../hooks/useCatalogRevision';
import { escapeAttribute, spotImageSrc, SPOT_IMAGE_PLACEHOLDER, SPOT_IMAGE_WIDTH } from '../../utils/spotMedia';

interface SpotMapProps {
  editorial?: boolean;
  spots: Spot[];
  activeRegionId: string;
  selectedSpot: Spot | null;
  onSelectSpot: (spot: Spot) => void;
  userCoords: { lat: number; lng: number } | null;
  className?: string;
  isPickingLocation?: boolean;
  pickedLocation?: { lat: number; lng: number; address?: string } | null;
  onPickLocation?: (coords: { lat: number; lng: number }) => void;
  filmLabs?: FilmLab[];
  showFilmLabs?: boolean;
  selectedFilmLab?: FilmLab | null;
  onSelectFilmLab?: (lab: FilmLab) => void;
  focusedCoordinates?: { lat: number; lng: number; zoom?: number } | null;
  statusFilter?: 'ALL' | SpotStatus;
  onToggleStatusFilter?: (status: SpotStatus) => void;
  onMapReady?: (map: L.Map | null) => void;
}

type TileProvider = 'osm' | 'esri' | 'carto';

// CARTO Voyager is the default because the OSM tile CDN drops some mobile
// in-app browsers. Failures walk this ring (osm → carto → esri) before the alert.
const TILE_FALLBACK_ORDER: TileProvider[] = ['osm', 'carto', 'esri'];
const DEFAULT_TILE_PROVIDER: TileProvider = 'carto';
const TILE_ERROR_LIMIT = 4;
const TILE_FALLBACK_MS = 5000;
const TILE_REFERRER_POLICY = 'strict-origin-when-cross-origin' as const;

const nextTileProvider = (current: TileProvider): TileProvider => {
  const index = TILE_FALLBACK_ORDER.indexOf(current);
  return TILE_FALLBACK_ORDER[(index + 1) % TILE_FALLBACK_ORDER.length];
};

export const SpotMap: React.FC<SpotMapProps> = ({
  editorial = false,
  spots,
  activeRegionId,
  selectedSpot,
  onSelectSpot,
  userCoords,
  className = '',
  isPickingLocation = false,
  pickedLocation = null,
  onPickLocation,
  filmLabs,
  showFilmLabs = true,
  selectedFilmLab,
  onSelectFilmLab,
  focusedCoordinates,
  statusFilter = 'ALL',
  onToggleStatusFilter,
  onMapReady
}) => {
  const catalogRevision = useCatalogRevision();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [popupReference, setPopupReference] = useState<{ container: HTMLElement; spot: Spot } | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const lastRegionRef = useRef(activeRegionId);
  const onMapReadyRef = useRef(onMapReady);
  onMapReadyRef.current = onMapReady;
  const successfulTileRef = useRef(false);
  const tileErrorCountRef = useRef(0);
  const attemptedProvidersRef = useRef<Set<TileProvider>>(new Set());
  const fallbackTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const tileProviderRef = useRef<TileProvider>(DEFAULT_TILE_PROVIDER);
  const [tileError, setTileError] = useState(false);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const filmLabsLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const selectedFilmMarkerRef = useRef<L.Marker | null>(null);

  const CARTO_DEFAULT_KEY = 'cb1_469u_1_6a12a7c07d0c9adf82fe0c70';

  const [tileProvider, setTileProvider] = useState<TileProvider>(DEFAULT_TILE_PROVIDER);
  const [cartoApiKey, setCartoApiKey] = useState<string>(() => {
    try {
      const stored = localStorage.getItem('carto_api_key');
      if (!stored) {
        localStorage.setItem('carto_api_key', CARTO_DEFAULT_KEY);
        return CARTO_DEFAULT_KEY;
      }
      return stored;
    } catch {
      return CARTO_DEFAULT_KEY;
    }
  });
  const cartoApiKeyRef = useRef(cartoApiKey);
  cartoApiKeyRef.current = cartoApiKey;
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [tempKeyInput, setTempKeyInput] = useState(cartoApiKey);
  const [keySaved, setKeySaved] = useState(false);
  const [d1FilmLabs, setD1FilmLabs] = useState<FilmLab[]>([]);

  useEffect(() => {
    let active = true;
    const apiBase = import.meta.env.VITE_API_URL || '';
    fetch(`${apiBase}/api/labs`).then(async (response) => {
      if (!response.ok) throw new Error(`Lỗi tải lab (${response.status})`);
      const rows: unknown = await response.json();
      if (!Array.isArray(rows)) return [];
      return rows.flatMap((value) => {
        const row = value as Record<string, unknown>;
        const lat = Number(row.lat);
        const lng = Number(row.lng);
        if (row.lat == null || row.lng == null || String(row.lat).trim() === '' || String(row.lng).trim() === ''
          || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return [];
        const address = String(row.address || '');
        let availableFilms: string[] = [];
        try { const stock = typeof row.in_stock_films === 'string' ? JSON.parse(row.in_stock_films) : row.inStockFilms; if (Array.isArray(stock)) availableFilms = stock.map(String); } catch { availableFilms = []; }
        return [{ id: String(row.id), name: String(row.name || ''), address, district: String(row.district || ''), lat, lng,
          openingHours: String(row.opening_hours || ''), availableFilms, phone: String(row.hotline || ''),
          fanpageUrl: String(row.fanpage_url || ''), googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`, services: [] } satisfies FilmLab];
      });
    }).then((rows) => { if (active) setD1FilmLabs(rows); })
      .catch((error: unknown) => { console.warn('Không tải được lab cho bản đồ từ D1.', error); if (active) setD1FilmLabs([]); });
    return () => { active = false; };
  }, [catalogRevision]);

  // Single hostname per provider: OSM's a/b/c aliases are deprecated, and extra
  // subdomains are a common failure point in mobile in-app browsers.
  const getTileConfig = (provider: TileProvider, key: string) => {
    const referrerPolicy = TILE_REFERRER_POLICY;
    switch (provider) {
      case 'esri':
        return {
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          options: {
            maxZoom: 19,
            maxNativeZoom: 16,
            referrerPolicy,
            attribution: '&copy; Esri &mdash; World Light Gray'
          }
        };
      case 'carto':
        return {
          url: key
            ? `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`
            : 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
          options: {
            maxZoom: 19,
            referrerPolicy,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>'
          }
        };
      case 'osm':
      default:
        return {
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          options: {
            maxZoom: 19,
            referrerPolicy,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          }
        };
    }
  };

  const clearFallbackTimer = () => {
    if (fallbackTimerRef.current != null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  const switchTileLayerRef = useRef<(provider: TileProvider, source: 'user' | 'fallback') => void>(() => {});
  const considerFallbackRef = useRef<(provider: TileProvider, layer: L.TileLayer) => void>(() => {});

  const attachTileStatus = (layer: L.TileLayer, provider: TileProvider) => {
    successfulTileRef.current = false;
    tileErrorCountRef.current = 0;
    setTileError(false);
    clearFallbackTimer();
    fallbackTimerRef.current = window.setTimeout(() => {
      considerFallbackRef.current(provider, layer);
    }, TILE_FALLBACK_MS);
    layer.on('tileload', () => {
      if (tileLayerRef.current !== layer) return;
      successfulTileRef.current = true;
      tileErrorCountRef.current = 0;
      clearFallbackTimer();
      setTileError(false);
    });
    layer.on('tileerror', () => {
      if (tileLayerRef.current !== layer || successfulTileRef.current) return;
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= TILE_ERROR_LIMIT) {
        clearFallbackTimer();
        considerFallbackRef.current(provider, layer);
      }
    });
  };

  switchTileLayerRef.current = (provider, source) => {
    clearFallbackTimer();
    if (source === 'user') attemptedProvidersRef.current = new Set();
    attemptedProvidersRef.current.add(provider);
    tileProviderRef.current = provider;
    setTileProvider(provider);
    successfulTileRef.current = false;
    tileErrorCountRef.current = 0;
    setTileError(false);
    const map = mapInstanceRef.current;
    if (!map) return;
    tileLayerRef.current?.remove();
    const { url, options } = getTileConfig(provider, cartoApiKeyRef.current);
    const layer = L.tileLayer(url, options).addTo(map);
    tileLayerRef.current = layer;
    attachTileStatus(layer, provider);
  };

  considerFallbackRef.current = (provider, layer) => {
    if (tileLayerRef.current !== layer || successfulTileRef.current || tileProviderRef.current !== provider) return;
    let candidate = provider;
    for (let step = 0; step < TILE_FALLBACK_ORDER.length; step += 1) {
      candidate = nextTileProvider(candidate);
      if (!attemptedProvidersRef.current.has(candidate)) {
        switchTileLayerRef.current(candidate, 'fallback');
        return;
      }
    }
    setTileError(true);
  };

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    // Default center must default to Hanoi (lat: 21.0378, lng: 105.8396) as per Google Maps Layout Rules
    const hanoiRegion = REGIONS.find(r => r.id === 'hanoi') || { lat: 21.0378, lng: 105.8396, zoom: 13.5 };
    const initialRegion = (lastRegionRef.current && lastRegionRef.current !== 'all')
      ? (REGIONS.find(r => r.id === lastRegionRef.current) || hanoiRegion)
      : hanoiRegion;

    const map = L.map(mapContainerRef.current, {
      center: [initialRegion.lat, initialRegion.lng],
      zoom: initialRegion.zoom || 13.5,
      zoomControl: false,
      attributionControl: false
    });

    mapInstanceRef.current = map;
    switchTileLayerRef.current(DEFAULT_TILE_PROVIDER, 'user');

    // Zoom control in bottom right
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Attribution
    L.control.attribution({ position: 'bottomleft', prefix: false })
      .addAttribution('&copy; Chụp Gì Bây Giờ')
      .addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;
    const filmLabsLayer = L.layerGroup();
    filmLabsLayerRef.current = filmLabsLayer;
    mapInstanceRef.current = map;
    onMapReadyRef.current?.(map);

    // Observe container resizing to automatically invalidateSize
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      clearFallbackTimer();
      resizeObserver.disconnect();
      onMapReadyRef.current?.(null);
      map.remove();
      tileLayerRef.current = null;
      mapInstanceRef.current = null;
    };
  }, []); // eslint-disable-next-line react-hooks/exhaustive-deps — map init runs once, region/tile changes handled separately

  const handleSwitchProvider = (provider: TileProvider) => {
    switchTileLayerRef.current(provider, 'user');
  };

  // Save Carto API Key
  const handleSaveApiKey = () => {
    const cleanKey = tempKeyInput.trim();
    setCartoApiKey(cleanKey);
    try {
      localStorage.setItem('carto_api_key', cleanKey);
    } catch (e) {
      console.error(e);
    }
    setKeySaved(true);
    setTimeout(() => {
      setKeySaved(false);
      setShowKeyModal(false);
    }, 1200);

    cartoApiKeyRef.current = cleanKey;
    if (mapInstanceRef.current) switchTileLayerRef.current('carto', 'user');
  };

  // Update Region Center only when the user changes it (initial center already set).
  useEffect(() => {
    if (!mapInstanceRef.current || lastRegionRef.current === activeRegionId) return;
    lastRegionRef.current = activeRegionId;
    const region = REGIONS.find(r => r.id === activeRegionId);
    if (region) {
      mapInstanceRef.current.flyTo([region.lat, region.lng], region.zoom, {
        duration: 1.2
      });
    }
  }, [activeRegionId]);

  // Update Markers when spots or selection change
  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;

    markersLayerRef.current.clearLayers();

    spots.forEach((spot) => {
      const isSelected = selectedSpot?.id === spot.id;
      if (editorial) {
        const safeName = spot.name.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character);
        const pinHtml = `<span class="editorial-map-pin${isSelected ? ' is-selected' : ''}"><span class="editorial-map-dot"></span><span class="editorial-map-label">${safeName}</span></span>`;
        const icon = L.divIcon({ className: 'editorial-marker', html: pinHtml, iconSize: [20, 20], iconAnchor: [10, 10] });
        L.marker([spot.lat, spot.lng], { icon, title: spot.name, alt: spot.name, zIndexOffset: isSelected ? 1000 : 0 })
          .on('click', () => { if (!isPickingLocation) onSelectSpot(spot); })
          .addTo(markersLayerRef.current!);
        return;
      }
      const status = getEffectiveSeasonalStatus(spot.seasonalTrend);
      const statusInfo = getStatusBadgeInfo(status, spot.seasonalTrend.daysLeftInPeak);

      let markerBg = '#1C1D1F';
      let pulseRing = '';

      if (status === 'PEAK') {
        markerBg = '#C85A32'; // Terracotta
        pulseRing = '<div class="absolute -inset-1.5 border-2 border-terracotta rounded-none animate-ping opacity-60 pointer-events-none"></div>';
      } else if (status === 'ENDING_SOON') {
        markerBg = '#E09F3E'; // Amber
      } else {
        markerBg = '#4A5844'; // Olive
      }

      const iconHtml = `
        <div class="relative cursor-pointer transition-transform hover:scale-110 ${isSelected ? 'scale-125 z-50' : 'z-20'}" style="opacity:${spot.outOfSeason ? 0.45 : 1}" title="${spot.outOfSeason ? 'Ngoài mùa này' : ''}">
          ${pulseRing}
          <div style="background-color: ${markerBg}; border: 1.5px solid #1C1D1F; box-shadow: 2px 2px 0px #1C1D1F;" 
               class="w-7 h-7 flex items-center justify-center text-white font-mono text-[11px] font-bold">
            ${getSpotMarkerSymbol(spot.seasonalTrend)}
          </div>
          <div class="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[5px] border-t-slateInk mx-auto"></div>
        </div>
      `;

      const customIcon = L.divIcon({
        className: 'custom-spot-marker',
        html: iconHtml,
        iconSize: [28, 33],
        iconAnchor: [14, 33],
        popupAnchor: [0, -32]
      });

      const marker = L.marker([spot.lat, spot.lng], { icon: customIcon, title: spot.name, alt: spot.name });

      // Editorial Viewfinder Popup
      const popupContent = `
        <div style="width: 250px; font-family: 'Manrope', system-ui, sans-serif;" class="overflow-hidden">
          <div style="position: relative; height: 120px; background-color: #1C1D1F;">
            <img src="${escapeAttribute(spotImageSrc(spot.coverImageUrl, SPOT_IMAGE_WIDTH.popup))}" data-full="${escapeAttribute(spot.coverImageUrl || SPOT_IMAGE_PLACEHOLDER)}" onerror="if(this.dataset.full&&this.getAttribute('src')!==this.dataset.full){this.src=this.dataset.full}else{this.onerror=null;this.src='${SPOT_IMAGE_PLACEHOLDER}'}" style="width: 100%; height: 100%; object-fit: cover;" alt="${escapeAttribute(spot.name)}" loading="lazy" decoding="async" />
            <div data-reference-pin></div>
            <span style="position: absolute; top: 6px; left: 6px; font-family: 'IBM Plex Mono', monospace; font-size: 9px; font-weight: 700; background: ${markerBg}; color: #fff; padding: 2px 5px; border: 1px solid #1C1D1F;">
              ${isUpcomingCandidate(spot.seasonalTrend) ? 'Địa điểm chụp ảnh' : statusInfo.label}
            </span>
          </div>
          <div style="padding: 10px; background-color: var(--ui-surface);">
            <div style="font-family: 'IBM Plex Mono', monospace; font-size: 10px; color: var(--ui-accent); font-weight: 700; text-transform: uppercase;">
              ${isUpcomingCandidate(spot.seasonalTrend) ? 'ĐỊA ĐIỂM THEO STYLE' : spot.seasonalTrend.trendTitle}
            </div>
            <div style="font-family: 'Fraunces', Georgia, serif; font-weight: 700; font-size: 14px; color: var(--ui-text); margin: 3px 0; line-height: 1.2;">
              ${spot.name}
            </div>
            <div style="font-size: 11px; color: var(--ui-muted); margin-bottom: 8px;">
              ☀️ ${spot.bestTimeDescription}
            </div>
            <button id="view-spot-${spot.id}" style="width: 100%; background-color: #1C1D1F; color: #fff; border: 1px solid #1C1D1F; font-family: 'IBM Plex Mono', monospace; font-size: 11px; font-weight: 700; padding: 5px 0; cursor: pointer;">
              XEM HỒ SƠ ĐIỂM CHỤP →
            </button>
          </div>
        </div>
      `;

      marker.bindPopup(popupContent, {
        closeButton: true,
        maxWidth: 260
      });

      marker.on('popupopen', () => {
        const container = marker.getPopup()?.getElement()?.querySelector<HTMLElement>('[data-reference-pin]');
        if (container) setPopupReference({ container, spot });
        const btn = document.getElementById(`view-spot-${spot.id}`);
        if (btn) {
          btn.onclick = () => onSelectSpot(spot);
        }
      });

      marker.addTo(markersLayerRef.current!);
      marker.on('popupclose', () => setPopupReference(current => current?.spot.id === spot.id ? null : current));
    });

    // Handle user location marker
    if (userCoords && mapInstanceRef.current) {
      if (userMarkerRef.current) {
        userMarkerRef.current.remove();
      }

      const userIcon = L.divIcon({
        className: 'user-location-marker',
        html: `
          <div class="relative flex h-12 w-11 items-start justify-center">
            <span class="absolute left-1/2 top-1.5 h-8 w-8 -translate-x-1/2 rounded-full bg-[#C76B3C]/25 animate-ping"></span>
            <svg xmlns="http://www.w3.org/2000/svg" width="42" height="48" viewBox="0 0 42 48" fill="none" style="position:relative;z-index:1;filter:drop-shadow(0 2px 4px rgba(44,38,33,.35))">
              <path d="M21 2.5C10.8 2.5 2.5 10.5 2.5 20.4c0 12.1 18.5 25.1 18.5 25.1s18.5-13 18.5-25.1C39.5 10.5 31.2 2.5 21 2.5Z" fill="#C76B3C" stroke="#FAF8F4" stroke-width="2.5"/>
              <circle cx="21" cy="19" r="10.5" fill="#FAF8F4"/>
              <circle cx="17.5" cy="17.5" r="1.25" fill="#2C2621"/>
              <circle cx="24.5" cy="17.5" r="1.25" fill="#2C2621"/>
              <path d="M17 21c1.05 2.05 2.4 3.1 4 3.1s2.95-1.05 4-3.1" stroke="#2C2621" stroke-width="1.7" stroke-linecap="round"/>
              <path d="M32.5 9.5v3m-1.5-1.5h3" stroke="#F3CF93" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
          </div>
        `,
        iconSize: [42, 48],
        iconAnchor: [21, 46],
        popupAnchor: [0, -44]
      });

      userMarkerRef.current = L.marker([userCoords.lat, userCoords.lng], { icon: userIcon })
        .bindPopup(`<strong style="font-family: 'IBM Plex Mono', monospace">Vị trí của bạn</strong>`)
        .addTo(mapInstanceRef.current);
    }
  }, [spots, selectedSpot, userCoords, onSelectSpot, editorial, isPickingLocation]);

  // Render Film Lab Markers Layer (cuộn film hoặc ống kính màu hổ phách)
  useEffect(() => {
    if (!mapInstanceRef.current || !filmLabsLayerRef.current) return;
    const layer = filmLabsLayerRef.current;
    layer.clearLayers();
    if (!showFilmLabs) {
      layer.removeFrom(mapInstanceRef.current);
      return;
    }
    layer.addTo(mapInstanceRef.current);

    const labs = filmLabs || d1FilmLabs;
    labs.forEach((lab) => {
      const isSelected = selectedFilmLab?.id === lab.id && (selectedFilmLab.category || 'filmLab') === (lab.category || 'filmLab');

      const labIconHtml = `
        <div class="relative cursor-pointer transition-transform hover:scale-125 ${isSelected ? 'scale-125 z-50' : 'z-30'}" title="${lab.name} - ${lab.address}">
          <div style="background-color: var(--ui-surface); border: 2px solid #C76B3C; box-shadow: 0 2px 10px rgba(199, 107, 60, 0.35);"
               class="w-8 h-8 rounded-full flex items-center justify-center text-[#C76B3C]">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/></svg>
          </div>
          <div class="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px] border-t-[#C76B3C] mx-auto -mt-[1px]"></div>
        </div>
      `;

      const customLabIcon = L.divIcon({
        className: 'film-lab-marker',
        html: labIconHtml,
        iconSize: [28, 33],
        iconAnchor: [14, 33],
        popupAnchor: [0, -32]
      });

      const marker = L.marker([lab.lat, lab.lng], { icon: customLabIcon, title: lab.name });

      marker.on('click', () => {
        onSelectFilmLab?.(lab);
      });

      marker.addTo(filmLabsLayerRef.current!);
    });
  }, [filmLabs, d1FilmLabs, selectedFilmLab, onSelectFilmLab, showFilmLabs]);

  // A shop selected from a drawer remains visible without joining the normal Lab overlay.
  useEffect(() => {
    const map = mapInstanceRef.current;
    selectedFilmMarkerRef.current?.remove();
    selectedFilmMarkerRef.current = null;
    if (!map || !selectedFilmLab) return;
    const { lat, lng } = selectedFilmLab;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
    const inOverlay = showFilmLabs && (filmLabs || d1FilmLabs).some(lab => lab.id === selectedFilmLab.id
      && (lab.category || 'filmLab') === (selectedFilmLab.category || 'filmLab'));
    if (inOverlay) return;
    const icon = L.divIcon({
      className: 'selected-film-location-marker',
      html: '<div style="background:#FAF8F4;border:3px solid #C76B3C;border-radius:50%;width:36px;height:36px;display:flex;align-items:center;justify-content:center;color:#C76B3C"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/></svg></div>',
      iconSize: [36, 36], iconAnchor: [18, 36],
    });
    const marker = L.marker([lat, lng], { icon, title: selectedFilmLab.name, zIndexOffset: 1000 })
      .on('click', () => onSelectFilmLab?.(selectedFilmLab)).addTo(map);
    selectedFilmMarkerRef.current = marker;
    return () => { marker.remove(); selectedFilmMarkerRef.current = null; };
  }, [selectedFilmLab, showFilmLabs, filmLabs, d1FilmLabs, onSelectFilmLab]);

  // Handle focused coordinates (e.g. fly to film lab on map)
  useEffect(() => {
    if (!mapInstanceRef.current || !focusedCoordinates) return;
    mapInstanceRef.current.flyTo(
      [focusedCoordinates.lat, focusedCoordinates.lng],
      focusedCoordinates.zoom ?? 16,
      { duration: 1.2 }
    );
  }, [focusedCoordinates]);

  // Reference for temporary picked location marker
  const pickedMarkerRef = useRef<L.Marker | null>(null);

  // Click-to-Pin listener on map
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!isPickingLocation) {
      if (mapContainerRef.current) {
        mapContainerRef.current.style.cursor = '';
      }
      return;
    }

    if (mapContainerRef.current) {
      mapContainerRef.current.style.cursor = 'crosshair';
    }

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      onPickLocation?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    };

    map.on('click', handleMapClick);
        return () => {
          map.off('click', handleMapClick);
          const container = mapContainerRef.current;
          if (container) {
            container.style.cursor = '';
          }
        };
  }, [isPickingLocation, onPickLocation]);

  // Render or update picked yellow/orange draggable marker
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!pickedLocation) {
      if (pickedMarkerRef.current) {
        pickedMarkerRef.current.remove();
        pickedMarkerRef.current = null;
      }
      return;
    }

    const { lat, lng } = pickedLocation;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    if (pickedMarkerRef.current) {
      pickedMarkerRef.current.setLatLng([lat, lng]);
    } else {
      const pinIcon = L.divIcon({
        className: 'custom-picked-pin',
        html: `
          <div style="position: relative; display: flex; align-items: center; justify-content: center;">
            <div style="position: absolute; top: -38px; width: 36px; height: 36px; border-radius: 50%; background: linear-gradient(135deg, #f59e0b, #ea580c); border: 2.5px solid white; box-shadow: 0 10px 25px -5px rgba(234, 88, 12, 0.7); display: flex; align-items: center; justify-content: center; cursor: grab;">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
                <circle cx="12" cy="10" r="3"/>
              </svg>
            </div>
            <div style="width: 12px; height: 12px; border-radius: 50%; background: rgba(245, 158, 11, 0.5); box-shadow: 0 0 0 8px rgba(245, 158, 11, 0.25);"></div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 36]
      });

      const marker = L.marker([lat, lng], {
        icon: pinIcon,
        draggable: true,
        zIndexOffset: 1500
      }).addTo(map);

      marker.bindPopup(`
        <div style="font-family: 'IBM Plex Mono', monospace; font-size: 11px; padding: 2px;">
          <strong style="color: #ea580c;">📍 Vị Trí Đã Ghim</strong>
          <p style="margin: 2px 0 0; color: #4b5563; font-size: 10px;">${lat.toFixed(5)}, ${lng.toFixed(5)}</p>
          <p style="margin: 2px 0 0; color: #9ca3af; font-size: 9px;">Kéo thả để điều chỉnh tọa độ</p>
        </div>
      `);

      marker.on('dragend', (e) => {
        const newCoords = e.target.getLatLng();
        onPickLocation?.({ lat: newCoords.lat, lng: newCoords.lng });
      });

      pickedMarkerRef.current = marker;
    }
  }, [pickedLocation, onPickLocation]);

  useEffect(() => {
    const lat = pickedLocation?.lat;
    const lng = pickedLocation?.lng;
    if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
      mapInstanceRef.current?.setView([lat, lng], 18, { animate: false });
    }
  }, [pickedLocation?.lat, pickedLocation?.lng]);

  return (
    <div className={`relative w-full h-full bg-neutral-100 overflow-hidden ${className}`}>
      {/* Map Container */}
      <div ref={mapContainerRef} className="w-full h-full z-10" />
      {tileError && <div role="alert" className="absolute left-3 right-3 top-16 z-30 mx-auto max-w-xs border border-[#D8CFBD] bg-[#FAF8F4] p-3 text-center text-sm text-[#2C2621] shadow-lg">
        <p>Không tải được bản đồ. Kiểm tra kết nối rồi thử lại.</p>
        <button type="button" className="mt-2 border border-[#C76B3C] px-3 py-1 font-semibold text-[#C76B3C]" onClick={() => {
          const current = tileProviderRef.current;
          const layer = tileLayerRef.current;
          if (!layer) return;
          attemptedProvidersRef.current = new Set([current]);
          successfulTileRef.current = false;
          considerFallbackRef.current(current, layer);
        }}>Thử tải lại bản đồ</button>
      </div>}
      {popupReference && createPortal(
        <PinReferenceButton imageUrl={popupReference.spot.coverImageUrl} label={popupReference.spot.name} />,
        popupReference.container,
      )}

      {/* Layer & Provider Switcher - positioned at bottom right */}
      {!editorial && <><div className="absolute bottom-4 right-14 z-20 hidden sm:flex items-center space-x-1 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border border-neutral-200/80 dark:border-neutral-800 rounded-xl p-1 shadow-md font-mono-spec text-xs">
        <button
          type="button"
          onClick={() => handleSwitchProvider('osm')}
          className={`px-2.5 py-1 rounded-lg transition-all text-xs ${
            tileProvider === 'osm'
              ? 'bg-neutral-900 text-white font-bold'
              : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
          title="OpenStreetMap (Miễn phí 100%, không cần Key)"
        >
          OSM
        </button>

        <button
          type="button"
          onClick={() => handleSwitchProvider('esri')}
          className={`px-2.5 py-1 rounded-lg transition-all text-xs ${
            tileProvider === 'esri'
              ? 'bg-neutral-900 text-white font-bold'
              : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
          title="Esri Light Gray Canvas (Tối giản phong cách báo in)"
        >
          Esri Gray
        </button>

        <button
          type="button"
          onClick={() => handleSwitchProvider('carto')}
          className={`px-2.5 py-1 rounded-lg transition-all flex items-center text-xs ${
            tileProvider === 'carto'
              ? 'bg-terracotta text-white font-bold'
              : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
          title="CARTO Voyager (Yêu cầu API Key miễn phí)"
        >
          CARTO
          {!cartoApiKey && <span className="ml-1 text-[9px] text-amberFilm font-bold">●</span>}
        </button>

        <button
          type="button"
          onClick={() => setShowKeyModal(true)}
          className="p-1 text-neutral-600 dark:text-neutral-400 hover:text-terracotta transition-colors border-l border-neutral-200 dark:border-neutral-700 pl-1.5"
          title="Cài đặt CARTO API Key"
        >
          <Key className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Map Legend Overlay - bottom right expandable or compact */}
      <div className="absolute bottom-16 right-14 z-20 bg-[#FAF8F4]/95 backdrop-blur-md border border-[#D8CFBD] text-[#2C2621] p-3 rounded-2xl shadow-md font-mono-spec text-[11px] space-y-1.5 hidden md:block max-w-[200px]">
        <div className="font-bold text-[#2C2621] border-b border-[#D8CFBD] pb-1 uppercase tracking-wider flex items-center">
          <Layers className="w-3 h-3 mr-1 text-terracotta" />
          CHÚ THÍCH GHIM
        </div>
        <MapSpotLegend
          selectedStatus={statusFilter}
          onSelectStatus={(status) => onToggleStatusFilter?.(status)}
        />
      </div>

      {/* Floating Center on Region / Location Indicator */}
      <div className="absolute bottom-3 left-3 z-30 bg-paper-light/95 border border-slateInk px-3 py-1.5 shadow-hard font-mono-spec text-xs flex items-center space-x-2">
        <Compass className="w-3.5 h-3.5 text-terracotta" />
        <span className="font-bold text-slateInk uppercase">POSTGIS LAYER ({tileProvider.toUpperCase()})</span>
        <span className="text-slateInk-muted">•</span>
        <span className="text-slateInk">{spots.length} ghim hiển thị</span>
      </div>

      </>}

      {/* Modal: Setup CARTO API Key */}
      {showKeyModal && (
        <div 
          className="absolute inset-0 z-50 bg-slateInk/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowKeyModal(false)}
        >
          <div 
            className="bg-paper-light border-2 border-slateInk p-5 shadow-hard-lg max-w-md w-full space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-slateInk pb-2">
              <span className="text-[10px] font-mono-spec font-bold text-terracotta uppercase">CARTO BASEMAP SERVICE</span>
              <h3 className="font-editorial text-xl font-bold text-slateInk">Cài Đặt CARTO API Key</h3>
            </div>

            <p className="text-xs text-slateInk-muted font-sans leading-relaxed">
              Từ cuối tháng 08/2026, CARTO yêu cầu API Key để truy cập các tile bản đồ Voyager. 
              Bạn có thể lấy <strong>API Key hoàn toàn miễn phí</strong> (hạn mức 5.000.000 lượt/tháng, không cần thẻ tín dụng).
            </p>

            <a
              href="https://carto.com/basemaps/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center text-xs font-mono-spec font-bold text-terracotta hover:underline"
            >
              <span>Lấy API Key miễn phí tại: carto.com/basemaps/apikey</span>
              <ExternalLink className="w-3.5 h-3.5 ml-1" />
            </a>

            <div>
              <label className="text-xs font-mono-spec font-bold text-slateInk block mb-1">
                NHẬP CARTO API KEY CỦA BẠN:
              </label>
              <input
                type="text"
                value={tempKeyInput}
                onChange={(e) => setTempKeyInput(e.target.value)}
                placeholder="Dán mã API Key vào đây..."
                className="w-full p-2 bg-paper-warm border border-slateInk text-xs font-mono-spec focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-paper-border font-mono-spec text-xs">
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="px-3 py-1.5 border border-slateInk bg-paper-warm text-slateInk hover:bg-paper-light"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleSaveApiKey}
                className="px-4 py-1.5 border border-slateInk bg-terracotta text-white font-bold shadow-hard hover:bg-terracotta-dark flex items-center"
              >
                {keySaved ? <Check className="w-3.5 h-3.5 mr-1 text-white" /> : null}
                {keySaved ? 'Đã Lưu!' : 'Lưu & Kích Hoạt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
