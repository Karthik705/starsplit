import React from "react";
import {
  AbsoluteFill,
  Composition,
  Easing,
  interpolate,
  random,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { loadFont as loadDisplay } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as loadBody } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";

const { fontFamily: DISPLAY } = loadDisplay("normal", { weights: ["500", "700"], subsets: ["latin"] });
const { fontFamily: BODY } = loadBody("normal", { weights: ["400", "600"], subsets: ["latin"] });
const { fontFamily: MONO } = loadMono("normal", { weights: ["500"], subsets: ["latin"] });

const FPS = 30;
const DURATION = 540; // 18 s

// The Goa Trip demo: the same five people and debts as the app's demo group.
type Person = { id: number; name: string; color: string; tangled: [number, number]; untangled: [number, number] };
const CX = 960, CY = 650, R = 255;
const ring = (i: number): [number, number] => {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  return [CX + R * Math.cos(a), CY + R * Math.sin(a)];
};
const PEOPLE: Person[] = [
  { id: 1, name: "Aarav", color: "#7c8cff", tangled: ring(0), untangled: [1540, 650] },
  { id: 2, name: "Meera", color: "#ffb547", tangled: ring(1), untangled: [1110, 650] },
  { id: 3, name: "Rohan", color: "#3ee08f", tangled: ring(2), untangled: [800, 480] },
  { id: 4, name: "Isha", color: "#ff6b81", tangled: ring(3), untangled: [470, 650] },
  { id: 5, name: "Kabir", color: "#b18cff", tangled: ring(4), untangled: [800, 820] },
];
const RAW = [
  [4, 1, 300], [2, 4, 3600], [3, 4, 3000], [5, 4, 4200], [5, 3, 600], [2, 1, 3300], [3, 1, 3300],
] as const;
const PLAN = [
  [3, 4, 5700], [5, 4, 4800], [2, 1, 6900],
] as const;
const CIRCLES = [
  { ids: [3, 4, 5], center: [660, 650], r: 255, color: "#45d6f5", label: "CIRCLE 1" },
  { ids: [1, 2], center: [1325, 650], r: 255, color: "#ff7ac6", label: "CIRCLE 2" },
];

