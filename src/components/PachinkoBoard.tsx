import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 파친코 게임판 — 실제 디지파치 기종 구조를 2D 캔버스 물리로 재현.
 *
 *  · 우측 레일을 타고 쇠구슬이 올라간 뒤, 발사 세기만큼 좌측으로 튕겨 핀 필드로 진입
 *  · 핀(쿠기)에 부딪히며 떨어지고, 중앙 하단 스타트 챠카에 들어가면 디지털 릴 회전
 *  · 릴 3자리가 전부 일치하면 대당첨(페버) — 판정은 전부 서버가 수행
 *
 * 물리/렌더링은 순수 클라이언트 연출이며, 구슬 소모와 당첨 판정은 상위 컴포넌트가
 * 서버 API로 처리한다. (이 컴포넌트는 "챠카에 들어갔다"는 이벤트만 올려보냄)
 */

const BOARD_W = 320;
const BOARD_H = 430;

const BALL_R = 5.2;
const PIN_R = 3.4;
const GRAVITY = 0.26;
const RESTITUTION = 0.46;
const MAX_SPEED = 9.5;

// 우측 발사 레일
const RAIL_X = BOARD_W - 19;
const RAIL_HALF_W = 9;
const RAIL_TOP_Y = 52;

// 스타트 챠카 (중앙 하단 입상구)
const CHUCKER_X = BOARD_W / 2;
const CHUCKER_Y = BOARD_H - 74;
const CHUCKER_HALF_W = 17;

interface Pin {
  x: number;
  y: number;
  /** 구슬이 부딪힌 순간 반짝이는 잔상 타이머 */
  flash: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inRail: boolean;
  /** 궤적 잔상 */
  trail: Array<{ x: number; y: number }>;
  dead: boolean;
}

function buildPins(): Pin[] {
  const pins: Pin[] = [];
  const push = (x: number, y: number) => pins.push({ x, y, flash: 0 });

  // 메인 핀 필드 — 엇갈린 배열(지그재그)로 실제 파친코판처럼 구성
  const fieldTop = 96;
  const rowGap = 26;
  const colGap = 30;
  for (let row = 0; row < 10; row++) {
    const y = fieldTop + row * rowGap;
    const offset = row % 2 === 0 ? 0 : colGap / 2;
    for (let col = 0; col < 9; col++) {
      const x = 26 + offset + col * colGap;
      if (x < 18 || x > BOARD_W - 34) continue;
      // 스타트 챠카 바로 위는 구슬이 들어갈 길을 열어둠
      if (y > CHUCKER_Y - 58 && Math.abs(x - CHUCKER_X) < 15) continue;
      push(x, y);
    }
  }

  // 챠카를 감싸는 가이드 핀 (양쪽에서 구슬을 모아주는 역할)
  push(CHUCKER_X - 34, CHUCKER_Y - 30);
  push(CHUCKER_X + 34, CHUCKER_Y - 30);
  push(CHUCKER_X - 26, CHUCKER_Y - 10);
  push(CHUCKER_X + 26, CHUCKER_Y - 10);

  return pins;
}

interface PachinkoBoardProps {
  ballsRemaining: number;
  isFever: boolean;
  /** 릴 표시값 (3자리). 회전 중에는 상위에서 랜덤값을 계속 갱신 */
  reels: string[];
  isSpinning: boolean;
  /** 구슬이 스타트 챠카에 진입 */
  onChuckerEnter: () => void;
  /** 구슬 1개 소모 (발사 성공) */
  onBallLaunched: () => void;
  soundEnabled?: boolean;
}

