import React, { useEffect, useState } from 'react';

interface ChrisCameoProps {
  runId: number;
  onDone: () => void;
}

const GREETINGS = [
  'Hi! 👋',
  'Hey there! Ready to build? 🧱',
  'Hi! Love you! ❤️',
  'Room for one more set? 😄',
];

export const ChrisCameo: React.FC<ChrisCameoProps> = ({ runId, onDone }) => {
  const [phase, setPhase] = useState<'walk-in' | 'wave' | 'walk-out'>('walk-in');
  const greeting = GREETINGS[(runId - 1) % GREETINGS.length];

  useEffect(() => {
    setPhase('walk-in');
    const tWave = window.setTimeout(() => setPhase('wave'), 1850);
    const tOut = window.setTimeout(() => setPhase('walk-out'), 4350);
    const tEnd = window.setTimeout(() => onDone(), 6250);
    return () => {
      window.clearTimeout(tWave);
      window.clearTimeout(tOut);
      window.clearTimeout(tEnd);
    };
  }, [runId, onDone]);

  const isWalking = phase === 'walk-in' || phase === 'walk-out';
  const isWaving = phase === 'wave';

  return (
    <div className="chris-stage" aria-live="polite" role="status">
      <div className={`chris-actor phase-${phase}`}>
        {/* Speech Bubble */}
        <div className={`chris-bubble ${isWaving ? 'visible' : ''}`}>
          <span>{greeting}</span>
        </div>

        {/* Little floating sparkles/hearts while waving */}
        {isWaving && (
          <div className="chris-sparkles" aria-hidden="true">
            <span className="spark s1">✦</span>
            <span className="spark s2">♥</span>
            <span className="spark s3">✦</span>
          </div>
        )}

        {/* Ground Shadow */}
        <div className={`chris-shadow ${isWalking ? 'walking' : ''}`} />

        {/* Articulated LEGO-style Chris Character SVG */}
        <div className={`chris-body-flip ${phase === 'walk-out' ? 'facing-left' : ''}`}>
          <svg
            viewBox="0 0 120 170"
            width="108"
            height="153"
            className={`chris-svg ${isWalking ? 'walking' : ''} ${isWaving ? 'waving' : ''}`}
            aria-label="Animated Chris waving hello"
          >
            {/* === LEGS (Blue jeans + brown work boots) === */}
            <g className="chris-leg-back">
              <rect x="43" y="114" width="14" height="34" rx="4" fill="#2c4a70" stroke="#1b2d45" strokeWidth="1.6" />
              <path d="M41 144 h18 v10 a4 4 0 0 1 -4 4 h-12 a2 2 0 0 1 -2 -2 z" fill="#5c3a21" stroke="#3b2312" strokeWidth="1.5" />
              <rect x="41" y="154" width="18" height="3.5" rx="1.5" fill="#27272a" />
            </g>
            <g className="chris-leg-front">
              <rect x="61" y="114" width="14" height="34" rx="4" fill="#355987" stroke="#1b2d45" strokeWidth="1.6" />
              <path d="M59 144 h18 v10 a4 4 0 0 1 -4 4 h-12 a2 2 0 0 1 -2 -2 z" fill="#6b4426" stroke="#3b2312" strokeWidth="1.5" />
              <rect x="59" y="154" width="18" height="3.5" rx="1.5" fill="#27272a" />
            </g>
            {/* Belt / Hip block */}
            <rect x="41" y="109" width="36" height="8" rx="2.5" fill="#263f61" stroke="#1b2d45" strokeWidth="1.5" />
            <rect x="55" y="110.5" width="8" height="5" rx="1" fill="#d4d4d8" />

            {/* === LEFT ARM (Non-waving side, grey tee sleeve) === */}
            <g className="chris-arm-left">
              <path
                d="M36 74 C27 77 25 90 27 104"
                fill="none"
                stroke="#9ca3af"
                strokeWidth="11"
                strokeLinecap="round"
              />
              <path
                d="M36 74 C27 77 25 90 27 104"
                fill="none"
                stroke="#6b7280"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              {/* Forearm & LEGO C-hand */}
              <circle cx="27" cy="107" r="5" fill="#efb89b" stroke="#c88d70" strokeWidth="1.2" />
              <path
                d="M22 108 a6 6 0 1 0 10 0"
                fill="none"
                stroke="#efb89b"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </g>

            {/* === TORSO (Heather Grey T-shirt + Neon Hi-Vis Safety Vest) === */}
            <g className="chris-torso">
              {/* Base Grey T-Shirt */}
              <path
                d="M41 68 L77 68 L81 111 L37 111 Z"
                fill="#9ea4ad"
                stroke="#525861"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              {/* T-shirt neckline */}
              <path d="M50 68 Q59 76 68 68" fill="none" stroke="#6b7280" strokeWidth="2" />

              {/* Neon Hi-Vis Yellow-Green Safety Vest (Left & Right panels open at V-neck) */}
              <path
                d="M41 68 L51 68 L57 90 L57 111 L37 111 Z"
                fill="#d4e639"
                stroke="#8fa118"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <path
                d="M77 68 L67 68 L61 90 L61 111 L81 111 Z"
                fill="#d4e639"
                stroke="#8fa118"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />

              {/* Orange & Silver Reflective Vertical Stripes */}
              <rect x="42" y="69" width="7" height="41" fill="#f97316" rx="1" />
              <rect x="44" y="69" width="3" height="41" fill="#e5e7eb" />

              <rect x="69" y="69" width="7" height="41" fill="#f97316" rx="1" />
              <rect x="71" y="69" width="3" height="41" fill="#e5e7eb" />

              {/* Horizontal reflective band */}
              <rect x="38" y="96" width="19" height="4.5" fill="#e5e7eb" opacity="0.9" />
              <rect x="61" y="96" width="19" height="4.5" fill="#e5e7eb" opacity="0.9" />

              {/* Clipped "Contractor" ID Badge & Pen on right vest pocket (just like his photo!) */}
              <rect x="68.5" y="83" width="11" height="14" rx="1.8" fill="#ffffff" stroke="#18181b" strokeWidth="1.3" />
              <rect x="69.5" y="84.2" width="9" height="2.6" fill="#d4e639" />
              <circle cx="74" cy="90.5" r="2.1" fill="#9ca3af" />
              <path d="M71 95 Q74 92.5 77 95" fill="#6b7280" />
              {/* Black pen clipped beside badge */}
              <rect x="65.8" y="88" width="2" height="10" rx="0.8" fill="#18181b" />
            </g>

            {/* === RIGHT ARM (Waves enthusiastically!) === */}
            <g className="chris-arm-right">
              <path
                d="M82 74 C91 77 93 90 91 104"
                fill="none"
                stroke="#9ca3af"
                strokeWidth="11"
                strokeLinecap="round"
              />
              <path
                d="M82 74 C91 77 93 90 91 104"
                fill="none"
                stroke="#6b7280"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              {/* Forearm & LEGO C-hand */}
              <circle cx="91" cy="107" r="5" fill="#efb89b" stroke="#c88d70" strokeWidth="1.2" />
              <path
                d="M86 108 a6 6 0 1 0 10 0"
                fill="none"
                stroke="#efb89b"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </g>

            {/* === HEAD (Warm likeness of Chris: swept dark-brown quiff + full auburn-brown beard) === */}
            <g className="chris-head">
              {/* Neck */}
              <rect x="53" y="61" width="12" height="9" rx="3" fill="#e5a787" />

              {/* Ears */}
              <ellipse cx="37.5" cy="46" rx="3.4" ry="5.5" fill="#eba98a" stroke="#c88d70" strokeWidth="1.2" />
              <ellipse cx="80.5" cy="46" rx="3.4" ry="5.5" fill="#eba98a" stroke="#c88d70" strokeWidth="1.2" />

              {/* Head cylinder/rounded minifigure shape */}
              <rect
                x="39"
                y="24"
                width="40"
                height="40"
                rx="14"
                fill="#f2bfa3"
                stroke="#c98e70"
                strokeWidth="1.5"
              />

              {/* Subtle warm cheek glow */}
              <ellipse cx="47" cy="48.5" rx="3.5" ry="2" fill="#e88a78" opacity="0.32" />
              <ellipse cx="71" cy="48.5" rx="3.5" ry="2" fill="#e88a78" opacity="0.32" />

              {/* Full Auburn / Reddish-Brown Beard & Mustache */}
              <path
                d="M38.5 46 C38 56 44 67.5 59 68 C74 67.5 80 56 79.5 46 C77.5 49 75 51.5 72 52 C68.5 50.5 64 49.5 59 49.5 C54 49.5 49.5 50.5 46 52 C43 51.5 40.5 49 38.5 46 Z"
                fill="#854829"
                stroke="#5e3018"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
              {/* Beard texture highlights */}
              <path
                d="M45 58 Q59 65 73 58"
                fill="none"
                stroke="#9e5936"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0.7"
              />
              {/* Mustache & Friendly Smile */}
              <path
                d="M50 53.5 Q59 50.8 68 53.5"
                fill="none"
                stroke="#6b371c"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <path
                d="M53.5 56.5 Q59 60.5 64.5 56.5"
                fill="none"
                stroke="#f5cfc0"
                strokeWidth="2.2"
                strokeLinecap="round"
              />

              {/* Expressive Eyebrows */}
              <path d="M46 37.5 Q50.5 35.5 55 37.2" fill="none" stroke="#5a3822" strokeWidth="2.3" strokeLinecap="round" />
              <path d="M63 37.2 Q67.5 35.5 72 37.5" fill="none" stroke="#5a3822" strokeWidth="2.3" strokeLinecap="round" />

              {/* Friendly Hazel/Brown Eyes (with subtle blink) */}
              <g className="chris-eyes">
                <circle cx="50.5" cy="42.5" r="2.7" fill="#2d1e15" />
                <circle cx="51.4" cy="41.6" r="0.9" fill="#ffffff" />
                <circle cx="67.5" cy="42.5" r="2.7" fill="#2d1e15" />
                <circle cx="68.4" cy="41.6" r="0.9" fill="#ffffff" />
              </g>

              {/* Nose */}
              <path d="M58 44.5 Q60 47.5 57.5 48.5" fill="none" stroke="#c88d70" strokeWidth="1.5" strokeLinecap="round" />

              {/* Dark Brown Swooped Hair / Quiff (short sides, fuller swept top) */}
              <path
                d="M38.5 37 C37.5 29 40 20 48 16.5 C46 13.5 52 10.5 61 12 C69 13 76 17.5 79 25 C80.5 29 80.5 34 79.5 38 C77.5 34 76 29 73 27 C67 24 58 24 49 26.5 C44 28 41 32 38.5 37 Z"
                fill="#3d271a"
                stroke="#26170e"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              {/* Hair swoop highlight */}
              <path
                d="M47 19.5 Q58 15 70 20"
                fill="none"
                stroke="#5c3d2a"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity="0.75"
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
};
