import { useState, type FormEvent } from 'react';
import { Flag } from 'lucide-react';

type Reason = 'wrong_info' | 'out_of_season';

export function SpotReportButton({ spotId }: { spotId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>('wrong_info');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setFailed(false);
    setMessage('');
    try {
      const response = await fetch('/api/community/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotId, reason, note }),
      });
      const data = await response.json().catch(() => null) as { id?: string; status?: string; error?: string } | null;
      if (!response.ok || data?.status !== 'received' || !data.id) throw new Error(data?.error || 'Chưa gửi được. Thử lại sau nhé.');
      setMessage('Đã gửi. Mình sẽ xem lại thông tin này.');
      setNote('');
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Chưa gửi được. Thử lại sau nhé.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen(current => !current)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#D8CFBD] bg-white px-3 text-sm font-semibold text-[#6E655B] hover:border-[#C76B3C] hover:text-[#8F3F23]"
      >
        <Flag className="h-4 w-4" />
        Báo thông tin sai / hết mùa
      </button>
      {open && (
        <form onSubmit={submit} className="space-y-2 rounded-xl border border-[#D8CFBD] bg-[#F3EAD7] p-3">
          <fieldset className="space-y-1 text-sm text-[#2C2621]">
            <legend className="text-xs font-semibold text-[#6E655B]">Bạn thấy chỗ nào chưa đúng?</legend>
            <label className="flex items-center gap-2"><input type="radio" name="spot-report-reason" checked={reason === 'wrong_info'} onChange={() => setReason('wrong_info')} /> Thông tin chưa đúng</label>
            <label className="flex items-center gap-2"><input type="radio" name="spot-report-reason" checked={reason === 'out_of_season'} onChange={() => setReason('out_of_season')} /> Đã hết mùa</label>
          </fieldset>
          <label className="block text-xs font-semibold text-[#6E655B]">
            Ghi chú thêm, nếu muốn
            <textarea value={note} maxLength={800} onChange={event => setNote(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-[#D8CFBD] bg-white px-3 py-2 text-sm font-normal text-[#2C2621] outline-none focus:border-[#C76B3C]" placeholder="Ví dụ: hoa đã tàn từ tuần trước" />
          </label>
          <button type="submit" disabled={sending} className="min-h-10 w-full rounded-lg bg-[#2C2621] text-sm font-semibold text-white disabled:opacity-60">
            {sending ? 'Đang gửi…' : 'Gửi báo cáo'}
          </button>
          {message && <p role="status" className={failed ? 'text-xs text-red-800' : 'text-xs text-[#38734A]'}>{message}</p>}
        </form>
      )}
    </div>
  );
}
