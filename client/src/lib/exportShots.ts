import { computeShotMetrics, formatTimecode } from '@shared/analytics';
import type { AnalysisDetail, ShotSegment } from '@shared/types';

function escapeCsvField(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'cutscope-shots';
}

export function buildShotsCsv(analysis: AnalysisDetail, shots: ShotSegment[]): string {
  const header = [
    'Shot',
    'Start TC',
    'End TC',
    'Duration (s)',
    'Start Frame',
    'End Frame',
    'Confidence',
    'Manual',
    'Note',
  ].join(',');

  const rows = shots.map((shot) => {
    const startTc = formatTimecode(shot.startSec, analysis.fps);
    const endTc = formatTimecode(shot.endSec, analysis.fps);
    const note = analysis.notes[String(shot.index)] ?? '';
    return [
      shot.index,
      startTc,
      endTc,
      shot.durationSec.toFixed(3),
      shot.startFrame,
      shot.endFrame,
      shot.boundaryConfidence.toFixed(4),
      shot.isManualStart ? 'true' : 'false',
      note,
    ]
      .map(escapeCsvField)
      .join(',');
  });

  return [header, ...rows].join('\r\n');
}

export function buildShotsJson(analysis: AnalysisDetail, shots: ShotSegment[]): string {
  const metrics = computeShotMetrics(shots, analysis.durationSec);
  const payload = {
    exportedAt: new Date().toISOString(),
    analysis: {
      id: analysis.id,
      title: analysis.title,
      sourceType: analysis.sourceType,
      durationSec: Number(analysis.durationSec.toFixed(4)),
      fps: analysis.fps,
      width: analysis.width,
      height: analysis.height,
      totalFrames: analysis.totalFrames,
      config: analysis.config,
    },
    metrics,
    shots: shots.map((shot) => ({
      index: shot.index,
      startFrame: shot.startFrame,
      endFrame: shot.endFrame,
      startSec: Number(shot.startSec.toFixed(4)),
      endSec: Number(shot.endSec.toFixed(4)),
      durationSec: Number(shot.durationSec.toFixed(4)),
      startTimecode: formatTimecode(shot.startSec, analysis.fps),
      endTimecode: formatTimecode(shot.endSec, analysis.fps),
      boundaryConfidence: Number(shot.boundaryConfidence.toFixed(4)),
      isManualStart: shot.isManualStart,
      note: analysis.notes[String(shot.index)] ?? '',
    })),
  };

  return JSON.stringify(payload, null, 2);
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export function downloadShotsCsv(analysis: AnalysisDetail, shots: ShotSegment[]): void {
  const csv = buildShotsCsv(analysis, shots);
  // Prepend UTF-8 BOM so Excel opens CJK titles and notes without mojibake
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  triggerBrowserDownload(blob, `${sanitizeFilename(analysis.title)}-shots.csv`);
}

export function downloadShotsJson(analysis: AnalysisDetail, shots: ShotSegment[]): void {
  const json = buildShotsJson(analysis, shots);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  triggerBrowserDownload(blob, `${sanitizeFilename(analysis.title)}-shots.json`);
}
