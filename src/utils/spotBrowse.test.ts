import { describe, expect, it } from 'vitest';
import type { FilterState, Spot } from '../types';
import { browseSpots, districtChoices, normalizeDistrict } from './spotBrowse';

const baseFilters: FilterState = {
  month: 12, season: 'all', regionId: 'hanoi', status: 'ALL', timeOfDay: 'ALL', concept: 'ALL',
  placeCategory: 'ALL', cost: 'ALL', filmId: 'ALL', searchQuery: '', onlyNearby: false, userCoords: null, radiusKm: 25, district: '',
};

function spot(partial: Partial<Spot> & Pick<Spot, 'id' | 'name'>): Spot {
  return {
    regionId: 'hanoi', slug: partial.id, address: 'Hà Nội', lat: 21.03, lng: 105.85,
    bestTimeOfDay: 'DAYLIGHT', bestTimeDescription: 'Chiều', lightingNotes: '', sunOrientation: '',
    costType: 'FREE', ticketPriceRange: '', cameraFeePolicy: '', recommendedLenses: [], recommendedOutfits: [],
    colorPalette: [], crowdLevelByHour: { morning: 'Vắng', noon: 'Vắng', afternoon: 'Vắng', evening: 'Vắng' },
    coverImageUrl: '', galleryUrls: [], description: 'Ghi chú nội bộ', photographyTips: [],
    seasonalTrend: { id: partial.id, trendTitle: partial.name, startMonth: 1, endMonth: 12, status: 'ACTIVE', conceptTags: [], placeCategories: [], isTrending: false, trendScore: 1 },
    inspirationPosts: [], recentReports: [], savesCount: 0, ...partial,
  };
}

const hoanKiem = spot({
  id: 'hoan-kiem', name: 'Hồ Hoàn Kiếm', district: 'Hoàn Kiếm, Hà Nội',
  seasonalTrend: { id: 'hoan-kiem', trendTitle: 'Hồ Gươm', startMonth: 9, endMonth: 11, bestMonths: [9, 10, 11], status: 'ACTIVE', conceptTags: ['HOA_CO'], placeCategories: ['PHO_CO'], isTrending: false, trendScore: 3 },
});
const christmas = spot({
  id: 'rooftop', name: 'EM Rooftop Coffee', district: '',
  seasonalTrend: { id: 'rooftop', trendTitle: 'Noel', startMonth: 11, endMonth: 11, bestMonths: [11], status: 'ACTIVE', conceptTags: ['CHRISTMAS'], placeCategories: ['CAFE'], isTrending: false, trendScore: 2 },
});
const tayHo = spot({
  id: 'tay-ho', name: 'Chùa Trấn Quốc', district: 'Tây Hồ',
  seasonalTrend: { id: 'tay-ho', trendTitle: 'Hồ Tây', startMonth: 9, endMonth: 11, bestMonths: [9, 10, 11], status: 'ACTIVE', conceptTags: [], placeCategories: [], isTrending: false, trendScore: 2 },
});

describe('browseSpots', () => {
  it('keeps out-of-season spots visible, and lets search ignore the month', () => {
    const dimmed = browseSpots([hoanKiem, christmas], baseFilters, 12);
    expect(dimmed.map(item => item.name)).toEqual(['Hồ Hoàn Kiếm', 'EM Rooftop Coffee']);
    expect(dimmed.every(item => item.outOfSeason)).toBe(true);

    const found = browseSpots([hoanKiem, christmas], { ...baseFilters, searchQuery: 'Hồ Hoàn Kiếm' }, 12);
    expect(found).toHaveLength(1);
    expect(found[0].outOfSeason).toBe(false);
  });

  it('shows every spot when the month is all year', () => {
    const all = browseSpots([hoanKiem, christmas], { ...baseFilters, month: null }, 12);
    expect(all.every(item => !item.outOfSeason)).toBe(true);
  });

  it('keeps Christmas spots in season under the Giáng Sinh filter', () => {
    const shown = browseSpots([hoanKiem, christmas], { ...baseFilters, placeCategory: 'CHRISTMAS' }, 12);
    expect(shown.map(item => item.id)).toEqual(['rooftop']);
    expect(shown[0].outOfSeason).toBe(false);
  });

  it('filters by quận and leaves blank districts in the all-district view', () => {
    expect(normalizeDistrict('Hoàn Kiếm, Hà Nội')).toBe('Hoàn Kiếm');
    expect(districtChoices([hoanKiem, tayHo, christmas])).toEqual(['Hoàn Kiếm', 'Tây Hồ']);
    const hoan = browseSpots([hoanKiem, tayHo, christmas], { ...baseFilters, month: null, district: 'Hoàn Kiếm' }, 12);
    expect(hoan.map(item => item.id)).toEqual(['hoan-kiem']);
    const all = browseSpots([hoanKiem, christmas], { ...baseFilters, month: null, district: '' }, 12);
    expect(all).toHaveLength(2);
  });
});
