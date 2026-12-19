import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig, spring } from 'remotion';

/**
 * Sentence-Aware Word-Level Kinetic Captions (v3 — Shorts / Reels / Keynote polish)
 * - Breaks phrases cleanly at punctuation (., ?, !, ,, ;, —) and scene changes (never "installation Read the"!)
 * - Crisp large high-contrast typography (no clunky opaque black box!)
 * - Smooth active-word highlight pill in brand accent color
 */
export const KineticCaptions = ({ words = [], accentColor = '#38bdf8', isLandscape = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const nowSec = frame / fps;

  const chunks = useMemo(() => {
    if (!Array.isArray(words) || words.length === 0) return [];
    const maxWords = isLandscape ? 6 : 4;
    const maxChars = isLandscape ? 42 : 24;
    const out = [];
    let buf = [];
    let charCount = 0;

    const flush = () => {
      if (!buf.length) return;
      out.push({
        startSec: buf[0].startSec,
        endSec: buf[buf.length - 1].endSec + 0.24,
        items: buf,
      });
      buf = [];
      charCount = 0;
    };

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const text = String(w.word || '').trim();
      if (!text) continue;

      // Always break cleanly when moving to a new spoken scene
      if (buf.length > 0 && w.sceneIndex !== undefined && buf[0].sceneIndex !== undefined && w.sceneIndex !== buf[0].sceneIndex) {
        flush();
      }

      if (buf.length > 0 && (buf.length >= maxWords || charCount + text.length + 1 > maxChars)) {
        flush();
      }

      buf.push(w);
      charCount += text.length + 1;

      // Break cleanly after sentence or clause punctuation
      if (/[.?!。？！;:—]$/.test(text) || (/,$/.test(text) && buf.length >= 2)) {
        flush();
      }
    }
    flush();

    // Prevent overlap between consecutive chunks
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].endSec > out[i + 1].startSec - 0.02) {
        out[i].endSec = Math.max(out[i].startSec + 0.12, out[i + 1].startSec - 0.02);
      }
    }
    return out;
  }, [words, isLandscape]);

  const activeChunk = chunks.find((c) => nowSec >= c.startSec - 0.05 && nowSec <= c.endSec);
  if (!activeChunk) return null;

  const chunkStartFrame = Math.max(0, Math.floor(activeChunk.startSec * fps));
  const enter = spring({
    frame: Math.max(0, frame - chunkStartFrame),
    fps,
    config: { damping: 16, stiffness: 260, mass: 0.55 },
  });

  return (
    <div
      style={{
        position: 'absolute',
        left: isLandscape ? 120 : 52,
        right: isLandscape ? 120 : 52,
        bottom: isLandscape ? 72 : 196,
        display: 'flex',
        justifyContent: 'center',
        zIndex: 45,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          transform: `translateY(${(1 - enter) * 14}px) scale(${0.96 + enter * 0.04})`,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          columnGap: isLandscape ? 14 : 12,
          rowGap: 10,
          maxWidth: '100%',
          padding: isLandscape ? '10px 22px' : '12px 24px',
          borderRadius: 20,
          background: 'rgba(8, 12, 22, 0.58)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          border: '1px solid rgba(255, 255, 255, 0.10)',
          boxShadow: '0 12px 34px rgba(0, 0, 0, 0.45)',
        }}
      >
        {activeChunk.items.map((w, idx) => {
          const isCurrent = nowSec >= w.startSec - 0.04 && nowSec <= w.endSec + 0.08;
          return (
            <span
              key={`${w.startSec}-${idx}`}
              style={{
                fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
                fontSize: isLandscape ? 46 : 56,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                lineHeight: 1.12,
                padding: isCurrent ? '2px 12px' : '2px 2px',
                borderRadius: 12,
                background: isCurrent ? accentColor : 'transparent',
                color: isCurrent ? '#060a14' : '#ffffff',
                textShadow: isCurrent ? 'none' : '0 4px 16px rgba(0,0,0,0.85)',
                transform: isCurrent ? 'scale(1.04)' : 'scale(1)',
                display: 'inline-block',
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
