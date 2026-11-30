import { isStaticWeb } from '@/lib/runtime';
import { create } from 'zustand';
import type { AnalysisJobEvent, AnalysisJobPreview, AnalysisJobStage } from '@shared/types';
import {
  ApiError,
  analyzeLocalPath,
  cancelJob as apiCancelJob,
  dismissJob as apiDismissJob,
  listJobs,
  subscribeAllJobs,
  uploadAnalysisWithProgress,
} from '@/lib/api';
import { useAnalysisStore } from './analysisStore';

export type JobStage = AnalysisJobStage | 'uploading';

export interface JobItem {
  jobId: string;
  stage: JobStage;
  progress: number; // 0..100
  uploadProgress?: number; // 0..1 for client-side upload stage
  message: string;
  messageKey?: string;
  params?: Record<string, string | number>;
  title: string;
  queuePosition?: number;
  etaSec?: number;
  analysisId?: string;
  error?: string;
  errorCode?: string;
  warningCode?: AnalysisJobEvent['warningCode'];
  createdAt: string;
  updatedAt: string;
  preview?: AnalysisJobPreview;
  isClientUpload?: boolean;
  localCoverUrl?: string;
  sourceFile?: File;
  sourceLocalPath?: string;
}

export function isJobTerminal(job: Pick<JobItem, 'stage'>): boolean {
  return job.stage === 'done' || job.stage === 'error' || job.stage === 'cancelled';
}

export function isJobActive(job: Pick<JobItem, 'stage'>): boolean {
  return !isJobTerminal(job);
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '') || filename;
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

function basenameFromPath(filePath: string): string {
  const parts = filePath.split(/[/\\]+/).filter(Boolean);
  const last = parts[parts.length - 1] ?? 'Untitled Trailer';
  return stripExtension(last);
}

/**
 * Best-effort local frame capture from a dropped/selected video File so the
 * uploading job item displays a cover thumbnail immediately.
 */
function extractLocalFileCover(file: File): Promise<string | undefined> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (dataUrl?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(dataUrl);
    };

    const timer = setTimeout(() => finish(undefined), 3000);

    video.onerror = () => finish(undefined);

    video.onloadedmetadata = () => {
      const targetTime =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(video.duration * 0.12, 2)
          : 0;
      try {
        video.currentTime = targetTime;
      } catch {
        finish(undefined);
      }
    };

    video.onseeked = () => {
      try {
        const w = 160;
        const aspect =
          video.videoWidth > 0 && video.videoHeight > 0
            ? video.videoHeight / video.videoWidth
            : 9 / 16;
        const h = Math.max(1, Math.round(w * aspect));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(undefined);
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        finish(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        finish(undefined);
      }
    };

    video.src = objectUrl;
  });
}

export interface JobsStore {
  jobs: Record<string, JobItem>;
  order: string[];
  connected: boolean;

  initJobs: () => () => void;
  enqueueUploadFiles: (files: File[], customTitle?: string) => string[];
  enqueueLocalPath: (filePath: string, title?: string) => Promise<string>;
  retryJob: (jobId: string) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  dismissJob: (jobId: string) => Promise<void>;
  clearFinishedJobs: () => Promise<void>;
}

interface QueuedUploadTask {
  tempId: string;
  file: File;
  title: string;
  cancelled: boolean;
}

let clientUploadSeq = 0;
let activeUnsubscribeSse: (() => void) | null = null;
const uploadAbortHandlers = new Map<string, () => void>();
const pendingUploadQueue: QueuedUploadTask[] = [];
let activeUploadTempId: string | null = null;
const handledDoneJobIds = new Set<string>();

function mergeServerEventIntoJob(existing: JobItem | undefined, event: AnalysisJobEvent): JobItem {
  const nowIso = new Date().toISOString();
  const mergedPreview: AnalysisJobPreview | undefined =
    existing?.preview || event.preview
      ? {
          ...(existing?.preview ?? {}),
          ...(event.preview ?? {}),
        }
      : undefined;

  return {
    jobId: event.jobId,
    stage: event.stage,
    progress: Number.isFinite(event.progress) ? event.progress : (existing?.progress ?? 0),
    message: event.message || existing?.message || '',
    messageKey: event.messageKey ?? existing?.messageKey,
    params: event.params ?? existing?.params,
    title: event.title || existing?.title || 'Untitled Trailer',
    queuePosition: event.queuePosition,
    etaSec: event.etaSec,
    analysisId: event.analysisId ?? existing?.analysisId,
    error: event.error,
    errorCode: event.errorCode,
    warningCode: event.warningCode,
    createdAt: event.createdAt ?? existing?.createdAt ?? nowIso,
    updatedAt: event.updatedAt ?? nowIso,
    preview: mergedPreview,
    isClientUpload: false,
    localCoverUrl: existing?.localCoverUrl,
    sourceFile: existing?.sourceFile,
    sourceLocalPath: existing?.sourceLocalPath,
  };
}

