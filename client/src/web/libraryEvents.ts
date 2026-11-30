type LibraryChange =
  | { kind: 'library' }
  | { kind: 'media'; id: string }
  | { kind: 'permanent-delete'; id: string };

let channel: BroadcastChannel | undefined;

function getChannel(): BroadcastChannel | undefined {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  channel ??= new BroadcastChannel('cutaway-browser-library');
  return channel;
}

export function announceLibraryChange(change: LibraryChange): void {
  getChannel()?.postMessage(change);
}

export function listenForLibraryChanges(listener: (change: LibraryChange) => void): void {
  getChannel()?.addEventListener('message', ({ data }: MessageEvent<LibraryChange>) => listener(data));
}
