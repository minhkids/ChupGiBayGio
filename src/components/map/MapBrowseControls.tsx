import type { Dispatch, SetStateAction } from 'react';
import { Search, X } from 'lucide-react';
import type { FilterState, Spot } from '../../types';
import { districtChoices } from '../../utils/spotBrowse';

interface MapBrowseControlsProps {
  filters: FilterState;
  onChangeFilters: Dispatch<SetStateAction<FilterState>>;
  spots: Spot[];
  allSpots: Spot[];
  onSelectSpot: (spot: Spot) => void;
}

const field = 'h-10 min-w-0 rounded-xl border border-[#D8CFBD] bg-[#FAF8F4] px-3 text-xs font-semibold text-[#2C2621] outline-none focus:border-[#C76B3C]';

export function MapBrowseControls({ filters, onChangeFilters, spots, allSpots, onSelectSpot }: MapBrowseControlsProps) {
  const districts = districtChoices(allSpots);
  const missingDistrict = allSpots.some(spot => !spot.district?.trim());
  const query = filters.searchQuery.trim();
  return (
    <div className="space-y-2">
      <label className="flex h-11 items-center gap-2 rounded-2xl border border-[#D8CFBD] bg-[#FAF8F4] px-3 shadow-sm focus-within:ring-2 focus-within:ring-[#C76B3C]/30">
        <Search className="h-4 w-4 shrink-0 text-[#8C8377]" />
        <input
          aria-label="Tìm điểm chụp"
          value={filters.searchQuery}
          placeholder="Tìm Hồ Hoàn Kiếm, quán, phố…"
          onChange={event => onChangeFilters(current => ({ ...current, searchQuery: event.target.value }))}
          className="w-full bg-transparent text-sm text-[#2C2621] outline-none placeholder:text-[#8C8377]"
        />
        {query && (
          <button type="button" aria-label="Xóa từ khóa" onClick={() => onChangeFilters(current => ({ ...current, searchQuery: '' }))} className="rounded-full p-1 text-[#8C8377] hover:bg-[#ECE4D0]">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-[11px] font-semibold text-[#6E655B]">
          Tháng
          <select
            aria-label="Tháng chụp"
            value={filters.month ?? ''}
            onChange={event => onChangeFilters(current => ({ ...current, month: event.target.value ? Number(event.target.value) : null }))}
            className={`${field} mt-1 w-full`}
          >
            <option value="">Cả năm</option>
            {Array.from({ length: 12 }, (_, index) => index + 1).map(month => <option key={month} value={month}>Tháng {month}</option>)}
          </select>
        </label>
        <label className="block text-[11px] font-semibold text-[#6E655B]">
          Quận
          <select
            aria-label="Quận"
            value={filters.district || ''}
            onChange={event => onChangeFilters(current => ({ ...current, district: event.target.value }))}
            className={`${field} mt-1 w-full`}
          >
            <option value="">Tất cả quận</option>
            {districts.map(district => <option key={district} value={district}>{district}</option>)}
          </select>
        </label>
      </div>
      <p className="text-[11px] leading-relaxed text-[#8C8377]">
        {spots.length} điểm
        {filters.month ? ' · điểm ngoài tháng vẫn hiện mờ' : ''}
        {missingDistrict ? ' · điểm chưa ghi quận nằm ở Tất cả quận' : ''}
      </p>
      {query && (
        <div className="max-h-44 overflow-y-auto rounded-xl border border-[#D8CFBD] bg-[#FAF8F4]">
          {spots.length === 0 ? <p className="p-3 text-xs text-[#6E655B]">Không thấy điểm nào. Thử bỏ quận hoặc đổi từ khóa.</p> : spots.slice(0, 8).map(spot => (
            <button key={spot.id} type="button" onClick={() => onSelectSpot(spot)} className="block w-full border-t border-[#EFE9DF] px-3 py-2 text-left first:border-t-0 hover:bg-[#F3EAD7]">
              <span className="block truncate text-sm font-semibold text-[#2C2621]">{spot.name}</span>
              <span className="block truncate text-[11px] text-[#6E655B]">{spot.address}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