export const PachinkoBoard: React.FC<PachinkoBoardProps> = ({
  ballsRemaining,
  isFever,
  reels,
  isSpinning,
  onChuckerEnter,
  onBallLaunched,
  soundEnabled = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinsRef = useRef<Pin[]>(buildPins());
  const ballsRef = useRef<Ball[]>([]);
  const animRef = useRef<number>(0);
  const chuckerFlashRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // 발사 세기 (0.35 ~ 1.0) — 자동으로 왕복하며, 클릭 순간의 값으로 발사
  const [power, setPower] = useState(0.68);
  const powerRef = useRef(0.68);
  const powerDirRef = useRef(1);
  const [isHolding, setIsHolding] = useState(false);
  const isHoldingRef = useRef(false);

  const ballsRemainingRef = useRef(ballsRemaining);
  useEffect(() => {
    ballsRemainingRef.current = ballsRemaining;
  }, [ballsRemaining]);

  const onChuckerEnterRef = useRef(onChuckerEnter);
  const onBallLaunchedRef = useRef(onBallLaunched);
  useEffect(() => {
    onChuckerEnterRef.current = onChuckerEnter;
    onBallLaunchedRef.current = onBallLaunched;
  }, [onChuckerEnter, onBallLaunched]);

  const soundRef = useRef(soundEnabled);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  // 핀 충돌음 — 짧은 금속성 틱 사운드를 WebAudio로 즉석 생성 (에셋 불필요)
  const playTick = useCallback((freq: number) => {
    if (!soundRef.current) return;
    try {
      if (!audioCtxRef.current) {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctor) return;
        audioCtxRef.current = new Ctor();
      }
      const ctx = audioCtxRef.current;
      if (!ctx || ctx.state === 'closed') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.055, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.06);
    } catch {}
  }, []);

  const launchBall = useCallback(() => {
    if (ballsRemainingRef.current <= 0) return;
    const p = powerRef.current;
    ballsRef.current.push({
      x: RAIL_X,
      y: BOARD_H - 26,
      vx: 0,
      // 발사 세기가 곧 레일을 타고 올라가는 초기 속도.
      // 레일 길이(BOARD_H-26 → RAIL_TOP_Y ≈ 352px)를 중력(GRAVITY=0.26/프레임) 하에서
      // 넘으려면 h_max=v0²/(2·GRAVITY) > 352 이어야 함. 기존 값(최대 v0=9.7, h_max≈181)은
      // 최대 파워로도 절대 레일을 못 넘는 버그였음 — v0 범위를 -(6~15)로 올려 최대 파워에서
      // 여유있게 클리어하고, 약하게 당기면 확실히 못 넘어가는 스킬 구간을 만듦.
      vy: -(6 + p * 9),
      inRail: true,
      trail: [],
      dead: false,
    });
    onBallLaunchedRef.current();
    playTick(880);
  }, [playTick]);

  // 발사 세기 자동 왕복 (버튼을 누르고 있는 동안에는 멈춰서 조준 가능)
  useEffect(() => {
    const id = setInterval(() => {
      if (isHoldingRef.current) return;
      let next = powerRef.current + powerDirRef.current * 0.022;
      if (next >= 1) {
        next = 1;
        powerDirRef.current = -1;
      } else if (next <= 0.35) {
        next = 0.35;
        powerDirRef.current = 1;
      }
      powerRef.current = next;
      setPower(next);
    }, 40);
    return () => clearInterval(id);
  }, []);

  // 물리 + 렌더 루프
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = BOARD_W * dpr;
    canvas.height = BOARD_H * dpr;
    ctx.scale(dpr, dpr);

    const step = () => {
      const pins = pinsRef.current;
      const balls = ballsRef.current;

      // ── 물리 업데이트 ──
      for (const b of balls) {
        if (b.dead) continue;

        b.vy += GRAVITY;

        if (b.inRail) {
          // 레일 구간: x를 레일 중앙에 고정하고 수직으로만 이동
          b.x = RAIL_X;
          b.y += b.vy;
          if (b.y <= RAIL_TOP_Y) {
            // 레일 정점 통과 → 발사 세기만큼 좌측으로 튕겨 필드 진입
            b.inRail = false;
            b.vx = -(1.25 + powerRef.current * 2.45);
            b.vy = 0.5;
            playTick(1180);
          } else if (b.vy > 0 && b.y > BOARD_H - 24) {
            // 세기가 부족해 정점을 못 넘김 → 레일 아래로 떨어져 소멸 (구슬 손실)
            b.dead = true;
          }
          continue;
        }

        b.x += b.vx;
        b.y += b.vy;

        // 속도 상한
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > MAX_SPEED) {
          b.vx = (b.vx / sp) * MAX_SPEED;
          b.vy = (b.vy / sp) * MAX_SPEED;
        }

        // 좌우 벽
        if (b.x < BALL_R + 6) {
          b.x = BALL_R + 6;
          b.vx = Math.abs(b.vx) * RESTITUTION;
          playTick(560);
        }
        // 필드 우측 경계 (레일 안쪽 벽)
        const fieldRight = RAIL_X - RAIL_HALF_W - BALL_R;
        if (b.x > fieldRight) {
          b.x = fieldRight;
          b.vx = -Math.abs(b.vx) * RESTITUTION;
          playTick(560);
        }

        // 핀 충돌
        for (const pin of pins) {
          const dx = b.x - pin.x;
          const dy = b.y - pin.y;
          const distSq = dx * dx + dy * dy;
          const minDist = BALL_R + PIN_R;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            // 겹침 해소
            b.x = pin.x + nx * minDist;
            b.y = pin.y + ny * minDist;
            // 법선 반사 + 미세한 좌우 흔들림(실기의 불규칙한 튐 재현)
            const dot = b.vx * nx + b.vy * ny;
            b.vx = (b.vx - 2 * dot * nx) * RESTITUTION + (Math.random() - 0.5) * 0.55;
            b.vy = (b.vy - 2 * dot * ny) * RESTITUTION;
            pin.flash = 1;
            playTick(1500 + Math.random() * 600);
          }
        }

        // 스타트 챠카 진입 판정
        if (
          b.y > CHUCKER_Y - 6 &&
          b.y < CHUCKER_Y + 16 &&
          Math.abs(b.x - CHUCKER_X) < CHUCKER_HALF_W
        ) {
          b.dead = true;
          chuckerFlashRef.current = 1;
          playTick(2200);
          onChuckerEnterRef.current();
          continue;
        }

        // 바닥 아웃
        if (b.y > BOARD_H + 12) {
          b.dead = true;
        }
      }

      // 잔상 기록 및 죽은 구슬 정리
      for (const b of balls) {
        if (b.dead) continue;
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 6) b.trail.shift();
      }
      ballsRef.current = balls.filter((b) => !b.dead);

      for (const pin of pins) {
        if (pin.flash > 0) pin.flash = Math.max(0, pin.flash - 0.08);
      }
      if (chuckerFlashRef.current > 0) {
        chuckerFlashRef.current = Math.max(0, chuckerFlashRef.current - 0.03);
      }

      // ── 렌더링 ──
      ctx.clearRect(0, 0, BOARD_W, BOARD_H);

      // 배경 (페버 시 붉게 달아오름)
      const bg = ctx.createLinearGradient(0, 0, 0, BOARD_H);
      if (isFever) {
        bg.addColorStop(0, '#3b0a12');
        bg.addColorStop(0.5, '#1f0a18');
        bg.addColorStop(1, '#0a0510');
      } else {
        bg.addColorStop(0, '#071428');
        bg.addColorStop(0.5, '#05101f');
        bg.addColorStop(1, '#030a14');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);

      // 우측 발사 레일
      ctx.strokeStyle = isFever ? 'rgba(251,191,36,0.55)' : 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(RAIL_X - RAIL_HALF_W, BOARD_H);
      ctx.lineTo(RAIL_X - RAIL_HALF_W, RAIL_TOP_Y + 6);
      ctx.quadraticCurveTo(RAIL_X - RAIL_HALF_W, RAIL_TOP_Y - 14, RAIL_X - RAIL_HALF_W - 26, RAIL_TOP_Y - 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(RAIL_X + RAIL_HALF_W, BOARD_H);
      ctx.lineTo(RAIL_X + RAIL_HALF_W, RAIL_TOP_Y - 4);
      ctx.stroke();

      // 핀
      for (const pin of pins) {
        if (pin.flash > 0) {
          ctx.beginPath();
          ctx.arc(pin.x, pin.y, PIN_R + 4.5 * pin.flash, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(253,224,71,${0.5 * pin.flash})`;
          ctx.fill();
        }
        const pg = ctx.createRadialGradient(pin.x - 1.2, pin.y - 1.2, 0.4, pin.x, pin.y, PIN_R);
        pg.addColorStop(0, '#ffffff');
        pg.addColorStop(0.55, '#cbd5e1');
        pg.addColorStop(1, '#64748b');
        ctx.beginPath();
        ctx.arc(pin.x, pin.y, PIN_R, 0, Math.PI * 2);
        ctx.fillStyle = pg;
        ctx.fill();
      }

      // 스타트 챠카
      const cf = chuckerFlashRef.current;
      ctx.save();
      ctx.beginPath();
      // roundRect는 비교적 최신 API라 미지원 브라우저에서 예외가 나면 렌더 루프 전체가 죽으므로 폴백 유지
      if (typeof (ctx as any).roundRect === 'function') {
        (ctx as any).roundRect(CHUCKER_X - CHUCKER_HALF_W, CHUCKER_Y - 4, CHUCKER_HALF_W * 2, 20, 4);
      } else {
        ctx.rect(CHUCKER_X - CHUCKER_HALF_W, CHUCKER_Y - 4, CHUCKER_HALF_W * 2, 20);
      }
      const cg = ctx.createLinearGradient(0, CHUCKER_Y - 4, 0, CHUCKER_Y + 16);
      cg.addColorStop(0, cf > 0 ? '#fde047' : '#1d4ed8');
      cg.addColorStop(1, cf > 0 ? '#f59e0b' : '#1e3a8a');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = cf > 0 ? '#fef08a' : '#60a5fa';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (cf > 0) {
        ctx.shadowColor = 'rgba(253,224,71,0.9)';
        ctx.shadowBlur = 18 * cf;
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = cf > 0 ? '#7c2d12' : '#bfdbfe';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('START', CHUCKER_X, CHUCKER_Y + 10);

      // 구슬 (잔상 → 본체 순서로 그려 모션 블러 느낌)
      for (const b of balls) {
        for (let i = 0; i < b.trail.length; i++) {
          const t = b.trail[i];
          const a = ((i + 1) / b.trail.length) * 0.26;
          ctx.beginPath();
          ctx.arc(t.x, t.y, BALL_R * (0.5 + 0.5 * ((i + 1) / b.trail.length)), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(226,232,240,${a})`;
          ctx.fill();
        }
        const grad = ctx.createRadialGradient(b.x - 2, b.y - 2.4, 0.5, b.x, b.y, BALL_R);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, '#e2e8f0');
        grad.addColorStop(0.8, '#94a3b8');
        grad.addColorStop(1, '#475569');
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      animRef.current = requestAnimationFrame(step);
    };

    animRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animRef.current);
  }, [isFever, playTick]);

  useEffect(() => {
    return () => {
      try {
        audioCtxRef.current?.close();
      } catch {}
      audioCtxRef.current = null;
    };
  }, []);

  const canLaunch = ballsRemaining > 0;

  return (
    <div className="relative w-full h-full flex items-center justify-center gap-2 sm:gap-3">
      {/* 게임판 캐비닛 */}
      <div
        className={`relative rounded-2xl p-1.5 shadow-2xl transition-colors ${
          isFever
            ? 'bg-gradient-to-b from-amber-500/80 via-rose-600/70 to-amber-700/80'
            : 'bg-gradient-to-b from-slate-600/70 via-slate-700/60 to-slate-900/80'
        }`}
      >
        <div className="relative rounded-xl overflow-hidden border-2 border-slate-900/70">
          <canvas
            ref={canvasRef}
            style={{ width: BOARD_W, height: BOARD_H, display: 'block', maxWidth: '100%' }}
          />

          {/* 디지털 릴 (판 상단 중앙) */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={`w-9 h-11 sm:w-10 sm:h-12 rounded-md border-2 flex items-center justify-center font-black text-2xl sm:text-3xl transition-colors ${
                  isFever
                    ? 'bg-gradient-to-b from-amber-200 to-amber-400 border-amber-100 text-rose-900'
                    : 'bg-gradient-to-b from-slate-100 to-slate-300 border-slate-400 text-slate-900'
                }`}
                style={isSpinning ? { animation: 'pachinko-reel 0.09s linear infinite' } : undefined}
              >
                {reels[i] ?? '-'}
              </div>
            ))}
          </div>

          {/* 페버 오버레이 */}
          {isFever && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-rose-900 font-black text-xl sm:text-2xl tracking-widest shadow-[0_0_30px_rgba(253,224,71,0.9)]"
                style={{ animation: 'pachinko-fever 0.6s ease-in-out infinite' }}
              >
                ⚡ FEVER ⚡
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 우측 조작부: 발사 세기 게이지 + 발사 핸들 */}
      <div className="flex flex-col items-center gap-2 shrink-0">
        <div className="text-[10px] text-slate-400 font-bold">세기</div>
        <div className="relative w-4 h-28 sm:h-36 rounded-full bg-slate-900 border border-slate-700 overflow-hidden">
          <div
            className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-emerald-500 via-amber-400 to-rose-500 transition-[height] duration-75"
            style={{ height: `${power * 100}%` }}
          />
        </div>
        <div className="text-[10px] font-mono text-amber-300 font-bold">{Math.round(power * 100)}</div>

        {/* 발사 핸들 — 누르고 있으면 세기 고정(조준), 떼면 발사 */}
        <button
          type="button"
          disabled={!canLaunch}
          onPointerDown={() => {
            if (!canLaunch) return;
            isHoldingRef.current = true;
            setIsHolding(true);
          }}
          onPointerUp={() => {
            if (!isHoldingRef.current) return;
            isHoldingRef.current = false;
            setIsHolding(false);
            launchBall();
          }}
          onPointerLeave={() => {
            if (!isHoldingRef.current) return;
            isHoldingRef.current = false;
            setIsHolding(false);
            launchBall();
          }}
          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border-4 flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isHolding
              ? 'bg-gradient-to-br from-rose-300 via-rose-500 to-rose-800 border-rose-200 scale-95'
              : 'bg-gradient-to-br from-emerald-300 via-emerald-500 to-emerald-800 border-emerald-200 hover:scale-105'
          }`}
          title="누른 채로 세기를 맞추고, 떼면 발사됩니다"
        >
          <span className="text-xl">🎯</span>
        </button>
        <div className="text-[9px] text-slate-500 text-center leading-tight w-16">
          누르고 떼서 발사
        </div>
      </div>
    </div>
  );
};
