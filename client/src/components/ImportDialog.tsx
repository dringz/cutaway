import { isStaticWeb, runtimeCapabilities } from '@/lib/runtime';
import { browserFeatures } from '@cutaway/browser';
import { Switch } from '@/components/ui/switch';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  FileVideo,
  FolderOpen,
  HardDrive,
  Loader2,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { getDesktopBridge, isElectronDesktop } from '@/lib/desktop';
import { cn, formatBytes } from '@/lib/utils';
import { useAnalysisStore } from '@/state/analysisStore';
import { useJobsStore } from '@/state/jobsStore';
import { useUIStore, type ImportTab } from '@/state/uiStore';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi)$/i;

function isAcceptedVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);
}

function stripExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '');
}

function basenameFromPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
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

function fileIdentityKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function ImportDialog(): React.JSX.Element {
  const { t } = useTranslation(['import', 'common', 'errors']);

  const open = useUIStore((s) => s.importOpen);
  const initialTab = useUIStore((s) => s.importInitialTab);
  const pendingDropFiles = useUIStore((s) => s.pendingDropFiles);
  const setImportOpen = useUIStore((s) => s.setImportOpen);
  const clearPendingDropFiles = useUIStore((s) => s.clearPendingDropFiles);

  const modelStatus = useAnalysisStore((s) => s.modelStatus);
  const enqueueUploadFiles = useJobsStore((s) => s.enqueueUploadFiles);
  const enqueueLocalPath = useJobsStore((s) => s.enqueueLocalPath);

  const [tab, setTab] = React.useState<ImportTab>('upload');
  const [selectedFiles, setSelectedFiles] = React.useState<File[]>([]);
  const [localPath, setLocalPath] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [isDragOver, setIsDragOver] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [keepOriginal, setKeepOriginal] = React.useState(false);
  const [previewUrl, setPreviewUrl] = React.useState('');
  const fileHandles = React.useRef(new WeakMap<File, FileSystemFileHandle>());
  const previewFile = isStaticWeb && open ? selectedFiles[0] : undefined;
  React.useEffect(() => {
    if (!previewFile) { setPreviewUrl(''); return; }
    const url = URL.createObjectURL(previewFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewFile]);

  const browseFiles = async () => {
    const picker = (window as Window & { showOpenFilePicker?: (options: {multiple: boolean}) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (!isStaticWeb || !picker) { fileInputRef.current?.click(); return; }
    try {
      const handles = await picker.call(window, { multiple: true });
      const files = await Promise.all(handles.map(async handle => {
        const file = await handle.getFile();
        fileHandles.current.set(file, handle);
        return file;
      }));
      appendFiles(files);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) fileInputRef.current?.click();
    }
  };
  const isElectron = isElectronDesktop();

  const appendFiles = React.useCallback((incoming: File[]) => {
    const valid = incoming.filter(isAcceptedVideoFile);
    if (valid.length === 0) return;

    setSelectedFiles((prev) => {
      const existingKeys = new Set(prev.map(fileIdentityKey));
      const next = [...prev];
      for (const file of valid) {
        const key = fileIdentityKey(file);
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          next.push(file);
        }
      }
      if (prev.length === 0 && next.length === 1) {
        setTitle((curr) => (curr.trim() ? curr : stripExtension(next[0].name)));
      } else if (next.length > 1) {
        setTitle('');
      }
      return next;
    });
    setErrorMsg(null);
  }, []);

  React.useEffect(() => {
    if (!open) {
      setSelectedFiles([]);
      setKeepOriginal(false);
      setLocalPath('');
      setTitle('');
      setErrorMsg(null);
      setSubmitting(false);
      setIsDragOver(false);
      return;
    }

    if (isStaticWeb) void useAnalysisStore.getState().refreshModelStatus();
    setTab(isStaticWeb ? 'upload' : initialTab);
    setErrorMsg(null);

    if (pendingDropFiles.length > 0) {
      setTab('upload');
      appendFiles(pendingDropFiles);
      clearPendingDropFiles();
    }
  }, [open, initialTab, pendingDropFiles, appendFiles, clearPendingDropFiles]);

  const handleRemoveFile = (index: number) => {
    setSelectedFiles((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (next.length === 1) {
        setTitle(stripExtension(next[0].name));
      } else if (next.length === 0) {
        setTitle('');
      }
      return next;
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      appendFiles(files);
    }
    e.target.value = '';
  };

  const handleNativeBrowse = async () => {
    const bridge = getDesktopBridge();
    if (!bridge?.openFileDialog) return;
    try {
      const paths = await bridge.openFileDialog({
        multiple: false,
        title: t('import:title'),
        filters: [{ name: 'Video Files', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'] }],
      });
      const chosen = paths?.[0];
      if (chosen) {
        setLocalPath(chosen);
        setTitle((curr) => (curr.trim() ? curr : stripExtension(basenameFromPath(chosen))));
        setErrorMsg(null);
      }
    } catch {
      // Ignore native file dialog cancellation or errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (tab === 'upload') {
      if (selectedFiles.length === 0) {
        setErrorMsg(t('errors:MISSING_FILE'));
        return;
      }
      const customTitle = selectedFiles.length === 1 ? title.trim() || undefined : undefined;
      if (isStaticWeb) {
        const api = browserFeatures.media;
        for (const file of selectedFiles) api.rememberLocalImport(file, { handle: fileHandles.current.get(file), keepOriginal });
      }
      const ids = enqueueUploadFiles(selectedFiles, customTitle);
      if (isStaticWeb && ids.length) {
        useUIStore.getState().setActivePage('workspace');
        useAnalysisStore.getState().setSelectedJobId(ids[0]);
      }
      setImportOpen(false);
      return;
    }

    const cleanedPath = stripSurroundingQuotes(localPath);
    if (!cleanedPath) {
      setErrorMsg(t('errors:MISSING_PATH'));
      return;
    }

    setSubmitting(true);
    try {
      await enqueueLocalPath(cleanedPath, title.trim() || undefined);
      setImportOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.code) {
        const localized = t(`errors:${err.code}` as 'errors:UNKNOWN', { defaultValue: '' });
        setErrorMsg(localized || err.message || t('errors:UNKNOWN'));
      } else {
        setErrorMsg(err instanceof Error ? err.message : t('errors:UNKNOWN'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const showCustomTitleInput = tab === 'local-path' || selectedFiles.length <= 1;
  const canSubmit =
    !submitting &&
    (tab === 'upload'
      ? selectedFiles.length > 0
      : stripSurroundingQuotes(localPath).length > 0);

  const submitLabel =
    tab === 'upload' && selectedFiles.length > 1
      ? t('import:enqueueCount', { count: selectedFiles.length })
      : t('import:startAnalysis');

  return (
    <Dialog open={open} onOpenChange={setImportOpen}>
      <DialogContent className={cn("flex w-[520px] max-w-[92vw] flex-col overflow-hidden p-0", isStaticWeb ? "h-[540px] max-h-[90vh]" : "h-[456px]")}>
        <div className="shrink-0 border-b border-line px-5 py-3.5">
          <DialogHeader>
            <DialogTitle>{t('import:title')}</DialogTitle>
            <DialogDescription className="sr-only">{t('import:description')}</DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <Tabs
              value={tab}
              onValueChange={(v) => {
                setTab(v as ImportTab);
                setErrorMsg(null);
              }}
              className="flex min-h-0 flex-1 flex-col"
            >
              {runtimeCapabilities.importByPath && <TabsList className="grid w-full shrink-0 grid-cols-2">
                <TabsTrigger value="upload">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('import:uploadTab')}</span>
                </TabsTrigger>
                <TabsTrigger value="local-path">
                  <HardDrive className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('import:localPathTab')}</span>
                </TabsTrigger>
              </TabsList>}

              <TabsContent
                value="upload"
                className={cn(
                  'flex min-h-0 flex-1 flex-col',
                  runtimeCapabilities.importByPath && 'mt-4',
                )}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".mp4,.mov,.webm,.mkv,.m4v,.avi,video/*"
                  className="hidden"
                  onChange={handleFileInputChange}
                />

                {selectedFiles.length > 0 ? (
                  <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <div className="flex shrink-0 items-center justify-between text-[12px]">
                      <span className="font-medium text-fg-2">
                        {t('import:selectedFilesCount', { count: selectedFiles.length })}
                      </span>
                      <button
                        type="button"
                        onClick={() => void browseFiles()}
                        className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[12px] font-medium text-accent transition-colors hover:bg-accent-soft cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>{t('import:selectFiles')}</span>
                      </button>
                    </div>

                    {previewUrl && (
                      <video
                        src={previewUrl}
                        controls
                        playsInline
                        preload="metadata"
                        aria-label={t('common:web.preview')}
                        className="mb-2 min-h-16 max-h-36 w-full shrink-0 rounded-md border border-line bg-stage object-contain"
                      />
                    )}
                    <ScrollArea className="min-h-0 flex-1">
                      <div className="space-y-1.5 pr-1">
                        {selectedFiles.map((file, idx) => (
                          <div
                            key={fileIdentityKey(file)}
                            className="flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-accent">
                                <FileVideo className="h-4 w-4" strokeWidth={1.75} />
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-medium text-fg-1">
                                  {file.name}
                                </div>
                                <div className="font-mono text-[11px] tabular-nums text-fg-3">
                                  {formatBytes(file.size)}
                                </div>
                              </div>
                            </div>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={t('import:removeFile')}
                                  onClick={() => handleRemoveFile(idx)}
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg-1 cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>{t('import:removeFile')}</TooltipContent>
                            </Tooltip>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => void browseFiles()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void browseFiles();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isDragOver) setIsDragOver(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setIsDragOver(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDragOver(false);
                      const files = Array.from(e.dataTransfer.files);
                      appendFiles(files);
                    }}
                    className={cn(
                      'flex min-h-[148px] flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-6 text-center transition-colors cursor-pointer',
                      isDragOver
                        ? 'border-accent bg-accent-soft'
                        : 'border-line-strong bg-surface-2/60 hover:bg-surface-2',
                    )}
                  >
                    <FolderOpen className="h-6 w-6 text-fg-2" strokeWidth={1.75} />
                    <div className="text-[13px] font-medium text-fg-1">
                      {t('import:dropzoneTitle')}
                    </div>
                    <div className="text-[12px] text-fg-3">{isStaticWeb ? t('common:web.formats') : t('import:dropzoneHint')}</div>
                  </div>
                )}
              </TabsContent>

              {runtimeCapabilities.importByPath && <TabsContent value="local-path" className="mt-4 space-y-2">
                <label
                  htmlFor="cutaway-import-path"
                  className="block text-[12px] font-medium text-fg-2"
                >
                  {t('import:pathLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="cutaway-import-path"
                    type="text"
                    value={localPath}
                    onChange={(e) => {
                      setLocalPath(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder={t('import:pathPlaceholder')}
                    className="h-[var(--control-md)] min-w-0 flex-1 px-3 font-mono text-[13px] select-text"
                  />
                  {isElectron && (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      onClick={() => void handleNativeBrowse()}
                      className="shrink-0"
                    >
                      <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{t('import:browse')}</span>
                    </Button>
                  )}
                </div>
              </TabsContent>}
            </Tabs>

            {showCustomTitleInput && (
              <div className="shrink-0 space-y-1.5">
                <label
                  htmlFor="cutaway-import-title"
                  className="block text-[12px] font-medium text-fg-2"
                >
                  {t('import:titleLabel')}
                </label>
                <Input
                  id="cutaway-import-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('import:titlePlaceholder')}
                  className="h-[var(--control-md)] px-3 text-[13px] select-text"
                />
              </div>
            )}

            {runtimeCapabilities.keepOfflineCopy && selectedFiles.length > 0 && (
              <label className="flex shrink-0 cursor-pointer items-center justify-between gap-3 text-[12px] text-fg-2">
                <span>{t('common:web.keepOriginal')}</span>
                <Switch
                  checked={keepOriginal}
                  onCheckedChange={setKeepOriginal}
                  aria-label={t('common:web.keepOriginal')}
                />
              </label>
            )}
            {isStaticWeb && !modelStatus?.ready && (
              <div className="shrink-0 rounded-md border border-line bg-surface-2/60 px-3 py-2 text-[12px] text-fg-2">
                {t('common:web.firstDownload')}
              </div>
            )}
            {!isStaticWeb && modelStatus && !modelStatus.ready && (
              <div className="shrink-0 rounded-md bg-warning/10 px-3 py-2 text-[12px] text-warning">
                {t('import:envWarningModel')}
              </div>
            )}

            {errorMsg && (
              <div className="flex shrink-0 items-start gap-2 rounded-md bg-cut/10 px-3 py-2 text-[12px] text-cut">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 break-words">{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3.5">
            <Button variant="ghost" size="md" onClick={() => setImportOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={!canSubmit}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />}
              <span>{submitLabel}</span>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
