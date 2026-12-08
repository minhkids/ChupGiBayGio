import { Clock } from 'lucide-react';
import { shootTimeDisplay } from '../../utils/spotCopy';

export function ShootTimeNote({ description, compact = false }: { description?: string | null; compact?: boolean }) {
  const shoot = shootTimeDisplay(description);
  if (shoot.tone === 'unknown') {
    return <p className={compact ? 'text-xs leading-relaxed text-[#8C8377]' : 'text-sm leading-relaxed text-[#6E655B]'}>{shoot.text}</p>;
  }
  return (
    <div className={compact ? 'flex items-start space-x-2 text-xs' : 'flex items-start space-x-2.5 text-sm'}>
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amberFilm" />
      <div>
        <span className="font-bold text-[#2C2621]">Khung giờ đẹp: </span>
        <span className="text-[#6E655B]">{shoot.text}</span>
      </div>
    </div>
  );
}
