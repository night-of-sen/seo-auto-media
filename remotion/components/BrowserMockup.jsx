import React from 'react';
import { Img, staticFile, useCurrentFrame, useVideoConfig, spring, interpolate } from 'remotion';

/**
 * Sleek 3D Browser Window Mockup displaying a real Playwright website capture
 * with smooth scrolling, realistic URL bar, and brand accent glow.
 */
export const BrowserMockup = ({
  imageFile,
  domain = 'example.com',
  accentColor = '#38bdf8',
  isLandscape = false,
  durationInFrames = 120,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 120, mass: 0.9 },
  });

  const translateY = interpolate(enter, [0, 1], [90, 0]);
  const scale = interpolate(enter, [0, 1], [0.92, 1]);
  const imgScrollY = interpolate(frame, [0, Math.max(1, durationInFrames)], [0, -140], {
    extrapolateRight: 'clamp',
  });

  const frameW = isLandscape ? 1180 : 940;
  const frameH = isLandscape ? 640 : 1020;

  return (
    <div
      style={{
        width: frameW,
        height: frameH,
        borderRadius: 28,
        overflow: 'hidden',
        background: '#0b1220',
        border: `2px solid ${accentColor}66`,
        boxShadow: `0 36px 90px rgba(0,0,0,0.72), 0 0 50px ${accentColor}26`,
        transform: `translateY(${translateY}px) scale(${scale})`,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* macOS Browser Top Chrome */}
      <div
        style={{
          height: 58,
          background: 'rgba(15, 23, 42, 0.96)',
          borderBottom: '1px solid rgba(148, 163, 184, 0.2)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 22px',
          gap: 12,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 9 }}>
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: '#ef4444' }} />
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: '#f59e0b' }} />
          <div style={{ width: 14, height: 14, borderRadius: '50%', background: '#22c55e' }} />
        </div>
        <div
          style={{
            flex: 1,
            marginLeft: 14,
            background: 'rgba(2, 6, 23, 0.8)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            borderRadius: 10,
            padding: '7px 16px',
            color: '#cbd5e1',
            fontFamily: '"DejaVu Sans", system-ui, sans-serif',
            fontSize: 21,
            fontWeight: 600,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
          }}
        >
          https://{domain}
        </div>
      </div>

      {/* Real Playwright Capture Viewport with Smooth Scroll */}
      <div style={{ flex: 1, overflow: 'hidden', position: 'relative', background: '#0f172a' }}>
        {imageFile ? (
          <Img
            src={staticFile(imageFile)}
            style={{
              width: '100%',
              height: 'auto',
              minHeight: '115%',
              objectFit: 'cover',
              objectPosition: 'top center',
              transform: `translateY(${imgScrollY}px)`,
            }}
          />
        ) : null}
        {/* Subtle bottom fade */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 110,
            background: 'linear-gradient(to top, rgba(11,18,32,0.88), transparent)',
          }}
        />
      </div>
    </div>
  );
};