const inr = (rupees: number) => "₹" + rupees.toLocaleString("en-IN");
const ease = Easing.bezier(0.22, 1, 0.36, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Timeline (frames)
const T = {
  introOut: 95,
  starsIn: 85,
  rawIn: 120,
  untangle: 255,
  payIn: 300,
  sceneOut: 400,
  features: 395,
  outro: 470,
};

// ---------------------------------------------------------------------------

const Starfield: React.FC = () => {
  const frame = useCurrentFrame();
  const stars = React.useMemo(
    () =>
      new Array(260).fill(0).map((_, i) => ({
        x: random(`x${i}`) * 1920,
        y: random(`y${i}`) * 1080,
        z: random(`z${i}`),
        p: random(`p${i}`) * Math.PI * 2,
      })),
    [],
  );
  // a hyperspace stretch when the debts untangle
  const warp = interpolate(frame, [T.untangle - 10, T.untangle + 8, T.untangle + 30], [0, 1, 0], clamp);
  return (
    <AbsoluteFill
      style={{
        background:
          "radial-gradient(ellipse at 20% 15%, rgba(109,74,255,0.35), transparent 50%), radial-gradient(ellipse at 85% 80%, rgba(69,214,245,0.18), transparent 50%), radial-gradient(ellipse at 60% 110%, rgba(255,79,163,0.2), transparent 50%), #03040b",
      }}
    >
      <svg width={1920} height={1080}>
        {stars.map((s, i) => {
          const drift = (frame * (0.15 + s.z * 0.6)) % 1920;
          const x = (s.x - drift + 1920) % 1920;
          const tw = 0.35 + 0.65 * Math.abs(Math.sin(frame / 22 + s.p));
          const len = warp * (8 + s.z * 120);
          return (
            <line
              key={i}
              x1={x}
              y1={s.y}
              x2={x + len + 0.01}
              y2={s.y}
              stroke="#fff"
              strokeWidth={0.6 + s.z * 1.8}
              strokeLinecap="round"
              opacity={tw * (0.25 + s.z * 0.75)}
            />
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

const Kicker: React.FC<{ children: React.ReactNode; color?: string }> = ({ children, color = "#9aa3d9" }) => (
  <div style={{ fontFamily: MONO, fontSize: 30, letterSpacing: "0.3em", color, textTransform: "uppercase" }}>{children}</div>
);

const aurora = {
  background: "linear-gradient(100deg, #8b7bff, #45d6f5 50%, #ff7ac6)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
} as const;

// ---------------------------------------------------------------------------

const Intro: React.FC = () => {
  const frame = useCurrentFrame();
  const lines = ["Five friends.", "One trip.", "Eight shared bills."];
  const out = interpolate(frame, [T.introOut - 20, T.introOut], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: out, filter: `blur(${(1 - out) * 12}px)` }}>
      {lines.map((l, i) => {
        const t = interpolate(frame, [8 + i * 16, 30 + i * 16], [0, 1], { ...clamp, easing: ease });
        return (
          <div
            key={l}
            style={{
              fontFamily: DISPLAY,
              fontWeight: 700,
              fontSize: 128,
              lineHeight: 1.1,
              letterSpacing: "-0.04em",
              color: "#eef0ff",
              opacity: t,
              transform: `translateY(${(1 - t) * 40}px)`,
              filter: `blur(${(1 - t) * 10}px)`,
              ...(i === 2 ? aurora : {}),
            }}
          >
            {l}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Constellation: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const move = interpolate(frame, [T.untangle, T.untangle + 40], [0, 1], { ...clamp, easing: ease });
  const rawFade = interpolate(frame, [T.untangle - 12, T.untangle + 10], [1, 0], clamp);
  const sceneOut = interpolate(frame, [T.sceneOut - 10, T.sceneOut + 12], [1, 0], clamp);
  const pos = (id: number): [number, number] => {
    const p = PEOPLE.find((x) => x.id === id)!;
    return [p.tangled[0] + (p.untangled[0] - p.tangled[0]) * move, p.tangled[1] + (p.untangled[1] - p.tangled[1]) * move];
  };

  const headline = frame < T.untangle - 5;
  const headIn = headline
    ? interpolate(frame, [T.rawIn, T.rawIn + 20], [0, 1], clamp) * interpolate(frame, [T.untangle - 20, T.untangle - 5], [1, 0], clamp)
    : interpolate(frame, [T.payIn + 10, T.payIn + 30], [0, 1], clamp);
  const iouCount = Math.round(interpolate(frame, [T.rawIn, T.rawIn + 60], [0, 7], clamp));

  return (
    <AbsoluteFill style={{ opacity: sceneOut, transform: `scale(${1 + (1 - sceneOut) * 0.08})` }}>
      {/* headline */}
      <div style={{ position: "absolute", top: 90, width: "100%", textAlign: "center", opacity: headIn }}>
        {headline ? (
          <>
            <Kicker>Who owes whom</Kicker>
            <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 96, letterSpacing: "-0.04em", color: "#eef0ff", marginTop: 10 }}>
              <span style={{ color: "#ff6b81" }}>{iouCount}</span> IOUs. A tangled sky.
            </div>
          </>
        ) : (
          <>
            <Kicker color="#45d6f5">Exact subset search · not greedy</Kicker>
            <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 96, letterSpacing: "-0.04em", color: "#eef0ff", marginTop: 10 }}>
              <span style={aurora}>3 payments.</span> Provably the fewest.
            </div>
          </>
        )}
      </div>

      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        <defs>
          <filter id="glow" filterUnits="userSpaceOnUse" x={-2500} y={-2500} width={6000} height={6000}>
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* circle halos */}
        {CIRCLES.map((c, i) => {
          const t = interpolate(frame, [T.untangle + 25 + i * 8, T.untangle + 55 + i * 8], [0, 1], { ...clamp, easing: ease });
          return (
            <g key={c.label} opacity={t}>
              <circle cx={c.center[0]} cy={c.center[1]} r={c.r * (0.85 + 0.15 * t)} fill={c.color} fillOpacity={0.05} stroke={c.color} strokeOpacity={0.45} strokeWidth={2} strokeDasharray="6 10" />
              <text x={c.center[0]} y={c.center[1] + c.r + 36} fill={c.color} fontFamily={MONO} fontSize={24} letterSpacing="0.3em" textAnchor="middle">
                {c.label}
              </text>
            </g>
          );
        })}

        {/* tangled IOUs */}
        {RAW.map(([from, to], i) => {
          const [x1, y1] = pos(from), [x2, y2] = pos(to);
          const t = interpolate(frame, [T.rawIn + i * 8, T.rawIn + i * 8 + 22], [0, 1], { ...clamp, easing: ease });
          const color = PEOPLE.find((p) => p.id === from)!.color;
          const comet = (frame / 40 + i * 0.17) % 1;
          return (
            <g key={i} opacity={rawFade}>
              <line x1={x1} y1={y1} x2={x1 + (x2 - x1) * t} y2={y1 + (y2 - y1) * t} stroke={color} strokeWidth={3} strokeOpacity={0.6} />
              {t >= 1 && <circle cx={x1 + (x2 - x1) * comet} cy={y1 + (y2 - y1) * comet} r={6} fill={color} filter="url(#glow)" />}
            </g>
          );
        })}

        {/* the exact plan */}
        {PLAN.map(([from, to, amt], i) => {
          const [x1, y1] = pos(from), [x2, y2] = pos(to);
          const start = T.payIn + i * 14;
          const t = interpolate(frame, [start, start + 26], [0, 1], { ...clamp, easing: ease });
          if (t <= 0) return null;
          const shrink = 52; // stop short of the star
          const len = Math.hypot(x2 - x1, y2 - y1);
          const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
          const sx = x1 + ux * shrink, sy = y1 + uy * shrink;
          const ex = x2 - ux * (shrink + 6), ey = y2 - uy * (shrink + 6);
          const hx = sx + (ex - sx) * t, hy = sy + (ey - sy) * t;
          const ang = (Math.atan2(uy, ux) * 180) / Math.PI;
          // put the amount beside the arrow, on the side away from its circle's centre
          const circle = CIRCLES.find((c) => c.ids.includes(from))!;
          let nx = -uy, ny = ux;
          const cx0 = (sx + ex) / 2, cy0 = (sy + ey) / 2;
          if (nx * (cx0 - circle.center[0]) + ny * (cy0 - circle.center[1]) < 0) { nx = -nx; ny = -ny; }
          if (Math.abs(ny) > 0.95) ny = ny > 0 ? 1 : -1;
          const mx = cx0 + nx * 70, my = cy0 + ny * 50 + 36;
          const label = interpolate(frame, [start + 18, start + 30], [0, 1], clamp);
          return (
            <g key={i}>
              <line x1={sx} y1={sy} x2={hx} y2={hy} stroke="#45d6f5" strokeWidth={5} strokeLinecap="round" filter="url(#glow)" />
              <polygon points="0,-11 20,0 0,11" fill="#45d6f5" transform={`translate(${hx},${hy}) rotate(${ang})`} opacity={t} filter="url(#glow)" />
              <g opacity={label} transform={`translate(${mx},${my - 36})`}>
                <rect x={-92} y={-30} width={184} height={56} rx={28} fill="rgba(8,10,28,0.92)" stroke="rgba(170,180,255,0.45)" strokeWidth={2} />
                <text y={10} textAnchor="middle" fill="#fff" fontFamily={BODY} fontWeight={600} fontSize={30}>
                  {inr(amt)}
                </text>
              </g>
            </g>
          );
        })}

        {/* stars */}
        {PEOPLE.map((p, i) => {
          const s = spring({ frame: frame - T.starsIn - i * 5, fps, config: { damping: 12, mass: 0.7 } });
          const [x, y] = pos(p.id);
          const breathe = 1 + 0.12 * Math.sin(frame / 14 + i);
          return (
            <g key={p.id} transform={`translate(${x},${y}) scale(${s})`}>
              <circle r={70 * breathe} fill={p.color} opacity={0.12} />
              <circle r={44} fill={p.color} opacity={0.25} />
              <circle r={34} fill={p.color} filter="url(#glow)" />
              <text y={12} textAnchor="middle" fill="#fff" fontFamily={BODY} fontWeight={600} fontSize={32}>
                {p.name[0]}
              </text>
              <text y={86} textAnchor="middle" fill="#c9cfff" fontFamily={BODY} fontWeight={600} fontSize={28}>
                {p.name}
              </text>
            </g>
          );
        })}
      </svg>

      {/* greedy comparison */}
      <div
        style={{
          position: "absolute",
          bottom: 44,
          width: "100%",
          textAlign: "center",
          fontFamily: BODY,
          fontSize: 38,
          color: "#9aa3d9",
          opacity: interpolate(frame, [T.payIn + 50, T.payIn + 70], [0, 1], clamp),
        }}
      >
        Greedy settle-up, like most apps: <b style={{ color: "#ff6b81" }}>4 payments</b>. Two circles settle on their own.
      </div>
    </AbsoluteFill>
  );
};

const FEATURES = [
  ["🧾", "Snap a bill", "split by who ate what"],
  ["💬", "Type it like a text", "Gemini fills the form"],
  ["⚖️", "Who pays next", "stay square as you go"],
  ["📈", "Budget forecast", "with an 80% range"],
  ["📱", "UPI in one scan", "amount already filled"],
  ["💱", "Any currency", "ECB rates, to the paisa"],
];

const Features: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const out = interpolate(frame, [T.outro - T.features - 12, T.outro - T.features + 4], [1, 0], clamp);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: out }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 480px)", gap: 28 }}>
        {FEATURES.map(([ico, title, sub], i) => {
          const s = spring({ frame: frame - 8 - i * 4, fps, config: { damping: 14 } });
          return (
            <div
              key={title}
              style={{
                padding: "34px 36px",
                borderRadius: 32,
                background: "linear-gradient(160deg, rgba(40,44,90,0.75), rgba(12,14,34,0.75))",
                boxShadow: "inset 0 0 0 2px rgba(170,180,255,0.22), 0 30px 80px -30px rgba(124,140,255,0.6)",
                opacity: s,
                transform: `translateY(${(1 - s) * 60}px) scale(${0.9 + 0.1 * s})`,
              }}
            >
              <div style={{ fontSize: 52 }}>{ico}</div>
              <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 48, color: "#eef0ff", marginTop: 12, letterSpacing: "-0.02em" }}>{title}</div>
              <div style={{ fontFamily: BODY, fontSize: 32, color: "#9aa3d9", marginTop: 6 }}>{sub}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - 4, fps, config: { damping: 13 } });
  const t = interpolate(frame, [16, 36], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", gap: 30 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 30, transform: `scale(${s})` }}>
        <div
          style={{
            width: 130,
            height: 130,
            borderRadius: 36,
            background: "linear-gradient(135deg, #8b7bff, #45d6f5 55%, #ff7ac6)",
            display: "grid",
            placeItems: "center",
            fontSize: 76,
            color: "#fff",
            boxShadow: "0 0 90px rgba(124,140,255,0.8)",
            filter: `hue-rotate(${frame * 2}deg)`,
          }}
        >
          ✦
        </div>
        <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 150, letterSpacing: "-0.05em", color: "#eef0ff" }}>Starsplit</div>
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 500, fontSize: 64, opacity: t, transform: `translateY(${(1 - t) * 20}px)`, color: "#c9cfff" }}>
        Split the bill. <span style={aurora}>Untangle the debts.</span>
      </div>
    </AbsoluteFill>
  );
};

export const Promo: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#03040b" }}>
    <Starfield />
    <Sequence durationInFrames={T.introOut}>
      <Intro />
    </Sequence>
    <Sequence durationInFrames={T.sceneOut + 14}>
      <Constellation />
    </Sequence>
    <Sequence from={T.features} durationInFrames={T.outro - T.features + 6}>
      <Features />
    </Sequence>
    <Sequence from={T.outro}>
      <Outro />
    </Sequence>
  </AbsoluteFill>
);

export const MyComposition = () => (
  <Composition id="StarsplitPromo" component={Promo} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} />
);
