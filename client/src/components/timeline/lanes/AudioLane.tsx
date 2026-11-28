import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { VolumeX } from 'lucide-react';
import type { AudioEnvelope } from '@shared/types';
import { usePrefsStore } from '@/state/prefsStore';
import { getSafeCanvasDpr, readCssToken } from '../lanePresets';

export interface AudioLaneProps {
  audio: AudioEnvelope;
  maxAudioRms: number;
  trackWidth: number;
  height: number;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
}

export const AudioLane = React.memo(function AudioLane({
  audio,
  maxAudioRms,
  trackWidth,
  height,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: AudioLaneProps): React.JSX.Element {
  const { t } = useTranslation(['inspector']);
  const theme = usePrefsStore((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const hasWaveform = audio.hasAudio && audio.rms.length > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasWaveform || trackWidth <= 0 || height <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = getSafeCanvasDpr(trackWidth);
    const backingW = Math.max(1, Math.round(trackWidth * dpr));
    const backingH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, trackWidth, height);

    const waveColor = readCssToken(canvas, '--color-viz-audio', 'rgb(44, 201, 181)');
    const lineColor = readCssToken(canvas, '--color-line', 'rgba(255, 255, 255, 0.06)');

    const midY = height / 2;
    const maxHalfH = Math.max(2, height * 0.42);
    const rms = audio.rms;
    const n = rms.length;
    const normDiv = maxAudioRms > 1e-6 ? maxAudioRms : 1;

    // Subtle center baseline
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(trackWidth, midY);
    ctx.stroke();

    // Mirrored RMS waveform polygon (muted saturation)
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const x = n === 1 ? trackWidth / 2 : (i / (n - 1)) * trackWidth;
      const amp = Math.max(0, Math.min(1, rms[i] / normDiv));
      const y = midY - amp * maxHalfH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      const x = n === 1 ? trackWidth / 2 : (i / (n - 1)) * trackWidth;
      const amp = Math.max(0, Math.min(1, rms[i] / normDiv));
      const y = midY + amp * maxHalfH;
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    ctx.save();
    ctx.fillStyle = waveColor;
    ctx.globalAlpha = 0.34;
    ctx.fill();

    ctx.strokeStyle = waveColor;
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }, [audio.rms, hasWaveform, maxAudioRms, trackWidth, height, theme]);

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="relative shrink-0 cursor-crosshair overflow-hidden border-b border-line bg-surface-1/40"
      style={{ height, width: trackWidth }}
    >
      {hasWaveform ? (
        <canvas
          ref={canvasRef}
          className="block h-full w-full"
          style={{ width: trackWidth, height }}
        />
      ) : (
        <div className="flex h-full w-full items-center">
          <div className="sticky left-3 inline-flex items-center gap-1.5 text-[12px] text-fg-3">
            <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{t('inspector:noAudio')}</span>
          </div>
        </div>
      )}
    </div>
  );
});
