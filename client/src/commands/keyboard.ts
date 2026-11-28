import { COMMANDS, getCommandContext } from './definitions';
import { isMac, parseShortcut } from './formatShortcut';
import type { Command, CommandContext } from './types';

export interface KeyboardEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  defaultPrevented?: boolean;
  preventDefault: () => void;
}

const SHIFTED_PUNCTUATION_KEYS = new Set([
  '?',
  '+',
  '!',
  '@',
  '#',
  '$',
  '%',
  '^',
  '&',
  '*',
  '(',
  ')',
  '_',
  '{',
  '}',
  '|',
  ':',
  '"',
  '<',
  '>',
  '~',
]);

// Shortcuts whose browser defaults we always suppress when outside native text editing
const RESERVED_BROWSER_SHORTCUTS = ['Mod+O', 'Mod+Shift+O', 'Mod+B', 'Mod+Alt+B', 'Mod+F', 'Mod+K'];

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };

  if (typeof candidate.tagName === 'string') {
    const tag = candidate.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return true;
    }
  }

  if (candidate.isContentEditable === true) {
    return true;
  }

  if (typeof candidate.getAttribute === 'function') {
    const ce = candidate.getAttribute('contenteditable');
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') {
      return true;
    }
  }

  return false;
}

function normalizeEventKey(key: string): string {
  if (key === ' ') return ' ';
  return key.toLowerCase();
}

export function matchesShortcut(
  event: Pick<KeyboardEventLike, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  shortcut: string,
  mac = isMac(),
): boolean {
  const parsed = parseShortcut(shortcut);
  if (!parsed.key) return false;

  const eventKey = normalizeEventKey(event.key);
  if (eventKey !== parsed.key) return false;

  const expectMeta = parsed.meta || (parsed.mod && mac);
  const expectCtrl = parsed.ctrl || (parsed.mod && !mac);
  const expectAlt = parsed.alt;

  if (Boolean(event.metaKey) !== expectMeta) return false;
  if (Boolean(event.ctrlKey) !== expectCtrl) return false;
  if (Boolean(event.altKey) !== expectAlt) return false;

  // Characters like '?' or '+' require Shift on standard keyboards even though
  // the shortcut descriptor is written as '?' or '+' without 'Shift+'.
  if (parsed.shift) {
    return Boolean(event.shiftKey);
  }
  if (SHIFTED_PUNCTUATION_KEYS.has(parsed.key)) {
    return true;
  }
  return !event.shiftKey;
}

function getCommandShortcuts(cmd: Command): string[] {
  const list: string[] = [];
  if (cmd.shortcut) list.push(cmd.shortcut);
  if (cmd.altShortcuts) list.push(...cmd.altShortcuts);
  return list;
}

export function findMatchingCommand(
  event: KeyboardEventLike,
  commands: readonly Command[],
  ctx: CommandContext,
  options?: { mac?: boolean; isEditable?: boolean },
): Command | null {
  const mac = options?.mac ?? isMac();
  const editable = options?.isEditable ?? isEditableTarget(event.target);

  for (const cmd of commands) {
    const shortcuts = getCommandShortcuts(cmd);
    if (shortcuts.length === 0) continue;

    const matched = shortcuts.some((s) => matchesShortcut(event, s, mac));
    if (!matched) continue;

    if (editable && !cmd.allowInInput) {
      continue;
    }

    if (ctx.hasModalOpen && !cmd.allowWhenModalOpen) {
      continue;
    }

    if (cmd.when && !cmd.when(ctx)) {
      continue;
    }

    return cmd;
  }

  return null;
}

export function handleGlobalKeyDown(
  event: KeyboardEventLike,
  options?: {
    mac?: boolean;
    commands?: readonly Command[];
    ctx?: CommandContext;
  },
): boolean {
  if (event.defaultPrevented) return false;

  const mac = options?.mac ?? isMac();
  const commands = options?.commands ?? COMMANDS;
  const ctx = options?.ctx ?? getCommandContext();
  const editable = isEditableTarget(event.target);

  const matched = findMatchingCommand(event, commands, ctx, { mac, isEditable: editable });
  if (matched) {
    event.preventDefault();
    void matched.run(ctx);
    return true;
  }

  // Prevent browser chrome defaults for reserved app shortcuts even if a modal is open
  if (RESERVED_BROWSER_SHORTCUTS.some((s) => matchesShortcut(event, s, mac))) {
    event.preventDefault();
  }

  return false;
}

export function installKeyboardListener(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const listener = (event: KeyboardEvent) => {
    handleGlobalKeyDown(event);
  };

  window.addEventListener('keydown', listener);
  return () => {
    window.removeEventListener('keydown', listener);
  };
}
