import { getFrameImageUrl } from '@/lib/api';
import { useUIStore } from '@/state/uiStore';

export async function downloadFrame(id: string, seconds: number, filename: string): Promise<void> {
  try {
    const url = await getFrameImageUrl(id, seconds);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (url.startsWith('blob:')) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    useUIStore.getState().setFrameExportFailed(true);
  }
}
