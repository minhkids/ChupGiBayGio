import { Sunset } from 'lucide-react';
import type { WeatherData } from '../../hooks/useWeather';
import { coldShootTip, formatSunsetLabel } from '../../utils/coldWeatherTip';

export function WeatherStatus({ weather }: { weather: WeatherData }) {
  if (!Number.isFinite(weather.temperature)) return null;
  const sunset = formatSunsetLabel(weather.sunset);
  const tip = weather.isLoading ? null : coldShootTip(weather.temperature, weather.sunset);
  return (
    <div className="pointer-events-auto max-w-full rounded-2xl border border-[#D8CFBD] bg-[#FAF8F4]/95 px-3 py-2 text-[#2C2621] shadow-lg backdrop-blur-md" aria-label="Thời tiết Hà Nội">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
        <span className="tabular-nums">{Math.round(weather.temperature)}°C</span>
        {sunset && <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E655B]"><Sunset className="h-3.5 w-3.5 text-[#C76B3C]" aria-hidden="true" />Hoàng hôn {sunset}</span>}
      </p>
      {tip && <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-[#6E655B]">{tip}</p>}
    </div>
  );
}
