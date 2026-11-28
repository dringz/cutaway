import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  FileVideo,
  FolderOpen,
  HardDrive,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { AnalysisJobEvent, AnalysisJobStage, ModelStatus } from '@shared/types';
import { analyzeLocalPath, subscribeJobEvents, uploadAnalysis } from '@/lib/api';
import { cn, formatBytes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialFile: File | null;
  initialTab?: 'upload' | 'local-path';
  modelStatus: ModelStatus | null;
  onAnalysisComplete: (analysisId: string) => Promise<void> | void;
}

const PIPELINE_STAGES: ReadonlyArray<{ stage: AnalysisJobStage; label: string }> = [
  { stage: 'probing', label: 'Probing' },
  { stage: 'model', label: 'TransNetV2 Model' },
  { stage: 'decoding', label: 'Frame Decode & Barcode' },
  { stage: 'inference', label: 'TransNetV2 Inference' },
  { stage: 'audio', label: 'Audio Envelope' },
  { stage: 'sprites', label: 'WebP Sprite Sheet' },
  { stage: 'saving', label: 'Saving' },
];

const STAGE_ORDER = new Map<AnalysisJobStage, number>([
  ['queued', -1],
  ['probing', 0],
  ['model', 1],
  ['decoding', 2],
  ['inference', 3],
  ['audio', 4],
  ['sprites', 5],
  ['saving', 6],
  ['done', 7],
  ['error', -2],
]);

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function ImportDialog({
  open,
  onOpenChange,
  initialFile,
  initialTab = 'upload',
  modelStatus,
  onAnalysisComplete,
}: ImportDialogProps): React.JSX.Element {
  const [tab, setTab] = React.useState<'upload' | 'local-path'>(initialTab);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [localPath, setLocalPath] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [isDragOver, setIsDragOver] = React.useState(false);

  const [submitting, setSubmitting] = React.useState(false);
  const [jobEvent, setJobEvent] = React.useState<AnalysisJobEvent | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const unsubscribeRef = React.useRef<(() => void) | null>(null);
  const completedRef = React.useRef(false);

  const isRunning =
    submitting ||
    (jobEvent !== null && jobEvent.stage !== 'done' && jobEvent.stage !== 'error');

  React.useEffect(() => {
    if (!open) return;
    if (initialFile) {
      setTab('upload');
      setSelectedFile(initialFile);
      setTitle(stripExtension(initialFile.name));
      setSubmitError(null);
      setJobEvent(null);
    } else {
      setTab(initialTab);
    }
  }, [open, initialFile, initialTab]);

  React.useEffect(() => {
    if (!open) {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
      if (!isRunning) {
        setSubmitError(null);
        setJobEvent(null);
        setSelectedFile(null);
        setLocalPath('');
        setTitle('');
        completedRef.current = false;
      }
    }
  }, [open, isRunning]);

  React.useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    };
  }, []);

  const handleSelectFile = (file: File | null) => {
    setSelectedFile(file);
    setSubmitError(null);
    if (file && !title.trim()) {
      setTitle(stripExtension(file.name));
    }
  };

  const attachJobStream = (jobId: string) => {
    completedRef.current = false;
    setJobEvent({
      jobId,
      stage: 'queued',
      progress: 0,
      message: 'Queued analysis pipeline…',
    });

    unsubscribeRef.current?.();
    unsubscribeRef.current = subscribeJobEvents(
      jobId,
      (event) => {
        setJobEvent(event);
        if (event.stage === 'done' && event.analysisId && !completedRef.current) {
          completedRef.current = true;
          void Promise.resolve(onAnalysisComplete(event.analysisId)).then(() => {
            onOpenChange(false);
          });
        } else if (event.stage === 'error') {
          setSubmitError(event.error || event.message || 'Analysis failed');
        }
      },
      () => {
        setSubmitError('Lost connection to analysis stream. Check backend status.');
      },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning) return;

    setSubmitError(null);
    setSubmitting(true);

    try {
      let res: { jobId: string };
      if (tab === 'upload') {
        if (!selectedFile) {
          setSubmitError('Please select a trailer video file.');
          setSubmitting(false);
          return;
        }
        res = await uploadAnalysis(selectedFile, title);
      } else {
        const cleaned = stripSurroundingQuotes(localPath);
        if (!cleaned) {
          setSubmitError('Please enter a local video file path.');
          setSubmitting(false);
          return;
        }
        res = await analyzeLocalPath(cleaned, title);
      }
      setSubmitting(false);
      attachJobStream(res.jobId);
    } catch (err) {
      setSubmitting(false);
      setSubmitError(err instanceof Error ? err.message : 'Failed to start analysis');
    }
  };

  const handleReset = () => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    setJobEvent(null);
    setSubmitError(null);
    setSubmitting(false);
    completedRef.current = false;
  };

  const activeStageOrder = jobEvent ? (STAGE_ORDER.get(jobEvent.stage) ?? -1) : -1;
  const progressPct = Math.max(0, Math.min(100, Math.round(jobEvent?.progress ?? 0)));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && isRunning) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        hideClose={isRunning}
        onInteractOutside={(e) => {
          if (isRunning) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (isRunning) e.preventDefault();
        }}
        className="max-w-[520px] p-0 overflow-hidden"
      >
        <div className="border-b border-[#2A2A30] px-4 py-3">
          <DialogHeader>
            <DialogTitle>Analyze Trailer</DialogTitle>
            <DialogDescription>
              Run local TransNetV2 shot detection, pacing analysis, audio envelope &amp; WebP sprite sheet generation.
            </DialogDescription>
          </DialogHeader>
        </div>

        {jobEvent ? (
          /* Live Multi-Stage Pipeline Tracker */
          <div className="space-y-4 p-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#ECECEF]">
                  {jobEvent.stage === 'error'
                    ? 'Pipeline Failed'
                    : jobEvent.stage === 'done'
                      ? 'Analysis Complete'
                      : 'Running Analysis Pipeline'}
                </span>
                <span className="font-mono text-[12px] tabular-nums text-[#F59E0B]">
                  {progressPct}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#24242A]">
                <div
                  className={cn(
                    'h-full transition-all duration-200',
                    jobEvent.stage === 'error'
                      ? 'bg-[#DC4C4C]'
                      : jobEvent.stage === 'done'
                        ? 'bg-[#22C55E]'
                        : 'bg-[#F59E0B]',
                  )}
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <p className="truncate font-mono text-[11px] text-[#9A9AA4]">
                {jobEvent.message}
              </p>
            </div>

            <div className="rounded-[5px] border border-[#2A2A30] bg-[#121215] divide-y divide-[#222228]">
              {PIPELINE_STAGES.map((item, idx) => {
                const isDone = activeStageOrder > idx || jobEvent.stage === 'done';
                const isCurrent = jobEvent.stage === item.stage;
                const isErrorStage = jobEvent.stage === 'error' && idx === 0 && !isDone;

                return (
                  <div
                    key={item.stage}
                    className={cn(
                      'flex items-center justify-between px-3 py-1.5 text-[12px]',
                      isCurrent && 'bg-[#1E1E22]',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {isDone ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#4ADE80]" />
                      ) : isCurrent ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F59E0B]" />
                      ) : isErrorStage ? (
                        <AlertCircle className="h-3.5 w-3.5 text-[#E87171]" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 text-[#383840]" />
                      )}
                      <span
                        className={cn(
                          isDone
                            ? 'text-[#D4D4DC]'
                            : isCurrent
                              ? 'font-medium text-[#ECECEF]'
                              : 'text-[#666670]',
                        )}
                      >
                        {item.label}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#666670]">
                      {isDone ? 'OK' : isCurrent ? 'Active' : 'Wait'}
                    </span>
                  </div>
                );
              })}
            </div>

            {(submitError || jobEvent.stage === 'error') && (
              <div className="flex items-start gap-2 rounded-[4px] border border-[#DC4C4C]/40 bg-[#DC4C4C]/10 p-2.5 text-[12px] text-[#FCA5A5]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E87171]" />
                <div className="min-w-0 flex-1 break-words">
                  {submitError || jobEvent.error || 'Analysis failed.'}
                </div>
              </div>
            )}

            {jobEvent.stage === 'error' && (
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
                <Button variant="default" onClick={handleReset}>
                  Back to Import
                </Button>
              </div>
            )}
          </div>
        ) : (
          /* Import Form */
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4">
            <Tabs value={tab} onValueChange={(v) => setTab(v as 'upload' | 'local-path')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="upload">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload File</span>
                </TabsTrigger>
                <TabsTrigger value="local-path">
                  <HardDrive className="h-3.5 w-3.5" />
                  <span>Local Path</span>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="upload" className="mt-3 space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp4,.mov,.webm,.mkv,video/*"
                  className="hidden"
                  onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
                />

                {selectedFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-[5px] border border-[#383840] bg-[#1E1E22] p-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#2A2A30] bg-[#161618] text-[#F59E0B]">
                        <FileVideo className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-medium text-[#ECECEF]">
                          {selectedFile.name}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-[#9A9AA4]">
                          {formatBytes(selectedFile.size)}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove file"
                      onClick={() => setSelectedFile(null)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragOver(true);
                    }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragOver(false);
                      const file = e.dataTransfer.files[0];
                      if (file) handleSelectFile(file);
                    }}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1.5 rounded-[5px] border border-dashed px-4 py-8 text-center transition-colors cursor-pointer',
                      isDragOver
                        ? 'border-[#F59E0B] bg-[#F59E0B]/8'
                        : 'border-[#383840] bg-[#121215] hover:border-[#52525C] hover:bg-[#19191D]',
                    )}
                  >
                    <FolderOpen className="h-5 w-5 text-[#9A9AA4]" />
                    <div className="text-[12px] font-medium text-[#ECECEF]">
                      Drop trailer video here or click to browse
                    </div>
                    <div className="font-mono text-[11px] text-[#666670]">
                      .mp4 · .mov · .webm · .mkv
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="local-path" className="mt-3 space-y-2">
                <label className="block text-[11px] font-medium text-[#9A9AA4]">
                  Local File Path (Zero-Copy)
                </label>
                <input
                  type="text"
                  value={localPath}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLocalPath(next);
                    setSubmitError(null);
                  }}
                  placeholder="D:\Trailers\game_reveal_4k.mp4"
                  className="h-8 w-full rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 font-mono text-[12px] text-[#ECECEF] placeholder:text-[#666670] focus:border-[#3B82F6] focus:outline-none"
                />
                <p className="text-[11px] text-[#666670]">
                  Streams directly from disk via HTTP Range without copying large 4K files. Surrounding quotes are stripped automatically.
                </p>
              </TabsContent>
            </Tabs>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-[#9A9AA4]">
                Custom Title <span className="text-[#666670]">(optional)</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. TGA 2026 World Premiere Trailer"
                className="h-8 w-full rounded-[4px] border border-[#2A2A30] bg-[#1E1E22] px-2.5 text-[12px] text-[#ECECEF] placeholder:text-[#666670] focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            {modelStatus && !modelStatus.ready && (
              <div className="rounded-[4px] border border-[#F59E0B]/30 bg-[#F59E0B]/8 px-2.5 py-2 text-[11px] text-[#F59E0B]">
                TransNetV2 ONNX (~30MB) will be downloaded automatically during the first analysis.
              </div>
            )}

            {submitError && (
              <div className="flex items-start gap-2 rounded-[4px] border border-[#DC4C4C]/40 bg-[#DC4C4C]/10 px-2.5 py-2 text-[12px] text-[#FCA5A5]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E87171]" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-[#2A2A30] pt-3">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={
                  submitting ||
                  (tab === 'upload' ? !selectedFile : !stripSurroundingQuotes(localPath))
                }
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Start Analysis</span>
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
