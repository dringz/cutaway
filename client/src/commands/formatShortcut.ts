export interface ParsedShortcut {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function normalizeKeyToken(raw: string): string {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  switch (lower) {
    case 'space':
    case 'spacebar':
      return ' ';
    case 'left':
    case 'arrowleft':
      return 'arrowleft';
    case 'right':
    case 'arrowright':
      return 'arrowright';
    case 'up':
    case 'arrowup':
      return 'arrowup';
    case 'down':
    case 'arrowdown':
      return 'arrowdown';
    case 'esc':
    case 'escape':
      return 'escape';
    case 'enter':
    case 'return':
      return 'enter';
    case 'backspace':
      return 'backspace';
    case 'delete':
    case 'del':
      return 'delete';
    case 'plus':
      return '+';
    case 'minus':
      return '-';
    case 'equal':
    case 'equals':
      return '=';
    default:
      return lower;
  }
}

/**
 * Parses a portable shortcut descriptor like `'Mod+Shift+Z'`, `'Mod+Alt+B'`,
 * `'Space'`, `'['`, `'ArrowLeft'`, `'?'`, `'+'`, or `'Mod++'`.
 */
export function parseShortcut(shortcut: string): ParsedShortcut {
  const result: ParsedShortcut = {
    mod: false,
    ctrl: false,
    meta: false,
    shift: false,
    alt: false,
    key: '',
  };

  const trimmed = shortcut.trim();
  if (!trimmed) return result;

  // Standalone '+' key
  if (trimmed === '+') {
    result.key = '+';
    return result;
  }

  // Handle trailing '++' (e.g. 'Mod++' -> modifiers ['Mod'], key '+')
  let keyOverride: string | null = null;
  let body = trimmed;
  if (body.endsWith('++')) {
    keyOverride = '+';
    body = body.slice(0, -2);
  }

  const tokens = body
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean);

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const lower = token.toLowerCase();
    const isLast = i === tokens.length - 1 && keyOverride === null;

    if (!isLast) {
      if (lower === 'mod' || lower === 'cmdorctrl') {
        result.mod = true;
        continue;
      }
      if (lower === 'ctrl' || lower === 'control') {
        result.ctrl = true;
        continue;
      }
      if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
        result.meta = true;
        continue;
      }
      if (lower === 'shift') {
        result.shift = true;
        continue;
      }
      if (lower === 'alt' || lower === 'option' || lower === 'opt') {
        result.alt = true;
        continue;
      }
    }

    if (keyOverride === null && isLast) {
      result.key = normalizeKeyToken(token);
    } else if (lower === 'mod' || lower === 'cmdorctrl') {
      result.mod = true;
    } else if (lower === 'ctrl' || lower === 'control') {
      result.ctrl = true;
    } else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
      result.meta = true;
    } else if (lower === 'shift') {
      result.shift = true;
    } else if (lower === 'alt' || lower === 'option' || lower === 'opt') {
      result.alt = true;
    } else {
      result.key = normalizeKeyToken(token);
    }
  }

  if (keyOverride !== null) {
    result.key = keyOverride;
  }

  return result;
}

function formatKeyDisplay(key: string, mac: boolean): string {
  switch (key) {
    case ' ':
      return 'Space';
    case 'arrowleft':
      return '←';
    case 'arrowright':
      return '→';
    case 'arrowup':
      return '↑';
    case 'arrowdown':
      return '↓';
    case 'escape':
      return 'Esc';
    case 'enter':
      return mac ? '↵' : 'Enter';
    case 'backspace':
      return mac ? '⌫' : 'Backspace';
    case 'delete':
      return mac ? '⌦' : 'Del';
    default:
      if (/^f\d{1,2}$/.test(key)) {
        return key.toUpperCase();
      }
      if (key.length === 1) {
        return key.toUpperCase();
      }
      return key.charAt(0).toUpperCase() + key.slice(1);
  }
}

/**
 * Formats a portable shortcut string for display on macOS or Windows/Linux.
 * Example: `'Mod+Shift+Z'` -> `'⌘⇧Z'` (Mac) or `'Ctrl+Shift+Z'` (Windows/Linux).
 */
export function formatShortcut(shortcut: string, mac = isMac()): string {
  const parsed = parseShortcut(shortcut);
  if (!parsed.key) return '';

  const keyLabel = formatKeyDisplay(parsed.key, mac);

  if (mac) {
    const parts: string[] = [];
    if (parsed.ctrl) parts.push('⌃');
    if (parsed.alt) parts.push('⌥');
    if (parsed.mod || parsed.meta) parts.push('⌘');
    if (parsed.shift) parts.push('⇧');
    // Apple convention puts ⌘ last among modifiers when ⇧ is also present? Wait:
    // Spec explicitly requests: `Mod+Shift+Z` -> `⌘⇧Z` on Mac!
    // Keeping `⌃`, `⌥`, `⌘`, `⇧` produces `⌘⇧Z` for Mod+Shift+Z and `⌥⌘B` for Mod+Alt+B.
    parts.push(keyLabel);
    return parts.join('');
  }

  const parts: string[] = [];
  if (parsed.mod || parsed.ctrl) parts.push('Ctrl');
  if (parsed.meta) parts.push('Win');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  parts.push(keyLabel);
  return parts.join('+');
}
