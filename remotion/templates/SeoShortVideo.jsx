import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
  spring,
  interpolate,
} from 'remotion';
import { BrowserMockup } from '../components/BrowserMockup.jsx';
import { KineticCaptions } from '../components/KineticCaptions.jsx';

const THEMES = {
  'saas-dense': {
    bg: '#060a14',
    gradA: '#0f172a',
    gradB: '#1e1b4b',
    accent: '#38bdf8',
    accent2: '#818cf8',
    badgeLabel: 'VERIFIED DATA · 2026',
    ctaLabel: 'READ FULL REPORT',
  },
  'game-arcade': {
    bg: '#09061a',
    gradA: '#1e1038',
    gradB: '#0d2238',
    accent: '#22d3ee',
    accent2: '#c084fc',
    badgeLabel: 'FREE · INSTANT BROWSER PLAY',
    ctaLabel: 'PLAY FREE NOW',
  },
  'b2b-industrial': {
    bg: '#0a0f1c',
    gradA: '#172033',
    gradB: '#1e293b',
    accent: '#f59e0b',
    accent2: '#38bdf8',
    badgeLabel: 'DIRECT FACTORY · VERIFIED SPECS',
    ctaLabel: 'REQUEST TURNKEY QUOTE',
  },
};

const Act1Hook = ({ title, hookHeadline, domain, siteName, heroShot, theme, isLandscape }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 140 } });
  const bgScale = interpolate(frame, [0, 120], [1.05, 1.15], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: isLandscape ? '60px 120px' : '120px 64px' }}>
      {/* Subtle real site hero blurred backdrop */}
      {heroShot ? (
        <AbsoluteFill style={{ opacity: 0.24, overflow: 'hidden' }}>
          <Img
            src={staticFile(heroShot)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${bgScale})`,
              filter: 'blur(6px) brightness(0.7)',
            }}
          />
        </AbsoluteFill>
      ) : null}

      <div
        style={{
          position: 'relative',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 28,
          transform: `translateY(${interpolate(pop, [0, 1], [60, 0])}px) scale(${interpolate(pop, [0, 1], [0.92, 1])})`,
          opacity: pop,
        }}
      >
        <div
          style={{
            background: `${theme.accent}22`,
            border: `2px solid ${theme.accent}99`,
            color: theme.accent,
            borderRadius: 999,
            padding: '12px 28px',
            fontSize: isLandscape ? 24 : 26,
            fontWeight: 800,
            letterSpacing: '0.08em',
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
          }}
        >
          {theme.badgeLabel}
        </div>

        <div
          style={{
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: isLandscape ? 72 : 76,
            fontWeight: 900,
            lineHeight: 1.12,
            color: '#ffffff',
            textShadow: `0 12px 38px rgba(0,0,0,0.7), 0 0 40px ${theme.accent}33`,
            maxWidth: isLandscape ? 1400 : 940,
          }}
        >
          {hookHeadline.length > 56 ? `${hookHeadline.slice(0, 56)}…` : hookHeadline}
        </div>

        {title && title.toLowerCase() !== hookHeadline.toLowerCase() ? (
          <div
            style={{
              fontFamily: '"DejaVu Sans", system-ui, sans-serif',
              fontSize: isLandscape ? 32 : 34,
              fontWeight: 600,
              color: '#cbd5e1',
              lineHeight: 1.35,
              maxWidth: isLandscape ? 1200 : 880,
            }}
          >
            {title.slice(0, 95)}
          </div>
        ) : null}

        <div
          style={{
            marginTop: 8,
            fontSize: 26,
            fontWeight: 700,
            color: theme.accent2,
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
          }}
        >
          {siteName} · {domain}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Act2SiteProof = ({ screenshots, domain, theme, isLandscape, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const half = Math.max(1, Math.floor(durationInFrames / 2));
  const activeShot = screenshots.length > 1 && frame >= half ? screenshots[1] : screenshots[0];
  const labelPop = spring({ frame, fps, config: { damping: 16, stiffness: 160 } });

  return (
    <AbsoluteFill
      style={{
        justifyContent: 'flex-start',
        alignItems: 'center',
        paddingTop: isLandscape ? 105 : 175,
        gap: 26,
      }}
    >
      <div
        style={{
          opacity: labelPop,
          transform: `translateY(${interpolate(labelPop, [0, 1], [-24, 0])}px)`,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          background: 'rgba(15, 23, 42, 0.85)',
          border: `1.5px solid ${theme.accent}77`,
          borderRadius: 999,
          padding: '10px 26px',
          fontFamily: '"DejaVu Sans", system-ui, sans-serif',
          fontSize: 24,
          fontWeight: 800,
          color: '#f8fafc',
        }}
      >
        <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#22c55e' }} />
        LIVE ON {domain.toUpperCase()}
      </div>

      <BrowserMockup
        imageFile={activeShot}
        domain={domain}
        accentColor={theme.accent}
        isLandscape={isLandscape}
        durationInFrames={durationInFrames}
      />
    </AbsoluteFill>
  );
};

const Act3GalleryAndFacts = ({ extractedImages, screenshots, factCards, theme, isLandscape, durationInFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const mediaPool = extractedImages.length > 0 ? extractedImages : screenshots;
  const imgIdx = mediaPool.length > 1
    ? Math.min(mediaPool.length - 1, Math.floor((frame / Math.max(1, durationInFrames)) * mediaPool.length))
    : 0;
  const currentImg = mediaPool[imgIdx] || null;
  const imgScale = interpolate(frame, [0, Math.max(1, durationInFrames)], [1.0, 1.12], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        padding: isLandscape ? '100px 90px 180px' : '165px 56px 360px',
        display: 'flex',
        flexDirection: isLandscape ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 32,
      }}
    >
      {/* Real First-Party Image Showcase (Game artwork / Product / Factory photo) */}
      {currentImg ? (
        <div
          style={{
            width: isLandscape ? '48%' : '100%',
            height: isLandscape ? 540 : 540,
            borderRadius: 28,
            overflow: 'hidden',
            border: `2px solid ${theme.accent}66`,
            boxShadow: `0 28px 70px rgba(0,0,0,0.65), 0 0 36px ${theme.accent}22`,
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <Img
            src={staticFile(currentImg)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${imgScale})`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(to top, rgba(6,10,20,0.55) 0%, transparent 45%)',
            }}
          />
        </div>
      ) : null}

      {/* Verified First-Party Fact Cards */}
      <div
        style={{
          width: isLandscape && currentImg ? '48%' : '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        {(factCards.length > 0 ? factCards : [{ headline: 'VERIFIED 2026', detail: 'First-party insights directly from the official site.' }]).map((card, i) => {
          const delay = i * 14;
          const enter = spring({
            frame: Math.max(0, frame - delay),
            fps,
            config: { damping: 15, stiffness: 150 },
          });
          return (
            <div
              key={i}
              style={{
                opacity: enter,
                transform: `translateX(${interpolate(enter, [0, 1], [50, 0])}px)`,
                background: 'rgba(15, 23, 42, 0.86)',
                border: `1.5px solid ${i === 0 ? theme.accent : theme.accent2}66`,
                borderLeft: `8px solid ${i % 2 === 0 ? theme.accent : theme.accent2}`,
                borderRadius: 20,
                padding: '22px 26px',
                boxShadow: '0 16px 36px rgba(0,0,0,0.45)',
              }}
            >
              <div
                style={{
                  fontFamily: '"DejaVu Sans", system-ui, sans-serif',
                  fontSize: 26,
                  fontWeight: 900,
                  color: i % 2 === 0 ? theme.accent : theme.accent2,
                  marginBottom: 8,
                  letterSpacing: '0.02em',
                }}
              >
                {card.headline}
              </div>
              <div
                style={{
                  fontFamily: '"DejaVu Sans", system-ui, sans-serif',
                  fontSize: 27,
                  fontWeight: 600,
                  color: '#f1f5f9',
                  lineHeight: 1.32,
                }}
              >
                {card.detail}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const Act4Outro = ({ siteName, domain, ctaText, theme, isLandscape }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 13, stiffness: 150 } });
  const pulse = 1 + Math.sin(frame / 5) * 0.03;

  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: 64 }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 32,
          opacity: pop,
          transform: `scale(${interpolate(pop, [0, 1], [0.88, 1])})`,
        }}
      >
        <div
          style={{
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: isLandscape ? 64 : 68,
            fontWeight: 900,
            color: '#ffffff',
            textShadow: `0 0 40px ${theme.accent}55`,
          }}
        >
          {siteName}
        </div>

        <div
          style={{
            background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
            color: '#030712',
            borderRadius: 999,
            padding: '22px 54px',
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: isLandscape ? 36 : 38,
            fontWeight: 900,
            letterSpacing: '0.04em',
            transform: `scale(${pulse})`,
            boxShadow: `0 18px 50px ${theme.accent}66`,
          }}
        >
          {ctaText || theme.ctaLabel}
        </div>

        <div
          style={{
            background: 'rgba(15, 23, 42, 0.9)',
            border: `2px solid ${theme.accent}66`,
            borderRadius: 18,
            padding: '16px 36px',
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: isLandscape ? 34 : 36,
            fontWeight: 800,
            color: theme.accent,
          }}
        >
          https://{domain}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const SeoShortVideo = (props) => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  const isLandscape = width > height;
  const theme = THEMES[props.templateType] || THEMES['saas-dense'];

  // 4-Act proportional timeline synced to exact voiceover duration
  const act1End = Math.max(45, Math.round(durationInFrames * 0.2));
  const act2End = Math.max(act1End + 60, Math.round(durationInFrames * 0.54));
  const act3End = Math.max(act2End + 60, Math.round(durationInFrames * 0.85));
  const act4Dur = Math.max(30, durationInFrames - act3End);

  const progressPct = Math.min(100, (frame / Math.max(1, durationInFrames - 1)) * 100);
  const orbShift = Math.sin(frame / 35) * 40;

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 20% 20%, ${theme.gradA}, ${theme.bg} 65%)`,
        overflow: 'hidden',
      }}
    >
      {/* Ambient Moving Brand Glow Orbs */}
      <div
        style={{
          position: 'absolute',
          width: 720,
          height: 720,
          borderRadius: '50%',
          background: `${theme.accent}22`,
          filter: 'blur(120px)',
          top: -180 + orbShift,
          left: -140,
        }}
      />
      <div
        style={{
          position: 'absolute',
          width: 680,
          height: 680,
          borderRadius: '50%',
          background: `${theme.accent2}20`,
          filter: 'blur(120px)',
          bottom: -140 - orbShift,
          right: -120,
        }}
      />

      {/* Persistent Top Progress Bar */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 10, background: 'rgba(255,255,255,0.12)', zIndex: 50 }}>
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
          }}
        />
      </div>

      {/* Persistent Top Brand Header */}
      <div
        style={{
          position: 'absolute',
          top: 34,
          left: 48,
          right: 48,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          zIndex: 45,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 10, height: 38, borderRadius: 6, background: theme.accent }} />
          <span
            style={{
              fontFamily: '"DejaVu Sans", system-ui, sans-serif',
              fontSize: 28,
              fontWeight: 900,
              color: '#f8fafc',
              letterSpacing: '0.04em',
            }}
          >
            {String(props.siteName || props.siteId || 'BRAND').toUpperCase()}
          </span>
        </div>
        <span
          style={{
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: 22,
            fontWeight: 700,
            color: '#94a3b8',
          }}
        >
          {props.domain}
        </span>
      </div>

      {/* 4-Act Visual Sequence */}
      <Sequence from={0} durationInFrames={act1End}>
        <Act1Hook
          title={props.title}
          hookHeadline={props.hookHeadline}
          domain={props.domain}
          siteName={props.siteName}
          heroShot={(props.screenshots || [])[0]}
          theme={theme}
          isLandscape={isLandscape}
        />
      </Sequence>

      <Sequence from={act1End} durationInFrames={act2End - act1End}>
        <Act2SiteProof
          screenshots={props.screenshots || []}
          domain={props.domain}
          theme={theme}
          isLandscape={isLandscape}
          durationInFrames={act2End - act1End}
        />
      </Sequence>

      <Sequence from={act2End} durationInFrames={act3End - act2End}>
        <Act3GalleryAndFacts
          extractedImages={props.extractedImages || []}
          screenshots={props.screenshots || []}
          factCards={props.factCards || []}
          theme={theme}
          isLandscape={isLandscape}
          durationInFrames={act3End - act2End}
        />
      </Sequence>

      <Sequence from={act3End} durationInFrames={act4Dur}>
        <Act4Outro
          siteName={props.siteName}
          domain={props.domain}
          ctaText={props.ctaText}
          theme={theme}
          isLandscape={isLandscape}
        />
      </Sequence>

      {/* Word-Level Highlighted Kinetic Captions */}
      <KineticCaptions words={props.words} accentColor={theme.accent} isLandscape={isLandscape} />

      {/* Synced Edge-TTS Voiceover */}
      <Audio src={staticFile('media/voiceover.mp3')} />
    </AbsoluteFill>
  );
};
