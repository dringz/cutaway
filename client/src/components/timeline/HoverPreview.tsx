import { frameAtTime } from '@shared/analytics';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AnalysisDetail, PacingPoint, ShotSegment } from '@shared/types';
import { formatTimecode } from '@shared/analytics';
import type { PacingMetric, TimelineHoverMode, VisibleLanes } from '@/state/prefsStore';
import { getSpriteFrameStyle } from '@/lib/sprite';
import { findShotAtTimeBinary } from './useTimelineGeometry';

export interface HoverState {
  timeSec: number;
  clientX: number;
  clientY: number;
}

export interface HoverPreviewProps {
  hover: HoverState | null;
  analysis: AnalysisDetail;
  shots: readonly ShotSegment[];
  pacingCurve: readonly PacingPoint[];
  curveMode: PacingMetric;
  visibleLanes: VisibleLanes;
  safeDuration: number;
  safeFps: number;
  threshold: number;
  maxAudioRms: number;
  hoverMode?: TimelineHoverMode;
  anchorTop?: number;
}

const PREVIEW_W = 192;
const PREVIEW_H = 108;

export const HoverPreview = React.memo(function HoverPreview({
  hover,
  analysis,
  shots,
  pacingCurve,
  curveMode,
  visibleLanes,
  safeDuration,
  safeFps,
  threshold,
  maxAudioRms,
  hoverMode = 'anchored',
  anchorTop,
}: HoverPreviewProps): React.JSX.Element | null {
  const { t } = useTranslation(['timeline']);

  const info = useMemo(() => {
    if (!hover) return null;

    const timeSec = hover.timeSec;
    const shot = findShotAtTimeBinary(shots, timeSec);

    let cpm = 0;
    let rollingAsl = 0;
    if (visibleLanes.pacing && pacingCurve.length > 0) {
      const idx = Math.max(
        0,
        Math.min(
          pacingCurve.length - 1,
          Math.round((timeSec / safeDuration) * (pacingCurve.length - 1)),
        ),
      );
      cpm = pacingCurve[idx].cutsPerMin;
      rollingAsl = pacingCurve[idx].rollingAsl;
    }

    let audioLevel = 0;
    const showAudioMetric =
      visibleLanes.audio && analysis.audio.hasAudio && analysis.audio.rms.length > 0;
    if (showAudioMetric) {
      const rms = analysis.audio.rms;
      const idx = Math.max(
        0,
        Math.min(rms.length - 1, Math.round((timeSec / safeDuration) * (rms.length - 1))),
      );
      audioLevel = Math.max(0, Math.min(1, rms[idx] / (maxAudioRms > 1e-6 ? maxAudioRms : 1)));
    }

    let prob = 0;
    const showDetectMetric = visibleLanes.detection && analysis.predictions.length > 0;
    if (showDetectMetric) {
      const fIdx = Math.max(
        0,
        Math.min(analysis.predictions.length - 1, frameAtTime(timeSec, safeFps, analysis?.frameTimesSec)),
      );
      prob = analysis.predictions[fIdx] ?? 0;
    }

    const showPacingMetric = visibleLanes.pacing && pacingCurve.length > 0;
    const hasFooterMetrics = showPacingMetric || showAudioMetric || showDetectMetric;

    const cardW = PREVIEW_W + 2;
    const cardH = PREVIEW_H + (hasFooterMetrics ? 62 : 34);
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const left = Math.max(12, Math.min(winW - cardW - 12, hover.clientX - cardW / 2));

    let positionStyle: React.CSSProperties;
    if (hoverMode === 'anchored' && anchorTop !== undefined && anchorTop > 0) {
      const desiredBottom = winH - anchorTop + 8;
      const maxBottom = Math.max(12, winH - cardH - 12);
      const bottom = Math.max(12, Math.min(maxBottom, desiredBottom));
      positionStyle = { left, bottom, width: cardW };
    } else {
      const top = Math.max(12, hover.clientY - cardH - 22);
      positionStyle = { left, top, width: cardW };
    }

    return {
      timeSec,
      shot,
      cpm,
      rollingAsl,
      audioLevel,
      prob,
      showPacingMetric,
      showAudioMetric,
      showDetectMetric,
      hasFooterMetrics,
      positionStyle,
    };
  }, [
    hover,
    shots,
    pacingCurve,
    visibleLanes.pacing,
    visibleLanes.audio,
    visibleLanes.detection,
    safeDuration,
    analysis.audio,
    analysis.predictions,
    safeFps,
    maxAudioRms,
    hoverMode,
    anchorTop,
  ]);

  if (!info) return null;

  return (
    <div
      className="pointer-events-none fixed z-50 overflow-hidden rounded-md border border-line-strong bg-surface-2 shadow-2xl"
      style={info.positionStyle}
    >
      {/* Sprite frame thumbnail */}
      <div
        className="relative bg-stage"
        style={{
          width: PREVIEW_W,
          height: PREVIEW_H,
          ...getSpriteFrameStyle(info.timeSec, analysis.sprite, PREVIEW_W, PREVIEW_H),
        }}
      />

      {/* Timecode + Shot header */}
      <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2 px-2.5 py-1.5 text-[12px] leading-none">
        <span className="truncate font-medium text-fg-1">
          {info.shot ? t('timeline:hover.shot', { index: info.shot.index }) : '—'}
          {info.shot && (
            <span className="ml-1.5 font-mono text-[11px] font-normal tabular-nums text-fg-3">
              {t('timeline:hover.duration', { value: info.shot.durationSec.toFixed(2) })}
            </span>
          )}
        </span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-fg-2">
          {formatTimecode(info.timeSec, safeFps)}
        </span>
      </div>

      {/* Metrics corresponding ONLY to currently visible lanes */}
      {info.hasFooterMetrics && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-surface-1 px-2.5 py-1.5 font-mono text-[11px] leading-none tabular-nums">
          {info.showPacingMetric && (
            <span className="inline-flex items-center gap-1.5 text-fg-2">
              <span className="h-1.5 w-1.5 rounded-full bg-viz-pacing" />
              {curveMode === 'cpm'
                ? t('timeline:hover.cpm', { value: info.cpm.toFixed(1) })
                : t('timeline:hover.rollingAsl', { value: info.rollingAsl.toFixed(2) })}
            </span>
          )}

          {info.showAudioMetric && (
            <span className="inline-flex items-center gap-1.5 text-fg-2">
              <span className="h-1.5 w-1.5 rounded-full bg-viz-audio" />
              {t('timeline:hover.audioRms', { value: Math.round(info.audioLevel * 100) })}
            </span>
          )}

          {info.showDetectMetric && (
            <span
              className={`inline-flex items-center gap-1.5 ${
                info.prob >= threshold ? 'text-viz-detect font-medium' : 'text-fg-2'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-viz-detect" />
              {t('timeline:hover.confidence', { value: info.prob.toFixed(2) })}
            </span>
          )}
        </div>
      )}
    </div>
  );
});
