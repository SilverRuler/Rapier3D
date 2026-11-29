'use client';
import React, { useMemo, useState } from 'react';
import { Loader2, Ticket, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';
import { GachaWinRecord } from '@/types/gacha';

interface Props {
  member: string;
  tickets: number;
  machineIndex: number;
  machineLabel: string;
  onPlayed: (r: { won: boolean; winRecord: GachaWinRecord | null; ticketsByMember: Record<string, any>; message: string }) => void;
  disabled?: boolean;
  onPrevMachine?: () => void;
  onNextMachine?: () => void;
}

const CAPSULES = [
  { key: 'zerotwo', label: '제로투', img: '/assets/capsule_zerotwo.png', ring: '#fb7185' },
  { key: 'nami', label: '나미', img: '/assets/capsule_nami.png', ring: '#f59e0b' },
  { key: 'yor', label: '요르 포져', img: '/assets/capsule_yor.png', ring: '#60a5fa' },
];

const RATES: Record<number, number> = { 1: 10, 2: 15, 3: 20 };

// 뽑기판 내부를 가득 채운 "꽝 포함 전체 캡슐" 배경 더미 (실제 당첨 판정과는 무관한 순수 장식)
const FILLER_DOTS = Array.from({ length: 26 }, (_, i) => {
  const palette = ['#94a3b8', '#64748b', '#cbd5e1', '#fb7185', '#f59e0b', '#60a5fa'];
  return {
    left: `${(i * 37) % 100}%`,
    top: `${(i * 53) % 100}%`,
    size: 10 + ((i * 7) % 10),
    color: palette[i % palette.length],
  };
});

export const CapsuleToyMachine: React.FC<Props> = ({
  member,
  tickets,
  machineIndex,
  machineLabel,
  onPlayed,
  disabled,
  onPrevMachine,
  onNextMachine,
}) => {
  const [ticketsUsed, setTicketsUsed] = useState<1 | 2 | 3>(1);
  const [spinning, setSpinning] = useState(false);
  const [leverPulled, setLeverPulled] = useState(false);
  const [leverTurn, setLeverTurn] = useState(0);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  const canPlay = !disabled && !spinning && !!member && tickets >= ticketsUsed;
  const hint = useMemo(() => `뽑기권 ${ticketsUsed}장 사용 시 당첨 확률 ${RATES[ticketsUsed]}%`, [ticketsUsed]);

  const startPlay = () => {
    if (!canPlay) return;
    setError('');
    setResult(null);
    setLeverPulled(false);
  };

  const pullLever = async () => {
    if (!canPlay || spinning) return;
    setError('');
    setResult(null);
    setSpinning(true);
    setLeverPulled(true);
    setLeverTurn((v) => v + 1);
    try {
      const resp = await fetch('/api/gacha/capsule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member, machineIndex, ticketsUsed }),
      });
      const data = await resp.json();
      await new Promise((r) => setTimeout(r, 1500));
      if (!resp.ok || !data.success) {
        setError(data.message || '캡슐 뽑기 실패');
        return;
      }
      const capsule = CAPSULES.find((c) => c.key === data.capsule?.key) || CAPSULES[0];
      const res = { won: !!data.won, capsule, rewardAmount: Number(data.rewardAmount || 0.003), ticketsUsed };
      setResult(res);
      onPlayed({
        won: res.won,
        winRecord: data.winRecord || null,
        ticketsByMember: data.ticketsByMember || {},
        message: res.won ? `🎁 ${capsule.label} 당첨! +${res.rewardAmount} SOL` : `꽝... (${RATES[ticketsUsed]}% 도전)`,
      });
    } catch (e: any) {
      setError(e?.message || '네트워크 오류');
    } finally {
      setSpinning(false);
      setLeverPulled(false);
    }
  };

  return (
    <div className="rounded-3xl overflow-hidden border border-fuchsia-500/35 bg-slate-950 shadow-2xl">
      <div className="p-4 sm:p-5 border-b border-slate-800 bg-gradient-to-r from-fuchsia-950/40 via-slate-900 to-slate-900">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onPrevMachine}
            disabled={!onPrevMachine || spinning}
            className="p-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:border-fuchsia-400 hover:text-fuchsia-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            aria-label="이전 뽑기판"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center">
            <div className="text-[11px] font-black text-fuchsia-300 tracking-widest uppercase">Capsule Toy</div>
            <h2 className="text-lg sm:text-xl font-black text-white">{machineLabel}</h2>
            <p className="text-[11px] text-slate-400 mt-0.5">레버를 돌려 캡슐을 뽑으세요. 당첨 리워드 0.003 SOL</p>
          </div>
          <button
            type="button"
            onClick={onNextMachine}
            disabled={!onNextMachine || spinning}
            className="p-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:border-fuchsia-400 hover:text-fuchsia-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
            aria-label="다음 뽑기판"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-2 flex justify-center">
          <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5">
            <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {tickets}장
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-center">
        {/* 캡슐토이 기계 본체 */}
        <div className="relative mx-auto w-full max-w-[420px] aspect-[4/5] rounded-[2rem] bg-gradient-to-b from-slate-800 to-slate-950 border border-slate-700 p-4">
          <div className="absolute inset-x-8 top-4 h-10 rounded-xl bg-slate-900/80 border border-slate-700 flex items-center justify-center text-[11px] font-black text-fuchsia-200 tracking-wider">
            CAPSULE TOY
          </div>

          {/* 둥근 유리창: 내부 캡슐 더미(20%만 노출) + 그 위를 덮는 3종 합성 커버(80%) */}
          <div className="absolute left-6 right-20 top-20 bottom-28 rounded-[1.75rem] bg-slate-900 border-4 border-slate-700 overflow-hidden">
            {/* 1) 뒤쪽: 당첨 3종 + 꽝 캡슐이 뒤섞여 가득 찬 모습 (전체의 약 20%만 가장자리에 노출됨) */}
            <div className="absolute inset-0">
              {FILLER_DOTS.map((d, i) => (
                <div
                  key={i}
                  className="absolute rounded-full border border-white/20"
                  style={{ left: d.left, top: d.top, width: d.size, height: d.size, background: d.color }}
                />
              ))}
            </div>
            {/* 2) 앞쪽: 3종 캐릭터 합성 커버 — 전체 유리창의 약 80%를 가리는 원형 3연 배지 (포켓몬 밀판 대표 이미지와 동일한 구도) */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[86%] aspect-square">
              {CAPSULES.map((c, i) => {
                const posStyle =
                  i === 0
                    ? { left: '2%', top: '2%', width: '58%' }
                    : i === 1
                    ? { right: '2%', top: '2%', width: '58%' }
                    : { left: '21%', bottom: '0%', width: '58%' };
                return (
                  <div
                    key={c.key}
                    className={`absolute aspect-square rounded-full overflow-hidden border-[3px] shadow-xl bg-slate-950 ${
                      spinning ? 'animate-pulse' : ''
                    }`}
                    style={{ ...posStyle, borderColor: c.ring }}
                  >
                    <img src={c.img} alt={c.label} className="w-full h-full object-cover" />
                  </div>
                );
              })}
            </div>
            <div className="absolute left-2 bottom-2 text-[9px] font-bold text-slate-400/80 bg-slate-950/60 px-1.5 py-0.5 rounded">
              제로투 · 나미 · 요르 포져
            </div>
          </div>

          {/* 레버 */}
          <div className="absolute right-5 top-28 bottom-28 w-12 flex flex-col items-center justify-center">
            <button
              type="button"
              onClick={pullLever}
              disabled={!canPlay}
              aria-label="레버 돌리기"
              className="w-3 h-28 bg-slate-500 rounded-full relative disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <div
                className="absolute left-1/2 top-1/2 w-14 h-4 -ml-7 -mt-2 rounded-full bg-gradient-to-r from-rose-300 to-rose-500 border border-rose-200 shadow-lg origin-center transition-transform duration-700"
                style={{ transform: `rotate(${leverTurn * 360}deg)` }}
              />
              <div className="absolute left-1/2 top-1/2 w-6 h-6 -ml-3 -mt-3 rounded-full bg-slate-200 border-4 border-slate-500" />
            </button>
            <div className="mt-3 text-[10px] font-black text-slate-300">LEVER</div>
          </div>

          {/* 배출구 */}
          <div className="absolute left-1/2 -translate-x-1/2 bottom-8 w-36 h-20 rounded-b-3xl rounded-t-xl bg-slate-900 border border-slate-700 flex items-end justify-center pb-2">
            <div
              className={`w-14 h-14 rounded-full border-2 shadow-xl transition-all duration-500 overflow-hidden bg-slate-950 ${
                result ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
              }`}
              style={{ borderColor: result ? result.capsule.ring : '#475569' }}
            >
              {result && <img src={result.capsule.img} alt={result.capsule.label} className="w-full h-full object-cover" />}
            </div>
          </div>
        </div>

        {/* 조작 패널 */}
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3">
            <div className="text-sm font-black text-white">뽑기권 사용</div>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTicketsUsed(n as 1 | 2 | 3)}
                  disabled={spinning}
                  className={`py-2 rounded-xl border text-xs font-black cursor-pointer disabled:opacity-50 ${
                    ticketsUsed === n
                      ? 'bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {n}장
                  <div className="text-[10px] opacity-80">{RATES[n]}%</div>
                </button>
              ))}
            </div>
            <div className="text-[11px] text-slate-400">{hint}. 리워드 0.003 SOL (당첨 시)</div>

            {!leverPulled ? (
              <button
                type="button"
                onClick={startPlay}
                disabled={!canPlay}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-fuchsia-500 to-pink-500 hover:from-fuchsia-400 hover:to-pink-400 text-white font-black text-sm shadow-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                뽑기 시작 ({ticketsUsed}장)
              </button>
            ) : (
              <div className="w-full py-3 rounded-2xl bg-slate-900 border-2 border-dashed border-fuchsia-400/60 text-fuchsia-200 font-black text-sm flex items-center justify-center gap-2 animate-pulse">
                {spinning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    레버를 돌려주세요!
                  </>
                ) : (
                  '레버를 돌려주세요!'
                )}
              </div>
            )}

            {!member && <div className="text-[11px] text-amber-300">상단에서 유저 닉네임을 먼저 선택하세요.</div>}
            {member && tickets < ticketsUsed && <div className="text-[11px] text-rose-300">뽑기권이 부족합니다.</div>}
            {error && <div className="text-[11px] text-rose-300 font-bold">{error}</div>}
          </div>
          <div className={`p-4 rounded-2xl border ${result?.won ? 'bg-emerald-500/10 border-emerald-400/40' : 'bg-slate-900/70 border-slate-800'}`}>
            <div className="text-xs font-black text-slate-300 mb-1">결과</div>
            {result ? (
              <div className={`text-sm font-black ${result.won ? 'text-emerald-300' : 'text-slate-200'}`}>
                {result.won ? `🎉 당첨! ${result.capsule.label} (+${result.rewardAmount} SOL)` : `😢 꽝 - ${result.capsule.label} (당첨 아님)`}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">뽑기 시작 → 레버를 돌리면 결과가 여기에 표시됩니다.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
