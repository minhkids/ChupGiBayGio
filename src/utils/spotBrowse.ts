import type { FilterState, Spot } from '../types';
import { calculateDistanceKm } from './geo';
import { recommendFilmForSpot } from './filmAdvisor';
import { matchesPlaceCategory } from './placeCategories';
import { matchesSeasonalStatusFilter } from './season';
import { matchesSpotMonth } from './upcomingSpots';

export function isChristmasSpot(spot: Pick<Spot, 'seasonalTrend'>): boolean {
  const trend = spot.seasonalTrend;
  return trend.conceptTags?.includes('CHRISTMAS') === true || trend.placeCategories?.includes('CHRISTMAS') === true;
}

/** "Hoàn Kiếm, Hà Nội" and "Hoàn Kiếm" are the same quận. Blank stays blank. */
export function normalizeDistrict(value: string | null | undefined): string {
  return (value || '').replace(/,?\s*hà nội\s*$/i, '').replace(/\s+/g, ' ').trim();
}

export function districtsMatch(spotDistrict: string | null | undefined, selected: string | null | undefined): boolean {
  if (!selected) return true;
  return normalizeDistrict(spotDistrict) === selected;
}

export function districtChoices(spots: Pick<Spot, 'district'>[]): string[] {
  return [...new Set(spots.map(spot => normalizeDistrict(spot.district)).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'vi'));
}

/**
 * Month no longer hides a spot. A chosen month marks other spots as out of season
 * so they stay on the map, dimmed. Search ignores the month entirely.
 * Giáng Sinh keeps Christmas-tagged spots in season no matter which month is selected.
 */
export function browseSpots(spots: Spot[], filters: FilterState, currentMonth: number): Spot[] {
  const query = filters.searchQuery.trim().toLowerCase();
  const monthApplies = filters.month !== null && query === '';

  return spots
    .map(spot => {
      const distanceKm = filters.userCoords
        ? calculateDistanceKm(filters.userCoords.lat, filters.userCoords.lng, spot.lat, spot.lng)
        : undefined;
      const christmasPass = filters.placeCategory === 'CHRISTMAS' && isChristmasSpot(spot);
      const outOfSeason = Boolean(monthApplies && !christmasPass && !matchesSpotMonth(spot.seasonalTrend, filters.month));
      return { ...spot, distanceKm, outOfSeason };
    })
    .filter(spot => {
      if (filters.regionId !== 'all' && spot.regionId !== filters.regionId) return false;
      if (!matchesSeasonalStatusFilter(spot.seasonalTrend, filters.status)) return false;
      if (filters.timeOfDay !== 'ALL' && spot.bestTimeOfDay !== filters.timeOfDay) return false;
      if (filters.concept !== 'ALL' && !spot.seasonalTrend.conceptTags.includes(filters.concept)) return false;
      if (!matchesPlaceCategory(spot.seasonalTrend, filters.placeCategory)) return false;
      if (filters.cost !== 'ALL' && spot.costType !== filters.cost) return false;
      if (filters.filmId && filters.filmId !== 'ALL') {
        if (recommendFilmForSpot(spot, filters.month || currentMonth).film.id !== filters.filmId) return false;
      }
      if (filters.onlyNearby && spot.distanceKm !== undefined && spot.distanceKm > filters.radiusKm) return false;
      if (!districtsMatch(spot.district, filters.district)) return false;
      if (query) {
        const lens = (spot.recommendedLenses || []).some(item => item.toLowerCase().includes(query));
        const blob = `${spot.name} ${spot.address} ${spot.district || ''} ${spot.seasonalTrend?.trendTitle || ''} ${spot.description || ''}`.toLowerCase();
        if (!blob.includes(query) && !lens) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (Boolean(a.outOfSeason) !== Boolean(b.outOfSeason)) return a.outOfSeason ? 1 : -1;
      if (filters.onlyNearby && a.distanceKm !== undefined && b.distanceKm !== undefined) return a.distanceKm - b.distanceKm;
      if (a.seasonalTrend.status === 'PEAK' && b.seasonalTrend.status !== 'PEAK') return -1;
      if (b.seasonalTrend.status === 'PEAK' && a.seasonalTrend.status !== 'PEAK') return 1;
      return (b.seasonalTrend.trendScore || 0) - (a.seasonalTrend.trendScore || 0);
    });
}