function dispatchCompletionNotification(title: string): void {
  if (typeof document === 'undefined' || !document.hidden) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body: 'Analysis complete — ready in Cutaway.',
    });
  } catch {
    // Ignore notification restrictions
  }
}

export const useJobsStore = create<JobsStore>((set, get) => {
  const handleServerJobEvent = (event: AnalysisJobEvent) => {
    const prevJob = get().jobs[event.jobId];
    const nextJob = mergeServerEventIntoJob(prevJob, event);

    set((s) => ({
      jobs: {
        ...s.jobs,
        [event.jobId]: nextJob,
      },
      order: s.order.includes(event.jobId) ? s.order : [event.jobId, ...s.order],
    }));

    if (event.stage === 'done' && !handledDoneJobIds.has(event.jobId)) {
      handledDoneJobIds.add(event.jobId);
      const analysisStore = useAnalysisStore.getState();

      void analysisStore
        .refreshLibrary()
        .then(() => {
          void analysisStore.refreshModelStatus();
          const { activeId, selectedJobId } = useAnalysisStore.getState();
          if (event.analysisId) {
            if (!activeId || selectedJobId === event.jobId) {
              useAnalysisStore.getState().setSelectedJobId(null);
              void useAnalysisStore.getState().selectAnalysis(event.analysisId);
            } else {
              // Quietly mark as newly completed in library (NO Toast!)
              useAnalysisStore.getState().markNewlyCompleted(event.analysisId);
            }
          }
        })
        .catch(() => {
          // Ignore refresh error
        });

      dispatchCompletionNotification(nextJob.title);
    }
  };

  /**
   * Serializes file uploads (concurrency = 1) so multiple queued uploads never
   * saturate browser HTTP/1.1 connections and starve `<video>` streaming.
   */
  const drainUploadQueue = () => {
    if (activeUploadTempId !== null) return;

    while (pendingUploadQueue.length > 0) {
      const nextTask = pendingUploadQueue.shift()!;
      if (nextTask.cancelled || !get().jobs[nextTask.tempId]) {
        uploadAbortHandlers.delete(nextTask.tempId);
        continue;
      }

      const { tempId, file, title } = nextTask;
      activeUploadTempId = tempId;

      set((s) => {
        const target = s.jobs[tempId];
        if (!target || target.stage !== 'uploading') return s;
        return {
          jobs: {
            ...s.jobs,
            [tempId]: {
              ...target,
              message: 'Uploading video…',
              messageKey: 'jobs:stage.uploading',
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });

      const handle = uploadAnalysisWithProgress(file, title, (ratio) => {
        set((s) => {
          const target = s.jobs[tempId];
          if (!target || target.stage !== 'uploading') return s;
          return {
            jobs: {
              ...s.jobs,
              [tempId]: {
                ...target,
                uploadProgress: ratio,
                progress: Math.round(ratio * 100),
                updatedAt: new Date().toISOString(),
              },
            },
          };
        });
      });

      uploadAbortHandlers.set(tempId, handle.abort);

      void handle.promise
        .then(({ jobId }) => {
          uploadAbortHandlers.delete(tempId);

          set((s) => {
            const tempJob = s.jobs[tempId];
            const existingServerJob = s.jobs[jobId];
            const nextJobs = { ...s.jobs };
            delete nextJobs[tempId];

            const now = new Date().toISOString();
            const bridged: JobItem = existingServerJob
              ? {
                  ...existingServerJob,
                  localCoverUrl: existingServerJob.localCoverUrl ?? tempJob?.localCoverUrl,
                  sourceFile: existingServerJob.sourceFile ?? file,
                }
              : {
                  jobId,
                  stage: 'queued',
                  progress: 0,
                  message: 'Queued for analysis…',
                  messageKey: 'jobs:stage.queued',
                  title: tempJob?.title ?? title,
                  createdAt: tempJob?.createdAt ?? now,
                  updatedAt: now,
                  isClientUpload: false,
                  localCoverUrl: tempJob?.localCoverUrl,
                  sourceFile: file,
                };

            nextJobs[jobId] = bridged;

            const replacedOrder = s.order.map((id) => (id === tempId ? jobId : id));
            const dedupedOrder = Array.from(new Set(replacedOrder));
            if (!dedupedOrder.includes(jobId)) {
              dedupedOrder.unshift(jobId);
            }

            return { jobs: nextJobs, order: dedupedOrder };
          });

          // Keep job detail selection pointing to the real server jobId
          if (useAnalysisStore.getState().selectedJobId === tempId) {
            useAnalysisStore.getState().setSelectedJobId(jobId);
          }
        })
        .catch((err) => {
          uploadAbortHandlers.delete(tempId);

          if (err instanceof ApiError && err.code === 'UPLOAD_CANCELLED') {
            set((s) => {
              const target = s.jobs[tempId];
              if (!target) return s;
              return {
                jobs: {
                  ...s.jobs,
                  [tempId]: {
                    ...target,
                    stage: 'cancelled',
                    message: 'Upload cancelled',
                    messageKey: 'jobs:stage.cancelled',
                    updatedAt: new Date().toISOString(),
                  },
                },
              };
            });
            return;
          }

          const message = err instanceof Error ? err.message : 'Upload failed';
          const errorCode = err instanceof ApiError ? err.code : 'UPLOAD_FAILED';
          set((s) => {
            const target = s.jobs[tempId];
            if (!target) return s;
            return {
              jobs: {
                ...s.jobs,
                [tempId]: {
                  ...target,
                  stage: 'error',
                  message,
                  error: message,
                  errorCode,
                  updatedAt: new Date().toISOString(),
                },
              },
            };
          });
        })
        .finally(() => {
          if (activeUploadTempId === tempId) {
            activeUploadTempId = null;
          }
          drainUploadQueue();
        });

      return;
    }
  };

  return {
    jobs: {},
    order: [],
    connected: false,

    initJobs: () => {
      if (activeUnsubscribeSse) {
        activeUnsubscribeSse();
        activeUnsubscribeSse = null;
      }

      // Hydrate initial server jobs
      void listJobs()
        .then((items) => {
          set((s) => {
            const nextJobs = { ...s.jobs };
            const nextOrder = [...s.order];
            for (const ev of items) {
              // Mark already-finished jobs hydrated on boot so we don't auto-switch or re-notify
              if (ev.stage === 'done') {
                handledDoneJobIds.add(ev.jobId);
              }
              nextJobs[ev.jobId] = mergeServerEventIntoJob(nextJobs[ev.jobId], ev);
              if (!nextOrder.includes(ev.jobId)) {
                nextOrder.push(ev.jobId);
              }
            }
            return { jobs: nextJobs, order: nextOrder };
          });
        })
        .catch(() => {
          // Ignore boot errors when server is starting
        });

      set({ connected: true });
      const unsubscribe = subscribeAllJobs(
        (event) => {
          if (!get().connected) set({ connected: true });
          handleServerJobEvent(event);
        },
        () => {
          set({ connected: false });
        },
      );

      activeUnsubscribeSse = unsubscribe;
      return () => {
        if (activeUnsubscribeSse === unsubscribe) {
          activeUnsubscribeSse = null;
        }
        unsubscribe();
        set({ connected: false });
      };
    },

    enqueueUploadFiles: (files, customTitle) => {
      const tempIds: string[] = [];
      const singleFileCustomTitle =
        files.length === 1 && customTitle?.trim() ? customTitle.trim() : undefined;

      for (const file of files) {
        clientUploadSeq += 1;
        const tempId = `upload-${Date.now()}-${clientUploadSeq}`;
        const title = singleFileCustomTitle || stripExtension(file.name);
        const nowIso = new Date().toISOString();
        const isQueuedBehindActive =
          activeUploadTempId !== null || pendingUploadQueue.length > 0;

        const initialJob: JobItem = {
          jobId: tempId,
          stage: isStaticWeb ? 'queued' : 'uploading',
          progress: 0,
          uploadProgress: 0,
          message: isStaticWeb ? 'Queued for analysis…' : isQueuedBehindActive ? 'Queued for upload…' : 'Uploading video…',
          messageKey: isStaticWeb || isQueuedBehindActive ? 'jobs:stage.queued' : 'jobs:stage.uploading',
          title,
          createdAt: nowIso,
          updatedAt: nowIso,
          isClientUpload: true,
          sourceFile: file,
        };

        tempIds.push(tempId);

        set((s) => ({
          jobs: {
            ...s.jobs,
            [tempId]: initialJob,
          },
          order: [tempId, ...s.order],
        }));

        // Generate local cover asynchronously
        // The browser analysis worker provides a preview with its first decoded frame.
        if (!isStaticWeb) void extractLocalFileCover(file).then((coverUrl) => {
          if (!coverUrl) return;
          set((s) => {
            const target = s.jobs[tempId];
            if (!target) return s;
            return {
              jobs: {
                ...s.jobs,
                [tempId]: { ...target, localCoverUrl: coverUrl },
              },
            };
          });
        });

        const task: QueuedUploadTask = {
          tempId,
          file,
          title,
          cancelled: false,
        };

        uploadAbortHandlers.set(tempId, () => {
          task.cancelled = true;
          const idx = pendingUploadQueue.indexOf(task);
          if (idx !== -1) {
            pendingUploadQueue.splice(idx, 1);
          }
          uploadAbortHandlers.delete(tempId);
          set((s) => {
            const target = s.jobs[tempId];
            if (!target) return s;
            return {
              jobs: {
                ...s.jobs,
                [tempId]: {
                  ...target,
                  stage: 'cancelled',
                  message: 'Upload cancelled',
                  messageKey: 'jobs:stage.cancelled',
                  updatedAt: new Date().toISOString(),
                },
              },
            };
          });
        });

        pendingUploadQueue.push(task);
      }

      drainUploadQueue();

      return tempIds;
    },

    enqueueLocalPath: async (rawFilePath, customTitle) => {
      const cleaned = stripSurroundingQuotes(rawFilePath);
      const fallbackTitle = customTitle?.trim() || basenameFromPath(cleaned);
      const { jobId } = await analyzeLocalPath(cleaned, customTitle);
      const nowIso = new Date().toISOString();

      set((s) => {
        const existing = s.jobs[jobId];
        const nextJob: JobItem = existing
          ? { ...existing, sourceLocalPath: cleaned }
          : {
              jobId,
              stage: 'queued',
              progress: 0,
              message: 'Queued for analysis…',
              messageKey: 'jobs:stage.queued',
              title: fallbackTitle,
              createdAt: nowIso,
              updatedAt: nowIso,
              isClientUpload: false,
              sourceLocalPath: cleaned,
            };

        return {
          jobs: {
            ...s.jobs,
            [jobId]: nextJob,
          },
          order: s.order.includes(jobId) ? s.order : [jobId, ...s.order],
        };
      });

      return jobId;
    },

    retryJob: async (jobId) => {
      const job = get().jobs[jobId];
      if (!job) return;
      if (job.sourceFile) {
        await get().dismissJob(jobId);
        get().enqueueUploadFiles([job.sourceFile], job.title);
      } else if (job.sourceLocalPath) {
        const path = job.sourceLocalPath;
        const title = job.title;
        await get().dismissJob(jobId);
        await get().enqueueLocalPath(path, title);
      }
    },

    cancelJob: async (jobId) => {
      const abortUpload = uploadAbortHandlers.get(jobId);
      if (abortUpload) {
        abortUpload();
        uploadAbortHandlers.delete(jobId);
        return;
      }

      const job = get().jobs[jobId];
      if (!job || isJobTerminal(job)) return;

      await apiCancelJob(jobId);
    },

    dismissJob: async (jobId) => {
      const job = get().jobs[jobId];
      const abortUpload = uploadAbortHandlers.get(jobId);
      if (abortUpload) {
        abortUpload();
        uploadAbortHandlers.delete(jobId);
      }

      set((s) => {
        const nextJobs = { ...s.jobs };
        delete nextJobs[jobId];
        return {
          jobs: nextJobs,
          order: s.order.filter((id) => id !== jobId),
        };
      });

      if (useAnalysisStore.getState().selectedJobId === jobId) {
        useAnalysisStore.getState().setSelectedJobId(null);
      }

      if (job && !job.isClientUpload) {
        await apiDismissJob(jobId).catch(() => {});
      }
    },

    clearFinishedJobs: async () => {
      const state = get();
      const finishedIds = state.order.filter((id) => {
        const job = state.jobs[id];
        return job && isJobTerminal(job);
      });
      await Promise.all(finishedIds.map((id) => get().dismissJob(id)));
    },
  };
});
