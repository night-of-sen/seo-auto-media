import React from 'react';
import { useCurrentFrame, useVideoConfig, spring } from 'remotion';

/**
 * Word-Level Kinetic Captions (CapCut / OpusClip style)
 * - Groups Edge-TTS WordBoundary words into crisp 3-4 word chunks
 * - Highlights the currently spoken word in the site's accent color with a spring pop
 * - Positioned in the Shorts/TikTok/Browser safe lower-middle zone (never covered by controls!)
 */
export const KineticCaptions = ({ words = [], accentColor = '#38bdf8', isLandscape = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const nowSec = frame / fps;

  if (!Array.isArray(words) || words.length === 0) return null;

  // Group words into 3-word (portrait) or 5-word (landscape) chunks
  const chunkSize = isLandscape ? 5 : 3;
  const chunks = [];
  for (let i = 0; i < words.length; i += chunkSize) {
    const slice = words.slice(i, i + chunkSize);
    chunks.push({
      startSec: slice[0].startSec,
      endSec: slice[slice.length - 1].endSec + 0.35,
      items: slice,
    });
  }

  const activeChunk = chunks.find((c) => nowSec >= c.startSec - 0.05 && nowSec <= c.endSec);
  if (!activeChunk) return null;

  const chunkStartFrame = Math.max(0, Math.floor(activeChunk.startSec * fps));
  const enterScale = spring({
    frame: Math.max(0, frame - chunkStartFrame),
    fps,
    config: { damping: 14, stiffness: 220, mass: 0.6 },
  });

  return (
    <div
      style={{
        position: 'absolute',
        left: isLandscape ? 140 : 54,
        right: isLandscape ? 140 : 54,
        bottom: isLandscape ? 92 : 230,
        display: 'flex',
        justifyContent: 'center',
        zIndex: 40,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          transform: `scale(${0.92 + enterScale * 0.08})`,
          background: 'rgba(6, 10, 22, 0.84)',
          border: `2px solid ${accentColor}55`,
          boxShadow: `0 16px 40px rgba(0,0,0,0.55), 0 0 24px ${accentColor}28`,
          borderRadius: 22,
          padding: isLandscape ? '16px 32px' : '18px 28px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: isLandscape ? 14 : 12,
          maxWidth: '100%',
        }}
      >
        {activeChunk.items.map((w, idx) => {
          const isCurrent = nowSec >= w.startSec - 0.04 && nowSec <= w.endSec + 0.08;
          return (
            <span
              key={`${w.startSec}-${idx}`}
              style={{
                fontFamily: '"DejaVu Sans", system-ui, -apple-system, sans-serif',
                fontSize: isLandscape ? 44 : 46,
                fontWeight: 900,
                letterSpacing: '-0.01em',
                lineHeight: 1.15,
                color: isCurrent ? accentColor : '#f8fafc',
                transform: isCurrent ? 'scale(1.08)' : 'scale(1)',
                textShadow: isCurrent
                  ? `0 0 18px ${accentColor}88, 0 3px 8px rgba(0,0,0,0.8)`
                  : '0 3px 8px rgba(0,0,0,0.85)',
                transition: 'color 60ms linear',
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
