import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Volume2,
  VolumeX,
  Sparkles,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Camera,
  PackagePlus,
  RotateCcw,
  Loader2,
  Activity,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Shuffle,
  Radio,
  X,
  Ticket,
} from 'lucide-react';
import { GachaBoxItem } from '@/types/gacha';
import { GachaWinRecord } from '@/types/gacha';
import {
  GACHA_PHYSICS,
  GachaMachineCategory,
  getBoxDimensions,
  getBoxRewardAmount,
  getMachineCategory,
  getPokemonCapsuleInfo,
  isBoxAtInitialPose,
  isCapsuleSlot,
  isPlushSlot,
  isPusherSlot,
  PLUSH_CHUTE_HOME_X,
  PLUSH_CHUTE_HOME_Z,
  PLUSH_CHUTE_WALL_HEIGHT,
  PLUSH_FLOOR_Y,
  PLUSH_MOUND_SCALE,
  PUSHER_BARRICADE_H,
  PUSHER_BARRICADE_X,
  PUSHER_CAPSULE_HEIGHT,
  PUSHER_CAPSULE_RADIUS,
  PUSHER_CHUTE_CENTER_X,
  PUSHER_CHUTE_CENTER_Z,
  PUSHER_DECK_FRONT_Z,
  PUSHER_DECK_Y,
  PUSHER_DROP_HOME_X,
  PUSHER_DROP_HOME_Z,
  PUSHER_SLIDER_DEPTH,
  PUSHER_SLIDER_HEIGHT,
  PUSHER_SLIDER_SPEED,
  PUSHER_SLIDER_WIDTH,
  PUSHER_SLIDER_Z_BACK,
  PUSHER_SLIDER_Z_FRONT,
} from '@/constants/gacha';
import {
  DEFAULT_PHYSICS_TUNING,
  getMachineProfile,
  PhysicsTuning,
  PRIZE_SPECS,
  PrizeSpec,
} from '@/constants/prizes';
import { isPrizeSpanningRedAndBlueBar } from '@/lib/gachaEffects';
import { PachinkoBoard } from '@/components/PachinkoBoard';

type CameraView = 'front' | 'top' | 'right';

export type CranePhase =
  | 'idle'
  | 'free_move'
  | 'ready_right'
  | 'moving_right'
  | 'ready_up'
  | 'moving_up'
  | 'descending'
  | 'closing'
  | 'lifting'
  | 'carrying'
  | 'releasing'
  | 'settling';

export interface TurnFinishPayload {
  wonItemIds: string[];
  updatedItems: {
    id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
    isInitialState?: boolean;
  }[];
  actionSummary: string;
}

interface RapierUfoMachine3DProps {
  items: GachaBoxItem[];
  isMyTurn: boolean;
  lockedByOther: string | null;
  turnKey: string | null;
  onTurnFinish: (payload: TurnFinishPayload) => void;
  onStartTurnRequest?: () => void;
  canStartTurn: boolean;
  selectedMember: string;
  selectedMemberTickets: number;
  isStarting: boolean;
  isFinishing?: boolean;
  sessionProgress?: { current: number; total: number; bonusPlays: number } | null;
  otherSessionProgress?: { current: number; total: number } | null;
  machineIndex: number;
  machineCount: number;
  machineLabel: string;
  machineDifficulty: string;
  machineRewardSol: number;
  onPrevMachine: () => void;
  onNextMachine: () => void;
  onSelectMachine?: (idx: number) => void;
  machineSummaries?: Array<{
    index: number;
    shortName: string;
    hasStock: boolean;
    lockedBy: string | null;
    suspended?: boolean;
  }>;
  isMachineSuspended?: boolean;
  isAdmin?: boolean;
  onAdminRefill?: () => void;
  onAdminReset?: () => void;
  isRefilling?: boolean;
  isResetting?: boolean;
  tuning?: PhysicsTuning;
  sandboxMode?: boolean;
  onCapsulePlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onSlotPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onJankenPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onPachinkoPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  /** 개별 운영 중단된 미니게임 키 목록 ('slot' | 'janken' | 'pachinko') */
  suspendedMinigames?: string[];
}

const CAPSULE_WIN_RATES: Record<number, number> = { 1: 10, 2: 25, 3: 40 };
interface CapsuleVisual {
  key: string;
  label: string;
  img?: string;
  ring: string;
}

const CAPSULE_PRIZES: CapsuleVisual[] = [
  { key: 'zerotwo', label: '제로투', img: '/assets/capsule_zerotwo.png', ring: '#fb7185' },
  { key: 'nami', label: '나미', img: '/assets/capsule_nami.png', ring: '#f59e0b' },
  { key: 'yor', label: '요르 포져', img: '/assets/capsule_yor.png', ring: '#60a5fa' },
];

const MISS_CAPSULE: CapsuleVisual = { key: 'miss', label: '꽝', ring: '#64748b' };

// 777 슬롯머신 전용 심볼 테이블 (서버의 /api/gacha/slot과 key가 1:1 대응)
interface SlotSymbol {
  key: string;
  label: string;
  reward: number;
}
const SLOT_SYMBOLS: SlotSymbol[] = [
  { key: 'cherry', label: '🍒', reward: 0.003 },
  { key: 'lemon', label: '🍋', reward: 0.003 },
  { key: 'bell', label: '🔔', reward: 0.005 },
  { key: 'star', label: '⭐', reward: 0.005 },
  { key: 'diamond', label: '💎', reward: 0.007 },
  { key: 'seven', label: '7⃣', reward: 0.01 },
];
const SLOT_SYMBOL_LABEL: Record<string, string> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.key, s.label])
);
const SLOT_IDLE_REELS = ['cherry', 'bell', 'star'];

// 4300 연습실(sandboxMode)에서 가챠권/DB를 건드리지 않고 동일 확률만 재현하기 위한 테이블.
// 서버(/api/gacha/slot)의 가중치·당첨률과 동일하게 유지해야 함.
const SLOT_SIM_WIN_RATE = 0.12;
const SLOT_SIM_WEIGHTS: Record<string, number> = {
  cherry: 30,
  lemon: 25,
  bell: 20,
  star: 15,
  diamond: 7,
  seven: 3,
};
function simulateSlotLocally(): { won: boolean; reels: string[]; rewardAmount: number } {
  const keys = SLOT_SYMBOLS.map((s) => s.key);
  const won = Math.random() < SLOT_SIM_WIN_RATE;
  if (won) {
    const total = Object.values(SLOT_SIM_WEIGHTS).reduce((a, b) => a + b, 0);
    let roll = Math.random() * total;
    let picked = SLOT_SYMBOLS[0];
    for (const s of SLOT_SYMBOLS) {
      roll -= SLOT_SIM_WEIGHTS[s.key] ?? 0;
      if (roll <= 0) {
        picked = s;
        break;
      }
    }
    return { won: true, reels: [picked.key, picked.key, picked.key], rewardAmount: picked.reward };
  }
  const a = keys[Math.floor(Math.random() * keys.length)];
  const b = keys[Math.floor(Math.random() * keys.length)];
  let c = keys[Math.floor(Math.random() * keys.length)];
  if (a === b && b === c) c = keys.find((k) => k !== a) || keys[0];
  return { won: false, reels: [a, b, c], rewardAmount: 0 };
}

// 짱켄맨 — 원작 아케이드 메달게임 룰(화면에 번갈아 나오는 가위/바위/보를 보고 타이밍에 맞춰
// 버튼을 누르는 반응속도 게임). 서버가 사이클 타이밍을 발급/판정하므로 키는 서버와 동일해야 함.
type JankenHand = 'rock' | 'scissors' | 'paper';
const JANKEN_HAND_EMOJI: Record<JankenHand, string> = {
  rock: '✊',
  scissors: '✌️',
  paper: '🖐️',
};
const JANKEN_HAND_LABEL: Record<JankenHand, string> = {
  rock: '바위',
  scissors: '가위',
  paper: '보',
};
const JANKEN_CYCLE: JankenHand[] = ['rock', 'scissors', 'paper'];

// seed+slot으로 "그 순간의 손모양"을 결정하는 결정적 해시 — 서버(janken/route.ts)와
// 완전히 동일한 알고리즘을 써야 한다. 고정 순환(rock→scissors→paper)이 아니라
// 매 슬롯마다 완전히 랜덤한 순서로 나오게 해서 패턴을 외워서 이기는 것을 막는다.
function jankenSlotHashIndex(seed: number, slot: number): number {
  let x = (seed + slot * 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = x ^ (x >>> 16);
  return Math.abs(x) % JANKEN_CYCLE.length;
}
function jankenHandAtSlot(seed: number, slot: number): JankenHand {
  return JANKEN_CYCLE[jankenSlotHashIndex(seed, slot)];
}
function jankenRandomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}
function jankenRandomIntervalMs(): number {
  return 90 + Math.floor(Math.random() * 60); // 90~150ms, 매우 빠른 전환
}

// 캡슐토이(#15) 대표 썸네일 — 포켓몬 밀판(#14) 대표 이미지와 동일하게 3개 캡슐을 겹쳐서 표시
function CapsuleTrioThumb({ className = '' }: { className?: string }) {
  return (
    <div className={`relative shrink-0 rounded-xl bg-slate-900 border border-slate-700/80 overflow-hidden ${className}`}>
      <div className="absolute left-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-rose-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[0].img} alt="" className="w-full h-full object-cover" />
      </div>
      <div className="absolute right-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-amber-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[1].img} alt="" className="w-full h-full object-cover" />
      </div>
      <div className="absolute left-[19%] bottom-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-sky-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[2].img} alt="" className="w-full h-full object-cover" />
      </div>
    </div>
  );
}

interface CapsuleFillDot {
  left: string;
  top: string;
  size: number;
  color: string;
  img?: string;
  delay: number;
}

function buildCapsuleFillDots(): CapsuleFillDot[] {
  const palette = ['#94a3b8', '#64748b', '#cbd5e1', '#fda4af', '#fcd34d', '#93c5fd', '#c4b5fd', '#86efac'];
  const prizeImgs = CAPSULE_PRIZES.map((p) => p.img);
  const dots: CapsuleFillDot[] = [];
  const rows = 5;
  let n = 0;
  for (let row = 0; row < rows; row++) {
    const cols = 5 + (row % 2);
    for (let col = 0; col < cols; col++) {
      const jitterX = ((n * 53) % 10) - 5;
      const jitterY = ((n * 37) % 10) - 5;
      const leftPct = Math.min(92, Math.max(8, ((col + 0.5) / cols) * 88 + 6 + jitterX * 0.3));
      const topPct = Math.min(92, Math.max(8, ((row + 0.5) / rows) * 88 + 6 + jitterY * 0.3));
      const isPrize = n % 6 === 0 && n < 24;
      dots.push({
        left: `${leftPct.toFixed(1)}%`,
        top: `${topPct.toFixed(1)}%`,
        size: 34 + (n % 4) * 4,
        color: palette[n % palette.length],
        img: isPrize ? prizeImgs[Math.floor(n / 6) % prizeImgs.length] : undefined,
        delay: (n % 10) * 0.07,
      });
      n++;
    }
  }
  return dots;
}

const CAPSULE_FILL_DOTS = buildCapsuleFillDots();

// 밀판(#14) 포켓몬 캡슐과 동일한 "투톤(상단 흰색/하단 색상) + 적도 밴드 + 광택" 입체 캡슐 룩을 CSS로 재현
function CapsuleBall({
  color,
  img,
  size,
  glow = false,
}: {
  color: string;
  img?: string;
  size: number | string;
  glow?: boolean;
}) {
  const sizeStyle = typeof size === 'number' ? `${size}px` : size;
  return (
    <div
      className={`relative rounded-full overflow-hidden transition-shadow ${glow ? 'ring-2 ring-white/80' : ''}`}
      style={{
        width: sizeStyle,
        height: sizeStyle,
        background: `linear-gradient(180deg, #f8fafc 0%, #f8fafc 44%, #1e293b 44%, #1e293b 50%, ${color} 50%, ${color} 100%)`,
        boxShadow:
          'inset -3px -3px 6px rgba(0,0,0,0.35), inset 3px 3px 5px rgba(255,255,255,0.55), 0 2px 5px rgba(0,0,0,0.45)',
      }}
    >
      {img && (
        <div
          className="absolute left-1/2 top-1/2 rounded-full overflow-hidden border border-white/40 shadow-sm"
          style={{ width: '58%', height: '58%', transform: 'translate(-50%, -50%)' }}
        >
          <img src={img} alt="" className="w-full h-full object-cover" />
        </div>
      )}
      <div
        className="absolute rounded-full pointer-events-none"
        style={{
          left: '14%',
          top: '9%',
          width: '34%',
          height: '20%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.85), rgba(255,255,255,0) 70%)',
        }}
      />
    </div>
  );
}

interface PlushGeoJson {
  w: number;
  h: number;
  d: number;
  positions: number[];
  uvs: number[];
  indices: number[];
}

interface GachaLiveFrame {
  machineIndex: number;
  turnKey: string;
  member: string;
  phase: string;
  gantryX: number;
  gantryZ: number;
  headPos: [number, number, number];
  headQuat: [number, number, number, number];
  leftArmPos: [number, number, number];
  leftArmQuat: [number, number, number, number];
  rightArmPos: [number, number, number];
  rightArmQuat: [number, number, number, number];
  backArmPos?: [number, number, number];
  backArmQuat?: [number, number, number, number];
  frontArmPos?: [number, number, number];
  frontArmQuat?: [number, number, number, number];
  items: Array<{
    id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
  }>;
  effect?: 'start' | 'balance_catch' | 'extreme_drr' | 'near_near' | 'finish_win' | 'strong_grip' | null;
  effectSeq?: number;
  ts: number;
}

const LIVE_PHASE_LABELS: Record<string, string> = {
  free_move: '4방향 위치 조준 중',
  ready_right: '우(→) 이동 대기',
  moving_right: '우(→) 이동 중',
  ready_up: '위(↑) 이동 대기',
  moving_up: '위(↑) 이동 중',
  descending: '집게 하강 중',
  closing: '상품 잡는 중',
  lifting: '들어올리는 중',
  carrying: '배출구로 운반 중',
  releasing: '드랍 중',
  settling: '안정화 중',
};

let rapierInitPromise: Promise<typeof RAPIER> | null = null;
function getRapier(): Promise<typeof RAPIER> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init().then(() => RAPIER);
  }
  return rapierInitPromise;
}

const cachedPlushGeoMap = new Map<string, PlushGeoJson>();
const plushGeoPromiseMap = new Map<string, Promise<PlushGeoJson | null>>();

function loadPlushGeoData(geoSrc: string): Promise<PlushGeoJson | null> {
  const hit = cachedPlushGeoMap.get(geoSrc);
  if (hit) return Promise.resolve(hit);
  let prom = plushGeoPromiseMap.get(geoSrc);
  if (!prom) {
    prom = fetch(geoSrc)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PlushGeoJson | null) => {
        if (data && Array.isArray(data.positions) && Array.isArray(data.indices)) {
          cachedPlushGeoMap.set(geoSrc, data);
          return data;
        }
        return null;
      })
      .catch(() => null);
    plushGeoPromiseMap.set(geoSrc, prom);
  }
  return prom;
}

function buildBufferGeometryFromPlushData(data: PlushGeoJson): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
  geo.setIndex(data.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function getSpecForSlot(slotIndex: number): PrizeSpec {
  const safeIdx = ((slotIndex % PRIZE_SPECS.length) + PRIZE_SPECS.length) % PRIZE_SPECS.length;
  return PRIZE_SPECS[safeIdx];
}

function createSidePanelTexture(title: string, accent: string, bg: string, rewardSol: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 128);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 116);

    ctx.fillStyle = accent;
    ctx.font = '900 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 128, 52);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`AIAL PRIZE · ${rewardSol} SOL`, 128, 88);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFigureFrontTexture(slotIndex: number, label: string): THREE.CanvasTexture {
  const spec = getSpecForSlot(slotIndex);
  const cw = spec.isSquare ? 384 : 256;
  const ch = spec.isSquare ? 440 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const drawArtwork = (loadedImg?: HTMLImageElement) => {
    if (!ctx) return;
    ctx.fillStyle = spec.frontBg;
    ctx.fillRect(0, 0, cw, ch);

    if (loadedImg && loadedImg.width > 0 && loadedImg.height > 0) {
      const drawW = cw - 16;
      const drawH = spec.isSquare ? ch - 84 : ch - 16;
      const targetAspect = drawW / drawH;
      const srcAspect = loadedImg.width / loadedImg.height;
      let sx = 0;
      let sy = 0;
      let sw = loadedImg.width;
      let sh = loadedImg.height;
      if (srcAspect > targetAspect) {
        sw = loadedImg.height * targetAspect;
        sx = (loadedImg.width - sw) / 2;
      } else {
        sh = loadedImg.width / targetAspect;
        sy = (loadedImg.height - sh) * 0.2;
      }
      ctx.drawImage(loadedImg, sx, sy, sw, sh, 8, 8, drawW, drawH);
    }

    const bannerH = 70;
    const bannerY = ch - bannerH - 8;
    ctx.fillStyle = 'rgba(7, 11, 24, 0.84)';
    ctx.fillRect(8, bannerY, cw - 16, bannerH);

    ctx.fillStyle = spec.frontAccent;
    ctx.font = `900 ${spec.isSquare ? 28 : 24}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.title, cw / 2, bannerY + 24);

    ctx.fillStyle = '#fde047';
    ctx.font = `bold ${spec.isSquare ? 17 : 15}px monospace`;
    ctx.fillText(`${label} · ${getBoxRewardAmount(slotIndex)} SOL`, cw / 2, bannerY + 52);

    ctx.strokeStyle = spec.frontAccent;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, cw - 10, ch - 10);

    tex.needsUpdate = true;
  };

  drawArtwork();

  const img = new window.Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => drawArtwork(img);
  img.src = spec.imgSrc;

  return tex;
}

function createFigureBoxMaterials(slotIndex: number, label: string): THREE.MeshStandardMaterial[] {
  const spec = getSpecForSlot(slotIndex);
  const rewardSol = getBoxRewardAmount(slotIndex);
  const frontTex = createFigureFrontTexture(slotIndex, label);
  const sideTex = createSidePanelTexture(spec.title, spec.sideAccent, spec.sideBg, rewardSol);
  const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.24, metalness: 0.14 });
  const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.30, metalness: 0.22 });
  return [sideMat, sideMat, frontMat, frontMat, sideMat, sideMat];
}

function createPlushMaterial(imgSrc: string): THREE.MeshStandardMaterial {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(imgSrc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.72,
    metalness: 0.04,
    alphaTest: 0.08,
  });
}

// 포켓몬 밀판 캡슐 공유 지오메트리 및 텍스처 캐시 (28개 캡슐 경량 렌더링)
const pokemonTexCache = new Map<string, THREE.Texture>();
const pokemonCapMatCache = new Map<string, {
  bottom: THREE.MeshStandardMaterial;
  top: THREE.MeshStandardMaterial;
  band: THREE.MeshStandardMaterial;
  art: THREE.MeshStandardMaterial;
}>();
let sharedCapGeos: {
  bottom: THREE.CylinderGeometry;
  top: THREE.CylinderGeometry;
  band: THREE.CylinderGeometry;
  button: THREE.CylinderGeometry;
  topArt: THREE.CircleGeometry;
  sideArt: THREE.CircleGeometry;
} | null = null;

function getPokemonCapsuleAssets(poke: ReturnType<typeof getPokemonCapsuleInfo>) {
  if (!sharedCapGeos) {
    const r = PUSHER_CAPSULE_RADIUS;
    const h = PUSHER_CAPSULE_HEIGHT;
    sharedCapGeos = {
      bottom: new THREE.CylinderGeometry(r, r * 0.88, h * 0.46, 22),
      top: new THREE.CylinderGeometry(r * 0.90, r, h * 0.44, 22),
      band: new THREE.CylinderGeometry(r * 1.025, r * 1.025, h * 0.11, 22),
      button: new THREE.CylinderGeometry(r * 0.21, r * 0.21, 0.016, 14),
      topArt: new THREE.CircleGeometry(r * 0.84, 22),
      sideArt: new THREE.CircleGeometry(r * 0.56, 18),
    };
  }
  let mats = pokemonCapMatCache.get(poke.key);
  if (!mats) {
    let tex = pokemonTexCache.get(poke.imgSrc);
    if (!tex) {
      tex = new THREE.TextureLoader().load(poke.imgSrc);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      pokemonTexCache.set(poke.imgSrc, tex);
    }
    mats = {
      bottom: new THREE.MeshStandardMaterial({
        color: poke.color,
        emissive: poke.color,
        emissiveIntensity: 0.12,
        roughness: 0.26,
        metalness: 0.12,
      }),
      top: new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.22,
        metalness: 0.08,
      }),
      band: new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.35,
        metalness: 0.3,
      }),
      art: new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.35,
        metalness: 0.05,
      }),
    };
    pokemonCapMatCache.set(poke.key, mats);
  }
  return { geos: sharedCapGeos, mats };
}

function createPokemonCapsuleGroup(seatIndex: number, label?: string): THREE.Group {
  const poke = getPokemonCapsuleInfo(seatIndex, label);
  const { geos, mats } = getPokemonCapsuleAssets(poke);
  const h = PUSHER_CAPSULE_HEIGHT;
  const r = PUSHER_CAPSULE_RADIUS;
  const g = new THREE.Group();

  const bottomMesh = new THREE.Mesh(geos.bottom, mats.bottom);
  bottomMesh.position.y = -h * 0.25;
  bottomMesh.castShadow = true;
  bottomMesh.receiveShadow = true;
  g.add(bottomMesh);

  const topMesh = new THREE.Mesh(geos.top, mats.top);
  topMesh.position.y = h * 0.24;
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  g.add(topMesh);

  const bandMesh = new THREE.Mesh(geos.band, mats.band);
  bandMesh.position.y = 0;
  g.add(bandMesh);

  const btn = new THREE.Mesh(geos.button, mats.top);
  btn.rotation.x = Math.PI / 2;
  btn.position.set(0, 0, r * 1.01);
  g.add(btn);

  // 상단 포켓몬 얼굴 엠블럼 (항공뷰/정면 까치발뷰 시인성)
  const topArt = new THREE.Mesh(geos.topArt, mats.art);
  topArt.rotation.x = -Math.PI / 2;
  topArt.position.y = h * 0.468;
  g.add(topArt);

  // 전면/후면 포켓몬 스티커 (정면뷰 시인성)
  const frontArt = new THREE.Mesh(geos.sideArt, mats.art);
  frontArt.position.set(0, h * 0.16, r * 0.99);
  g.add(frontArt);

  const backArt = new THREE.Mesh(geos.sideArt, mats.art);
  backArt.rotation.y = Math.PI;
  backArt.position.set(0, h * 0.16, -r * 0.99);
  g.add(backArt);

  return g;
}

// 롱 <> 다이아몬드 갈고리 형상 (+36% 연장 · 높이 0.44~0.64m 전 상품 하단까지 깊게 감싸며 닫힘 시 끝단이 중앙 x≈0에서 맞닿음)
const ARM_SEGMENTS = [
  { pos: [0.12, -0.23, 0] as const, rotZ: 0.48, half: [0.028, 0.26, 0.045] as const, mass: 0.12, isTip: false },
  { pos: [0.11, -0.68, 0] as const, rotZ: -0.53, half: [0.026, 0.256, 0.052] as const, mass: 0.12, isTip: false },
  { pos: [-0.105, -0.91, 0] as const, rotZ: 0.03, half: [0.082, 0.025, 0.072] as const, mass: 0.09, isTip: true },
];

const CLAW_OPEN_ANGLE = 0.72;
const CLAW_RELEASE_ANGLE = 0.94;
const CLAW_CLOSE_TARGET = -0.05;

const G_ENV = 1 << 0;
const G_BAR = 1 << 1;
const G_PRIZE = 1 << 2;
const G_HEAD = 1 << 3;
const G_ARM = 1 << 4;
const makeGroup = (membership: number, filter: number) =>
  ((membership & 0xffff) << 16) | (filter & 0xffff);

export const RapierUfoMachine3D: React.FC<RapierUfoMachine3DProps> = ({
  items,
  isMyTurn,
  lockedByOther,
  turnKey,
  onTurnFinish,
  onStartTurnRequest,
  canStartTurn,
  selectedMember,
  selectedMemberTickets,
  isStarting,
  isFinishing = false,
  sessionProgress = null,
  otherSessionProgress = null,
  machineIndex,
  machineCount,
  machineLabel,
  machineDifficulty,
  machineRewardSol,
  onPrevMachine,
  onNextMachine,
  onSelectMachine,
  machineSummaries = [],
  isMachineSuspended = false,
  isAdmin = false,
  onAdminRefill,
  onAdminReset,
  isRefilling = false,
  isResetting = false,
  tuning = DEFAULT_PHYSICS_TUNING,
  sandboxMode = false,
  onCapsulePlayed,
  onSlotPlayed,
  onJankenPlayed,
  onPachinkoPlayed,
  suspendedMinigames = [],
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [phase, setPhase] = useState<CranePhase>('idle');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [droppedThisTurn, setDroppedThisTurn] = useState(0);
  const [cameraView, setCameraView] = useState<CameraView>('front');
  const [frontTiptoeDeg, setFrontTiptoeDeg] = useState(0);
  const [showExtremeDrr, setShowExtremeDrr] = useState(false);
  const [showBalanceCatch, setShowBalanceCatch] = useState(false);
  const [showStartPopup, setShowStartPopup] = useState(false);
  const [showNearNear, setShowNearNear] = useState(false);
  const [showFinishWin, setShowFinishWin] = useState(false);
  const [showStrongGrip, setShowStrongGrip] = useState(false);
  const [spectateLiveActive, setSpectateLiveActive] = useState(false);
  const [spectatePhase, setSpectatePhase] = useState<string>('');

  // 캡슐토이(#15) 전용 상태 — 크레인 물리와 무관한 별도 플레이 흐름
  const [capsuleTicketsUsed, setCapsuleTicketsUsed] = useState<1 | 2 | 3>(1);
  const [capsuleSpinning, setCapsuleSpinning] = useState(false);
  const [capsuleReadyToPull, setCapsuleReadyToPull] = useState(false);
  const [capsuleResult, setCapsuleResult] = useState<{ won: boolean; capsule: CapsuleVisual; rewardAmount: number } | null>(null);
  const [capsuleError, setCapsuleError] = useState('');
  const [capsuleTravel, setCapsuleTravel] = useState<{ capsule: CapsuleVisual; phase: 'start' | 'end'; startLeft: string; startTop: string } | null>(null);
  const [capsuleSelectedDotIndex, setCapsuleSelectedDotIndex] = useState<number | null>(null);

  const handleCapsuleStart = useCallback(() => {
    setCapsuleError('');
    setCapsuleResult(null);
    setCapsuleReadyToPull(true);
  }, []);

  const handleCapsulePull = useCallback(async () => {
    if (!capsuleReadyToPull || capsuleSpinning) return;
    if (!selectedMember || selectedMemberTickets < capsuleTicketsUsed) return;
    setCapsuleError('');
    setCapsuleSpinning(true);
    if (soundEnabledRef.current) {
      try {
        if (leverAudioRef.current) {
          leverAudioRef.current.currentTime = 0;
          leverAudioRef.current.play().catch(() => {});
        }
        if (boggleAudioRef.current) {
          boggleAudioRef.current.currentTime = 0;
          boggleAudioRef.current.play().catch(() => {});
        }
      } catch {}
    }
    try {
      let won: boolean;
      let capsuleKey: string;
      let winRecord: GachaWinRecord | null = null;
      let ticketsByMember: Record<string, any> = {};

      if (sandboxMode) {
        // 연습실: 실제 DB/가챠권에 영향 없이 동일한 확률만 재현
        await new Promise((r) => setTimeout(r, 1600));
        const winRate = CAPSULE_WIN_RATES[capsuleTicketsUsed] ?? CAPSULE_WIN_RATES[1];
        won = Math.random() * 100 < winRate;
        capsuleKey = won ? CAPSULE_PRIZES[Math.floor(Math.random() * CAPSULE_PRIZES.length)].key : 'miss';
      } else {
        const resp = await fetch('/api/gacha/capsule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ member: selectedMember, machineIndex, ticketsUsed: capsuleTicketsUsed }),
        });
        const data = await resp.json();
        await new Promise((r) => setTimeout(r, 1600));
        if (!resp.ok || !data.success) {
          setCapsuleError(data.message || '캡슐 가챠 실패');
          return;
        }
        won = !!data.won;
        capsuleKey = data.capsule?.key;
        winRecord = data.winRecord || null;
        ticketsByMember = data.ticketsByMember || {};
      }

      const capsule = capsuleKey === 'miss'
        ? MISS_CAPSULE
        : CAPSULE_PRIZES.find((c) => c.key === capsuleKey) || MISS_CAPSULE;
      const rewardAmount = 0.005;

      // 드럼 안에 실제로 섞여있던 캡슐들 중, 결과와 같은 종류(당첨=같은 캐릭터 이미지 / 꽝=일반 캡슐) 하나를 골라
      // 그 위치에서부터 배출구로 떨어지게 해서 "그 무더기 중 하나가 진짜로 뽑힌" 느낌을 줌
      const matching = CAPSULE_FILL_DOTS.map((d, idx) => ({ d, idx })).filter(({ d }) =>
        capsule.img ? d.img === capsule.img : !d.img
      );
      const pickedPool = matching.length > 0 ? matching : CAPSULE_FILL_DOTS.map((d, idx) => ({ d, idx }));
      const picked = pickedPool[Math.floor(Math.random() * pickedPool.length)];

      // 흔들림이 멈춘 뒤: 고른 캡슐을 잠깐 반짝이게 강조 → 그 위치에서 배출구로 흘러나오는 모션
      setCapsuleSpinning(false);
      setCapsuleSelectedDotIndex(picked.idx);
      await new Promise((r) => setTimeout(r, 260));
      setCapsuleTravel({ capsule, phase: 'start', startLeft: picked.d.left, startTop: picked.d.top });
      await new Promise((r) => setTimeout(r, 40));
      setCapsuleTravel({ capsule, phase: 'end', startLeft: picked.d.left, startTop: picked.d.top });
      await new Promise((r) => setTimeout(r, 820));
      setCapsuleTravel(null);
      setCapsuleSelectedDotIndex(null);

      setCapsuleResult({ won, capsule, rewardAmount });
      if (won && soundEnabledRef.current) {
        const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
        try {
          if (pick) {
            pick.currentTime = 0;
            pick.play().catch(() => {});
          }
        } catch {}
      }
      if (!sandboxMode) {
      onCapsulePlayed?.({
        won,
        winRecord,
        ticketsByMember,
        message: won
          ? `🎁 ${capsule.label} 당첨! +${rewardAmount} SOL`
          : `꽝... (${CAPSULE_WIN_RATES[capsuleTicketsUsed]}% 도전)`,
      });
      }
    } catch (e: any) {
      setCapsuleError(e?.message || '네트워크 오류');
    } finally {
      setCapsuleSpinning(false);
      setCapsuleReadyToPull(false);
    }
  }, [capsuleReadyToPull, capsuleSpinning, selectedMember, selectedMemberTickets, capsuleTicketsUsed, machineIndex, onCapsulePlayed, sandboxMode]);

  // 777 슬롯머신 전용 상태 — 크레인/캡슐과 무관한 별도 플레이 흐름 (현재 4600 전용 프로토타입)
  const [showSlotMachine, setShowSlotMachine] = useState(false);
  const [slotSpinning, setSlotSpinning] = useState(false);
  const [slotReels, setSlotReels] = useState<string[]>(SLOT_IDLE_REELS);
  const [slotResult, setSlotResult] = useState<{ won: boolean; rewardAmount: number } | null>(null);
  const [slotError, setSlotError] = useState('');
  const slotSpinTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const handleSlotPull = useCallback(async () => {
    if (slotSpinning) return;
    if (!selectedMember) {
      setSlotError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setSlotError('가챠권이 부족합니다');
      return;
    }
    setSlotError('');
    setSlotResult(null);
    setSlotSpinning(true);
    if (soundEnabledRef.current && leverAudioRef.current) {
      try {
        leverAudioRef.current.currentTime = 0;
        leverAudioRef.current.play().catch(() => {});
      } catch {}
    }

    // 결과 도착 전까지 심볼을 빠르게 랜덤 순환시켜 "스핀" 느낌을 줌
    const symbolKeys = SLOT_SYMBOLS.map((s) => s.key);
    if (slotSpinTimerRef.current) clearInterval(slotSpinTimerRef.current);
    slotSpinTimerRef.current = setInterval(() => {
      setSlotReels([0, 1, 2].map(() => symbolKeys[Math.floor(Math.random() * symbolKeys.length)]));
    }, 80);

    try {
      // 연습실: 실제 DB/가챠권에 영향 없이 동일한 확률만 로컬에서 재현
      if (sandboxMode) {
        await new Promise((r) => setTimeout(r, 900));
        if (slotSpinTimerRef.current) {
          clearInterval(slotSpinTimerRef.current);
          slotSpinTimerRef.current = null;
        }
        const sim = simulateSlotLocally();
        setSlotReels(sim.reels);
        setSlotResult({ won: sim.won, rewardAmount: sim.rewardAmount });
        setSlotSpinning(false);
        if (sim.won && soundEnabledRef.current) {
          const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
          try {
            if (pick) {
              pick.currentTime = 0;
              pick.play().catch(() => {});
            }
          } catch {}
        }
        return;
      }

      const resp = await fetch('/api/gacha/slot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedMember }),
      });
      const data = await resp.json();

      // 최소 스핀 시간 보장 (너무 빨리 끝나면 어색함)
      await new Promise((r) => setTimeout(r, 900));
      if (slotSpinTimerRef.current) {
        clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = null;
      }

      if (!resp.ok || !data.success) {
        setSlotError(data.message || '슬롯머신 처리 실패');
        setSlotSpinning(false);
        return;
      }

      setSlotReels(data.reels);
      setSlotResult({ won: !!data.won, rewardAmount: data.rewardAmount || 0 });
      setSlotSpinning(false);

      if (data.won && soundEnabledRef.current) {
        const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
        try {
          if (pick) {
            pick.currentTime = 0;
            pick.play().catch(() => {});
          }
        } catch {}
      }

      onSlotPlayed?.({
        won: !!data.won,
        winRecord: data.winRecord || null,
        ticketsByMember: data.ticketsByMember || {},
        message: data.won
          ? `🎰 777 슬롯머신 잭팟! +${data.rewardAmount} SOL`
          : '🎰 777 슬롯머신 도전 - 꽝',
      });
    } catch (e: any) {
      if (slotSpinTimerRef.current) {
        clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = null;
      }
      setSlotError(e?.message || '네트워크 오류');
      setSlotSpinning(false);
    }
  }, [slotSpinning, selectedMember, selectedMemberTickets, onSlotPlayed, sandboxMode]);

  // 짱켄맨 전용 상태 — 크레인/캡슐/슬롯과 무관한 별도 플레이 흐름 (현재 4600 전용 프로토타입)
  const [showJanken, setShowJanken] = useState(false);
  const [jankenPhase, setJankenPhase] = useState<'idle' | 'cycling' | 'result'>('idle');
  const [jankenHandIndex, setJankenHandIndex] = useState(0);
  const [jankenResult, setJankenResult] = useState<{
    outcome: 'win' | 'lose';
    serverHand: JankenHand;
    message: string;
    ticketsAwarded?: number;
  } | null>(null);
  const [jankenTieFlash, setJankenTieFlash] = useState(false);
  const [jankenError, setJankenError] = useState('');
  const jankenRoundIdRef = useRef<string | null>(null);
  const jankenCycleStartRef = useRef<number>(0);
  const jankenIntervalRef = useRef<number>(300);
  const jankenPhaseOffsetRef = useRef<number>(0);
  const jankenSeedRef = useRef<number>(0);
  const jankenTickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopJankenTicker = useCallback(() => {
    if (jankenTickTimerRef.current) {
      clearInterval(jankenTickTimerRef.current);
      jankenTickTimerRef.current = null;
    }
  }, []);

  const startJankenTicker = useCallback(() => {
    stopJankenTicker();
    // 매우 빠르게(인터벌보다 짧은 틱으로) 화면을 갱신해 완전 랜덤 순서를 체감하게 함
    jankenTickTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - jankenCycleStartRef.current + jankenPhaseOffsetRef.current;
      const slot = Math.floor(elapsed / jankenIntervalRef.current);
      setJankenHandIndex(jankenSlotHashIndex(jankenSeedRef.current, slot));
    }, 25);
  }, [stopJankenTicker]);

  const handleJankenStart = useCallback(async () => {
    if (jankenPhase === 'cycling') return;
    if (!selectedMember) {
      setJankenError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setJankenError('가챠권이 부족합니다');
      return;
    }
    setJankenError('');
    setJankenResult(null);

    // 연습실: 서버 라운드 발급 없이 로컬 타이밍만으로 사이클을 돌림
    if (sandboxMode) {
      jankenRoundIdRef.current = 'sandbox';
      jankenIntervalRef.current = jankenRandomIntervalMs();
      jankenPhaseOffsetRef.current = Math.floor(Math.random() * jankenIntervalRef.current);
      jankenSeedRef.current = jankenRandomSeed();
      jankenCycleStartRef.current = Date.now();
      setJankenPhase('cycling');
      startJankenTicker();
      return;
    }

    try {
      const resp = await fetch('/api/gacha/janken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', member: selectedMember }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setJankenError(data.message || '짱켄맨 시작 실패');
        return;
      }
      jankenRoundIdRef.current = data.roundId;
      jankenIntervalRef.current = data.intervalMs;
      jankenPhaseOffsetRef.current = data.phaseOffsetMs;
      jankenSeedRef.current = data.seed;
      jankenCycleStartRef.current = Date.now();
      setJankenPhase('cycling');
      startJankenTicker();
      onJankenPlayed?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: '🎮 짱켄맨 시작! (가챠권 1장 소모)',
      });
    } catch (e: any) {
      setJankenError(e?.message || '네트워크 오류');
    }
  }, [jankenPhase, selectedMember, selectedMemberTickets, onJankenPlayed, startJankenTicker, sandboxMode]);

  const handleJankenPick = useCallback(
    async (hand: JankenHand) => {
      if (jankenPhase !== 'cycling' || !jankenRoundIdRef.current) return;
      stopJankenTicker();

      // 연습실: 서버와 동일한 사이클 계산식으로 그 순간의 손모양을 로컬 판정
      if (sandboxMode) {
        const elapsed = Date.now() - jankenCycleStartRef.current + jankenPhaseOffsetRef.current;
        const slot = Math.floor(elapsed / jankenIntervalRef.current);
        const serverHand = jankenHandAtSlot(jankenSeedRef.current, slot);

        if (hand === serverHand) {
          setJankenTieFlash(true);
          setTimeout(() => setJankenTieFlash(false), 650);
          jankenIntervalRef.current = jankenRandomIntervalMs();
          jankenPhaseOffsetRef.current = Math.floor(Math.random() * jankenIntervalRef.current);
          jankenSeedRef.current = jankenRandomSeed();
          jankenCycleStartRef.current = Date.now();
          startJankenTicker();
          return;
        }

        const beats =
          (hand === 'rock' && serverHand === 'scissors') ||
          (hand === 'scissors' && serverHand === 'paper') ||
          (hand === 'paper' && serverHand === 'rock');

        jankenRoundIdRef.current = null;
        setJankenPhase('result');
        setJankenResult({
          outcome: beats ? 'win' : 'lose',
          serverHand,
          message: beats
            ? '🎉 승리! (연습실에서는 가챠권이 지급되지 않습니다)'
            : '😢 패배... 다음 기회에!',
        });
        return;
      }

      try {
        const resp = await fetch('/api/gacha/janken', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'resolve', member: selectedMember, roundId: jankenRoundIdRef.current, clickedHand: hand }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          setJankenError(data.message || '짱켄맨 판정 실패');
          setJankenPhase('idle');
          jankenRoundIdRef.current = null;
          return;
        }

        if (data.outcome === 'tie') {
          setJankenTieFlash(true);
          setTimeout(() => setJankenTieFlash(false), 650);
          jankenIntervalRef.current = data.intervalMs;
          jankenPhaseOffsetRef.current = data.phaseOffsetMs;
          jankenSeedRef.current = data.seed;
          jankenCycleStartRef.current = Date.now();
          startJankenTicker();
          return;
        }

        jankenRoundIdRef.current = null;
        setJankenPhase('result');
        setJankenResult({
          outcome: data.outcome,
          serverHand: data.serverHand,
          message: data.message,
          ticketsAwarded: data.ticketsAwarded,
        });

        if (data.outcome === 'win') {
          onJankenPlayed?.({
            won: false,
            winRecord: null,
            ticketsByMember: data.ticketsByMember || {},
            message: data.message,
          });
        }
      } catch (e: any) {
        setJankenError(e?.message || '네트워크 오류');
        setJankenPhase('idle');
        jankenRoundIdRef.current = null;
      }
    },
    [jankenPhase, selectedMember, onJankenPlayed, stopJankenTicker, startJankenTicker, sandboxMode]
  );

  useEffect(() => {
    return () => stopJankenTicker();
  }, [stopJankenTicker]);

  // 파친코 전용 상태 — 가챠권 1장 = 쇠구슬 10개, 스타트 챠카 진입 시 서버가 릴/당첨 판정
  const [showPachinko, setShowPachinko] = useState(false);
  const [pachinkoBalls, setPachinkoBalls] = useState(0);
  const [pachinkoReels, setPachinkoReels] = useState<string[]>(['-', '-', '-']);
  const [pachinkoSpinning, setPachinkoSpinning] = useState(false);
  const [pachinkoFever, setPachinkoFever] = useState(false);
  const [pachinkoMsg, setPachinkoMsg] = useState('');
  const [pachinkoError, setPachinkoError] = useState('');
  const [pachinkoBuying, setPachinkoBuying] = useState(false);
  const pachinkoSessionRef = useRef<string | null>(null);
  const pachinkoReelTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pachinkoFeverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handlePachinkoBuy = useCallback(async () => {
    if (pachinkoBuying) return;
    if (!selectedMember) {
      setPachinkoError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setPachinkoError('가챠권이 부족합니다');
      return;
    }
    setPachinkoError('');

    // 연습실: 가챠권 소모 없이 구슬만 무료 지급
    if (sandboxMode) {
      pachinkoSessionRef.current = 'sandbox';
      setPachinkoBalls((prev) => prev + 10);
      setPachinkoMsg('🪙 (연습실) 쇠구슬 10개 지급 · 가챠권은 소모되지 않습니다');
      return;
    }

    setPachinkoBuying(true);
    try {
      const resp = await fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buy', member: selectedMember }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setPachinkoError(data.message || '구슬 구입 실패');
        return;
      }
      pachinkoSessionRef.current = data.sessionId;
      setPachinkoBalls((prev) => prev + (data.balls || 0));
      setPachinkoMsg(`🪙 쇠구슬 ${data.balls}개 구입 완료! 핸들을 당겨 발사하세요`);
      onPachinkoPlayed?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: `🪙 파친코 쇠구슬 ${data.balls}개 구입 (가챠권 1장)`,
      });
    } catch (e: any) {
      setPachinkoError(e?.message || '네트워크 오류');
    } finally {
      setPachinkoBuying(false);
    }
  }, [pachinkoBuying, selectedMember, selectedMemberTickets, onPachinkoPlayed, sandboxMode]);

  // 구슬이 스타트 챠카에 진입 → 릴 회전 후 서버 판정 결과 반영
  const handlePachinkoChucker = useCallback(async () => {
    const sessionId = pachinkoSessionRef.current;
    if (!sessionId || pachinkoSpinning) return;

    setPachinkoSpinning(true);
    setPachinkoMsg('');
    if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
    pachinkoReelTimerRef.current = setInterval(() => {
      setPachinkoReels([0, 1, 2].map(() => String(Math.floor(Math.random() * 9) + 1)));
    }, 80);

    try {
      // 연습실: 서버 판정 없이 동일 확률(11%)만 로컬에서 재현
      if (sandboxMode) {
        await new Promise((r) => setTimeout(r, 700));
        if (pachinkoReelTimerRef.current) {
          clearInterval(pachinkoReelTimerRef.current);
          pachinkoReelTimerRef.current = null;
        }
        const simWon = Math.random() < 0.11;
        const digits = ['1', '2', '3', '5', '6', '7'];
        let simReels: string[];
        if (simWon) {
          const d = digits[Math.floor(Math.random() * digits.length)];
          simReels = [d, d, d];
        } else {
          const a = digits[Math.floor(Math.random() * digits.length)];
          const b = digits[Math.floor(Math.random() * digits.length)];
          let c = digits[Math.floor(Math.random() * digits.length)];
          if (a === b && b === c) c = digits.find((x) => x !== a) || digits[0];
          simReels = [a, b, c];
        }
        setPachinkoReels([simReels[0], '?', '?']);
        await new Promise((r) => setTimeout(r, 260));
        setPachinkoReels([simReels[0], simReels[1], '?']);
        await new Promise((r) => setTimeout(r, 420));
        setPachinkoReels(simReels);
        setPachinkoSpinning(false);
        if (simWon) {
          setPachinkoFever(true);
          setPachinkoBalls((prev) => prev + 15);
          setPachinkoMsg('🎊 (연습실) 대당첨! 보너스 구슬 15개 · SOL 보상은 지급되지 않습니다');
          if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
          pachinkoFeverTimerRef.current = setTimeout(() => setPachinkoFever(false), 6000);
        } else {
          setPachinkoMsg('아쉽습니다... 다음 구슬로!');
        }
        return;
      }

      const resp = await fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'spin', member: selectedMember, sessionId }),
      });
      const data = await resp.json();

      // 릴 정지 연출: 좌 → 중 → 우 순서로 하나씩 멈춤 (실기의 리치 연출)
      await new Promise((r) => setTimeout(r, 700));
      if (pachinkoReelTimerRef.current) {
        clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = null;
      }

      if (!resp.ok || !data.success) {
        setPachinkoError(data.message || '릴 판정 실패');
        setPachinkoSpinning(false);
        return;
      }

      const finalReels: string[] = data.reels || ['-', '-', '-'];
      setPachinkoReels([finalReels[0], '?', '?']);
      await new Promise((r) => setTimeout(r, 260));
      setPachinkoReels([finalReels[0], finalReels[1], '?']);
      await new Promise((r) => setTimeout(r, 420));
      setPachinkoReels(finalReels);
      setPachinkoSpinning(false);

      if (data.won) {
        setPachinkoFever(true);
        setPachinkoBalls((prev) => prev + (data.bonusBalls || 0));
        setPachinkoMsg(data.message || '🎊 대당첨!');
        if (soundEnabledRef.current) {
          const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
          try {
            if (pick) {
              pick.currentTime = 0;
              pick.play().catch(() => {});
            }
          } catch {}
        }
        if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
        pachinkoFeverTimerRef.current = setTimeout(() => setPachinkoFever(false), 6000);

        onPachinkoPlayed?.({
          won: true,
          winRecord: data.winRecord || null,
          ticketsByMember: {},
          message: data.message || '🎊 파친코 대당첨!',
        });
      } else {
        setPachinkoMsg(data.message || '아쉽습니다...');
      }
    } catch (e: any) {
      if (pachinkoReelTimerRef.current) {
        clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = null;
      }
      setPachinkoError(e?.message || '네트워크 오류');
      setPachinkoSpinning(false);
    }
  }, [pachinkoSpinning, selectedMember, onPachinkoPlayed, sandboxMode]);

  const handlePachinkoBallLaunched = useCallback(() => {
    setPachinkoBalls((prev) => Math.max(0, prev - 1));
  }, []);

  useEffect(() => {
    return () => {
      if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
      if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
    };
  }, []);

  const [isMachinePickerOpen, setIsMachinePickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<'all' | GachaMachineCategory>('all');
  const [activeCategory, setActiveCategory] = useState<GachaMachineCategory | 'all'>(() => getMachineCategory(machineIndex));
  const [isSpectatePickerOpen, setIsSpectatePickerOpen] = useState(false);
  const [spectateToast, setSpectateToast] = useState<string>('');
  const machineTabsRef = useRef<HTMLDivElement>(null);
  const spectateToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActiveCategory(getMachineCategory(machineIndex));
  }, [machineIndex]);

  const showSpectateToast = useCallback((msg: string) => {
    setSpectateToast(msg);
    if (spectateToastTimerRef.current) clearTimeout(spectateToastTimerRef.current);
    spectateToastTimerRef.current = setTimeout(() => setSpectateToast(''), 2600);
  }, []);

  useEffect(() => {
    if (!isMachinePickerOpen && !isSpectatePickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsMachinePickerOpen(false);
        setIsSpectatePickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMachinePickerOpen, isSpectatePickerOpen]);

  useEffect(() => {
    const el = machineTabsRef.current;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLButtonElement>(`button[data-machine-idx="${machineIndex}"]`);
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [machineIndex]);

  const phaseRef = useRef<CranePhase>('idle');
  const soundEnabledRef = useRef(true);
  const cameraViewRef = useRef<CameraView>('front');
  const frontTiptoeDegRef = useRef(0);
  const tuningRef = useRef<PhysicsTuning>(tuning);
  const targetRedBarHalfZ = getMachineProfile(machineIndex).redBarHalfZ;
  const redBarHalfZRef = useRef<number>(targetRedBarHalfZ);
  const itemsRef = useRef<GachaBoxItem[]>(items);
  const onTurnFinishRef = useRef(onTurnFinish);
  const isMyTurnRef = useRef(isMyTurn);
  const lockedByOtherRef = useRef<string | null>(lockedByOther);
  const machineIndexRef = useRef(machineIndex);
  const selectedMemberRef = useRef(selectedMember);
  const turnKeyRef = useRef<string | null>(turnKey);
  const sandboxModeRef = useRef(sandboxMode);
  const spectateFrameRef = useRef<GachaLiveFrame | null>(null);
  const lastLivePostTimeRef = useRef(0);
  const livePostInFlightRef = useRef(false);
  const liveEffectRef = useRef<{ effect: GachaLiveFrame['effect']; seq: number }>({ effect: null, seq: 0 });
  const lastSpectateEffectSeqRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const drrAudioRef = useRef<HTMLAudioElement | null>(null);
  const bcAudioRef = useRef<HTMLAudioElement | null>(null);
  const startAudioRef = useRef<HTMLAudioElement | null>(null);
  const nearAudio1Ref = useRef<HTMLAudioElement | null>(null);
  const nearAudio2Ref = useRef<HTMLAudioElement | null>(null);
  const finishAudioRef = useRef<HTMLAudioElement | null>(null);
  const finish2AudioRef = useRef<HTMLAudioElement | null>(null);
  const leverAudioRef = useRef<HTMLAudioElement | null>(null);
  const boggleAudioRef = useRef<HTMLAudioElement | null>(null);
  const powerupAudioRef = useRef<HTMLAudioElement | null>(null);
  const drrTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bcTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nearTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const strongGripTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  itemsRef.current = items;
  tuningRef.current = tuning;
  redBarHalfZRef.current = targetRedBarHalfZ;
  isMyTurnRef.current = isMyTurn;
  lockedByOtherRef.current = lockedByOther;
  machineIndexRef.current = machineIndex;
  selectedMemberRef.current = selectedMember;
  turnKeyRef.current = turnKey;
  sandboxModeRef.current = sandboxMode;

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    cameraViewRef.current = cameraView;
  }, [cameraView]);
  useEffect(() => {
    frontTiptoeDegRef.current = frontTiptoeDeg;
  }, [frontTiptoeDeg]);
  useEffect(() => {
    onTurnFinishRef.current = onTurnFinish;
  }, [onTurnFinish]);

  useEffect(() => {
    const mkAudio = (src: string, vol = 0.88) => {
      const a = new Audio(src);
      a.preload = 'auto';
      a.volume = vol;
      return a;
    };
    drrAudioRef.current = mkAudio('/assets/drr.mp3', 0.85);
    bcAudioRef.current = mkAudio('/assets/bc.mp3', 0.9);
    startAudioRef.current = mkAudio('/assets/start.mp3', 0.88);
    nearAudio1Ref.current = mkAudio('/assets/nearnear.mp3', 0.9);
    nearAudio2Ref.current = mkAudio('/assets/nearnear2.mp3', 0.9);
    finishAudioRef.current = mkAudio('/assets/finish1.mp3', 0.92);
    finish2AudioRef.current = mkAudio('/assets/finish2.mp3', 0.92);
    leverAudioRef.current = mkAudio('/assets/lever.mp3', 0.9);
    boggleAudioRef.current = mkAudio('/assets/boggle.mp3', 0.85);
    powerupAudioRef.current = mkAudio('/assets/powerup.wav', 0.92);

    return () => {
      if (drrTimeoutRef.current) clearTimeout(drrTimeoutRef.current);
      if (bcTimeoutRef.current) clearTimeout(bcTimeoutRef.current);
      if (startTimeoutRef.current) clearTimeout(startTimeoutRef.current);
      if (nearTimeoutRef.current) clearTimeout(nearTimeoutRef.current);
      if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
      if (strongGripTimeoutRef.current) clearTimeout(strongGripTimeoutRef.current);
    };
  }, []);

  const setCranePhase = useCallback((next: CranePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const playTone = useCallback((freq: number, duration = 0.08, type: OscillatorType = 'triangle', gainVal = 0.08) => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {}
  }, []);

  const triggerExtremeDrr = useCallback(() => {
    setShowExtremeDrr(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'extreme_drr', seq: liveEffectRef.current.seq + 1 };
    }
    if (drrTimeoutRef.current) clearTimeout(drrTimeoutRef.current);
    drrTimeoutRef.current = setTimeout(() => setShowExtremeDrr(false), 1000);
    if (soundEnabledRef.current && drrAudioRef.current) {
      try {
        drrAudioRef.current.currentTime = 0;
        drrAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerBalanceCatch = useCallback(() => {
    setShowBalanceCatch(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'balance_catch', seq: liveEffectRef.current.seq + 1 };
    }
    if (bcTimeoutRef.current) clearTimeout(bcTimeoutRef.current);
    bcTimeoutRef.current = setTimeout(() => setShowBalanceCatch(false), 1500);
    if (soundEnabledRef.current && bcAudioRef.current) {
      try {
        bcAudioRef.current.currentTime = 0;
        bcAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerStartPopup = useCallback((playStartAudio: boolean) => {
    setShowStartPopup(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'start', seq: liveEffectRef.current.seq + 1 };
    }
    if (startTimeoutRef.current) clearTimeout(startTimeoutRef.current);
    startTimeoutRef.current = setTimeout(() => setShowStartPopup(false), 1200);
    if (playStartAudio && soundEnabledRef.current && startAudioRef.current) {
      try {
        startAudioRef.current.currentTime = 0;
        startAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerNearNear = useCallback(() => {
    setShowNearNear(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'near_near', seq: liveEffectRef.current.seq + 1 };
    }
    if (nearTimeoutRef.current) clearTimeout(nearTimeoutRef.current);
    nearTimeoutRef.current = setTimeout(() => setShowNearNear(false), 1600);
    if (soundEnabledRef.current) {
      const pick = Math.random() < 0.5 ? nearAudio1Ref.current : nearAudio2Ref.current;
      if (pick) {
        try {
          pick.currentTime = 0;
          pick.play().catch(() => {});
        } catch {}
      }
    }
  }, []);

  const triggerFinishWin = useCallback(() => {
    setShowFinishWin(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'finish_win', seq: liveEffectRef.current.seq + 1 };
    }
    if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
    finishTimeoutRef.current = setTimeout(() => setShowFinishWin(false), 2000);
    if (soundEnabledRef.current) {
      const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
      try {
        if (pick) {
          pick.currentTime = 0;
          pick.play().catch(() => {});
        }
      } catch {}
    }
  }, []);

  const triggerStrongGrip = useCallback(() => {
    setShowStrongGrip(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'strong_grip', seq: liveEffectRef.current.seq + 1 };
    }
    if (strongGripTimeoutRef.current) clearTimeout(strongGripTimeoutRef.current);
    strongGripTimeoutRef.current = setTimeout(() => setShowStrongGrip(false), 1600);
    if (soundEnabledRef.current && powerupAudioRef.current) {
      try {
        powerupAudioRef.current.currentTime = 0;
        powerupAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  // 실시간 관전 SSE 구독 (다른 플레이어가 진행 중일 때만 연결)
  useEffect(() => {
    if (sandboxMode || !lockedByOther || isMyTurn) {
      spectateFrameRef.current = null;
      lastSpectateEffectSeqRef.current = 0;
      setSpectateLiveActive(false);
      setSpectatePhase('');
      return;
    }

    const es = new EventSource(`/api/gacha/live?machineIndex=${machineIndex}`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.type === 'clear') {
          spectateFrameRef.current = null;
          setSpectateLiveActive(false);
          setSpectatePhase('');
          return;
        }
        if (msg?.type === 'frame' && msg.frame) {
          const frame = msg.frame as GachaLiveFrame;
          spectateFrameRef.current = frame;
          setSpectateLiveActive(true);
          setSpectatePhase(frame.phase || '');
          if (frame.effect && typeof frame.effectSeq === 'number' && frame.effectSeq !== lastSpectateEffectSeqRef.current) {
            lastSpectateEffectSeqRef.current = frame.effectSeq;
            const plushSpec = isPlushSlot(machineIndex) || isPusherSlot(machineIndex);
            if (frame.effect === 'start') triggerStartPopup(false);
            else if (!plushSpec && frame.effect === 'balance_catch') triggerBalanceCatch();
            else if (!plushSpec && frame.effect === 'extreme_drr') triggerExtremeDrr();
            else if (!plushSpec && frame.effect === 'near_near') triggerNearNear();
            else if (frame.effect === 'strong_grip') triggerStrongGrip();
            else if (frame.effect === 'finish_win') triggerFinishWin();
          }
        }
      } catch {}
    };
    es.onerror = () => {
      // EventSource automatically reconnects
    };

    return () => {
      es.close();
      spectateFrameRef.current = null;
      setSpectateLiveActive(false);
      setSpectatePhase('');
    };
  }, [
    sandboxMode,
    lockedByOther,
    isMyTurn,
    machineIndex,
    triggerStartPopup,
    triggerBalanceCatch,
    triggerExtremeDrr,
    triggerNearNear,
    triggerFinishWin,
    triggerStrongGrip,
  ]);

  const freeMoveKeysRef = useRef<{ up: boolean; down: boolean; left: boolean; right: boolean }>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [freeDirState, setFreeDirState] = useState<{
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
  }>({ up: false, down: false, left: false, right: false });

  const clearFreeMove = useCallback(() => {
    freeMoveKeysRef.current = { up: false, down: false, left: false, right: false };
    setFreeDirState((prev) =>
      prev.up || prev.down || prev.left || prev.right
        ? { up: false, down: false, left: false, right: false }
        : prev
    );
  }, []);

  const setFreeDir = useCallback((dir: 'up' | 'down' | 'left' | 'right', active: boolean) => {
    if (active && phaseRef.current !== 'free_move') return;
    if (active && cameraViewRef.current !== 'front') {
      setCameraView('front');
      cameraViewRef.current = 'front';
    }
    if (freeMoveKeysRef.current[dir] === active) return;
    freeMoveKeysRef.current[dir] = active;
    setFreeDirState((prev) => (prev[dir] === active ? prev : { ...prev, [dir]: active }));
  }, []);

  const simControlRef = useRef<{
    syncFromItems: (nextItems: GachaBoxItem[]) => void;
    resetClawToHome: () => void;
    prepareTurnStart: (nextItems: GachaBoxItem[]) => void;
    startDescending: () => void;
    applyLiveTuning: (t: PhysicsTuning) => void;
    rebuildPrizesForTuning: () => void;
    updateRedBarSpacing: (halfZ: number) => void;
  } | null>(null);

  const handlePlushGrab = useCallback(() => {
    if (phaseRef.current !== 'free_move') return;
    clearFreeMove();
    simControlRef.current?.startDescending();
  }, [clearFreeMove]);

  useEffect(() => {
    if (isMyTurn && turnKey && engineReady) {
      setCameraView('front');
      cameraViewRef.current = 'front';
      setDroppedThisTurn(0);
      clearFreeMove();
      const curItems = itemsRef.current;
      const isInitialPoseOnly =
        curItems.length > 0 && curItems.every((it) => isBoxAtInitialPose(it));
      simControlRef.current?.prepareTurnStart(curItems);
      const isFreeMode = isPlushSlot(machineIndex) || isPusherSlot(machineIndex);
      setCranePhase(isFreeMode ? 'free_move' : 'ready_right');
      triggerStartPopup(isInitialPoseOnly || isFreeMode);
    } else if (!isMyTurn && phaseRef.current !== 'idle') {
      clearFreeMove();
      setCranePhase('idle');
    }
  }, [isMyTurn, turnKey, engineReady, machineIndex, clearFreeMove, setCranePhase, triggerStartPopup]);

  useEffect(() => {
    if (engineReady && !isMyTurn && !isFinishing && phaseRef.current === 'idle') {
      simControlRef.current?.syncFromItems(items);
    }
  }, [items, engineReady, isMyTurn, isFinishing]);

  useEffect(() => {
    if (engineReady) {
      simControlRef.current?.updateRedBarSpacing(targetRedBarHalfZ);
    }
    if (engineReady && !isMyTurn && !isFinishing && phaseRef.current === 'idle') {
      setDroppedThisTurn(0);
      simControlRef.current?.resetClawToHome();
      simControlRef.current?.syncFromItems(itemsRef.current);
    }
  }, [machineIndex, targetRedBarHalfZ, engineReady, isMyTurn, isFinishing]);

  useEffect(() => {
    if (engineReady) {
      simControlRef.current?.applyLiveTuning(tuning);
    }
  }, [
    engineReady,
    tuning.downPressForce,
    tuning.clawTipFriction,
    tuning.barRingFriction,
    tuning.showColliders,
    tuning,
  ]);

  useEffect(() => {
    if (engineReady && phaseRef.current === 'idle') {
      simControlRef.current?.rebuildPrizesForTuning();
    }
  }, [engineReady, tuning.massScale, tuning.useComOffset]);

  // 미니게임(777/짱켄맨/파친코) 활성 여부. 아래 Three.js 셋업 useEffect의 의존성에 반드시 포함되어야 한다.
  // 미니게임으로 전환되면 크레인 스테이지(mountRef)가 언마운트되므로 렌더러를 정리(cleanup)해야 하고,
  // 다시 크레인으로 돌아오면 새로 생성된 div에 캔버스를 다시 붙이기 위해 effect가 재실행되어야 한다.
  const isMiniGameActive = showSlotMachine || showJanken || showPachinko;
  // 개별 미니게임 운영 중단(점검중) 여부 — 기존 피규어/인형/밀판 중단과 동일한 방식으로,
  // 탭 자체는 그대로 눌리고(disabled 아님) 게임 화면 안에 점검중 오버레이가 뜬다.
  // 관리자는 점검 중에도 화면이 가려지지 않고 정상적으로 확인/테스트할 수 있다.
  const isSlotSuspended = suspendedMinigames.includes('slot') && !isAdmin;
  const isJankenSuspended = suspendedMinigames.includes('janken') && !isAdmin;
  const isPachinkoSuspended = suspendedMinigames.includes('pachinko') && !isAdmin;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let animId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let worldRef: RAPIER.World | null = null;
    let handleResize: (() => void) | null = null;

    getRapier()
      .then((Rapier) => {
        if (disposed || !container) return;

        const width = container.clientWidth || 720;
        const height = container.clientHeight || 460;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#040c14');
        scene.fog = new THREE.FogExp2('#040c14', 0.042);

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        let viewportW = width;
        let viewportH = height;

        const getCameraPose = (view: CameraView, w: number, h: number, tiptoeDeg = 0) => {
          const aspect = Math.max(0.55, w / Math.max(1, h));
          const scale = aspect < 1.48 ? Math.min(1.95, 1.52 / aspect) : 1.0;
          const fov = aspect < 1.15 ? 48 : 42;
          if (view === 'top') {
            return {
              fov,
              pos: new THREE.Vector3(0, 7.45 * Math.max(1, scale * 0.88), 0.62),
              look: new THREE.Vector3(0, 0.78, 0.08),
            };
          }
          if (view === 'right') {
            return {
              fov,
              pos: new THREE.Vector3(5.35 * Math.max(1, scale * 0.85), 2.48 * (1 + (scale - 1) * 0.3), 0),
              look: new THREE.Vector3(0, 1.05, 0),
            };
          }
          const lookY = 0.98;
          const baseY = 3.55 * (1 + (scale - 1) * 0.62);
          const baseZ = 5.25 * scale;
          const clampedTiptoe = Math.max(0, Math.min(45, tiptoeDeg));
          if (clampedTiptoe <= 0) {
            return {
              fov,
              pos: new THREE.Vector3(0, baseY, baseZ),
              look: new THREE.Vector3(0, lookY, 0),
            };
          }
          const dy = baseY - lookY;
          const radius = Math.hypot(dy, baseZ);
          const baseElevRad = Math.atan2(dy, baseZ);
          const maxElevRad = (56.2 * Math.PI) / 180;
          const elevRad = baseElevRad + (clampedTiptoe / 45) * (maxElevRad - baseElevRad);
          return {
            fov,
            pos: new THREE.Vector3(0, lookY + radius * Math.sin(elevRad), radius * Math.cos(elevRad)),
            look: new THREE.Vector3(0, lookY, 0),
          };
        };

        const currentLookAt = new THREE.Vector3(0, 0.78, 0);
        const applyResponsiveCamera = (w: number, h: number, snap = false) => {
          viewportW = w;
          viewportH = h;
          const pose = getCameraPose(cameraViewRef.current, w, h, frontTiptoeDegRef.current);
          camera.aspect = Math.max(0.55, w / Math.max(1, h));
          camera.fov = pose.fov;
          if (snap) {
            camera.position.copy(pose.pos);
            currentLookAt.copy(pose.look);
            camera.lookAt(currentLookAt);
          }
          camera.updateProjectionMatrix();
        };
        applyResponsiveCamera(width, height, true);

        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        scene.add(new THREE.AmbientLight('#cbd5e1', 0.9));
        const mainSpot = new THREE.SpotLight('#fffbeb', 45, 22, Math.PI / 3.1, 0.45, 1.2);
        mainSpot.position.set(0, 6.5, 2.2);
        mainSpot.castShadow = true;
        mainSpot.shadow.mapSize.set(1024, 1024);
        scene.add(mainSpot);

        const emeraldLight = new THREE.PointLight('#10b981', 12, 12);
        emeraldLight.position.set(-2.1, 2.5, 1.2);
        scene.add(emeraldLight);

        const amberLight = new THREE.PointLight('#f59e0b', 11, 12);
        amberLight.position.set(2.1, 2.5, 1.2);
        scene.add(amberLight);

        const chuteLight = new THREE.PointLight('#14b8a6', 9, 9);
        chuteLight.position.set(0, -0.7, 0);
        scene.add(chuteLight);

        const cabinetGroup = new THREE.Group();
        scene.add(cabinetGroup);

        const chuteFloor = new THREE.Mesh(
          new THREE.BoxGeometry(4.0, 0.15, 4.16),
          new THREE.MeshStandardMaterial({
            color: '#064e3b',
            emissive: '#059669',
            emissiveIntensity: 0.35,
            roughness: 0.3,
            metalness: 0.4,
          })
        );
        chuteFloor.position.set(0, -1.55, 0);
        chuteFloor.receiveShadow = true;
        cabinetGroup.add(chuteFloor);

        const gridHelper = new THREE.GridHelper(4.0, 10, '#10b981', '#065f46');
        gridHelper.position.set(0, -1.46, 0);
        cabinetGroup.add(gridHelper);

        const pillarGeo = new THREE.CylinderGeometry(0.07, 0.07, 5.5, 16);
        const pillarMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: '#10b981',
          emissiveIntensity: 0.35,
          metalness: 0.7,
          roughness: 0.2,
        });
        const pillarX = GACHA_PHYSICS.CABINET_HALF_X + 0.1;
        [
          [-pillarX, 1.2, -1.98],
          [pillarX, 1.2, -1.98],
          [-pillarX, 1.2, 1.98],
          [pillarX, 1.2, 1.98],
        ].forEach(([px, py, pz]) => {
          const p = new THREE.Mesh(pillarGeo, pillarMat);
          p.position.set(px, py, pz);
          cabinetGroup.add(p);
        });

        const frameBarMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8, roughness: 0.25 });
        const railSideGeo = new THREE.BoxGeometry(0.12, 0.12, 4.12);
        [-pillarX, pillarX].forEach((rx) => {
          const r = new THREE.Mesh(railSideGeo, frameBarMat);
          r.position.set(rx, 3.82, 0);
          cabinetGroup.add(r);
        });

        const gantryBeam = new THREE.Mesh(
          new THREE.BoxGeometry(GACHA_PHYSICS.BAR_LENGTH + 0.2, 0.1, 0.14),
          new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.85, roughness: 0.2 })
        );
        gantryBeam.position.set(0, 3.82, GACHA_PHYSICS.CLAW_HOME_Z);
        scene.add(gantryBeam);

        const trolleyMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.16, 0.24),
          new THREE.MeshStandardMaterial({ color: '#10b981', metalness: 0.75, roughness: 0.2 })
        );
        trolleyMesh.position.set(GACHA_PHYSICS.CLAW_HOME_X, 3.82, GACHA_PHYSICS.CLAW_HOME_Z);
        scene.add(trolleyMesh);

        const acrylicMat = new THREE.MeshPhysicalMaterial({
          color: '#94a3b8',
          transparent: true,
          opacity: 0.11,
          roughness: 0.1,
          metalness: 0.1,
          side: THREE.DoubleSide,
        });
        const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(GACHA_PHYSICS.BAR_LENGTH + 0.16, 4.0), acrylicMat);
        backGlass.position.set(0, 1.1, -1.96);
        cabinetGroup.add(backGlass);

        [-(GACHA_PHYSICS.CABINET_HALF_X + 0.06), GACHA_PHYSICS.CABINET_HALF_X + 0.06].forEach((sx) => {
          const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(3.96, 4.0), acrylicMat);
          sideGlass.rotation.y = Math.PI / 2;
          sideGlass.position.set(sx, 1.1, 0);
          cabinetGroup.add(sideGlass);
        });

        const activeProfile = getMachineProfile(machineIndex);
        const isPlushMachine = isPlushSlot(machineIndex);
        const isPusherMachine = isPusherSlot(machineIndex);
        const isFourProngMachine = isPlushMachine || isPusherMachine;
        const headScale = activeProfile.headScale;
        const armPivotX = (isFourProngMachine ? 0.20 : 0.22) * headScale;
        // 인형/밀판 전용: 컴팩트 스틸 4방향 집게
        const PLUSH_ARM_BASE = [
          { pos: [0.036, -0.112, 0] as const, rotZ: 0.31, half: [0.011, 0.118, 0.019] as const, mass: 0.08, isTip: false },
          { pos: [0.032, -0.333, 0] as const, rotZ: -0.35, half: [0.010, 0.116, 0.021] as const, mass: 0.08, isTip: false },
          { pos: [-0.040, -0.445, 0] as const, rotZ: 0.03, half: [0.048, 0.017, 0.042] as const, mass: 0.06, isTip: true },
        ];
        const scaledArmSegments = isFourProngMachine
          ? PLUSH_ARM_BASE.map((seg) => ({
              ...seg,
              pos: [
                seg.pos[0] * activeProfile.armSizeScale,
                seg.pos[1] * activeProfile.armLengthScale,
                seg.pos[2],
              ] as const,
              half: [
                seg.half[0] * activeProfile.armSizeScale,
                seg.half[1] * activeProfile.armLengthScale,
                seg.half[2] * activeProfile.armSizeScale,
              ] as const,
            }))
          : ARM_SEGMENTS.map((seg) => ({
              ...seg,
              pos: [seg.pos[0] * activeProfile.armSizeScale, seg.pos[1] * activeProfile.armLengthScale, seg.pos[2]] as const,
              half: [
                seg.half[0] * activeProfile.armSizeScale,
                seg.half[1] * activeProfile.armLengthScale,
                seg.half[2] * activeProfile.armSizeScale,
              ] as const,
            }));
        const armBottomReach = (isFourProngMachine ? 0.462 : 0.935) * activeProfile.armLengthScale;
        const effectiveDropY = isFourProngMachine
          ? Number((PLUSH_FLOOR_Y + armBottomReach + (isPusherMachine ? 0.03 : 0.045)).toFixed(3))
          : Number((GACHA_PHYSICS.CLAW_DROP_Y + (activeProfile.armLengthScale - 1.0) * 0.86).toFixed(3));
        const effectiveLiftY = isFourProngMachine ? 3.36 : GACHA_PHYSICS.CLAW_LIFT_Y;

        if (!isFourProngMachine) {
          const rampVisualGeo = new THREE.BoxGeometry(GACHA_PHYSICS.BAR_LENGTH, 0.05, 0.84);
          const rampVisualMat = new THREE.MeshPhysicalMaterial({
            color: '#10b981',
            transparent: true,
            opacity: 0.16,
            roughness: 0.2,
          });
          const frontRampMesh = new THREE.Mesh(rampVisualGeo, rampVisualMat);
          frontRampMesh.position.set(0, 1.24, 1.86);
          frontRampMesh.rotation.x = -0.72;
          cabinetGroup.add(frontRampMesh);

          const backRampMesh = new THREE.Mesh(rampVisualGeo, rampVisualMat);
          backRampMesh.position.set(0, 1.24, -1.86);
          backRampMesh.rotation.x = 0.72;
          cabinetGroup.add(backRampMesh);
        }

        const barGeo = new THREE.CylinderGeometry(
          GACHA_PHYSICS.BAR_RADIUS,
          GACHA_PHYSICS.BAR_RADIUS,
          GACHA_PHYSICS.BAR_LENGTH,
          24
        );
        barGeo.rotateZ(Math.PI / 2);
        const barMatVisual = new THREE.MeshStandardMaterial({
          color: '#e2e8f0',
          metalness: 0.92,
          roughness: 0.14,
        });
        const ringGeo = new THREE.TorusGeometry(GACHA_PHYSICS.BAR_RADIUS + 0.009, 0.016, 10, 24);
        ringGeo.rotateY(Math.PI / 2);
        const redRingMat = new THREE.MeshStandardMaterial({
          color: '#f43f5e',
          emissive: '#e11d48',
          emissiveIntensity: 0.4,
          roughness: 0.55,
        });
        const blueRingMat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.35,
          roughness: 0.55,
        });

        const initRedHalfZ = activeProfile.redBarHalfZ;
        const initOuterHalfZ = activeProfile.outerBarHalfZ;
        const initOuterBarY = activeProfile.outerBarY;
        const allBarSpecs = isFourProngMachine
          ? []
          : [
              { y: GACHA_PHYSICS.BAR_Y, z: -initRedHalfZ, isOuter: false, sign: -1 as const },
              { y: GACHA_PHYSICS.BAR_Y, z: initRedHalfZ, isOuter: false, sign: 1 as const },
              { y: initOuterBarY, z: -initOuterHalfZ, isOuter: true, sign: -1 as const },
              { y: initOuterBarY, z: initOuterHalfZ, isOuter: true, sign: 1 as const },
            ];
        const ringXPositions = [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5];
        const redBarMeshes: Array<{ mesh: THREE.Mesh; sign: -1 | 1 }> = [];
        const redRingMeshes: Array<{ mesh: THREE.Mesh; sign: -1 | 1 }> = [];

        allBarSpecs.forEach(({ y: by, z: bz, isOuter, sign }) => {
          const barMesh = new THREE.Mesh(barGeo, barMatVisual);
          barMesh.position.set(0, by, bz);
          barMesh.castShadow = true;
          barMesh.receiveShadow = true;
          cabinetGroup.add(barMesh);
          if (!isOuter) redBarMeshes.push({ mesh: barMesh, sign });

          for (const rx of ringXPositions) {
            const ring = new THREE.Mesh(ringGeo, isOuter ? blueRingMat : redRingMat);
            ring.position.set(rx, by, bz);
            cabinetGroup.add(ring);
            if (!isOuter) redRingMeshes.push({ mesh: ring, sign });
          }
        });

        // 3D 인형가챠 전용: 클래식 산더미 바닥판 + 좌전방 배출구 구멍(WIN) + 아크릴 칸막이
        const plushFloorSlabs = isPlushMachine
          ? [
              { cx: 0.61, cy: PLUSH_FLOOR_Y - 0.06, cz: 0, w: 2.34, h: 0.12, d: 3.76 },
              { cx: -1.17, cy: PLUSH_FLOOR_Y - 0.06, cz: -0.74, w: 1.22, h: 0.12, d: 2.28 },
            ]
          : [];
        const plushChuteGuards = isPlushMachine
          ? [
              { cx: -0.56, cy: PLUSH_FLOOR_Y + PLUSH_CHUTE_WALL_HEIGHT / 2, cz: 1.14, w: 0.06, h: PLUSH_CHUTE_WALL_HEIGHT, d: 1.48 },
              { cx: -1.17, cy: PLUSH_FLOOR_Y + PLUSH_CHUTE_WALL_HEIGHT / 2, cz: 0.40, w: 1.22, h: PLUSH_CHUTE_WALL_HEIGHT, d: 0.06 },
            ]
          : [];
        if (isPlushMachine) {
          const plushDeckMat = new THREE.MeshStandardMaterial({
            color: '#1e293b',
            roughness: 0.55,
            metalness: 0.25,
          });
          for (const s of plushFloorSlabs) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), plushDeckMat);
            m.position.set(s.cx, s.cy, s.cz);
            m.receiveShadow = true;
            cabinetGroup.add(m);
          }
          const guardGlassMat = new THREE.MeshPhysicalMaterial({
            color: '#67e8f9',
            transparent: true,
            opacity: 0.32,
            roughness: 0.12,
            metalness: 0.1,
          });
          const guardRimMat = new THREE.MeshStandardMaterial({
            color: '#34d399',
            emissive: '#10b981',
            emissiveIntensity: 0.8,
          });
          for (const g of plushChuteGuards) {
            const gm = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, g.d), guardGlassMat);
            gm.position.set(g.cx, g.cy, g.cz);
            cabinetGroup.add(gm);
            const rim = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.015, 0.03, g.d + 0.015), guardRimMat);
            rim.position.set(g.cx, PLUSH_FLOOR_Y + PLUSH_CHUTE_WALL_HEIGHT + 0.005, g.cz);
            cabinetGroup.add(rim);
          }
          // 배출구 WIN 표지판
          const chuteSignCanvas = document.createElement('canvas');
          chuteSignCanvas.width = 256;
          chuteSignCanvas.height = 128;
          const sctx = chuteSignCanvas.getContext('2d');
          if (sctx) {
            sctx.fillStyle = '#064e3b';
            sctx.fillRect(0, 0, 256, 128);
            sctx.strokeStyle = '#34d399';
            sctx.lineWidth = 8;
            sctx.strokeRect(6, 6, 244, 116);
            sctx.fillStyle = '#fef08a';
            sctx.font = 'bold 36px sans-serif';
            sctx.textAlign = 'center';
            sctx.fillText('🎁 WIN', 128, 58);
            sctx.fillStyle = '#a7f3d0';
            sctx.font = 'bold 26px sans-serif';
            sctx.fillText('배출구 (DROP)', 128, 98);
          }
          const chuteSignTex = new THREE.CanvasTexture(chuteSignCanvas);
          chuteSignTex.colorSpace = THREE.SRGBColorSpace;
          const chuteSign = new THREE.Mesh(
            new THREE.PlaneGeometry(1.06, 0.54),
            new THREE.MeshBasicMaterial({ map: chuteSignTex })
          );
          chuteSign.rotation.x = -Math.PI / 2;
          chuteSign.position.set(PLUSH_CHUTE_HOME_X, -1.42, PLUSH_CHUTE_HOME_Z);
          cabinetGroup.add(chuteSign);
        }

        // #14 포켓몬(밀판) 전용: 좌전방 WIN 배출구 + 좌후방 하단 밀판 선반 + 왕복 밀대 + 중앙 ㅣ 바리케이트 + 우측 캡슐 바닥
        const pusherFloorSlabs = isPusherMachine
          ? [
              // 우측 캡슐 보관 구역 바닥 (X ∈ [-0.39, +1.77])
              { cx: 0.69, cy: PLUSH_FLOOR_Y - 0.06, cz: 0, w: 2.16, h: 0.12, d: 3.76, friction: 0.55 },
              // 좌후방 밀판 하단 고정 선반 (X ∈ [-1.76, -0.44], Z ∈ [-1.88, +0.50], 앞쪽은 WIN 배출구로 개방!)
              { cx: -1.10, cy: PUSHER_DECK_Y - 0.06, cz: -0.69, w: 1.32, h: 0.12, d: 2.38, friction: 0.22 },
            ]
          : [];
        const pusherBarricadeGuards = isPusherMachine
          ? [
              // 좌측(밀판·투입구)과 우측(캡슐 20개)을 구분하는 ㅣ 바리케이트
              { cx: PUSHER_BARRICADE_X, cy: PLUSH_FLOOR_Y + PUSHER_BARRICADE_H / 2, cz: 0, w: 0.06, h: PUSHER_BARRICADE_H, d: 3.76 },
            ]
          : [];
        const pusherSliderCenterY = PUSHER_DECK_Y + PUSHER_SLIDER_HEIGHT / 2 + 0.005;
        let pusherVisualGroup: THREE.Group | null = null;

        if (isPusherMachine) {
          const pitDeckMat = new THREE.MeshStandardMaterial({
            color: '#1e293b',
            roughness: 0.58,
            metalness: 0.22,
          });
          const pusherDeckMat = new THREE.MeshStandardMaterial({
            color: '#0f172a',
            emissive: '#0c4a6e',
            emissiveIntensity: 0.18,
            roughness: 0.24,
            metalness: 0.45,
          });
          pusherFloorSlabs.forEach((s, idx) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), idx === 1 ? pusherDeckMat : pitDeckMat);
            m.position.set(s.cx, s.cy, s.cz);
            m.receiveShadow = true;
            cabinetGroup.add(m);
          });

          // 밀판 앞 낙하 절벽 네온 라인 (Z = +0.50)
          const cliffRim = new THREE.Mesh(
            new THREE.BoxGeometry(1.32, 0.032, 0.035),
            new THREE.MeshStandardMaterial({
              color: '#facc15',
              emissive: '#f59e0b',
              emissiveIntensity: 0.95,
            })
          );
          cliffRim.position.set(-1.10, PUSHER_DECK_Y - 0.01, PUSHER_DECK_FRONT_Z);
          cabinetGroup.add(cliffRim);

          // 중앙 ㅣ 바리케이트 아크릴 + 골드 네온 림
          const barGlassMat = new THREE.MeshPhysicalMaterial({
            color: '#fde68a',
            transparent: true,
            opacity: 0.30,
            roughness: 0.12,
            metalness: 0.1,
          });
          const barRimMat = new THREE.MeshStandardMaterial({
            color: '#facc15',
            emissive: '#eab308',
            emissiveIntensity: 0.85,
          });
          for (const g of pusherBarricadeGuards) {
            const gm = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, g.d), barGlassMat);
            gm.position.set(g.cx, g.cy, g.cz);
            cabinetGroup.add(gm);
            const rim = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.018, 0.035, g.d + 0.015), barRimMat);
            rim.position.set(g.cx, PLUSH_FLOOR_Y + PUSHER_BARRICADE_H + 0.005, g.cz);
            cabinetGroup.add(rim);
          }

          // 지속적으로 왕복하는 상단 밀판(밀대) 비주얼 그룹
          pusherVisualGroup = new THREE.Group();
          pusherVisualGroup.position.set(-1.10, pusherSliderCenterY, PUSHER_SLIDER_Z_BACK);
          const sliderBodyMesh = new THREE.Mesh(
            new THREE.BoxGeometry(PUSHER_SLIDER_WIDTH, PUSHER_SLIDER_HEIGHT, PUSHER_SLIDER_DEPTH),
            new THREE.MeshStandardMaterial({
              color: '#cbd5e1',
              metalness: 0.72,
              roughness: 0.24,
            })
          );
          sliderBodyMesh.castShadow = true;
          sliderBodyMesh.receiveShadow = true;
          pusherVisualGroup.add(sliderBodyMesh);

          // 밀대 전면 빨간 포켓볼 스타일 밀어내기 범퍼
          const frontBumper = new THREE.Mesh(
            new THREE.BoxGeometry(PUSHER_SLIDER_WIDTH + 0.01, PUSHER_SLIDER_HEIGHT * 0.72, 0.05),
            new THREE.MeshStandardMaterial({
              color: '#ef4444',
              emissive: '#dc2626',
              emissiveIntensity: 0.45,
              roughness: 0.3,
              metalness: 0.25,
            })
          );
          frontBumper.position.set(0, -0.01, PUSHER_SLIDER_DEPTH / 2 + 0.01);
          pusherVisualGroup.add(frontBumper);

          // 밀대 상면 "▼ PUSH 밀판 ▼" 그래픽 패널
          const pushCanvas = document.createElement('canvas');
          pushCanvas.width = 256;
          pushCanvas.height = 192;
          const pctx = pushCanvas.getContext('2d');
          if (pctx) {
            pctx.fillStyle = '#0f172a';
            pctx.fillRect(0, 0, 256, 192);
            pctx.strokeStyle = '#facc15';
            pctx.lineWidth = 8;
            pctx.strokeRect(6, 6, 244, 180);
            pctx.fillStyle = '#facc15';
            pctx.font = 'bold 34px sans-serif';
            pctx.textAlign = 'center';
            pctx.fillText('⚡ 밀판 ⚡', 128, 76);
            pctx.fillStyle = '#f87171';
            pctx.font = 'bold 32px sans-serif';
            pctx.fillText('▼ PUSH ▼', 128, 136);
          }
          const pushTex = new THREE.CanvasTexture(pushCanvas);
          pushTex.colorSpace = THREE.SRGBColorSpace;
          const pushTopPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(PUSHER_SLIDER_WIDTH - 0.10, PUSHER_SLIDER_DEPTH - 0.10),
            new THREE.MeshBasicMaterial({ map: pushTex })
          );
          pushTopPanel.rotation.x = -Math.PI / 2;
          pushTopPanel.position.set(0, PUSHER_SLIDER_HEIGHT / 2 + 0.004, 0);
          pusherVisualGroup.add(pushTopPanel);
          scene.add(pusherVisualGroup);

          // 좌전방 WIN 배출구 표지판
          const chuteSignCanvas = document.createElement('canvas');
          chuteSignCanvas.width = 256;
          chuteSignCanvas.height = 128;
          const sctx = chuteSignCanvas.getContext('2d');
          if (sctx) {
            sctx.fillStyle = '#451a03';
            sctx.fillRect(0, 0, 256, 128);
            sctx.strokeStyle = '#facc15';
            sctx.lineWidth = 8;
            sctx.strokeRect(6, 6, 244, 116);
            sctx.fillStyle = '#fef08a';
            sctx.font = 'bold 36px sans-serif';
            sctx.textAlign = 'center';
            sctx.fillText('🎁 WIN', 128, 58);
            sctx.fillStyle = '#fde68a';
            sctx.font = 'bold 26px sans-serif';
            sctx.fillText('투입구 (DROP)', 128, 98);
          }
          const chuteSignTex = new THREE.CanvasTexture(chuteSignCanvas);
          chuteSignTex.colorSpace = THREE.SRGBColorSpace;
          const chuteSign = new THREE.Mesh(
            new THREE.PlaneGeometry(1.06, 0.54),
            new THREE.MeshBasicMaterial({ map: chuteSignTex })
          );
          chuteSign.rotation.x = -Math.PI / 2;
          chuteSign.position.set(PUSHER_CHUTE_CENTER_X, -1.42, PUSHER_CHUTE_CENTER_Z);
          cabinetGroup.add(chuteSign);
        }

        const ufoHeadGroup = new THREE.Group();
        ufoHeadGroup.scale.setScalar(headScale);
        scene.add(ufoHeadGroup);

        if (isFourProngMachine) {
          // 3D 인형가챠 전용: 얇은 스틸 4집게와 어울리는 브러시드 메탈 타원형 구 헤드
          const ovalHead = new THREE.Mesh(
            new THREE.SphereGeometry(0.37, 32, 24),
            new THREE.MeshStandardMaterial({
              color: '#cbd5e1',
              emissive: '#0f172a',
              emissiveIntensity: 0.2,
              metalness: 0.92,
              roughness: 0.16,
            })
          );
          ovalHead.scale.set(1.06, 0.66, 1.06);
          ovalHead.position.set(0, 0.11, 0);
          ovalHead.castShadow = true;
          ufoHeadGroup.add(ovalHead);

          const topCollar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.15, 0.12, 20),
            new THREE.MeshStandardMaterial({
              color: '#94a3b8',
              metalness: 0.94,
              roughness: 0.18,
            })
          );
          topCollar.position.set(0, 0.34, 0);
          ufoHeadGroup.add(topCollar);

          const equatorRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.39, 0.018, 12, 32),
            new THREE.MeshStandardMaterial({
              color: '#34d399',
              emissive: '#10b981',
              emissiveIntensity: 0.85,
              metalness: 0.6,
              roughness: 0.2,
            })
          );
          equatorRing.rotation.x = Math.PI / 2;
          equatorRing.position.set(0, 0.10, 0);
          ufoHeadGroup.add(equatorRing);

          const bottomHub = new THREE.Mesh(
            new THREE.CylinderGeometry(0.24, 0.19, 0.07, 20),
            new THREE.MeshStandardMaterial({
              color: '#475569',
              metalness: 0.9,
              roughness: 0.22,
            })
          );
          bottomHub.position.set(0, -0.05, 0);
          ufoHeadGroup.add(bottomHub);
        } else {
          const ufoTop = new THREE.Mesh(
            new THREE.CylinderGeometry(0.30, 0.469, 0.25, 24),
            new THREE.MeshStandardMaterial({
              color: '#10b981',
              emissive: '#059669',
              emissiveIntensity: 0.5,
              metalness: 0.65,
              roughness: 0.22,
            })
          );
          ufoTop.position.set(0, 0.10, 0);
          ufoTop.castShadow = true;
          ufoHeadGroup.add(ufoTop);

          const ufoRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.438, 0.048, 12, 24),
            new THREE.MeshStandardMaterial({
              color: '#fbbf24',
              emissive: '#f59e0b',
              emissiveIntensity: 0.65,
            })
          );
          ufoRing.rotation.x = Math.PI / 2;
          ufoRing.position.set(0, -0.015, 0);
          ufoHeadGroup.add(ufoRing);
        }

        const debugLinesGeo = new THREE.BufferGeometry();
        const debugLinesMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 });
        const debugLinesMesh = new THREE.LineSegments(debugLinesGeo, debugLinesMat);
        debugLinesMesh.visible = tuningRef.current.showColliders;
        scene.add(debugLinesMesh);

        const armMetalMat = isFourProngMachine
          ? new THREE.MeshStandardMaterial({ color: '#f1f5f9', metalness: 0.96, roughness: 0.12 })
          : new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.88, roughness: 0.18 });
        const armTipMat = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#ea580c', emissiveIntensity: 0.3, roughness: 0.65 });
        const hingePinMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', metalness: 0.9, roughness: 0.2 });

        const buildArmVisual = (side: -1 | 1, axis: 'x' | 'z' = 'x') => {
          const group = new THREE.Group();
          const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 12), hingePinMat);
          if (axis === 'x') {
            pin.rotation.x = Math.PI / 2;
          } else {
            pin.rotation.z = Math.PI / 2;
          }
          group.add(pin);

          for (const seg of scaledArmSegments) {
            const geo =
              axis === 'x'
                ? new THREE.BoxGeometry(seg.half[0] * 2, seg.half[1] * 2, seg.half[2] * 2)
                : new THREE.BoxGeometry(seg.half[2] * 2, seg.half[1] * 2, seg.half[0] * 2);
            const mesh = new THREE.Mesh(geo, seg.isTip ? armTipMat : armMetalMat);
            if (axis === 'x') {
              mesh.position.set(side * seg.pos[0], seg.pos[1], seg.pos[2]);
              mesh.rotation.z = side * seg.rotZ;
            } else {
              mesh.position.set(seg.pos[2], seg.pos[1], side * seg.pos[0]);
              mesh.rotation.x = -side * seg.rotZ;
            }
            mesh.castShadow = true;
            group.add(mesh);
          }
          scene.add(group);
          return group;
        };

        const leftArmVisual = buildArmVisual(-1, 'x');
        const rightArmVisual = buildArmVisual(1, 'x');
        const backArmVisual = isFourProngMachine ? buildArmVisual(-1, 'z') : null;
        const frontArmVisual = isFourProngMachine ? buildArmVisual(1, 'z') : null;

        const cableMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 1, 8),
          new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85 })
        );
        scene.add(cableMesh);

        const aimRingMat = new THREE.MeshBasicMaterial({
          color: '#34d399',
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
        });
        const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.21, 24), aimRingMat);
        aimRing.rotation.x = -Math.PI / 2;
        aimRing.renderOrder = 5;
        scene.add(aimRing);

        const aimBeamMat = new THREE.MeshBasicMaterial({
          color: '#34d399',
          transparent: true,
          opacity: 0.32,
        });
        const aimBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.7, 8), aimBeamMat);
        scene.add(aimBeam);

        const aimRaycaster = new THREE.Raycaster();
        const aimRayOrigin = new THREE.Vector3();
        const aimRayDown = new THREE.Vector3(0, -1, 0);
        const plushRaycastMeshes: THREE.Object3D[] = [];
        const updateAimLaser = (ax: number, headY: number, az: number) => {
          let aimBaseY = GACHA_PHYSICS.BAR_Y + 0.12;
          let hitPlush = false;
          if (isFourProngMachine) {
            plushRaycastMeshes.length = 0;
            for (const ent of prizeEntities.values()) {
              ent.mesh.updateMatrixWorld(true);
              plushRaycastMeshes.push(ent.mesh);
            }
            aimRayOrigin.set(ax, headY, az);
            aimRaycaster.set(aimRayOrigin, aimRayDown);
            const hits = aimRaycaster.intersectObjects(plushRaycastMeshes, true);
            if (hits.length > 0) {
              aimBaseY = hits[0].point.y + 0.015;
              hitPlush = true;
            } else if (isPusherMachine) {
              if (ax < PUSHER_BARRICADE_X && az > PUSHER_DECK_FRONT_Z) {
                aimBaseY = -1.38;
              } else if (ax < PUSHER_BARRICADE_X) {
                aimBaseY = PUSHER_DECK_Y + 0.025;
              } else {
                aimBaseY = PLUSH_FLOOR_Y + 0.025;
              }
            } else if (ax < -0.56 && az > 0.40) {
              aimBaseY = -1.38;
            } else {
              aimBaseY = PLUSH_FLOOR_Y + 0.025;
            }
          }
          const laserHex = hitPlush ? '#facc15' : '#34d399';
          aimRingMat.color.set(laserHex);
          aimBeamMat.color.set(laserHex);
          aimRing.position.set(ax, aimBaseY, az);
          const beamH = Math.max(0.05, headY - aimBaseY);
          aimBeam.scale.y = beamH / 1.7;
          aimBeam.position.set(ax, aimBaseY + beamH / 2, az);
        };

        // Rapier3D World (120Hz)
        const world = new Rapier.World({ x: 0, y: -9.81, z: 0 });
        world.timestep = 1 / 120;
        world.numSolverIterations = 12;
        worldRef = world;

        const envBody = world.createRigidBody(Rapier.RigidBodyDesc.fixed());
        const barBody = world.createRigidBody(Rapier.RigidBodyDesc.fixed());
        const redBarColliderEntries: Array<{ col: RAPIER.Collider; sign: -1 | 1 }> = [];
        const redRingColliders: RAPIER.Collider[] = [];
        const redRingColliderEntries: Array<{ col: RAPIER.Collider; x: number; sign: -1 | 1 }> = [];

        const qBar = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
        allBarSpecs.forEach(({ y: by, z: bz, isOuter, sign }) => {
          const barCol = world.createCollider(
            Rapier.ColliderDesc.cylinder(GACHA_PHYSICS.BAR_LENGTH / 2, GACHA_PHYSICS.BAR_RADIUS)
              .setTranslation(0, by, bz)
              .setRotation(qBar)
              .setFriction(isOuter ? 0.34 : 0.28)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_BAR, G_PRIZE)),
            barBody
          );
          if (!isOuter) redBarColliderEntries.push({ col: barCol, sign });

          for (const rx of ringXPositions) {
            const col = world.createCollider(
              Rapier.ColliderDesc.cylinder(0.022, GACHA_PHYSICS.BAR_RADIUS + 0.006)
                .setTranslation(rx, by, bz)
                .setRotation(qBar)
                .setFriction(isOuter ? 0.55 : tuningRef.current.barRingFriction)
                .setRestitution(0)
                .setCollisionGroups(makeGroup(G_BAR, G_PRIZE)),
              barBody
            );
            if (!isOuter) {
              redRingColliders.push(col);
              redRingColliderEntries.push({ col, x: rx, sign });
            }
          }
        });

        if (isPlushMachine) {
          // 3D 인형가챠 바닥판과 ㄱ자 외벽은 상품뿐 아니라 크레인 집게/헤드와도 충돌시켜 바닥 관통 원천 차단
          const plushStageGroup = makeGroup(G_BAR, G_PRIZE | G_ARM | G_HEAD);
          for (const s of plushFloorSlabs) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2)
                .setTranslation(s.cx, s.cy, s.cz)
                .setFriction(0.55)
                .setRestitution(0)
                .setCollisionGroups(plushStageGroup),
              barBody
            );
          }
          for (const g of plushChuteGuards) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(g.w / 2, g.h / 2, g.d / 2)
                .setTranslation(g.cx, g.cy, g.cz)
                .setFriction(0.22)
                .setRestitution(0)
                .setCollisionGroups(plushStageGroup),
              barBody
            );
          }
        }

        let pusherBody: RAPIER.RigidBody | null = null;
        if (isPusherMachine) {
          const pusherStageGroup = makeGroup(G_BAR, G_PRIZE | G_ARM | G_HEAD);
          for (const s of pusherFloorSlabs) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2)
                .setTranslation(s.cx, s.cy, s.cz)
                .setFriction(s.friction)
                .setRestitution(0)
                .setCollisionGroups(pusherStageGroup),
              barBody
            );
          }
          for (const g of pusherBarricadeGuards) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(g.w / 2, g.h / 2, g.d / 2)
                .setTranslation(g.cx, g.cy, g.cz)
                .setFriction(0.20)
                .setRestitution(0)
                .setCollisionGroups(pusherStageGroup),
              barBody
            );
          }
          pusherBody = world.createRigidBody(
            Rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(-1.10, pusherSliderCenterY, PUSHER_SLIDER_Z_BACK)
          );
          world.createCollider(
            Rapier.ColliderDesc.cuboid(PUSHER_SLIDER_WIDTH / 2, PUSHER_SLIDER_HEIGHT / 2, PUSHER_SLIDER_DEPTH / 2)
              .setFriction(0.32)
              .setRestitution(0.02)
              .setCollisionGroups(pusherStageGroup),
            pusherBody
          );
        }

        [-GACHA_PHYSICS.CABINET_HALF_X - 0.1, GACHA_PHYSICS.CABINET_HALF_X + 0.1].forEach((wx) => {
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.1, 2.5, 2.3)
              .setTranslation(wx, 1.2, 0)
              .setFriction(0.25)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );
        });

        if (isFourProngMachine) {
          [-1.92, 1.92].forEach((wz) => {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.CABINET_HALF_X + 0.12, 1.55, 0.08)
                .setTranslation(0, 1.35, wz)
                .setFriction(0.22)
                .setRestitution(0)
                .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
              envBody
            );
          });
        } else {
          const qFront = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.72, 0, 0));
          world.createCollider(
            Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.BAR_LENGTH / 2, 0.03, 0.42)
              .setTranslation(0, 1.24, 1.86)
              .setRotation({ x: qFront.x, y: qFront.y, z: qFront.z, w: qFront.w })
              .setFriction(0.22)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );

          const qBack = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.72, 0, 0));
          world.createCollider(
            Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.BAR_LENGTH / 2, 0.03, 0.42)
              .setTranslation(0, 1.24, -1.86)
              .setRotation({ x: qBack.x, y: qBack.y, z: qBack.z, w: qBack.w })
              .setFriction(0.22)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );
        }

        world.createCollider(
          Rapier.ColliderDesc.cuboid(2.2, 0.1, 2.3)
            .setTranslation(0, -1.55, 0)
            .setFriction(0.55)
            .setRestitution(0.05)
            .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
          envBody
        );

        // Articulated Crane Chain (Prismatic Y -> Gimbal X/Z -> 2× or 4× Revolute Claw Arms)
        const homeX = isPusherMachine
          ? PUSHER_DROP_HOME_X
          : isPlushMachine
          ? PLUSH_CHUTE_HOME_X
          : GACHA_PHYSICS.CLAW_HOME_X;
        const homeY = isFourProngMachine ? effectiveLiftY : GACHA_PHYSICS.CLAW_HOME_Y;
        const homeZ = isPusherMachine
          ? PUSHER_DROP_HOME_Z
          : isPlushMachine
          ? PLUSH_CHUTE_HOME_Z
          : GACHA_PHYSICS.CLAW_HOME_Z;

        const gantryBody = world.createRigidBody(
          Rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(homeX, homeY, homeZ)
        );
        const carrierBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY + 0.18, homeZ)
            .setLinearDamping(0.8)
            .setAngularDamping(2.5)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cuboid(0.05, 0.04, 0.05).setMass(0.35).setCollisionGroups(makeGroup(G_HEAD, 0)),
          carrierBody
        );

        const gimbalBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY + 0.18, homeZ)
            .setLinearDamping(0.5)
            .setAngularDamping(1.2)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cuboid(0.04, 0.04, 0.04).setMass(0.25).setCollisionGroups(makeGroup(G_HEAD, 0)),
          gimbalBody
        );

        const headBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY, homeZ)
            .setLinearDamping(0.5)
            .setAngularDamping(1.2)
            .setCcdEnabled(true)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cylinder(0.125 * headScale, 0.36 * headScale)
            .setMass(1.25)
            .setFriction(0.55)
            .setRestitution(0)
            .setCollisionGroups(makeGroup(G_HEAD, isFourProngMachine ? G_PRIZE | G_BAR : G_PRIZE)),
          headBody
        );

        const winchData = Rapier.JointData.prismatic({ x: 0, y: 0.18, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
        winchData.limitsEnabled = true;
        winchData.limits = isFourProngMachine ? [-3.05, 0.22] : [-2.55, 0.18];
        const winchJoint = world.createImpulseJoint(winchData, gantryBody, carrierBody, true) as RAPIER.PrismaticImpulseJoint;
        winchJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        winchJoint.configureMotorPosition(0, 320, 48);

        const swayXData = Rapier.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
        swayXData.limitsEnabled = true;
        swayXData.limits = [-0.26, 0.26];
        const swayXJoint = world.createImpulseJoint(swayXData, carrierBody, gimbalBody, true) as RAPIER.RevoluteImpulseJoint;
        swayXJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        swayXJoint.configureMotorPosition(0, 26, 7);

        const swayZData = Rapier.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.18, z: 0 }, { x: 0, y: 0, z: 1 });
        swayZData.limitsEnabled = true;
        swayZData.limits = [-0.34, 0.34];
        const swayZJoint = world.createImpulseJoint(swayZData, gimbalBody, headBody, true) as RAPIER.RevoluteImpulseJoint;
        swayZJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        swayZJoint.configureMotorPosition(0, 24, 6.5);

        const armColliders: RAPIER.Collider[] = [];
        const createClawArm = (side: -1 | 1, axis: 'x' | 'z' = 'x') => {
          const px = axis === 'x' ? homeX + side * armPivotX : homeX;
          const pz = axis === 'z' ? homeZ + side * armPivotX : homeZ;
          const armBody = world.createRigidBody(
            Rapier.RigidBodyDesc.dynamic()
              .setTranslation(px, homeY - 0.02, pz)
              .setLinearDamping(0.25)
              .setAngularDamping(0.45)
              .setCcdEnabled(true)
              .setCanSleep(false)
          );
          for (const seg of scaledArmSegments) {
            const desc =
              axis === 'x'
                ? Rapier.ColliderDesc.cuboid(seg.half[0], seg.half[1], seg.half[2])
                    .setTranslation(side * seg.pos[0], seg.pos[1], seg.pos[2])
                    .setRotation({ x: 0, y: 0, z: Math.sin((side * seg.rotZ) / 2), w: Math.cos((side * seg.rotZ) / 2) })
                : Rapier.ColliderDesc.cuboid(seg.half[2], seg.half[1], seg.half[0])
                    .setTranslation(seg.pos[2], seg.pos[1], side * seg.pos[0])
                    .setRotation({ x: Math.sin((-side * seg.rotZ) / 2), y: 0, z: 0, w: Math.cos((-side * seg.rotZ) / 2) });
            const col = world.createCollider(
              desc
                .setMass(seg.mass)
                .setFriction(tuningRef.current.clawTipFriction)
                .setRestitution(0)
                .setCollisionGroups(makeGroup(G_ARM, isFourProngMachine ? G_PRIZE | G_BAR : G_PRIZE)),
              armBody
            );
            armColliders.push(col);
          }

          const anchor1 =
            axis === 'x'
              ? { x: side * armPivotX, y: -0.02, z: 0 }
              : { x: 0, y: -0.02, z: side * armPivotX };
          const hingeAxis = axis === 'x' ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
          // Open angle sign: X-axis arms use side (+1 right, -1 left); Z-axis arms use -side (+1 back -Z, -1 front +Z)
          const openSign = axis === 'x' ? side : -side;
          const jData = Rapier.JointData.revolute(anchor1, { x: 0, y: 0, z: 0 }, hingeAxis);
          jData.limitsEnabled = true;
          jData.limits = openSign > 0 ? [-0.10, 1.18] : [-1.18, 0.10];
          const joint = world.createImpulseJoint(jData, headBody, armBody, true) as RAPIER.RevoluteImpulseJoint;
          joint.configureMotorModel(Rapier.MotorModel.ForceBased);
          joint.configureMotorModel(Rapier.MotorModel.ForceBased);
          joint.configureMotorPosition(openSign * CLAW_OPEN_ANGLE, 150, 22);
          return { body: armBody, joint, openSign };
        };

        const leftArm = createClawArm(-1, 'x');
        const rightArm = createClawArm(1, 'x');
        const backArm = isFourProngMachine ? createClawArm(-1, 'z') : null;
        const frontArm = isFourProngMachine ? createClawArm(1, 'z') : null;
        const allArms = [leftArm, rightArm, ...(backArm ? [backArm] : []), ...(frontArm ? [frontArm] : [])];

        // Dynamic Prize Entities Map (synced to MongoDB GachaBoxItem[])
        interface PrizeEntity {
          data: GachaBoxItem;
          mesh: THREE.Object3D;
          body: RAPIER.RigidBody;
          sharedVisual?: boolean;
        }
        const prizeEntities = new Map<string, PrizeEntity>();
        const sharedPlushMatBySrc = new Map<string, THREE.MeshStandardMaterial>();
        const sharedPlushGeoBySrc = new Map<string, THREE.BufferGeometry>();
        const sharedPlushLoadingSrc = new Set<string>();

        const syncFromItems = (nextItems: GachaBoxItem[], forceRecreate = false) => {
          const nextIds = new Set(nextItems.map((it) => it.id));

          for (const [id, ent] of prizeEntities.entries()) {
            if (forceRecreate || !nextIds.has(id)) {
              world.removeRigidBody(ent.body);
              scene.remove(ent.mesh);
              if (!ent.sharedVisual && ent.mesh instanceof THREE.Mesh) {
                ent.mesh.geometry.dispose();
                if (Array.isArray(ent.mesh.material)) {
                  ent.mesh.material.forEach((m) => m.dispose());
                } else {
                  ent.mesh.material.dispose();
                }
              }
              prizeEntities.delete(id);
            }
          }

          const liveTuning = tuningRef.current;

          for (const it of nextItems) {
            let ent = prizeEntities.get(it.id);
            if (!ent) {
              const dims = getBoxDimensions(it.slotIndex);
              const spec = getSpecForSlot(it.slotIndex);
              const plushItem = isPlushSlot(it.slotIndex);
              const pusherItem = isPusherSlot(it.slotIndex);
              const totalMass = Math.max(0.4, spec.mass * liveTuning.massScale);

              const body = world.createRigidBody(
                Rapier.RigidBodyDesc.dynamic()
                  .setTranslation(it.position[0], it.position[1], it.position[2])
                  .setRotation({
                    x: it.quaternion[0],
                    y: it.quaternion[1],
                    z: it.quaternion[2],
                    w: it.quaternion[3],
                  })
                  .setLinearDamping(pusherItem ? 0.48 : plushItem ? 0.28 : 0.20)
                  .setAngularDamping(pusherItem ? 0.68 : plushItem ? 0.40 : 0.30)
                  .setCcdEnabled(!plushItem)
              );

              const prizeGroup = makeGroup(G_PRIZE, G_ENV | G_BAR | G_PRIZE | G_HEAD | G_ARM);
              let mesh: THREE.Object3D;

              if (pusherItem) {
                mesh = createPokemonCapsuleGroup(it.seatIndex ?? 0, it.label);
                scene.add(mesh);

                world.createCollider(
                  Rapier.ColliderDesc.cylinder(PUSHER_CAPSULE_HEIGHT / 2, PUSHER_CAPSULE_RADIUS)
                    .setMass(0.42)
                    .setFriction(0.34)
                    .setRestitution(0.02)
                    .setCollisionGroups(prizeGroup),
                  body
                );
              } else if (plushItem) {
                let plushMat = sharedPlushMatBySrc.get(spec.imgSrc);
                if (!plushMat) {
                  plushMat = createPlushMaterial(spec.imgSrc);
                  sharedPlushMatBySrc.set(spec.imgSrc, plushMat);
                }
                const geoSrc = spec.plushGeoSrc || '/assets/sandrone_plush_geo.json';
                let sharedGeo = sharedPlushGeoBySrc.get(geoSrc);
                if (!sharedGeo) {
                  const cachedGeo = cachedPlushGeoMap.get(geoSrc);
                  sharedGeo = cachedGeo
                    ? buildBufferGeometryFromPlushData(cachedGeo)
                    : new THREE.BoxGeometry(dims.w * 0.7, dims.h, dims.d * 0.85);
                  sharedPlushGeoBySrc.set(geoSrc, sharedGeo);
                }
                mesh = new THREE.Mesh(sharedGeo, plushMat);
                mesh.scale.setScalar(PLUSH_MOUND_SCALE);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                scene.add(mesh);

                if (!cachedPlushGeoMap.get(geoSrc) && !sharedPlushLoadingSrc.has(geoSrc)) {
                  sharedPlushLoadingSrc.add(geoSrc);
                  loadPlushGeoData(geoSrc).then((geoData) => {
                    if (!geoData || disposed) return;
                    const nextGeo = buildBufferGeometryFromPlushData(geoData);
                    const oldGeo = sharedPlushGeoBySrc.get(geoSrc);
                    sharedPlushGeoBySrc.set(geoSrc, nextGeo);
                    for (const liveEnt of prizeEntities.values()) {
                      if (isPlushSlot(liveEnt.data.slotIndex)) {
                        const s = getSpecForSlot(liveEnt.data.slotIndex);
                        if ((s.plushGeoSrc || '/assets/sandrone_plush_geo.json') === geoSrc && liveEnt.mesh instanceof THREE.Mesh) {
                          liveEnt.mesh.geometry = nextGeo;
                          liveEnt.mesh.scale.setScalar(PLUSH_MOUND_SCALE);
                        }
                      }
                    }
                    if (oldGeo && oldGeo !== nextGeo) oldGeo.dispose();
                  });
                }

                const plushMass = Math.max(0.28, totalMass * 0.32);
                const parts =
                  spec.plushParts && spec.plushParts.length > 0
                    ? spec.plushParts
                    : [
                        { half: [0.28, 0.21, 0.50] as [number, number, number], pos: [0.05, 0, 0.02] as [number, number, number], w: 0.45 },
                        { half: [0.19, 0.18, 0.20] as [number, number, number], pos: [0.04, 0, -0.44] as [number, number, number], w: 0.20 },
                        { half: [0.15, 0.16, 0.30] as [number, number, number], pos: [-0.30, 0, 0.24] as [number, number, number], w: 0.18 },
                        { half: [0.14, 0.17, 0.28] as [number, number, number], pos: [0.30, 0, 0.22] as [number, number, number], w: 0.17 },
                      ];
                for (const p of parts) {
                  world.createCollider(
                    Rapier.ColliderDesc.cuboid(
                      p.half[0] * PLUSH_MOUND_SCALE,
                      p.half[1] * PLUSH_MOUND_SCALE,
                      p.half[2] * PLUSH_MOUND_SCALE
                    )
                      .setTranslation(
                        p.pos[0] * PLUSH_MOUND_SCALE,
                        p.pos[1] * PLUSH_MOUND_SCALE,
                        p.pos[2] * PLUSH_MOUND_SCALE
                      )
                      .setMass(plushMass * (liveTuning.useComOffset ? 0.85 : 1.0) * p.w)
                      .setFriction(spec.friction)
                      .setRestitution(0)
                      .setCollisionGroups(prizeGroup),
                    body
                  );
                }
              } else {
                const mats = createFigureBoxMaterials(it.slotIndex, it.label);
                mesh = new THREE.Mesh(new THREE.BoxGeometry(dims.w, dims.h, dims.d), mats);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                scene.add(mesh);

                world.createCollider(
                  Rapier.ColliderDesc.cuboid(dims.w / 2, dims.h / 2, dims.d / 2)
                    .setMass(totalMass * (liveTuning.useComOffset ? 0.82 : 1.0))
                    .setFriction(spec.friction)
                    .setRestitution(0)
                    .setCollisionGroups(prizeGroup),
                  body
                );
              }

              if (liveTuning.useComOffset && !pusherItem) {
                const comScale = plushItem ? PLUSH_MOUND_SCALE : 1;
                const ballastMass = plushItem ? Math.max(0.28, totalMass * 0.32) * 0.15 : totalMass * 0.18;
                world.createCollider(
                  Rapier.ColliderDesc.ball(0.05 * comScale)
                    .setTranslation(
                      spec.comOffset[0] * 3.0 * comScale,
                      spec.comOffset[1] * 3.0 * comScale,
                      spec.comOffset[2] * 3.0 * comScale
                    )
                    .setMass(ballastMass)
                    .setCollisionGroups(0),
                  body
                );
              }

              ent = { data: { ...it }, mesh, body, sharedVisual: plushItem || pusherItem };
              prizeEntities.set(it.id, ent);
            }

            ent.data = { ...it };
            ent.body.setTranslation({ x: it.position[0], y: it.position[1], z: it.position[2] }, false);
            ent.body.setRotation(
              { x: it.quaternion[0], y: it.quaternion[1], z: it.quaternion[2], w: it.quaternion[3] },
              false
            );
            ent.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
            ent.body.setAngvel({ x: 0, y: 0, z: 0 }, false);

            ent.mesh.position.set(it.position[0], it.position[1], it.position[2]);
            ent.mesh.quaternion.set(it.quaternion[0], it.quaternion[1], it.quaternion[2], it.quaternion[3]);
          }
        };

        const tmpThreePosA = new THREE.Vector3();
        const tmpThreePosB = new THREE.Vector3();
        const tmpThreeDir = new THREE.Vector3();
        const tmpThreeUp = new THREE.Vector3(0, 1, 0);
        const tmpThreeQuat = new THREE.Quaternion();

        const sim = {
          gantryX: homeX,
          gantryZ: homeZ,
          targetHeadY: homeY,
          phaseTimer: 0,
          settleQuietTime: 0,
          wonSet: new Set<string>(),
          turnStartPositions: new Map<string, [number, number, number]>(),
          turnStartQuats: new Map<string, [number, number, number, number]>(),
          liftStartY: new Map<string, number>(),
          effectTriggeredThisTurn: false,
          balanceCatchTurn: false,
          extremeDrrTurn: false,
          nearNearTriggeredThisTurn: false,
          lastHeadYForStall: homeY,
          descendStallTimer: 0,
          liftTopHoldTimer: 0,
          carryStopHoldTimer: 0,
          releaseClearTimer: 0,
          plushStrongGripTurn: false,
          liftTopBumpApplied: false,
          carryTraveled: 0,
          carryAxisStage: 'x' as 'x' | 'pause' | 'z' | 'done',
          carryAxisPauseTimer: 0,
          pusherPhase: 0,
          stepAccum: 0,
        };

        const setArmTorques = (maxTorque: number) => {
          for (const a of allArms) a.joint.configureMotorModel(Rapier.MotorModel.ForceBased);
        };

        const setArmTargets = (openRad: number) => {
          for (const a of allArms) a.joint.configureMotorPosition(a.openSign * openRad, 150, 22);
        };

        const resetClawToHome = () => {
          sim.gantryX = homeX;
          sim.gantryZ = homeZ;
          sim.targetHeadY = homeY;
          sim.phaseTimer = 0;
          sim.settleQuietTime = 0;
          sim.wonSet.clear();
          sim.effectTriggeredThisTurn = false;
          sim.nearNearTriggeredThisTurn = false;
          sim.descendStallTimer = 0;
          sim.liftTopHoldTimer = 0;
          sim.carryStopHoldTimer = 0;
          sim.releaseClearTimer = 0;
          sim.plushStrongGripTurn = false;
          sim.liftTopBumpApplied = false;
          sim.carryTraveled = 0;
          sim.carryAxisStage = 'x';
          sim.carryAxisPauseTimer = 0;

          const idQ = { x: 0, y: 0, z: 0, w: 1 };
          const zero = { x: 0, y: 0, z: 0 };
          gantryBody.setTranslation({ x: homeX, y: homeY, z: homeZ }, true);
          gantryBody.setNextKinematicTranslation({ x: homeX, y: homeY, z: homeZ });

          carrierBody.setTranslation({ x: homeX, y: homeY + 0.18, z: homeZ }, true);
          carrierBody.setRotation(idQ, true);
          carrierBody.setLinvel(zero, true);
          carrierBody.setAngvel(zero, true);

          gimbalBody.setTranslation({ x: homeX, y: homeY + 0.18, z: homeZ }, true);
          gimbalBody.setRotation(idQ, true);
          gimbalBody.setLinvel(zero, true);
          gimbalBody.setAngvel(zero, true);

          headBody.setTranslation({ x: homeX, y: homeY, z: homeZ }, true);
          headBody.setRotation(idQ, true);
          headBody.setLinvel(zero, true);
          headBody.setAngvel(zero, true);

          leftArm.body.setTranslation({ x: homeX - armPivotX, y: homeY - 0.02, z: homeZ }, true);
          leftArm.body.setRotation(idQ, true);
          leftArm.body.setLinvel(zero, true);
          leftArm.body.setAngvel(zero, true);

          rightArm.body.setTranslation({ x: homeX + armPivotX, y: homeY - 0.02, z: homeZ }, true);
          rightArm.body.setRotation(idQ, true);
          rightArm.body.setLinvel(zero, true);
          rightArm.body.setAngvel(zero, true);

          if (backArm) {
            backArm.body.setTranslation({ x: homeX, y: homeY - 0.02, z: homeZ - armPivotX }, true);
            backArm.body.setRotation(idQ, true);
            backArm.body.setLinvel(zero, true);
            backArm.body.setAngvel(zero, true);
          }
          if (frontArm) {
            frontArm.body.setTranslation({ x: homeX, y: homeY - 0.02, z: homeZ + armPivotX }, true);
            frontArm.body.setRotation(idQ, true);
            frontArm.body.setLinvel(zero, true);
            frontArm.body.setAngvel(zero, true);
          }

          // force controlled by configureMotorPosition args
          winchJoint.configureMotorPosition(0, 320, 48);
          setArmTorques(tuningRef.current.closeTorque);
          setArmTargets(CLAW_OPEN_ANGLE);
        };

        const prepareTurnStart = (nextItems: GachaBoxItem[]) => {
          resetClawToHome();
          syncFromItems(nextItems, false);
          sim.turnStartPositions.clear();
          sim.turnStartQuats.clear();
          for (const ent of prizeEntities.values()) {
            sim.turnStartPositions.set(ent.data.id, [...ent.data.position] as [number, number, number]);
            sim.turnStartQuats.set(ent.data.id, [...ent.data.quaternion] as [number, number, number, number]);
          }
        };

        const startDescending = () => {
          clearFreeMove();
          sim.phaseTimer = 0;
          sim.descendStallTimer = 0;
          sim.lastHeadYForStall = headBody.translation().y;
          sim.plushStrongGripTurn = isPlushMachine && Math.random() < 0.22;
          sim.liftTopBumpApplied = false;
          sim.carryTraveled = 0;
          sim.carryAxisStage = 'x';
          sim.carryAxisPauseTimer = 0;
          if (sim.plushStrongGripTurn) {
            triggerStrongGrip();
          }
          for (const ent of prizeEntities.values()) {
            if (isPlushMachine) {
              const p = ent.body.translation();
              if (Math.hypot(p.x - sim.gantryX, p.z - sim.gantryZ) <= 1.35) {
                ent.body.wakeUp();
              }
            } else if (isPusherMachine) {
              const p = ent.body.translation();
              if (p.x < PUSHER_BARRICADE_X + 0.18 || Math.hypot(p.x - sim.gantryX, p.z - sim.gantryZ) <= 1.35) {
                ent.body.wakeUp();
              }
            } else {
              ent.body.wakeUp();
            }
          }
          setArmTorques(tuningRef.current.descendFlexTorque);
          setArmTargets(CLAW_OPEN_ANGLE);
          // force tuned by configureMotorPosition
          setCranePhase('descending');
          playTone(640, 0.12);
        };

        const applyLiveTuning = (t: PhysicsTuning) => {
          for (const col of armColliders) col.setFriction(t.clawTipFriction);
          for (const col of redRingColliders) col.setFriction(t.barRingFriction);
          debugLinesMesh.visible = t.showColliders;
        };

        const rebuildPrizesForTuning = () => {
          if (prizeEntities.size === 0) return;
          const liveItems: GachaBoxItem[] = Array.from(prizeEntities.values()).map((ent) => {
            const p = ent.body.translation();
            const q = ent.body.rotation();
            return {
              ...ent.data,
              position: [p.x, p.y, p.z],
              quaternion: [q.x, q.y, q.z, q.w],
            };
          });
          syncFromItems(liveItems, true);
        };

        const finishTurn = () => {
          const wonItemIds = Array.from(sim.wonSet);
          const updatedItems = Array.from(prizeEntities.values()).map((ent) => {
            const bp = ent.body.translation();
            const bq = ent.body.rotation();
            const startPos = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
            const startQuat = sim.turnStartQuats.get(ent.data.id) || ent.data.quaternion;
            const wasInitial = isBoxAtInitialPose(ent.data);
            const movedSlightly =
              Math.hypot(bp.x - startPos[0], bp.z - startPos[2]) > 0.008 ||
              Math.abs(bp.y - startPos[1]) > 0.015;
            const quatDot = Math.abs(
              bq.x * startQuat[0] + bq.y * startQuat[1] + bq.z * startQuat[2] + bq.w * startQuat[3]
            );
            const nextIsInitial = wasInitial && !movedSlightly && quatDot >= 0.9998;
            ent.data.isInitialState = nextIsInitial;

            return {
              id: ent.data.id,
              position: [bp.x, bp.y, bp.z] as [number, number, number],
              quaternion: [bq.x, bq.y, bq.z, bq.w] as [number, number, number, number],
              isInitialState: nextIsInitial,
            };
          });

          setCranePhase('idle');
          if (!sandboxModeRef.current) {
            fetch('/api/gacha/live', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ clear: true, machineIndex: machineIndexRef.current }),
            }).catch(() => {});
          }
          onTurnFinishRef.current({
            wonItemIds,
            updatedItems,
            actionSummary: wonItemIds.length > 0 ? `${wonItemIds.length}개 획득` : '위치 이동',
          });
        };

        const updateRedBarSpacing = (halfZ: number) => {
          redBarHalfZRef.current = halfZ;
          for (const item of redBarMeshes) {
            item.mesh.position.z = item.sign * halfZ;
          }
          for (const item of redRingMeshes) {
            item.mesh.position.z = item.sign * halfZ;
          }
          for (const entry of redBarColliderEntries) {
            entry.col.setTranslationWrtParent({ x: 0, y: GACHA_PHYSICS.BAR_Y, z: entry.sign * halfZ });
          }
          for (const entry of redRingColliderEntries) {
            entry.col.setTranslationWrtParent({ x: entry.x, y: GACHA_PHYSICS.BAR_Y, z: entry.sign * halfZ });
          }
        };

        simControlRef.current = {
          syncFromItems: (nextItems) => {
            if (disposed) return;
            syncFromItems(nextItems, false);
          },
          resetClawToHome: () => {
            if (disposed) return;
            resetClawToHome();
          },
          prepareTurnStart: (nextItems) => {
            if (disposed) return;
            prepareTurnStart(nextItems);
          },
          startDescending: () => {
            if (disposed) return;
            startDescending();
          },
          applyLiveTuning: (t) => {
            if (disposed) return;
            applyLiveTuning(t);
          },
          rebuildPrizesForTuning: () => {
            if (disposed) return;
            rebuildPrizesForTuning();
          },
          updateRedBarSpacing: (halfZ) => {
            if (disposed) return;
            updateRedBarSpacing(halfZ);
          },
        };

        syncFromItems(itemsRef.current, false);
        resetClawToHome();
        setEngineReady(true);

        let lastTime = performance.now();
        const tmpSpecPos = new THREE.Vector3();
        const tmpSpecQuat = new THREE.Quaternion();

        const animate = (now: number) => {
          if (disposed) return;
          animId = requestAnimationFrame(animate);
          const rawDt = Math.min((now - lastTime) / 1000, 0.04);
          lastTime = now;
          const dt = rawDt * Math.max(0.25, Math.min(1.5, tuningRef.current.timeScale));

          let currentPusherZ = PUSHER_SLIDER_Z_BACK;
          if (isPusherMachine) {
            sim.pusherPhase += rawDt * PUSHER_SLIDER_SPEED;
            const tPusher = (1 - Math.cos(sim.pusherPhase)) * 0.5;
            currentPusherZ = PUSHER_SLIDER_Z_BACK + (PUSHER_SLIDER_Z_FRONT - PUSHER_SLIDER_Z_BACK) * tPusher;
            if (pusherVisualGroup) {
              pusherVisualGroup.position.set(-1.10, pusherSliderCenterY, currentPusherZ);
            }
            if (pusherBody && phaseRef.current === 'idle') {
              // 대기 중에는 물리 스텝 없이 밀대 바디 위치만 비주얼과 동기화 (턴 시작 시 순간이동 충격 방지)
              pusherBody.setTranslation({ x: -1.10, y: pusherSliderCenterY, z: currentPusherZ }, false);
            }
          }

          // 실시간 관전 모드: 다른 플레이어로부터 수신한 라이브 좌표를 부드럽게 보간 렌더링
          if (!sandboxModeRef.current && Boolean(lockedByOtherRef.current) && !isMyTurnRef.current && spectateFrameRef.current) {
            const sf = spectateFrameRef.current;
            const sAlpha = Math.min(1, rawDt * 18);

            tmpSpecPos.set(sf.headPos[0], sf.headPos[1], sf.headPos[2]);
            tmpSpecQuat.set(sf.headQuat[0], sf.headQuat[1], sf.headQuat[2], sf.headQuat[3]);
            ufoHeadGroup.position.lerp(tmpSpecPos, sAlpha);
            ufoHeadGroup.quaternion.slerp(tmpSpecQuat, sAlpha);

            tmpSpecPos.set(sf.leftArmPos[0], sf.leftArmPos[1], sf.leftArmPos[2]);
            tmpSpecQuat.set(sf.leftArmQuat[0], sf.leftArmQuat[1], sf.leftArmQuat[2], sf.leftArmQuat[3]);
            leftArmVisual.position.lerp(tmpSpecPos, sAlpha);
            leftArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);

            tmpSpecPos.set(sf.rightArmPos[0], sf.rightArmPos[1], sf.rightArmPos[2]);
            tmpSpecQuat.set(sf.rightArmQuat[0], sf.rightArmQuat[1], sf.rightArmQuat[2], sf.rightArmQuat[3]);
            rightArmVisual.position.lerp(tmpSpecPos, sAlpha);
            rightArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);

            if (backArmVisual && sf.backArmPos && sf.backArmQuat) {
              tmpSpecPos.set(sf.backArmPos[0], sf.backArmPos[1], sf.backArmPos[2]);
              tmpSpecQuat.set(sf.backArmQuat[0], sf.backArmQuat[1], sf.backArmQuat[2], sf.backArmQuat[3]);
              backArmVisual.position.lerp(tmpSpecPos, sAlpha);
              backArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);
            }
            if (frontArmVisual && sf.frontArmPos && sf.frontArmQuat) {
              tmpSpecPos.set(sf.frontArmPos[0], sf.frontArmPos[1], sf.frontArmPos[2]);
              tmpSpecQuat.set(sf.frontArmQuat[0], sf.frontArmQuat[1], sf.frontArmQuat[2], sf.frontArmQuat[3]);
              frontArmVisual.position.lerp(tmpSpecPos, sAlpha);
              frontArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);
            }

            gantryBeam.position.z = THREE.MathUtils.lerp(gantryBeam.position.z, sf.gantryZ, sAlpha);
            trolleyMesh.position.set(
              THREE.MathUtils.lerp(trolleyMesh.position.x, sf.gantryX, sAlpha),
              3.82,
              gantryBeam.position.z
            );

            tmpThreePosA.set(trolleyMesh.position.x, 3.79, trolleyMesh.position.z);
            tmpThreePosB.set(ufoHeadGroup.position.x, ufoHeadGroup.position.y + 0.22, ufoHeadGroup.position.z);
            tmpThreeDir.subVectors(tmpThreePosB, tmpThreePosA);
            const cableLenSpec = Math.max(0.08, tmpThreeDir.length());
            cableMesh.scale.set(1, cableLenSpec, 1);
            cableMesh.position.lerpVectors(tmpThreePosA, tmpThreePosB, 0.5);
            tmpThreeDir.normalize();
            tmpThreeQuat.setFromUnitVectors(tmpThreeUp, tmpThreeDir);
            cableMesh.quaternion.copy(tmpThreeQuat);

            const specShowAim =
              sf.phase === 'free_move' ||
              sf.phase === 'ready_right' ||
              sf.phase === 'moving_right' ||
              sf.phase === 'ready_up' ||
              sf.phase === 'moving_up';
            aimRing.visible = specShowAim;
            aimBeam.visible = specShowAim;
            if (specShowAim) {
              updateAimLaser(ufoHeadGroup.position.x, ufoHeadGroup.position.y, ufoHeadGroup.position.z);
            }

            for (const it of sf.items) {
              const ent = prizeEntities.get(it.id);
              if (ent) {
                tmpSpecPos.set(it.position[0], it.position[1], it.position[2]);
                tmpSpecQuat.set(it.quaternion[0], it.quaternion[1], it.quaternion[2], it.quaternion[3]);
                ent.mesh.position.lerp(tmpSpecPos, sAlpha);
                ent.mesh.quaternion.slerp(tmpSpecQuat, sAlpha);
              }
            }

            const desiredPose = getCameraPose(
              cameraViewRef.current,
              viewportW,
              viewportH,
              frontTiptoeDegRef.current
            );
            const lerpAlpha = Math.min(1, rawDt * 8.5);
            camera.position.lerp(desiredPose.pos, lerpAlpha);
            currentLookAt.lerp(desiredPose.look, lerpAlpha);
            camera.lookAt(currentLookAt);
            renderer!.render(scene, camera);
            return;
          }

          const curPhase = phaseRef.current;

          if (curPhase === 'free_move') {
            const { up, down, left, right } = freeMoveKeysRef.current;
            const dx = (right ? 1 : 0) - (left ? 1 : 0);
            const dz = (down ? 1 : 0) - (up ? 1 : 0);
            if (dx !== 0) {
              sim.gantryX = Math.max(
                GACHA_PHYSICS.CLAW_MIN_X,
                Math.min(GACHA_PHYSICS.CLAW_MAX_X, sim.gantryX + dx * GACHA_PHYSICS.MOVE_SPEED_X * dt)
              );
            }
            if (dz !== 0) {
              sim.gantryZ = Math.max(
                GACHA_PHYSICS.CLAW_MIN_Z,
                Math.min(GACHA_PHYSICS.CLAW_MAX_Z, sim.gantryZ + dz * GACHA_PHYSICS.MOVE_SPEED_Z * dt)
              );
            }
          } else if (curPhase === 'moving_right') {
            sim.gantryX = Math.min(GACHA_PHYSICS.CLAW_MAX_X, sim.gantryX + GACHA_PHYSICS.MOVE_SPEED_X * dt);
            if (sim.gantryX >= GACHA_PHYSICS.CLAW_MAX_X) {
              setCranePhase('ready_up');
              playTone(620, 0.08);
            }
          } else if (curPhase === 'moving_up') {
            sim.gantryZ = Math.max(GACHA_PHYSICS.CLAW_MIN_Z, sim.gantryZ - GACHA_PHYSICS.MOVE_SPEED_Z * dt);
            if (sim.gantryZ <= GACHA_PHYSICS.CLAW_MIN_Z) {
              startDescending();
            }
          } else if (curPhase === 'descending') {
            sim.phaseTimer += dt;
            const localDropY =
              isPusherMachine && sim.gantryX < PUSHER_BARRICADE_X + 0.08 && sim.gantryZ <= PUSHER_DECK_FRONT_Z
                ? Number((PUSHER_DECK_Y + armBottomReach + 0.045).toFixed(3))
                : effectiveDropY;
            sim.targetHeadY = Math.max(localDropY, sim.targetHeadY - 0.64 * dt);
            // force tuned by configureMotorPosition

            const actualHeadY = headBody.translation().y;
            if (actualHeadY - sim.targetHeadY > 0.14 && Math.abs(actualHeadY - sim.lastHeadYForStall) < 0.015) {
              sim.descendStallTimer += dt;
            } else {
              sim.descendStallTimer = 0;
              sim.lastHeadYForStall = actualHeadY;
            }

            if (sim.targetHeadY <= localDropY || sim.descendStallTimer >= 0.45) {
              sim.phaseTimer = 0;
              // 실제 기계처럼 매 플레이마다 집게 체결력이 완전히 동일하지 않도록 ±6% 오차를 둠
              setArmTorques(tuningRef.current.closeTorque * (0.94 + Math.random() * 0.12));
              setCranePhase('closing');
              playTone(330, 0.1, 'square', 0.05);
            }
          } else if (curPhase === 'closing') {
            sim.phaseTimer += dt;
            const prog = Math.min(1, sim.phaseTimer / 0.52);
            const activeCloseTarget = isFourProngMachine ? -0.02 : CLAW_CLOSE_TARGET;
            const targetAng = CLAW_OPEN_ANGLE * (1 - prog) + activeCloseTarget * prog;
            setArmTargets(targetAng);

            if (sim.phaseTimer >= 0.62) {
              sim.phaseTimer = 0;
              sim.liftTopHoldTimer = 0;
              sim.releaseClearTimer = 0;
              sim.effectTriggeredThisTurn = false;
              sim.balanceCatchTurn = false;
              sim.extremeDrrTurn = false;
              sim.liftStartY.clear();
              for (const ent of prizeEntities.values()) {
                sim.liftStartY.set(ent.data.id, ent.body.translation().y);
              }
              // force tuned by configureMotorPosition
              setArmTorques(tuningRef.current.liftTorque);
              setArmTargets(activeCloseTarget);
              setCranePhase('lifting');
              playTone(587.33, 0.12);
            }
          } else if (curPhase === 'lifting') {
            sim.phaseTimer += dt;
            const prevTargetY = sim.targetHeadY;
            sim.targetHeadY = Math.min(effectiveLiftY, sim.targetHeadY + 0.58 * dt);
            // force tuned by configureMotorPosition

            if (!isFourProngMachine && !sim.effectTriggeredThisTurn && sim.phaseTimer >= 0.12) {
              const hp = headBody.translation();
              for (const ent of prizeEntities.values()) {
                if (sim.wonSet.has(ent.data.id)) continue;
                const startY = sim.liftStartY.get(ent.data.id) ?? ent.data.position[1];
                const curY = ent.body.translation().y;
                const velY = ent.body.linvel().y;
                if (curY - startY >= 0.065 && velY > 0.05) {
                  const isInit = isBoxAtInitialPose(ent.data);
                  const dims = getBoxDimensions(ent.data.slotIndex);
                  if (isInit) {
                    const startPos = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
                    const centerDx = Math.abs(hp.x - startPos[0]);
                    const centerDz = Math.abs(hp.z - startPos[2]);
                    const maxCenterDx = Math.max(0.20, dims.w * 0.30);
                    const maxCenterDz = Math.min(0.24, Math.max(0.20, dims.d * 0.16));
                    if (centerDx <= maxCenterDx && centerDz <= maxCenterDz) {
                      sim.effectTriggeredThisTurn = true;
                      sim.balanceCatchTurn = true;
                      triggerBalanceCatch();
                      // 들어올린 뒤 의도적으로 힘을 살짝 빼서, 원위치 복귀 대신 다른 낙하로 이어지게 함
                      setArmTorques(tuningRef.current.liftTorque * 0.62);
                      setArmTargets(0.10);
                      break;
                    }
                  } else {
                    const activeRedHalfZ = redBarHalfZRef.current;
                    const nearCentralRedBar =
                      Math.abs(hp.z - activeRedHalfZ) <= 0.28 ||
                      Math.abs(hp.z + activeRedHalfZ) <= 0.28;
                    if (nearCentralRedBar) {
                      sim.effectTriggeredThisTurn = true;
                      sim.extremeDrrTurn = true;
                      triggerExtremeDrr();
                      // 완전히 들어올리기보다는 집게 힘을 크게 빼서 살짝 들었다가 바로 놓아
                      // 물체를 "이동"시키는 데에만 의미를 둠 (끝까지 운반하지 않음)
                      setArmTorques(tuningRef.current.liftTorque * 0.3);
                      setArmTargets(0.16);
                      break;
                    }
                  }
                }
              }
            }

            const reachedTop = prevTargetY >= effectiveLiftY - 0.005;
            if (!isFourProngMachine && sim.balanceCatchTurn) {
              const liftProg = Math.max(0, Math.min(1, (sim.targetHeadY - effectiveDropY) / Math.max(0.5, effectiveLiftY - effectiveDropY)));
              const softT = Math.max(0, Math.min(1, (liftProg - 0.35) / 0.65));
              setArmTorques(tuningRef.current.liftTorque * (0.72 - 0.34 * softT));
              setArmTargets(0.08 + softT * 0.16);
            } else if (isPlushMachine && !sim.plushStrongGripTurn) {
              const liftProg = Math.max(0, Math.min(1, (sim.targetHeadY - effectiveDropY) / Math.max(0.5, effectiveLiftY - effectiveDropY)));
              if (liftProg > 0.45) {
                const softT = (liftProg - 0.45) / 0.55;
                setArmTorques(tuningRef.current.liftTorque * (1.0 - 0.48 * softT));
                setArmTargets(-0.02 + softT * 0.06);
              }
            }
            if (reachedTop) {
              if (!isFourProngMachine && sim.balanceCatchTurn && !sim.liftTopBumpApplied) {
                sim.liftTopBumpApplied = true;
                headBody.applyImpulse({ x: (Math.random() - 0.5) * 2.2, y: -2.0, z: (Math.random() - 0.5) * 2.2 }, true);
              } else if (isPlushMachine && !sim.liftTopBumpApplied) {
                sim.liftTopBumpApplied = true;
                const bumpScale = sim.plushStrongGripTurn ? 0.35 : 1.0;
                const jx = (Math.random() - 0.5) * 4.8 * bumpScale;
                const jz = (Math.random() - 0.5) * 4.8 * bumpScale;
                headBody.applyImpulse({ x: jx, y: -4.8 * bumpScale, z: jz }, true);
                playTone(260, 0.05, 'triangle', 0.05);
              }
              sim.liftTopHoldTimer += dt;
            } else {
              sim.liftTopHoldTimer = 0;
            }

            // 최고점 도달 후 상승 관성이 잠잠해질 때까지(0.22s) 잠깐 정지한 뒤:
            // - 인형 / 밀판 모드: 집게를 문 상태 그대로 드롭 지점(인형: 배출구 / 밀판: 밀판 위)까지 운반(carrying)
            // - 피규어(박스) 모드: 제자리에서 집게 벌림(releasing)
            if ((reachedTop && sim.liftTopHoldTimer >= 0.22) || sim.phaseTimer >= 4.4) {
              sim.phaseTimer = 0;
              if (isFourProngMachine) {
                sim.carryStopHoldTimer = 0;
                sim.carryTraveled = 0;
                sim.carryAxisStage = Math.abs(homeX - sim.gantryX) > 0.03 ? 'x' : 'z';
                sim.carryAxisPauseTimer = 0;
                if (isPusherMachine) {
                  setArmTorques(tuningRef.current.liftTorque * 0.98);
                  setArmTargets(-0.02);
                } else {
                  setArmTorques(
                    sim.plushStrongGripTurn
                      ? tuningRef.current.liftTorque * 0.94
                      : tuningRef.current.liftTorque * 0.42
                  );
                  setArmTargets(sim.plushStrongGripTurn ? -0.02 : 0.04);
                }
                setCranePhase('carrying');
                playTone(493.88, 0.1);
              } else {
                sim.releaseClearTimer = 0;
                // 밸런스 캐치(아슬아슬하게 중앙을 벗어나 집힌 경우)나 극한 드르륵(이동 전용)은
                // release 전환 시 토크를 다시 꽉 올리지 않고 느슨하게 유지해서, 들어올린 뒤
                // 그대로 원위치처럼 안착하는 대신 흔들림에 따라 실제로 떨어질 수 있게 함
                setArmTorques(
                  sim.balanceCatchTurn || sim.extremeDrrTurn
                    ? Math.max(8, tuningRef.current.liftTorque * 1.1)
                    : Math.max(12, tuningRef.current.liftTorque * 2.2)
                );
                setCranePhase('releasing');
                playTone(392, 0.1);
              }
            }
          } else if (curPhase === 'carrying') {
            // 인형 가챠: 거리 비례 토크 감쇠 + 진동 / 밀판 가챠: 바리케이트 넘어 밀판 위로 안정 운반
            sim.phaseTimer += dt;
            const dRatio = Math.min(1, sim.carryTraveled / 1.05);
            const baseLift = tuningRef.current.liftTorque;
            const carryTorque = isPusherMachine
              ? baseLift * 0.96
              : sim.plushStrongGripTurn
              ? baseLift * (0.94 - 0.36 * dRatio)
              : baseLift * (0.42 - 0.39 * dRatio);
            const relaxedTargetAng = isPusherMachine
              ? -0.02
              : sim.plushStrongGripTurn
              ? -0.02 + dRatio * 0.04
              : 0.04 + dRatio * 0.48;

            const isMovingStage = sim.carryAxisStage === 'x' || sim.carryAxisStage === 'z';
            const railRipple = isMovingStage
              ? Math.sin(sim.phaseTimer * 28) * (isPusherMachine ? 0.005 : sim.plushStrongGripTurn ? 0.008 : 0.052)
              : 0;
            sim.targetHeadY = effectiveLiftY + railRipple;
            // force tuned by configureMotorPosition
            setArmTorques(Math.max(0.10, carryTorque));
            setArmTargets(relaxedTargetAng);

            const carrySpeed = 1.24;
            if (sim.carryAxisStage === 'x') {
              const dx = homeX - sim.gantryX;
              if (Math.abs(dx) > 0.025) {
                const step = Math.min(Math.abs(dx), carrySpeed * dt);
                sim.gantryX += Math.sign(dx) * step;
                sim.carryTraveled += step;
              } else {
                sim.gantryX = homeX;
                sim.carryAxisPauseTimer = 0;
                if (Math.abs(homeZ - sim.gantryZ) > 0.03) {
                  if (!isPusherMachine) {
                    const jScale = sim.plushStrongGripTurn ? 0.35 : 1.0;
                    headBody.applyImpulse(
                      { x: -Math.sign(dx || 1) * 2.2 * jScale, y: -2.1 * jScale, z: 0 },
                      true
                    );
                  }
                  sim.carryAxisStage = 'pause';
                } else {
                  sim.carryAxisStage = 'done';
                }
              }
              sim.carryStopHoldTimer = 0;
            } else if (sim.carryAxisStage === 'pause') {
              sim.carryAxisPauseTimer += dt;
              if (sim.carryAxisPauseTimer >= 0.15) {
                sim.carryAxisStage = 'z';
              }
              sim.carryStopHoldTimer = 0;
            } else if (sim.carryAxisStage === 'z') {
              const dz = homeZ - sim.gantryZ;
              if (Math.abs(dz) > 0.025) {
                const step = Math.min(Math.abs(dz), carrySpeed * dt);
                sim.gantryZ += Math.sign(dz) * step;
                sim.carryTraveled += step;
              } else {
                sim.gantryZ = homeZ;
                sim.carryAxisStage = 'done';
              }
              sim.carryStopHoldTimer = 0;
            } else {
              sim.gantryX = homeX;
              sim.gantryZ = homeZ;
              sim.carryStopHoldTimer += dt;
            }

            if (sim.carryStopHoldTimer >= 0.22 || sim.phaseTimer >= 6.0) {
              sim.phaseTimer = 0;
              sim.releaseClearTimer = 0;
              setArmTorques(Math.max(12, tuningRef.current.liftTorque * 2.2));
              setCranePhase('releasing');
              playTone(392, 0.1);
            }
          } else if (curPhase === 'releasing') {
            // 크레인 X/Z 제자리 완전 고정 상태에서 집게를 끝까지 넓게 벌려 상품이 완전히 낙하·이탈한 뒤에만 원위치 복귀
            sim.phaseTimer += dt;
            const openProg = Math.min(1, sim.phaseTimer / 0.62);
            const eased = openProg * openProg * (3 - 2 * openProg);
            const openAngle = CLAW_CLOSE_TARGET * (1 - eased) + CLAW_RELEASE_ANGLE * eased;
            setArmTargets(openAngle);

            // 집게가 충분히 벌어진 뒤에는 제자리에서 헤드만 수직으로 살짝 더 올려 여유 공간 확보
            if (sim.phaseTimer >= 0.68) {
              sim.targetHeadY = Math.min(homeY, sim.targetHeadY + 0.65 * dt);
            }

            const hpNow = headBody.translation();
            let allPrizesClearedClaw = true;
            for (const ent of prizeEntities.values()) {
              if (sim.wonSet.has(ent.data.id)) continue;
              const pp = ent.body.translation();
              const pv = ent.body.linvel();
              const horizDist = Math.hypot(pp.x - hpNow.x, pp.z - hpNow.z);
              const stillNearClaw = pp.y > hpNow.y - 1.25;
              const stillFallingMidAir = pp.y > (isFourProngMachine ? 0.68 : 1.32) && Math.abs(pv.y) > 0.2;
              if (horizDist < 1.25 && (stillNearClaw || stillFallingMidAir)) {
                allPrizesClearedClaw = false;
                break;
              }
            }

            if (sim.phaseTimer >= 0.72 && allPrizesClearedClaw) {
              sim.releaseClearTimer += dt;
            } else {
              sim.releaseClearTimer = 0;
            }

            if ((sim.phaseTimer >= 1.25 && sim.releaseClearTimer >= 0.35) || sim.phaseTimer >= 3.0) {
              sim.phaseTimer = 0;
              sim.settleQuietTime = 0;
              setArmTorques(Math.max(10, tuningRef.current.closeTorque));
              setArmTargets(CLAW_OPEN_ANGLE);
              setCranePhase('settling');
            }
          } else if (curPhase === 'settling') {
            sim.phaseTimer += dt;
            sim.gantryX += (homeX - sim.gantryX) * Math.min(1, 2.2 * dt);
            sim.gantryZ += (homeZ - sim.gantryZ) * Math.min(1, 2.2 * dt);
            sim.targetHeadY += (homeY - sim.targetHeadY) * Math.min(1, 4.0 * dt);

            let allQuiet = true;
            for (const ent of prizeEntities.values()) {
              if (sim.wonSet.has(ent.data.id)) continue;
              if (isPusherMachine && ent.body.translation().x < PUSHER_BARRICADE_X + 0.18) {
                ent.body.wakeUp();
              }
              const v = ent.body.linvel();
              const av = ent.body.angvel();
              if (Math.hypot(v.x, v.y, v.z) > 0.05 || Math.hypot(av.x, av.y, av.z) > 0.08) {
                allQuiet = false;
                if (!isPusherMachine) break;
              }
            }
            if (allQuiet) sim.settleQuietTime += dt;
            else sim.settleQuietTime = 0;

            if (isPusherMachine) {
              if ((sim.phaseTimer >= 2.8 && sim.settleQuietTime >= 0.55) || sim.phaseTimer >= 5.4) {
                finishTurn();
              }
            } else if (sim.settleQuietTime >= 0.55 || sim.phaseTimer >= 4.2) {
              finishTurn();
            }
          }

          if (curPhase !== 'idle') {
            gantryBody.setNextKinematicTranslation({ x: sim.gantryX, y: homeY, z: sim.gantryZ });
            winchJoint.configureMotorPosition(sim.targetHeadY - homeY, 320, 48);
            if (isPusherMachine && pusherBody) {
              pusherBody.setNextKinematicTranslation({ x: -1.10, y: pusherSliderCenterY, z: currentPusherZ });
            }

            const isAimingPhase =
              curPhase === 'free_move' ||
              curPhase === 'ready_right' ||
              curPhase === 'moving_right' ||
              curPhase === 'ready_up' ||
              curPhase === 'moving_up';
            if (isAimingPhase) {
              for (const ent of prizeEntities.values()) {
                const sp = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
                const sq = sim.turnStartQuats.get(ent.data.id) || ent.data.quaternion;
                ent.body.setTranslation({ x: sp[0], y: sp[1], z: sp[2] }, false);
                ent.body.setRotation({ x: sq[0], y: sq[1], z: sq[2], w: sq[3] }, false);
                ent.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
                ent.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
              }
            }

            sim.stepAccum += dt;
            const fixedStep = 1 / 120;
            let steps = 0;
            while (sim.stepAccum >= fixedStep && steps < 6) {
              world.step();
              sim.stepAccum -= fixedStep;
              steps++;
            }

            if (!isAimingPhase) {
              for (const ent of prizeEntities.values()) {
                const pp = ent.body.translation();
                const pq = ent.body.rotation();
                ent.mesh.position.set(pp.x, pp.y, pp.z);
                ent.mesh.quaternion.set(pq.x, pq.y, pq.z, pq.w);

                if (!sim.wonSet.has(ent.data.id) && pp.y < GACHA_PHYSICS.DROP_Y_THRESHOLD) {
                  sim.wonSet.add(ent.data.id);
                  setDroppedThisTurn(sim.wonSet.size);
                  triggerFinishWin();
                } else if (
                  !isFourProngMachine &&
                  !sim.wonSet.has(ent.data.id) &&
                  !sim.nearNearTriggeredThisTurn &&
                  (curPhase === 'releasing' || curPhase === 'settling') &&
                  sim.phaseTimer >= 0.22
                ) {
                  const dims = getBoxDimensions(ent.data.slotIndex);
                  if (isPrizeSpanningRedAndBlueBar(pp, pq, dims, GACHA_PHYSICS.DROP_Y_THRESHOLD, redBarHalfZRef.current)) {
                    sim.nearNearTriggeredThisTurn = true;
                    triggerNearNear();
                  }
                }
              }
            }
          }

          if (tuningRef.current.showColliders) {
            const { vertices, colors } = world.debugRender();
            debugLinesGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
            debugLinesGeo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
            debugLinesMesh.visible = true;
          } else {
            debugLinesMesh.visible = false;
          }

          const hp = headBody.translation();
          const hq = headBody.rotation();
          ufoHeadGroup.position.set(hp.x, hp.y, hp.z);
          ufoHeadGroup.quaternion.set(hq.x, hq.y, hq.z, hq.w);

          const lp = leftArm.body.translation();
          const lq = leftArm.body.rotation();
          leftArmVisual.position.set(lp.x, lp.y, lp.z);
          leftArmVisual.quaternion.set(lq.x, lq.y, lq.z, lq.w);

          const rp = rightArm.body.translation();
          const rq = rightArm.body.rotation();
          rightArmVisual.position.set(rp.x, rp.y, rp.z);
          rightArmVisual.quaternion.set(rq.x, rq.y, rq.z, rq.w);

          let bpArm: { x: number; y: number; z: number } | null = null;
          let bqArm: { x: number; y: number; z: number; w: number } | null = null;
          if (backArm && backArmVisual) {
            bpArm = backArm.body.translation();
            bqArm = backArm.body.rotation();
            backArmVisual.position.set(bpArm.x, bpArm.y, bpArm.z);
            backArmVisual.quaternion.set(bqArm.x, bqArm.y, bqArm.z, bqArm.w);
          }
          let fpArm: { x: number; y: number; z: number } | null = null;
          let fqArm: { x: number; y: number; z: number; w: number } | null = null;
          if (frontArm && frontArmVisual) {
            fpArm = frontArm.body.translation();
            fqArm = frontArm.body.rotation();
            frontArmVisual.position.set(fpArm.x, fpArm.y, fpArm.z);
            frontArmVisual.quaternion.set(fqArm.x, fqArm.y, fqArm.z, fqArm.w);
          }

          gantryBeam.position.z = sim.gantryZ;
          trolleyMesh.position.set(sim.gantryX, 3.82, sim.gantryZ);

          tmpThreePosA.set(sim.gantryX, 3.79, sim.gantryZ);
          tmpThreePosB.set(hp.x, hp.y + 0.22, hp.z);
          tmpThreeDir.subVectors(tmpThreePosB, tmpThreePosA);
          const cableLen = Math.max(0.08, tmpThreeDir.length());
          cableMesh.scale.set(1, cableLen, 1);
          cableMesh.position.lerpVectors(tmpThreePosA, tmpThreePosB, 0.5);
          tmpThreeDir.normalize();
          tmpThreeQuat.setFromUnitVectors(tmpThreeUp, tmpThreeDir);
          cableMesh.quaternion.copy(tmpThreeQuat);

          const showAim =
            curPhase === 'free_move' ||
            curPhase === 'ready_right' ||
            curPhase === 'moving_right' ||
            curPhase === 'ready_up' ||
            curPhase === 'moving_up';
          aimRing.visible = showAim;
          aimBeam.visible = showAim;
          if (showAim) {
            updateAimLaser(hp.x, hp.y, hp.z);
          }

          const desiredPose = getCameraPose(
            cameraViewRef.current,
            viewportW,
            viewportH,
            frontTiptoeDegRef.current
          );
          const lerpAlpha = Math.min(1, rawDt * 8.5);
          camera.position.lerp(desiredPose.pos, lerpAlpha);
          currentLookAt.lerp(desiredPose.look, lerpAlpha);
          camera.lookAt(currentLookAt);

          // 실시간 관전 브로드캐스트 (~13fps, 비동기 non-blocking)
          if (
            !sandboxModeRef.current &&
            isMyTurnRef.current &&
            curPhase !== 'idle' &&
            !livePostInFlightRef.current &&
            now - lastLivePostTimeRef.current >= 75
          ) {
            lastLivePostTimeRef.current = now;
            livePostInFlightRef.current = true;
            const liveItems = Array.from(prizeEntities.values()).map((ent) => {
              const ep = ent.body.translation();
              const eq = ent.body.rotation();
              return {
                id: ent.data.id,
                position: [
                  Number(ep.x.toFixed(3)),
                  Number(ep.y.toFixed(3)),
                  Number(ep.z.toFixed(3)),
                ],
                quaternion: [
                  Number(eq.x.toFixed(4)),
                  Number(eq.y.toFixed(4)),
                  Number(eq.z.toFixed(4)),
                  Number(eq.w.toFixed(4)),
                ],
              };
            });
            fetch('/api/gacha/live', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                machineIndex: machineIndexRef.current,
                turnKey: turnKeyRef.current || '',
                member: selectedMemberRef.current,
                phase: curPhase,
                gantryX: Number(sim.gantryX.toFixed(3)),
                gantryZ: Number(sim.gantryZ.toFixed(3)),
                headPos: [Number(hp.x.toFixed(3)), Number(hp.y.toFixed(3)), Number(hp.z.toFixed(3))],
                headQuat: [Number(hq.x.toFixed(4)), Number(hq.y.toFixed(4)), Number(hq.z.toFixed(4)), Number(hq.w.toFixed(4))],
                leftArmPos: [Number(lp.x.toFixed(3)), Number(lp.y.toFixed(3)), Number(lp.z.toFixed(3))],
                leftArmQuat: [Number(lq.x.toFixed(4)), Number(lq.y.toFixed(4)), Number(lq.z.toFixed(4)), Number(lq.w.toFixed(4))],
                rightArmPos: [Number(rp.x.toFixed(3)), Number(rp.y.toFixed(3)), Number(rp.z.toFixed(3))],
                rightArmQuat: [Number(rq.x.toFixed(4)), Number(rq.y.toFixed(4)), Number(rq.z.toFixed(4)), Number(rq.w.toFixed(4))],
                ...(bpArm && bqArm
                  ? {
                      backArmPos: [Number(bpArm.x.toFixed(3)), Number(bpArm.y.toFixed(3)), Number(bpArm.z.toFixed(3))],
                      backArmQuat: [Number(bqArm.x.toFixed(4)), Number(bqArm.y.toFixed(4)), Number(bqArm.z.toFixed(4)), Number(bqArm.w.toFixed(4))],
                    }
                  : {}),
                ...(fpArm && fqArm
                  ? {
                      frontArmPos: [Number(fpArm.x.toFixed(3)), Number(fpArm.y.toFixed(3)), Number(fpArm.z.toFixed(3))],
                      frontArmQuat: [Number(fqArm.x.toFixed(4)), Number(fqArm.y.toFixed(4)), Number(fqArm.z.toFixed(4)), Number(fqArm.w.toFixed(4))],
                    }
                  : {}),
                items: liveItems,
                effect: liveEffectRef.current.effect,
                effectSeq: liveEffectRef.current.seq,
              }),
            })
              .catch(() => {})
              .finally(() => {
                livePostInFlightRef.current = false;
              });
          }

          renderer!.render(scene, camera);
        };

        animId = requestAnimationFrame(animate);

        handleResize = () => {
          if (!container || !renderer) return;
          const w = container.clientWidth || 720;
          const h = container.clientHeight || 460;
          applyResponsiveCamera(w, h, false);
          renderer.setSize(w, h);
        };
        window.addEventListener('resize', handleResize);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => handleResize?.()) : null;
        if (ro && container) ro.observe(container);
        const origHandleResize = handleResize;
        handleResize = () => {
          origHandleResize?.();
        };
        (container as any).__rapierRo = ro;
      })
      .catch((err) => {
        console.error('Rapier3D init failed:', err);
        if (!disposed) setEngineError(String(err?.message || err));
      });

    return () => {
      disposed = true;
      simControlRef.current = null;
      cancelAnimationFrame(animId);
      if (handleResize) window.removeEventListener('resize', handleResize);
      try {
        (container as any).__rapierRo?.disconnect();
      } catch {}
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
      if (worldRef) {
        try {
          worldRef.free();
        } catch {}
      }
      setEngineReady(false);
    };
  }, [machineIndex, isMiniGameActive, playTone, setCranePhase, triggerExtremeDrr, triggerBalanceCatch, triggerNearNear, triggerFinishWin, triggerStrongGrip]);

  const isCraneLockedToFront = isMyTurn || isFinishing || phase !== 'idle';

  const handleRightPressStart = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (cameraViewRef.current !== 'front') {
      setCameraView('front');
      cameraViewRef.current = 'front';
      return;
    }
    if (phaseRef.current === 'ready_right') {
      setCranePhase('moving_right');
      playTone(350, 0.06);
    }
  };

  const handleRightPressEnd = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (phaseRef.current === 'moving_right') {
      setCranePhase('ready_up');
      playTone(520, 0.08);
    }
  };

  const handleUpPressStart = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (cameraViewRef.current !== 'front') {
      setCameraView('front');
      cameraViewRef.current = 'front';
      return;
    }
    if (phaseRef.current === 'ready_up') {
      setCranePhase('moving_up');
      playTone(420, 0.06);
    }
  };

  const handleUpPressEnd = (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (phaseRef.current === 'moving_up') {
      simControlRef.current?.startDescending();
    }
  };

  const [isFocusedMode, setIsFocusedMode] = useState(false);
  const isFocusedModeRef = useRef(false);
  const isMyTurnKeyLockRef = useRef(false);
  useEffect(() => {
    isFocusedModeRef.current = isFocusedMode;
  }, [isFocusedMode]);
  useEffect(() => {
    isMyTurnKeyLockRef.current = isMyTurn || isFinishing;
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      if (isMyTurn) {
        setIsFocusedMode(true);
      } else if (!isFinishing) {
        setIsFocusedMode(false);
      }
    }
  }, [isMyTurn, isFinishing]);

  useEffect(() => {
    if (!isFocusedMode || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFocusedMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      );

      // 데스크톱 플레이 중 또는 집중 확대 모드에서는 방향키/스페이스로 브라우저가 스크롤되지 않도록 완전 차단 (key repeat 포함!)
      if (
        !isTyping &&
        (isMyTurnKeyLockRef.current || isFocusedModeRef.current) &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === ' ' ||
          (e.key === 'Enter' && phaseRef.current === 'free_move'))
      ) {
        e.preventDefault();
      }

      if (e.key === 'Escape' && isFocusedModeRef.current && !isMyTurnKeyLockRef.current) {
        e.preventDefault();
        setIsFocusedMode(false);
        return;
      }

      if (e.repeat || isTyping) return;
      if (phaseRef.current === 'free_move') {
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          setFreeDir('up', true);
          playTone(420, 0.04);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
          e.preventDefault();
          setFreeDir('down', true);
          playTone(380, 0.04);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          setFreeDir('left', true);
          playTone(340, 0.04);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          setFreeDir('right', true);
          playTone(360, 0.04);
          return;
        }
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handlePlushGrab();
          return;
        }
      }
      if ((e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') && phaseRef.current === 'ready_right') {
        e.preventDefault();
        if (cameraViewRef.current !== 'front') {
          setCameraView('front');
          cameraViewRef.current = 'front';
          return;
        }
        setCranePhase('moving_right');
        playTone(350, 0.06);
      } else if ((e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') && phaseRef.current === 'ready_up') {
        e.preventDefault();
        if (cameraViewRef.current !== 'front') {
          setCameraView('front');
          cameraViewRef.current = 'front';
          return;
        }
        setCranePhase('moving_up');
        playTone(420, 0.06);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        setFreeDir('up', false);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        setFreeDir('down', false);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        setFreeDir('left', false);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        setFreeDir('right', false);
      }
      if ((e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') && phaseRef.current === 'moving_right') {
        e.preventDefault();
        setCranePhase('ready_up');
        playTone(520, 0.08);
      } else if ((e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') && phaseRef.current === 'moving_up') {
        e.preventDefault();
        simControlRef.current?.startDescending();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearFreeMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearFreeMove);
    };
  }, [playTone, setCranePhase, setFreeDir, clearFreeMove, handlePlushGrab]);

  const phaseBannerText = (() => {
    if (engineError) return `❌ Rapier3D 초기화 오류: ${engineError}`;
    if (!engineReady) return '⚙️ Rapier3D Rust WASM 물리 엔진 로딩 중...';
    if (lockedByOther) return `🔒 현재 ${lockedByOther}님이 크레인을 조작 중입니다...`;
    const isPusherCur = isPusherSlot(machineIndex);
    const isPlushCur = isPlushSlot(machineIndex);
    switch (phase) {
      case 'idle':
        return isPusherCur
          ? '하단 [가챠 시작]을 눌러 포켓몬 캡슐을 집어 밀판 위로 올리세요!'
          : '하단 [가챠 시작]을 눌러 Rapier3D UFO 브릿지 크레인을 조작하세요!';
      case 'free_move':
        return isPusherCur
          ? '🕹️ 상하좌우(↑↓←→)로 우측 캡슐을 조준한 뒤 [가챠] 버튼(또는 Space)으로 밀판 위에 올리세요!'
          : '🕹️ 상하좌우(↑↓←→)로 원하는 인형 위를 조준한 뒤 [가챠] 버튼(또는 Space)을 누르세요!';
      case 'ready_right':
        return '1단계: [➡ 우측 이동] 버튼을 꾹 눌렀다가 원하는 X 위치에서 떼세요!';
      case 'moving_right':
        return '➡ 오른쪽으로 이동 중... 손을 떼면 X 좌표가 고정됩니다!';
      case 'ready_up':
        return '2단계: [⬆ 안쪽(위) 이동] 버튼을 꾹 눌렀다가 원하는 Z 위치에서 떼세요!';
      case 'moving_up':
        return '⬆ 안쪽으로 이동 중... 손을 떼면 즉시 하강하여 집게가 작동합니다!';
      case 'descending':
        return '⬇ Prismatic 윈치 크레인이 하강하고 있습니다...';
      case 'closing':
        return isPusherCur
          ? '🤏 4방향 스틸 집게로 포켓몬 캡슐을 잡는 중...'
          : isPlushCur
          ? '🤏 4방향 스틸 집게로 인형을 집는 중...'
          : '🤏 실제 Revolute 모터 집게로 상자를 잡는 중...';
      case 'lifting':
        return isPusherCur
          ? '⬆ 포켓몬 캡슐을 들어올려 밀판 위로 이동 준비 중...'
          : isPlushCur
          ? '⬆ 인형을 집어 들어올리는 중...'
          : '⬆ 물리 마찰과 토크로 상자를 들어올리고 있습니다!';
      case 'carrying':
        return isPusherCur
          ? '⚡ 바리케이트를 넘어 밀판 위로 캡슐을 운반하는 중...'
          : '🎁 인형을 문 채 배출구(구멍) 위로 운반하는 중...';
      case 'releasing':
      case 'settling':
        return droppedThisTurn > 0
          ? isPusherCur
            ? '🎉 밀판에서 포켓몬 캡슐이 투입구로 떨어졌습니다!! 결과 저장 중...'
            : isPlushCur
            ? '🎉 배출구로 인형이 떨어졌습니다!! 결과 저장 중...'
            : '🎉 Bar 사이로 상자가 떨어졌습니다!! 결과 저장 중...'
          : isPusherCur
          ? '⚡ 밀판이 캡슐을 앞으로 밀어내는 중...'
          : isPlushCur
          ? '⚖️ 인형이 자리를 잡는 중...'
          : '⚖️ 상자가 Bar 위에서 흔들리며 자리를 잡는 중...';
    }
  })();

  return (
    <div
      className={
        isFocusedMode
          ? 'fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-md p-3 sm:p-5 flex items-center justify-center'
          : 'w-full'
      }
    >
    <div
      className={
        isFocusedMode
          ? 'w-full max-w-5xl h-full max-h-[94vh] rounded-3xl overflow-hidden border-2 border-emerald-400/60 bg-slate-950 shadow-2xl shadow-emerald-950/50 flex flex-col'
          : 'w-full rounded-3xl overflow-hidden border border-emerald-500/35 bg-slate-950 shadow-2xl shadow-emerald-950/30'
      }
    >
      <div className="px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showSlotMachine ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 border border-red-400/50 text-amber-300 text-[11px] font-black shrink-0">
                🎰 777 슬롯머신
              </span>
            ) : showJanken ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/50 text-yellow-200 text-[11px] font-black shrink-0">
                ✊ 짱켄맨
              </span>
            ) : showPachinko ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-[11px] font-black shrink-0">
                🪙 파친코 {pachinkoBalls > 0 && <span className="text-amber-300">· 구슬 {pachinkoBalls}개</span>}
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-black shrink-0">
                  <Sparkles className="w-3 h-3" />
                  {machineIndex + 1}/{machineCount}번 판
                </span>
                <span className="text-xs font-black text-amber-300 shrink-0 hidden sm:inline">
                  {machineLabel}
                </span>
                <span className="text-xs font-bold text-slate-200 truncate">{phaseBannerText}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFocusedMode((v) => !v)}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-black transition-colors cursor-pointer ${
                isFocusedMode
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
              title={isFocusedMode ? '집중 확대 모드 종료' : '데스크톱 집중 확대 모드 (스크롤 잠금)'}
            >
              {isFocusedMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{isFocusedMode ? '축소' : '확대'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer shrink-0"
              title={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            </button>
          </div>
        </div>

        {machineSummaries.length > 0 && (() => {
          const liveMachines = machineSummaries.filter((m) => Boolean(m.lockedBy) && !m.suspended);
          const categorySummaries = machineSummaries.filter((m) => activeCategory === 'all' || getMachineCategory(m.index) === activeCategory);
          const availableRandomPool = categorySummaries.filter((m) => m.hasStock && !m.suspended);
          const allCount = machineSummaries.length;
          const figureCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'figure').length;
          const plushCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'plush').length;
          const pusherCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'pusher').length;
          const capsuleCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'capsule').length;
          const handleSelectCategory = (cat: GachaMachineCategory | 'all') => {
            setShowSlotMachine(false);
            setShowJanken(false);
            setShowPachinko(false);
            setActiveCategory(cat);
            if (cat !== 'all' && getMachineCategory(machineIndex) !== cat) {
              const catList = machineSummaries.filter((m) => getMachineCategory(m.index) === cat);
              const firstGood = catList.find((m) => m.hasStock && !m.suspended) || catList[0];
              if (firstGood) onSelectMachine?.(firstGood.index);
            }
          };
          const scrollTabsBy = (delta: number) => {
            machineTabsRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
          };
          return (
          <div className="space-y-1.5 w-full min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { key: 'all' as const, label: '전체', icon: '🎛️', count: allCount, activeCls: 'bg-emerald-500/25 border-emerald-400 text-emerald-100 shadow-sm shadow-emerald-500/20' },
                  { key: 'figure' as const, label: '피규어', icon: '📦', count: figureCount, activeCls: 'bg-cyan-500/25 border-cyan-400 text-cyan-100 shadow-sm shadow-cyan-500/20' },
                  { key: 'plush' as const, label: '인형', icon: '🧸', count: plushCount, activeCls: 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 shadow-sm shadow-fuchsia-500/20' },
                  { key: 'pusher' as const, label: '밀판', icon: '⚡', count: pusherCount, activeCls: 'bg-amber-500/25 border-amber-400 text-amber-100 shadow-sm shadow-amber-500/20' },
                  { key: 'capsule' as const, label: '캡슐', icon: '🎲', count: capsuleCount, activeCls: 'bg-rose-500/25 border-rose-400 text-rose-100 shadow-sm shadow-rose-500/20' },
                ] as const
              ).map((tab) => {
                const isCatActive = !showSlotMachine && !showJanken && !showPachinko && activeCategory === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isCraneLockedToFront}
                    onClick={() => handleSelectCategory(tab.key)}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isCatActive
                        ? tab.activeCls
                        : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.icon}</span>
                    <span>{tab.label}</span>
                    <span className="text-[10px] opacity-75">({tab.count})</span>
                  </button>
                );
              })}
              {/* 777 슬롯머신 (캡슐 탭 우측 · 가챠판 머신 목록과 무관한 별도 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowJanken(false);
                  setShowPachinko(false);
                  setShowSlotMachine((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showSlotMachine
                    ? 'bg-red-600/30 border-red-400 text-amber-200 shadow-sm shadow-red-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="777 슬롯머신 (레버 1회 = 가챠권 1장)"
              >
                <span>🎰</span>
                <span>777</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 짱켄맨 (777 탭 우측 · 반응속도 가위바위보 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowPachinko(false);
                  setShowJanken((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showJanken
                    ? 'bg-blue-600/30 border-blue-400 text-yellow-200 shadow-sm shadow-blue-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="짱켄맨 (가위바위보 반응속도 게임, 1회 = 가챠권 1장)"
              >
                <span>✊</span>
                <span>짱켄맨</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 파친코 (짱켄맨 탭 우측 · 쇠구슬 물리 + 디지털 릴 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowJanken(false);
                  setShowPachinko((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showPachinko
                    ? 'bg-emerald-600/30 border-emerald-400 text-emerald-100 shadow-sm shadow-emerald-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="파친코 (가챠권 1장 = 쇠구슬 10개)"
              >
                <span>🪙</span>
                <span>파친코</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
            </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 w-full flex-1">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isCraneLockedToFront}
                  onClick={() => {
                    setPickerCategory(activeCategory);
                    setIsMachinePickerOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 hover:from-emerald-500/35 hover:to-cyan-500/35 border border-emerald-400/60 text-emerald-200 text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  title="가챠판 한눈에 보고 선택하기"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>선택</span>
                </button>
                <button
                  type="button"
                  disabled={isCraneLockedToFront || availableRandomPool.length === 0}
                  onClick={() => {
                    if (availableRandomPool.length === 0) return;
                    const pool =
                      availableRandomPool.length > 1
                        ? availableRandomPool.filter((m) => m.index !== machineIndex)
                        : availableRandomPool;
                    const picked = pool[Math.floor(Math.random() * pool.length)];
                    if (picked) onSelectMachine?.(picked.index);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-fuchsia-500/25 to-amber-500/25 hover:from-fuchsia-500/35 hover:to-amber-500/35 border border-fuchsia-400/60 text-fuchsia-200 text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                  title="현재 카테고리의 재고 남은 가챠판 중 랜덤 선택"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>랜덤</span>
                </button>
                <button
                  type="button"
                  disabled={isCraneLockedToFront}
                  onClick={() => {
                    if (liveMachines.length === 0) {
                      showSpectateToast('현재 진행 중인 가챠가 없습니다.');
                      return;
                    }
                    if (liveMachines.length === 1) {
                      onSelectMachine?.(liveMachines[0].index);
                      return;
                    }
                    setIsSpectatePickerOpen(true);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all ${
                    liveMachines.length > 0
                      ? 'bg-gradient-to-r from-rose-500/30 to-amber-500/30 hover:from-rose-500/40 hover:to-amber-500/40 border-rose-400/70 text-rose-100'
                      : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                  title="현재 진행 중인 가챠 실시간 자동 관전"
                >
                  <Radio className={`w-3.5 h-3.5 ${liveMachines.length > 0 ? 'text-rose-300 animate-pulse' : 'text-slate-400'}`} />
                  <span>관전{liveMachines.length > 0 ? ` (${liveMachines.length})` : ''}</span>
                </button>
              </div>

              <div className="flex items-center gap-1 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => scrollTabsBy(-240)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white shrink-0 cursor-pointer transition-colors"
                  aria-label="가챠판 목록 왼쪽으로 스크롤"
                  title="왼쪽으로 스크롤"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div
                  ref={machineTabsRef}
                  onWheel={(e) => {
                    const el = machineTabsRef.current;
                    if (!el) return;
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                      e.preventDefault();
                      el.scrollLeft += e.deltaY;
                    }
                  }}
                  className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 min-w-0 flex-1"
                  style={{ scrollbarWidth: 'thin' }}
                >
                  {categorySummaries.map((ms) => {
                    const isActive = ms.index === machineIndex;
                    return (
                      <button
                        key={ms.index}
                        data-machine-idx={ms.index}
                        type="button"
                        disabled={isCraneLockedToFront}
                        onClick={() => onSelectMachine?.(ms.index)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-sm'
                            : ms.suspended
                            ? 'bg-amber-950/35 hover:bg-amber-950/55 border-amber-500/40 text-amber-300/80'
                            : 'bg-slate-950/80 hover:bg-slate-800 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            ms.suspended
                              ? 'bg-amber-400'
                              : ms.lockedBy
                              ? 'bg-rose-400 animate-pulse'
                              : ms.hasStock
                              ? 'bg-emerald-400'
                              : 'bg-slate-600'
                          }`}
                        />
                        <span>{ms.shortName}</span>
                        {ms.suspended ? (
                          <span className="text-[9px] text-amber-300 font-black">점검</span>
                        ) : !ms.hasStock ? (
                          <span className="text-[9px] text-rose-400 font-black">품절</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => scrollTabsBy(240)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white shrink-0 cursor-pointer transition-colors"
                  aria-label="가챠판 목록 오른쪽으로 스크롤"
                  title="오른쪽으로 스크롤"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-1.5 shrink-0 sm:ml-auto">
                <button
                  type="button"
                  onClick={onAdminRefill}
                  disabled={isRefilling || isResetting || isCraneLockedToFront}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-300 text-[11px] font-black cursor-pointer disabled:opacity-45 transition-colors"
                >
                  {isRefilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackagePlus className="w-3.5 h-3.5" />}
                  <span>가챠판 리필</span>
                </button>

                <button
                  type="button"
                  onClick={onAdminReset}
                  disabled={isResetting || isRefilling || isCraneLockedToFront}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-[11px] font-black cursor-pointer disabled:opacity-45 transition-colors"
                >
                  {isResetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                  <span>가챠판 재정렬</span>
                </button>
              </div>
            )}
          </div>
          </div>
          );
        })()}
        {spectateToast && (
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/95 border border-slate-600/80 text-amber-200 text-[11px] font-bold flex items-center justify-between gap-2">
            <span>📡 {spectateToast}</span>
            <button type="button" onClick={() => setSpectateToast('')} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className={`relative w-full bg-[#040c14] select-none overflow-hidden ${isFocusedMode ? 'flex-1 min-h-[360px]' : showSlotMachine ? 'h-[440px] sm:h-[500px]' : showJanken ? 'h-[420px] sm:h-[460px]' : showPachinko ? 'h-[470px] sm:h-[500px]' : isCapsuleSlot(machineIndex) ? 'h-[430px] sm:h-[480px]' : 'h-[300px] sm:h-[450px]'}`}>
      {showPachinko ? (
        <div key="stage-pachinko" className="relative w-full h-full flex items-center justify-center p-2 sm:p-4 bg-gradient-to-b from-[#0a1410] via-[#071008] to-[#030806] overflow-hidden">
          {isPachinkoSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                파친코 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">파친코 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 파친코만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
          <style>{`
            @keyframes pachinko-reel {
              0%, 100% { filter: blur(0px); transform: translateY(0); }
              50% { filter: blur(1.6px); transform: translateY(-1.5px); }
            }
            @keyframes pachinko-fever {
              0%, 100% { transform: scale(1) rotate(-1deg); }
              50% { transform: scale(1.07) rotate(1deg); }
            }
          `}</style>
          <PachinkoBoard
            ballsRemaining={pachinkoBalls}
            isFever={pachinkoFever}
            reels={pachinkoReels}
            isSpinning={pachinkoSpinning}
            onChuckerEnter={handlePachinkoChucker}
            onBallLaunched={handlePachinkoBallLaunched}
            soundEnabled={soundEnabled}
          />
        </div>
      ) : showJanken ? (
        <div key="stage-janken" className="relative w-full h-full flex flex-col items-center justify-center gap-4 p-4 sm:p-6 bg-gradient-to-b from-[#05101f] via-[#0a1830] to-[#040c14] overflow-hidden">
          {isJankenSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                짱켄맨 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">짱켄맨 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 짱켄맨만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
          <style>{`
            @keyframes janken-pulse {
              0%, 100% { transform: scale(1); }
              50% { transform: scale(1.06); }
            }
            @keyframes janken-tie-flash {
              0% { opacity: 0; transform: scale(0.85); }
              30% { opacity: 1; transform: scale(1.05); }
              100% { opacity: 0; transform: scale(1); }
            }
          `}</style>

          <div className="text-xl sm:text-2xl font-black text-yellow-300 tracking-widest drop-shadow-[0_0_10px_rgba(96,165,250,0.5)]">
            ✊✌️🖐️ 짱켄맨
          </div>

          {/* 중앙 손모양 디스플레이 */}
          <div
            className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-b from-blue-900/60 to-slate-950 border-4 border-blue-400/70 shadow-[0_0_25px_rgba(59,130,246,0.35)] flex items-center justify-center text-5xl sm:text-6xl"
            style={jankenPhase === 'cycling' ? { animation: 'janken-pulse 0.3s ease-in-out infinite' } : undefined}
          >
            {jankenPhase === 'cycling'
              ? JANKEN_HAND_EMOJI[JANKEN_CYCLE[jankenHandIndex]]
              : jankenPhase === 'result' && jankenResult
              ? JANKEN_HAND_EMOJI[jankenResult.serverHand]
              : '❓'}
          </div>

          {jankenPhase === 'idle' && (
            <p className="text-[11px] sm:text-xs text-slate-400 text-center max-w-[260px]">
              화면에 빠르게 번갈아 나오는 가위·바위·보를 보고, 그 순간을 이길 수 있는 손을 눌러보세요!
            </p>
          )}

          {jankenPhase === 'cycling' && (
            <div className="flex items-center gap-2 sm:gap-3">
              {(['scissors', 'rock', 'paper'] as JankenHand[]).map((hand) => (
                <button
                  key={hand}
                  type="button"
                  onClick={() => handleJankenPick(hand)}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-b from-blue-500/25 to-blue-700/25 hover:from-blue-500/40 hover:to-blue-700/40 border-2 border-blue-400/60 text-3xl sm:text-4xl flex items-center justify-center transition-all active:scale-90 cursor-pointer shadow-lg shadow-blue-900/40"
                  title={JANKEN_HAND_LABEL[hand]}
                >
                  {JANKEN_HAND_EMOJI[hand]}
                </button>
              ))}
            </div>
          )}

          {jankenTieFlash && (
            <div
              className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none"
              style={{ animation: 'janken-tie-flash 0.65s ease-out' }}
            >
              <div className="px-5 py-2 rounded-full bg-yellow-400 text-slate-950 font-black text-lg shadow-lg">
                비겼다! 다시!
              </div>
            </div>
          )}

          {jankenPhase === 'result' && jankenResult && (
            <div
              className={`px-4 py-2 rounded-full font-black text-xs sm:text-sm animate-fade-in ${
                jankenResult.outcome === 'win'
                  ? 'bg-gradient-to-r from-yellow-300 to-amber-400 text-slate-950 shadow-lg shadow-amber-500/40 animate-bounce'
                  : 'bg-slate-900/80 text-slate-300 border border-slate-700'
              }`}
            >
              {jankenResult.message}
            </div>
          )}

          {jankenError && (
            <div className="px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold">
              {jankenError}
            </div>
          )}
        </div>
      ) : showSlotMachine ? (
        <div key="stage-slot" className="relative w-full h-full flex items-center justify-center p-3 sm:p-6 bg-gradient-to-b from-[#1a0505] via-[#2a0808] to-[#0a0505] overflow-hidden">
          {isSlotSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                777 슬롯머신 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">777 슬롯머신 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 777 슬롯머신만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
          <style>{`
            @keyframes slot-reel-blur {
              0%, 100% { filter: blur(0px); }
              50% { filter: blur(2px); }
            }
            @keyframes marquee-bulb {
              0%, 100% { opacity: 0.35; }
              50% { opacity: 1; }
            }
            @keyframes lever-glow {
              0%, 100% { box-shadow: 0 0 8px rgba(239,68,68,0.6), 0 0 2px rgba(255,255,255,0.4) inset; }
              50% { box-shadow: 0 0 18px rgba(239,68,68,0.95), 0 0 2px rgba(255,255,255,0.4) inset; }
            }
          `}</style>

          {/* 카지노 캐비닛 본체 */}
          <div className="relative w-full max-w-[420px] h-full max-h-[460px] rounded-[28px] bg-gradient-to-b from-[#7a1010] via-[#5a0c0c] to-[#2a0505] border-[6px] border-double border-amber-500/80 shadow-[0_0_40px_rgba(0,0,0,0.6),0_0_25px_rgba(245,158,11,0.25)_inset] flex flex-col items-center px-3 sm:px-4 py-3 sm:py-4 gap-2 sm:gap-3">

            {/* 상단 마퀴 간판 */}
            <div className="relative w-full flex items-center justify-center">
              <div className="flex items-center gap-1 absolute left-0 top-1/2 -translate-y-1/2">
                {[0, 1, 2].map((i) => (
                  <span
                    key={`l-${i}`}
                    className="w-1.5 h-1.5 rounded-full bg-amber-300"
                    style={{ animation: `marquee-bulb 1.1s ease-in-out ${i * 0.15}s infinite` }}
                  />
                ))}
              </div>
              <div className="px-3 py-1 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 border-2 border-amber-200 text-red-900 font-black text-sm sm:text-base tracking-widest shadow-[0_0_14px_rgba(245,158,11,0.6)]">
                🎰 LUCKY 777 🎰
              </div>
              <div className="flex items-center gap-1 absolute right-0 top-1/2 -translate-y-1/2">
                {[0, 1, 2].map((i) => (
                  <span
                    key={`r-${i}`}
                    className="w-1.5 h-1.5 rounded-full bg-amber-300"
                    style={{ animation: `marquee-bulb 1.1s ease-in-out ${i * 0.15 + 0.3}s infinite` }}
                  />
                ))}
              </div>
            </div>

            {/* 릴 창 + 레버 */}
            <div className="flex items-center gap-2 sm:gap-3 flex-1 min-h-0">
              <div className="flex items-center gap-1 sm:gap-1.5 p-2 sm:p-2.5 rounded-2xl bg-[#0a0a0f] border-2 border-amber-600/70 shadow-[0_4px_16px_rgba(0,0,0,0.7)_inset]">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="w-16 h-20 sm:w-20 sm:h-24 rounded-md bg-gradient-to-b from-slate-100 via-slate-200 to-slate-400 border-2 border-slate-500 shadow-[0_2px_4px_rgba(0,0,0,0.4)_inset] flex items-center justify-center overflow-hidden"
                  >
                    <span
                      className="text-3xl sm:text-4xl"
                      style={slotSpinning ? { animation: 'slot-reel-blur 0.1s linear infinite' } : undefined}
                    >
                      {SLOT_SYMBOL_LABEL[slotReels[i]] || '🍒'}
                    </span>
                  </div>
                ))}
              </div>

              {/* 장식용 레버 (클릭해도 당겨짐) */}
              <button
                type="button"
                onClick={handleSlotPull}
                disabled={slotSpinning || !selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
                className="flex flex-col items-center gap-1 shrink-0 cursor-pointer disabled:cursor-not-allowed group"
                title="레버를 당겨 슬롯을 돌립니다"
              >
                <span
                  className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-gradient-to-br from-rose-300 via-red-500 to-red-800 border border-red-200/70 transition-transform group-active:translate-y-2"
                  style={!slotSpinning ? { animation: 'lever-glow 1.4s ease-in-out infinite' } : undefined}
                />
                <span className="w-1.5 sm:w-2 h-14 sm:h-16 rounded-full bg-gradient-to-b from-slate-300 via-slate-500 to-slate-700 shadow-inner" />
                <span className="w-6 sm:w-7 h-2.5 rounded-full bg-gradient-to-b from-slate-400 to-slate-600 -mt-1" />
              </button>
            </div>

            {/* 결과/에러 배너 */}
            <div className="min-h-[28px] flex items-center justify-center">
              {slotResult && !slotSpinning && (
                <div
                  className={`px-4 py-1.5 rounded-full font-black text-xs sm:text-sm animate-fade-in ${
                    slotResult.won
                      ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-red-900 shadow-lg shadow-amber-500/40 animate-bounce'
                      : 'bg-slate-900/80 text-slate-300 border border-slate-700'
                  }`}
                >
                  {slotResult.won ? `🎉 잭팟! +${slotResult.rewardAmount} SOL` : '꽝... 다음 기회에!'}
                </div>
              )}
              {slotError && (
                <div className="px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs font-bold">
                  {slotError}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : isCapsuleSlot(machineIndex) ? (
        <div key="stage-capsule" className="relative w-full h-full flex items-center justify-center p-3 sm:p-6">
          <style>{`
            @keyframes capsule-churn {
              0%, 100% { transform: translate(0,0) rotate(0deg); }
              25% { transform: translate(-4px, 5px) rotate(-10deg); }
              50% { transform: translate(4px, -4px) rotate(8deg); }
              75% { transform: translate(-3px, -5px) rotate(-5deg); }
            }
          `}</style>
          <div className="relative w-full max-w-[380px] h-full rounded-[2rem] bg-gradient-to-b from-slate-800 to-slate-950 border border-slate-700 p-4">
            <div className="absolute inset-x-6 top-3 h-9 rounded-xl bg-slate-900/80 border border-slate-700 flex items-center justify-center text-[11px] font-black text-rose-200 tracking-wider">
              CAPSULE TOY
            </div>
            {/* 캡슐토이 드럼 — 내부가 살짝 비치면서 캡슐이 약 90% 가득 차있음 */}
            <div className="absolute left-5 right-16 top-16 bottom-24 rounded-[1.5rem] bg-slate-900/70 border-4 border-slate-700/90 overflow-hidden backdrop-blur-[1px]">
              <div className="absolute inset-0 bg-gradient-to-b from-cyan-400/5 to-transparent" />
              {CAPSULE_FILL_DOTS.map((d, i) =>
                i === capsuleSelectedDotIndex && capsuleTravel ? null : (
                  <div
                    key={i}
                    className="absolute"
                    style={{
                      left: d.left,
                      top: d.top,
                      width: d.size,
                      height: d.size,
                      transform: 'translate(-50%, -50%)',
                      animation: capsuleSpinning ? `capsule-churn ${0.45 + (i % 3) * 0.08}s ease-in-out infinite` : undefined,
                      animationDelay: capsuleSpinning ? `${d.delay}s` : undefined,
                    }}
                  >
                    <CapsuleBall color={d.color} img={d.img} size="100%" glow={i === capsuleSelectedDotIndex} />
                  </div>
                )
              )}
              {capsuleTravel && (
                <div
                  className="absolute z-20"
                  style={{
                    left: capsuleTravel.phase === 'start' ? capsuleTravel.startLeft : '50%',
                    top: capsuleTravel.phase === 'start' ? capsuleTravel.startTop : '97%',
                    width: 40,
                    height: 40,
                    transform: `translate(-50%, -50%) rotate(${capsuleTravel.phase === 'start' ? 0 : 420}deg) scale(${capsuleTravel.phase === 'start' ? 1 : 0.55})`,
                    transition: 'left 760ms cubic-bezier(0.6,0,0.85,0.35), top 760ms cubic-bezier(0.6,0,0.85,0.35), transform 760ms ease-in',
                    opacity: capsuleTravel.phase === 'start' ? 1 : 0.15,
                  }}
                >
                  <CapsuleBall color={capsuleTravel.capsule.ring} img={capsuleTravel.capsule.img} size="100%" glow />
                </div>
              )}
              <div className="absolute left-2 bottom-1.5 text-[9px] font-bold text-slate-400/70 bg-slate-950/50 px-1.5 py-0.5 rounded">
                제로투 · 나미 · 요르 포져 + 다수의 꽝 캡슐
              </div>
            </div>

            {/* 레버 — 가챠 시작을 눌러야만 반응함 */}
            <div className="absolute right-4 top-20 bottom-24 w-12 flex flex-col items-center justify-center">
              <button
                type="button"
                onClick={handleCapsulePull}
                disabled={!capsuleReadyToPull || capsuleSpinning}
                aria-label="레버 돌리기"
                className={`w-3 h-28 rounded-full relative cursor-pointer disabled:cursor-not-allowed transition-colors ${
                  capsuleReadyToPull && !capsuleSpinning ? 'bg-rose-400 shadow-[0_0_18px_rgba(251,113,133,0.8)]' : 'bg-slate-600'
                }`}
              >
                <div
                  className={`absolute left-1/2 top-1/2 w-14 h-4 -ml-7 -mt-2 rounded-full border shadow-lg origin-center transition-transform duration-700 ${
                    capsuleReadyToPull && !capsuleSpinning
                      ? 'bg-gradient-to-r from-rose-300 to-rose-500 border-rose-200 animate-pulse'
                      : 'bg-gradient-to-r from-slate-400 to-slate-500 border-slate-300'
                  }`}
                  style={{ transform: `rotate(${capsuleSpinning ? 360 : 0}deg)` }}
                />
                <div className="absolute left-1/2 top-1/2 w-6 h-6 -ml-3 -mt-3 rounded-full bg-slate-200 border-4 border-slate-500" />
              </button>
              <div className="mt-3 text-[10px] font-black text-slate-300">LEVER</div>
            </div>

            {/* 배출구 */}
            <div className="absolute left-1/2 -translate-x-1/2 bottom-6 w-32 h-16 rounded-b-3xl rounded-t-xl bg-slate-900 border border-slate-700 flex items-end justify-center pb-2">
              <div
                className={`w-12 h-12 transition-all duration-500 ${
                  capsuleResult && !capsuleSpinning ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-4 opacity-0 scale-75'
                }`}
              >
                {capsuleResult && <CapsuleBall color={capsuleResult.capsule.ring} img={capsuleResult.capsule.img} size="100%" />}
              </div>
            </div>
          </div>

          {capsuleReadyToPull && !capsuleSpinning && !capsuleResult && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
              <div className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-500 via-fuchsia-500 to-amber-400 border-2 border-rose-100 text-white font-black text-base sm:text-xl tracking-tight shadow-[0_0_35px_rgba(244,63,94,0.85)] animate-bounce">
                🕹️ 레버를 돌려주세요!
              </div>
            </div>
          )}
          {capsuleSpinning && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
              <div className="px-5 py-2.5 rounded-2xl bg-slate-900/90 border-2 border-cyan-400/60 text-cyan-200 font-black text-sm sm:text-lg tracking-tight shadow-lg animate-pulse">
                🌀 캡슐이 섞이는 중...
              </div>
            </div>
          )}
          {capsuleResult && !capsuleSpinning && (
            <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
              <div
                className={`px-6 py-3 rounded-2xl border-2 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(16,185,129,0.6)] animate-bounce ${
                  capsuleResult.won
                    ? 'bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 border-yellow-100 text-slate-950'
                    : 'bg-slate-800/95 border-slate-600'
                }`}
              >
                {capsuleResult.won ? `🎉 ${capsuleResult.capsule.label} 당첨!` : '😢 꽝...'}
              </div>
            </div>
          )}
        </div>
      ) : (
        <React.Fragment key="stage-crane">
        <div ref={mountRef} className="w-full h-full" />

        {isMachineSuspended && !isAdmin && (
          <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
              🛠️
            </div>
            <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
              {machineIndex + 1}번 기기 운영 중단 · 점검중
            </div>
            <h3 className="text-base sm:text-lg font-black text-white">
              [{machineIndex + 1}번] {machineLabel} 점검중입니다
            </h3>
            <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
              관리자에 의해 이 가챠판만 일시 운영 중단 상태입니다. 상단 탭이나 <strong>[선택]</strong> 버튼으로 다른 정상 가챠판을 이용해주세요!
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setCameraView('front');
            setFrontTiptoeDeg(0);
          }}
          className={`absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] sm:text-[11px] font-bold backdrop-blur-sm transition-all cursor-pointer ${
            cameraView === 'front' && frontTiptoeDeg === 0
              ? 'bg-slate-900/75 border-slate-700/80 text-slate-300'
              : 'bg-emerald-950/85 border-emerald-400/60 text-emerald-200 hover:bg-emerald-900/85'
          }`}
        >
          <Camera className="w-3 h-3 text-emerald-400" />
          <span>
            {cameraView === 'front'
              ? frontTiptoeDeg > 0
                ? `까치발 +${frontTiptoeDeg}°`
                : isCraneLockedToFront
                ? '정면뷰 (조작 고정)'
                : '정면뷰'
              : cameraView === 'top'
              ? '항공뷰 · 정면복귀'
              : '우측뷰 · 정면복귀'}
          </span>
        </button>

        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
          {!isCraneLockedToFront && (
            <button
              type="button"
              onClick={() => setCameraView((prev) => (prev === 'top' ? 'front' : 'top'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] sm:text-xs font-black backdrop-blur-sm shadow-md transition-all active:scale-95 cursor-pointer ${
                cameraView === 'top'
                  ? 'bg-emerald-500/90 border-emerald-300 text-slate-950'
                  : 'bg-slate-900/80 hover:bg-slate-800/90 border-slate-600/80 text-slate-200 hover:text-emerald-300'
              }`}
            >
              {cameraView === 'top' ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>정면뷰</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>항공뷰</span>
                </>
              )}
            </button>
          )}

          {cameraView === 'front' && (
            <div className="inline-flex items-center rounded-full border border-emerald-500/50 bg-slate-900/85 backdrop-blur-sm shadow-md overflow-hidden">
              <button
                type="button"
                disabled={frontTiptoeDeg >= 45}
                onClick={() => setFrontTiptoeDeg((d) => Math.min(45, d + 15))}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[10px] sm:text-xs font-black text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>업</span>
              </button>
              <span className="px-1.5 text-[10px] sm:text-[11px] font-mono font-black text-white border-x border-slate-700/80">
                {frontTiptoeDeg}°
              </span>
              <button
                type="button"
                disabled={frontTiptoeDeg <= 0}
                onClick={() => setFrontTiptoeDeg((d) => Math.max(0, d - 15))}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[10px] sm:text-xs font-black text-amber-300 hover:bg-amber-500/20 disabled:opacity-35 cursor-pointer"
              >
                <span>다운</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {!(isMyTurn && sessionProgress && sessionProgress.total > 1) && (
          <div className="absolute top-2.5 right-2.5 z-20 hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-emerald-500/35 text-[10px] font-mono font-bold text-emerald-300 backdrop-blur-sm pointer-events-none">
            <Activity className="w-3 h-3" />
            <span>Rapier3D Rust · 120Hz</span>
          </div>
        )}

        {!isCraneLockedToFront && (
          <button
            type="button"
            onClick={() => setCameraView((prev) => (prev === 'right' ? 'front' : 'right'))}
            className={`absolute right-2 top-1/2 -translate-y-1/2 z-20 inline-flex flex-col items-center justify-center px-1.5 py-2 rounded-2xl border text-[10px] font-black backdrop-blur-sm shadow-md transition-all active:scale-95 cursor-pointer gap-0.5 ${
              cameraView === 'right'
                ? 'bg-amber-500/90 border-amber-300 text-slate-950'
                : 'bg-slate-900/80 hover:bg-slate-800/90 border-slate-600/80 text-slate-200 hover:text-amber-300'
            }`}
          >
            {cameraView === 'right' ? (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span className="leading-none">정면</span>
              </>
            ) : (
              <>
                <ChevronRight className="w-4 h-4" />
                <span className="leading-none">우측</span>
              </>
            )}
          </button>
        )}

        <div className="absolute bottom-2.5 left-2.5 pointer-events-none px-2.5 py-1 rounded-lg bg-emerald-950/85 border border-emerald-500/40 text-[10px] sm:text-xs font-bold text-emerald-300 backdrop-blur-sm">
          🎯 <strong className="text-white">{machineLabel}</strong> ({machineDifficulty}) · 통과 시{' '}
          <span className="text-amber-300 font-mono">{machineRewardSol} SOL</span> 당첨!
        </div>

        {droppedThisTurn > 0 && (
          <div className="absolute top-11 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-4 py-1.5 rounded-full bg-amber-500 text-slate-950 font-black text-xs sm:text-sm shadow-lg animate-bounce">
            {isPusherSlot(machineIndex)
              ? `🎊 밀어내기 성공!! 캡슐 ${droppedThisTurn}개 획득!`
              : isPlushSlot(machineIndex)
              ? `🎊 배출구 통과!! 인형 ${droppedThisTurn}개 획득!`
              : '🎊 통과 성공!! 피규어 획득!'}
          </div>
        )}

        {showStartPopup && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 border-2 border-emerald-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(16,185,129,0.85)] animate-bounce">
              🕹️ 가챠 시작!
            </div>
          </div>
        )}

        {showExtremeDrr && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 border-2 border-yellow-200 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(249,115,22,0.85)] animate-bounce">
              ⚡ 극한 드르륵! ⚡
            </div>
          </div>
        )}

        {showStrongGrip && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-amber-400 border-2 border-yellow-200 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_45px_rgba(217,70,239,0.9)] animate-bounce">
              💪 강력 그립! ⚡
            </div>
          </div>
        )}

        {showBalanceCatch && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 via-emerald-500 to-teal-500 border-2 border-cyan-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(16,185,129,0.85)] animate-bounce">
              ⚖️ Balance Catch!
            </div>
          </div>
        )}

        {showNearNear && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-pink-500 to-rose-500 border-2 border-pink-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(236,72,153,0.85)] animate-bounce">
              😱 아슬 아슬!
            </div>
          </div>
        )}

        {showFinishWin && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-7 py-3.5 rounded-2xl bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 border-2 border-yellow-100 text-slate-950 font-black text-2xl sm:text-4xl tracking-tight shadow-[0_0_50px_rgba(251,191,36,0.95)] animate-bounce">
              🎉 당첨!
            </div>
          </div>
        )}

        {isMyTurn && sessionProgress && sessionProgress.total > 1 && (
          <div className="absolute top-2.5 right-2.5 z-20 pointer-events-none px-3 py-1 rounded-xl bg-indigo-950/90 border border-emerald-400/50 text-xs font-black text-emerald-200 shadow-lg backdrop-blur-sm flex items-center gap-1.5">
            <span>
              🔥 연속 가챠 {sessionProgress.current} / {sessionProgress.total}회
            </span>
            {sessionProgress.bonusPlays > 0 &&
              sessionProgress.current > sessionProgress.total - sessionProgress.bonusPlays && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-black">
                  🎁 무료 보너스!
                </span>
              )}
          </div>
        )}

        {lockedByOther && !isMyTurn && (
          <div className="absolute inset-0 z-10 bg-slate-950/25 backdrop-blur-[0.6px] pointer-events-none flex items-start justify-center pt-11 sm:pt-12 px-3">
            <div className="px-4 py-2 rounded-2xl bg-slate-900/85 border border-rose-500/60 shadow-2xl text-center backdrop-blur-sm max-w-sm">
              <div className="inline-flex items-center gap-1.5 text-rose-300 text-[11px] font-black flex-wrap justify-center">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px]">
                  {spectateLiveActive ? 'LIVE 실시간 관전' : '관전 대기 중'}
                </span>
                <span className="text-white">
                  🔒 <span className="text-amber-300">{lockedByOther}</span>님 진행 중
                  {otherSessionProgress && otherSessionProgress.total > 1
                    ? ` (${otherSessionProgress.current}/${otherSessionProgress.total}회)`
                    : ''}
                </span>
              </div>
              <p className="text-[10px] text-slate-300 mt-0.5">
                {spectateLiveActive && spectatePhase && LIVE_PHASE_LABELS[spectatePhase]
                  ? `현재 동작: ${LIVE_PHASE_LABELS[spectatePhase]} · 카메라 시점 전환 가능`
                  : '실시간 조작 화면을 관전할 수 있으며, 종료 후 바로 참여 가능합니다.'}
              </p>
            </div>
          </div>
        )}
        </React.Fragment>
      )}
      </div>

      <div className="p-4 bg-gradient-to-b from-slate-900 to-slate-950 border-t border-slate-800">
        {showPachinko ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap justify-center">
                <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                  <Ticket className="w-3.5 h-3.5 text-amber-300" /> 가챠권 {selectedMemberTickets}장
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-black text-emerald-200 shrink-0">
                  🪙 쇠구슬 {pachinkoBalls}개
                </div>
                <span className="text-[11px] text-slate-400">가챠권 1장 = 구슬 10개</span>
              </div>
              <button
                type="button"
                disabled={pachinkoBuying || !selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
                onClick={handlePachinkoBuy}
                className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 hover:from-emerald-400 hover:to-emerald-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {pachinkoBuying
                  ? '🪙 구입 중...'
                  : !selectedMember
                  ? '유저를 먼저 선택하세요'
                  : !sandboxMode && selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : sandboxMode
                  ? '🪙 쇠구슬 10개 받기 (연습)'
                  : '🪙 쇠구슬 10개 구입'}
              </button>
            </div>
            {(pachinkoMsg || pachinkoError) && (
              <div className="w-full text-center">
                {pachinkoError ? (
                  <span className="text-[11px] text-rose-300 font-bold">{pachinkoError}</span>
                ) : (
                  <span className="text-[11px] text-emerald-300 font-bold">{pachinkoMsg}</span>
                )}
              </div>
            )}
          </div>
        ) : showJanken ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <span className="text-[11px] text-slate-400">1회 = 가챠권 1장 · 승리 시 가챠권 1~5장 획득</span>
            </div>
            {jankenPhase === 'cycling' ? (
              <div className="px-4 py-2 rounded-xl bg-blue-500/15 border border-blue-400/40 text-blue-200 text-xs font-black">
                🕹️ 타이밍을 맞춰 손을 누르세요!
              </div>
            ) : (
              <button
                type="button"
                disabled={!selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
                onClick={handleJankenStart}
                className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-blue-500 via-sky-400 to-blue-500 hover:from-blue-400 hover:to-blue-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {!selectedMember
                  ? '유저를 먼저 선택하세요'
                  : !sandboxMode && selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : jankenPhase === 'result'
                  ? '✊ 다시 시작'
                  : '✊ 짱켄맨 시작'}
              </button>
            )}
          </div>
        ) : showSlotMachine ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <span className="text-[11px] text-slate-400">레버 1회 = 가챠권 1장</span>
            </div>
            <button
              type="button"
              disabled={slotSpinning || !selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
              onClick={handleSlotPull}
              className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-red-500 via-amber-400 to-red-500 hover:from-red-400 hover:to-red-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {slotSpinning
                ? '🌀 돌아가는 중...'
                : !selectedMember
                ? '유저를 먼저 선택하세요'
                : !sandboxMode && selectedMemberTickets < 1
                ? '가챠권 부족'
                : '🕹️ 레버 당기기'}
            </button>
          </div>
        ) : isCapsuleSlot(machineIndex) ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
              <button
                type="button"
                disabled={capsuleSpinning}
                onClick={onPrevMachine}
                className="inline-flex items-center justify-center gap-1 px-3 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-rose-400/60 text-slate-200 hover:text-rose-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>이전 가챠</span>
              </button>
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <button
                type="button"
                disabled={capsuleSpinning}
                onClick={onNextMachine}
                className="inline-flex items-center justify-center gap-1 px-3 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-rose-400/60 text-slate-200 hover:text-rose-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <span>다음 가챠</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="grid grid-cols-3 gap-1.5 shrink-0">
                {([1, 2, 3] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCapsuleTicketsUsed(n)}
                    disabled={capsuleSpinning || capsuleReadyToPull}
                    className={`px-2.5 py-2 rounded-xl border text-[11px] font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      capsuleTicketsUsed === n
                        ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                        : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {n}장 걸기
                    <div className="text-[9px] opacity-80">({CAPSULE_WIN_RATES[n]}%)</div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={capsuleReadyToPull || capsuleSpinning || !selectedMember || selectedMemberTickets < capsuleTicketsUsed}
                onClick={handleCapsuleStart}
                className="flex-1 sm:flex-none px-5 sm:px-6 py-3 rounded-2xl bg-gradient-to-r from-rose-400 via-fuchsia-400 to-amber-400 hover:from-rose-300 hover:to-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {capsuleSpinning
                  ? '🌀 섞는 중...'
                  : capsuleReadyToPull
                  ? '🕹️ 레버를 돌려주세요!'
                  : !selectedMember
                  ? '유저를 먼저 선택하세요'
                  : selectedMemberTickets < capsuleTicketsUsed
                  ? '가챠권 부족'
                  : `🎲 가챠 시작 (${capsuleTicketsUsed}장)`}
              </button>
            </div>
            {capsuleError && <div className="w-full text-center text-[11px] text-rose-300 font-bold">{capsuleError}</div>}
          </div>
        ) : phase === 'idle' ? (
          <div className="flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="text-xs text-slate-300 text-center md:text-left space-y-0.5">
              <div>
                {sandboxMode ? (
                  <>
                    모드: <strong className="text-emerald-300">Rapier3D 무료 무한 연습실 (Port 4300)</strong>
                  </>
                ) : (
                  <>
                    선택된 플레이어: <strong className="text-amber-400">{selectedMember}</strong>{' '}
                    <span className="text-slate-400">(보유 가챠권 {selectedMemberTickets}장)</span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-emerald-300 font-bold">
                현재 가챠판 [{machineIndex + 1}/{machineCount}]:{' '}
                <span className="text-white">{machineLabel}</span> · {machineDifficulty} ·{' '}
                <span className="text-amber-300 font-mono">{machineRewardSol} SOL</span>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto justify-center">
              <button
                type="button"
                disabled={isCraneLockedToFront || isStarting}
                onClick={onPrevMachine}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-emerald-400/60 text-slate-200 hover:text-emerald-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>이전 가챠</span>
              </button>

              <button
                type="button"
                disabled={!engineReady || !canStartTurn || isStarting || isFinishing || !!lockedByOther || items.length === 0}
                onClick={() => {
                  if (cameraViewRef.current !== 'front') {
                    setCameraView('front');
                    cameraViewRef.current = 'front';
                  }
                  onStartTurnRequest?.();
                }}
                className="flex-1 md:flex-none px-5 sm:px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/25 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {!engineReady
                  ? '⚙️ 물리 엔진 준비 중...'
                  : isFinishing
                  ? '💾 위치 저장 중...'
                  : isStarting
                  ? '크레인 준비 중...'
                  : lockedByOther
                  ? `🔒 ${lockedByOther}님 진행 중...`
                  : items.length === 0
                  ? '📦 품절 (리필 대기)'
                  : selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : '🕹️ 가챠 시작!'}
              </button>

              <button
                type="button"
                disabled={isCraneLockedToFront || isStarting}
                onClick={onNextMachine}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-emerald-400/60 text-slate-200 hover:text-emerald-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <span>다음 가챠</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : isPlushSlot(machineIndex) || isPusherSlot(machineIndex) ? (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 max-w-xl mx-auto">
            <div className="grid grid-cols-3 gap-1.5 w-[198px] shrink-0 select-none">
              <div />
              <button
                type="button"
                aria-label="위(안쪽) 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('up', true);
                  playTone(420, 0.04);
                }}
                onPointerUp={() => setFreeDir('up', false)}
                onPointerLeave={() => setFreeDir('up', false)}
                onPointerCancel={() => setFreeDir('up', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-14 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.up
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowUp className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">상</span>
              </button>
              <div />

              <button
                type="button"
                aria-label="좌측 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('left', true);
                  playTone(340, 0.04);
                }}
                onPointerUp={() => setFreeDir('left', false)}
                onPointerLeave={() => setFreeDir('left', false)}
                onPointerCancel={() => setFreeDir('left', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-14 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.left
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowLeft className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">좌</span>
              </button>
              <div className="h-14 rounded-2xl bg-slate-900/90 border border-slate-800 flex items-center justify-center text-[10px] font-black text-slate-400">
                4방향
              </div>
              <button
                type="button"
                aria-label="우측 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('right', true);
                  playTone(360, 0.04);
                }}
                onPointerUp={() => setFreeDir('right', false)}
                onPointerLeave={() => setFreeDir('right', false)}
                onPointerCancel={() => setFreeDir('right', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-14 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.right
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowRight className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">우</span>
              </button>

              <div />
              <button
                type="button"
                aria-label="아래(앞쪽) 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('down', true);
                  playTone(380, 0.04);
                }}
                onPointerUp={() => setFreeDir('down', false)}
                onPointerLeave={() => setFreeDir('down', false)}
                onPointerCancel={() => setFreeDir('down', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-14 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.down
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowDown className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">하</span>
              </button>
              <div />
            </div>

            <button
              type="button"
              data-testid="plush-grab-btn"
              onClick={handlePlushGrab}
              disabled={phase !== 'free_move'}
              className={`w-full sm:w-52 py-6 px-5 rounded-3xl font-black text-base sm:text-lg flex flex-col items-center justify-center gap-1.5 border-2 select-none transition-all ${
                phase === 'free_move'
                  ? 'bg-gradient-to-b from-amber-400 via-orange-500 to-rose-500 text-slate-950 border-yellow-200 shadow-xl shadow-orange-500/35 hover:brightness-110 active:scale-95 cursor-pointer animate-pulse'
                  : 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
              }`}
            >
              <span className="text-2xl leading-none">🕹️</span>
              <span>가챠</span>
              <span className="text-[11px] font-bold opacity-85">
                {phase === 'free_move' ? '하강·집기 실행 (Space)' : '크레인 작동 중...'}
              </span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 max-w-lg mx-auto">
            <button
              type="button"
              onMouseDown={handleRightPressStart}
              onMouseUp={handleRightPressEnd}
              onMouseLeave={handleRightPressEnd}
              onTouchStart={handleRightPressStart}
              onTouchEnd={handleRightPressEnd}
              onTouchCancel={handleRightPressEnd}
              onContextMenu={(e) => e.preventDefault()}
              disabled={phase !== 'ready_right' && phase !== 'moving_right'}
              style={{ touchAction: 'none' }}
              className={`py-4 px-4 rounded-2xl font-black text-sm sm:text-base flex flex-col items-center justify-center gap-1 border-2 select-none transition-all ${
                phase === 'moving_right'
                  ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40 cursor-pointer'
                  : phase === 'ready_right'
                  ? 'bg-gradient-to-b from-emerald-500 to-teal-600 text-white border-emerald-300 shadow-lg shadow-emerald-500/25 hover:brightness-110 cursor-pointer animate-pulse'
                  : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
              }`}
            >
              <ArrowRight className="w-6 h-6 stroke-[3]" />
              <span>1. 우(→) 이동</span>
              <span className="text-[10px] font-medium opacity-85">
                {phase === 'moving_right' ? '손 떼면 정지!' : phase === 'ready_right' ? '꾹 누르고 있기 (→)' : '완료'}
              </span>
            </button>

            <button
              type="button"
              onMouseDown={handleUpPressStart}
              onMouseUp={handleUpPressEnd}
              onMouseLeave={handleUpPressEnd}
              onTouchStart={handleUpPressStart}
              onTouchEnd={handleUpPressEnd}
              onTouchCancel={handleUpPressEnd}
              onContextMenu={(e) => e.preventDefault()}
              disabled={phase !== 'ready_up' && phase !== 'moving_up'}
              style={{ touchAction: 'none' }}
              className={`py-4 px-4 rounded-2xl font-black text-sm sm:text-base flex flex-col items-center justify-center gap-1 border-2 select-none transition-all ${
                phase === 'moving_up'
                  ? 'bg-amber-400 text-slate-950 border-white scale-95 shadow-lg shadow-amber-500/40 cursor-pointer'
                  : phase === 'ready_up'
                  ? 'bg-gradient-to-b from-amber-500 to-orange-600 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/25 hover:brightness-110 cursor-pointer animate-pulse'
                  : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
              }`}
            >
              <ArrowUp className="w-6 h-6 stroke-[3]" />
              <span>2. 안쪽(↑) 이동</span>
              <span className="text-[10px] font-medium opacity-85">
                {phase === 'moving_up'
                  ? '손 떼면 하강!'
                  : phase === 'ready_up'
                  ? '꾹 누르고 있기 (↑)'
                  : phase === 'ready_right' || phase === 'moving_right'
                  ? '1단계 먼저'
                  : '작동 중'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>

      {isMachinePickerOpen && (() => {
        const pickerItems =
          pickerCategory === 'all'
            ? machineSummaries
            : machineSummaries.filter((m) => getMachineCategory(m.index) === pickerCategory);
        return (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setIsMachinePickerOpen(false)}
        >
          <div
            className="bg-slate-900 border border-emerald-500/40 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm sm:text-base font-black text-white">가챠판 상품 선택 ({pickerItems.length}종)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMachinePickerOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { key: 'all' as const, label: '전체' },
                    { key: 'figure' as const, label: '📦 피규어' },
                    { key: 'plush' as const, label: '🧸 인형' },
                    { key: 'pusher' as const, label: '⚡ 밀판' },
                    { key: 'capsule' as const, label: '🎲 캡슐' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setPickerCategory(t.key)}
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer ${
                      pickerCategory === t.key
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 sm:p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {pickerItems.map((ms) => {
                const spec = PRIZE_SPECS[ms.index];
                const isActive = ms.index === machineIndex;
                const rewardSol = getBoxRewardAmount(ms.index);
                return (
                  <button
                    key={ms.index}
                    type="button"
                    onClick={() => {
                      onSelectMachine?.(ms.index);
                      setIsMachinePickerOpen(false);
                    }}
                    className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      isActive
                        ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400/50 shadow-md'
                        : ms.hasStock
                        ? 'bg-slate-950/85 hover:bg-slate-800/90 border-slate-800 hover:border-slate-600'
                        : 'bg-slate-950/50 hover:bg-slate-900/70 border-slate-800/70 opacity-65'
                    }`}
                  >
                    {spec?.isCapsule ? (
                      <CapsuleTrioThumb className="w-11 h-11" />
                    ) : (
                      spec?.imgSrc && (
                        <img
                          src={spec.imgSrc}
                          alt={ms.shortName}
                          className="w-11 h-11 rounded-xl object-cover bg-slate-900 border border-slate-700/80 shrink-0"
                        />
                      )
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1">
                        <span className={`text-xs font-black truncate ${isActive ? 'text-emerald-200' : 'text-white'}`}>
                          {ms.shortName}
                        </span>
                      </div>
                      <div className="text-[10px] text-amber-300 font-mono font-bold">
                        🪙 {rewardSol} SOL
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {ms.suspended ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                            🛠️ 점검중
                          </span>
                        ) : ms.lockedBy ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-bold">
                            🔥 {ms.lockedBy}
                          </span>
                        ) : ms.hasStock ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-bold">
                            ● 플레이 가능
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-rose-400 text-[9px] font-bold">
                            품절
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        );
      })()}

      {isSpectatePickerOpen && (() => {
        const liveList = machineSummaries.filter((m) => Boolean(m.lockedBy) && !m.suspended);
        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
            onClick={() => setIsSpectatePickerOpen(false)}
          >
            <div
              className="bg-slate-900 border border-rose-500/45 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-rose-400 animate-pulse" />
                  <h3 className="text-sm sm:text-base font-black text-white">
                    실시간 관전 선택 ({liveList.length}개 진행 중)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSpectatePickerOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-3 sm:p-4 overflow-y-auto space-y-2">
                {liveList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    현재 진행 중인 가챠가 없습니다.
                  </p>
                ) : (
                  liveList.map((ms) => {
                    const spec = PRIZE_SPECS[ms.index];
                    return (
                      <button
                        key={ms.index}
                        type="button"
                        onClick={() => {
                          onSelectMachine?.(ms.index);
                          setIsSpectatePickerOpen(false);
                        }}
                        className="w-full p-3 rounded-2xl bg-slate-950/90 hover:bg-slate-800/90 border border-rose-500/35 hover:border-rose-400 text-left flex items-center gap-3 cursor-pointer transition-all"
                      >
                        {spec?.isCapsule ? (
                          <CapsuleTrioThumb className="w-11 h-11" />
                        ) : (
                          spec?.imgSrc && (
                            <img
                              src={spec.imgSrc}
                              alt={ms.shortName}
                              className="w-11 h-11 rounded-xl object-cover bg-slate-900 border border-slate-700 shrink-0"
                            />
                          )
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-black text-white truncate">
                            {ms.shortName}
                          </div>
                          <div className="text-[11px] text-rose-300 font-bold flex items-center gap-1 mt-0.5">
                            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                            <span>{ms.lockedBy}님 가챠 진행 중 · 클릭하여 관전</span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
