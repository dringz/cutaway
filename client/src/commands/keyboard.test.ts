import { describe, expect, it, vi } from 'vitest';
import type { AnalysisDetail } from '@shared/types';
import { COMMANDS } from './definitions';
import { formatShortcut, parseShortcut } from './formatShortcut';
import {
  findMatchingCommand,
  handleCaptureKeyDown,
  handleGlobalKeyDown,
  isEditableTarget,
  matchesShortcut,
  type KeyboardEventLike,
} from './keyboard';
import type { Command, CommandContext } from './types';

function makeEvent(overrides: Partial<KeyboardEventLike>): KeyboardEventLike {
  return {
    key: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
    defaultPrevented: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...overrides,
  };
}

function makeCtx(overrides?: Partial<CommandContext>): CommandContext {
  return {
    activePage: 'workspace',
    analysis: null,
    activeId: null,
    shots: [],
    currentTime: 0,
    isPlaying: false,
    playbackRate: 1,
    loopActiveShot: false,
    viewMode: 'workbench',
    showLibrary: true,
    showInspector: true,
    density: 'comfortable',
    theme: 'obsidian',
    pointerCursor: false,
    language: 'system',
    timelinePreset: 'overview',
    canUndo: true,
    canRedo: true,
    undoMeta: null,
    redoMeta: null,
    hasModalOpen: false,
    ...overrides,
  };
}

describe('parseShortcut & formatShortcut', () => {
  it('parses modifier combinations and special keys', () => {
    expect(parseShortcut('Mod+Shift+Z')).toEqual({
      mod: true,
      ctrl: false,
      meta: false,
      shift: true,
      alt: false,
      key: 'z',
    });

    expect(parseShortcut('Mod+Alt+B')).toEqual({
      mod: true,
      ctrl: false,
      meta: false,
      shift: false,
      alt: true,
      key: 'b',
    });

    expect(parseShortcut('Space')).toEqual({
      mod: false,
      ctrl: false,
      meta: false,
      shift: false,
      alt: false,
      key: ' ',
    });

    expect(parseShortcut('+')).toEqual({
      mod: false,
      ctrl: false,
      meta: false,
      shift: false,
      alt: false,
      key: '+',
    });
  });

  it('formats shortcuts for macOS and Windows/Linux', () => {
    expect(formatShortcut('Mod+Shift+Z', true)).toBe('⌘⇧Z');
    expect(formatShortcut('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');

    expect(formatShortcut('Mod+Z', true)).toBe('⌘Z');
    expect(formatShortcut('Mod+Z', false)).toBe('Ctrl+Z');

    expect(formatShortcut('Mod+Alt+B', true)).toBe('⌥⌘B');
    expect(formatShortcut('Mod+Alt+B', false)).toBe('Ctrl+Alt+B');

    expect(formatShortcut('Space', true)).toBe('Space');
    expect(formatShortcut('ArrowLeft', false)).toBe('←');
    expect(formatShortcut('ArrowRight', true)).toBe('→');
    expect(formatShortcut('F2', false)).toBe('F2');
  });
});

describe('keyboard matching and editable target suppression', () => {
  it('matches Mod against metaKey on Mac and ctrlKey on Windows', () => {
    const winUndo = makeEvent({ key: 'z', ctrlKey: true });
    const macUndo = makeEvent({ key: 'z', metaKey: true });

    expect(matchesShortcut(winUndo, 'Mod+Z', false)).toBe(true);
    expect(matchesShortcut(winUndo, 'Mod+Z', true)).toBe(false);

    expect(matchesShortcut(macUndo, 'Mod+Z', true)).toBe(true);
    expect(matchesShortcut(macUndo, 'Mod+Z', false)).toBe(false);
  });

  it('matches shifted punctuation like ? cleanly', () => {
    const questionEvent = makeEvent({ key: '?', shiftKey: true });
    expect(matchesShortcut(questionEvent, '?', false)).toBe(true);
    expect(matchesShortcut(questionEvent, '?', true)).toBe(true);
  });

  it('detects editable targets (INPUT, TEXTAREA, SELECT, contentEditable)', () => {
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
    expect(
      isEditableTarget({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget),
    ).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('suppresses text-editing and single-key shortcuts inside inputs while allowing Mod+K / Mod+O', () => {
    const undoRun = vi.fn();
    const paletteRun = vi.fn();
    const playRun = vi.fn();

    const commands: Command[] = [
      {
        id: 'edit.undo',
        category: 'edit',
        titleKey: 'menu:commands.undo',
        shortcut: 'Mod+Z',
        run: undoRun,
      },
      {
        id: 'view.commandPalette',
        category: 'view',
        titleKey: 'menu:commands.commandPalette',
        shortcut: 'Mod+K',
        allowInInput: true,
        allowWhenModalOpen: true,
        run: paletteRun,
      },
      {
        id: 'playback.toggle',
        category: 'playback',
        titleKey: 'menu:commands.playbackToggle',
        shortcut: 'Space',
        run: playRun,
      },
    ];

    const inputTarget = { tagName: 'INPUT' } as unknown as EventTarget;
    const ctx = makeCtx();

    // Native Ctrl+Z inside an input must NOT be intercepted
    const undoInInput = makeEvent({ key: 'z', ctrlKey: true, target: inputTarget });
    expect(handleGlobalKeyDown(undoInInput, { mac: false, commands, ctx })).toBe(false);
    expect(undoRun).not.toHaveBeenCalled();
    expect(undoInInput.preventDefault).not.toHaveBeenCalled();

    // Space inside an input must NOT toggle playback
    const spaceInInput = makeEvent({ key: ' ', target: inputTarget });
    expect(handleGlobalKeyDown(spaceInInput, { mac: false, commands, ctx })).toBe(false);
    expect(playRun).not.toHaveBeenCalled();

    // Mod+K inside an input IS allowed (allowInInput: true)
    const paletteInInput = makeEvent({ key: 'k', ctrlKey: true, target: inputTarget });
    expect(handleGlobalKeyDown(paletteInInput, { mac: false, commands, ctx })).toBe(true);
    expect(paletteRun).toHaveBeenCalledTimes(1);
    expect(paletteInInput.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('respects when() predicates and modal state', () => {
    const runA = vi.fn();
    const runPalette = vi.fn();
    const commands: Command[] = [
      {
        id: 'playback.toggle',
        category: 'playback',
        titleKey: 'menu:commands.playbackToggle',
        shortcut: 'Space',
        when: (c) => c.analysis !== null,
        run: runA,
      },
      {
        id: 'view.commandPalette',
        category: 'view',
        titleKey: 'menu:commands.commandPalette',
        shortcut: 'Mod+K',
        allowWhenModalOpen: true,
        run: runPalette,
      },
    ];

    const spaceEvent = makeEvent({ key: ' ' });
    // Disabled when analysis is null
    expect(findMatchingCommand(spaceEvent, commands, makeCtx({ analysis: null }), { mac: false })).toBeNull();

    // Blocked when a modal is open
    const modalCtx = makeCtx({ hasModalOpen: true });
    expect(findMatchingCommand(spaceEvent, commands, modalCtx, { mac: false })).toBeNull();

    // Command palette still toggles when modal is open
    const paletteEvent = makeEvent({ key: 'k', ctrlKey: true });
    expect(findMatchingCommand(paletteEvent, commands, modalCtx, { mac: false })?.id).toBe(
      'view.commandPalette',
    );
  });

  it('matches navigation shortcuts Mod+1, Mod+2, and Mod+,', () => {
    expect(formatShortcut('Mod+1', true)).toBe('⌘1');
    expect(formatShortcut('Mod+2', false)).toBe('Ctrl+2');
    expect(formatShortcut('Mod+,', true)).toBe('⌘,');
    expect(formatShortcut('Mod+,', false)).toBe('Ctrl+,');

    expect(matchesShortcut(makeEvent({ key: '1', ctrlKey: true }), 'Mod+1', false)).toBe(true);
    expect(matchesShortcut(makeEvent({ key: '2', metaKey: true }), 'Mod+2', true)).toBe(true);
    expect(matchesShortcut(makeEvent({ key: ',', ctrlKey: true }), 'Mod+,', false)).toBe(true);
    expect(matchesShortcut(makeEvent({ key: ',', metaKey: true }), 'Mod+,', true)).toBe(true);
  });

  it('intercepts plain Space in capture phase on focused toolbar buttons to toggle playback', () => {
    const playRun = vi.fn();
    const fakeAnalysis = { id: 'a1' } as unknown as AnalysisDetail;
    const commands: Command[] = [
      {
        id: 'playback.toggle',
        category: 'playback',
        titleKey: 'menu:commands.playbackToggle',
        shortcut: 'Space',
        when: (c) => c.activePage === 'workspace' && c.analysis !== null,
        run: playRun,
      },
    ];
    const buttonTarget = { tagName: 'BUTTON' } as unknown as EventTarget;
    const workspaceCtx = makeCtx({ activePage: 'workspace', analysis: fakeAnalysis });

    // Focused toolbar button with no popup open -> capture guard intercepts & plays
    const spaceOnButton = makeEvent({ key: ' ', code: 'Space', target: buttonTarget });
    expect(
      handleCaptureKeyDown(spaceOnButton, {
        commands,
        ctx: workspaceCtx,
        hasOpenPopup: false,
      }),
    ).toBe(true);
    expect(playRun).toHaveBeenCalledTimes(1);
    expect(spaceOnButton.preventDefault).toHaveBeenCalledTimes(1);
    expect(spaceOnButton.stopPropagation).toHaveBeenCalledTimes(1);

    // When a dropdown menu / dialog popup is open -> do NOT intercept
    const spaceWithMenu = makeEvent({ key: ' ', code: 'Space', target: buttonTarget });
    expect(
      handleCaptureKeyDown(spaceWithMenu, {
        commands,
        ctx: workspaceCtx,
        hasOpenPopup: true,
      }),
    ).toBe(false);
    expect(playRun).toHaveBeenCalledTimes(1);

    // Inside an input -> do NOT intercept
    const spaceInInput = makeEvent({
      key: ' ',
      code: 'Space',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    });
    expect(
      handleCaptureKeyDown(spaceInInput, {
        commands,
        ctx: workspaceCtx,
        hasOpenPopup: false,
      }),
    ).toBe(false);
    expect(playRun).toHaveBeenCalledTimes(1);

    // On library page -> playback.toggle predicate is false -> do NOT intercept
    const spaceOnLibrary = makeEvent({ key: ' ', code: 'Space', target: buttonTarget });
    expect(
      handleCaptureKeyDown(spaceOnLibrary, {
        commands,
        ctx: makeCtx({ activePage: 'library', analysis: fakeAnalysis }),
        hasOpenPopup: false,
      }),
    ).toBe(false);
    expect(playRun).toHaveBeenCalledTimes(1);
  });

  it('matches UI zoom shortcuts globally (including in inputs) and inspector toggle on workspace & library', () => {
    const inputTarget = { tagName: 'INPUT' } as unknown as EventTarget;
    const workspaceCtx = makeCtx({ activePage: 'workspace' });
    const libraryCtx = makeCtx({ activePage: 'library' });
    const settingsCtx = makeCtx({ activePage: 'settings' });

    // UI Zoom In: Mod+= and Mod++ (shifted +) work even inside inputs
    expect(
      findMatchingCommand(
        makeEvent({ key: '=', ctrlKey: true, target: inputTarget }),
        COMMANDS,
        workspaceCtx,
        { mac: false },
      )?.id,
    ).toBe('view.uiZoomIn');
    expect(
      findMatchingCommand(
        makeEvent({ key: '+', shiftKey: true, metaKey: true, target: inputTarget }),
        COMMANDS,
        libraryCtx,
        { mac: true },
      )?.id,
    ).toBe('view.uiZoomIn');

    // UI Zoom Out: Mod+-
    expect(
      findMatchingCommand(
        makeEvent({ key: '-', ctrlKey: true, target: inputTarget }),
        COMMANDS,
        settingsCtx,
        { mac: false },
      )?.id,
    ).toBe('view.uiZoomOut');

    // UI Zoom Reset: Mod+0
    expect(
      findMatchingCommand(
        makeEvent({ key: '0', metaKey: true, target: inputTarget }),
        COMMANDS,
        workspaceCtx,
        { mac: true },
      )?.id,
    ).toBe('view.uiZoomReset');

    // Toggle Inspector (Mod+Alt+B) works on BOTH workspace and library, not on settings
    const inspectorEvent = makeEvent({ key: 'b', ctrlKey: true, altKey: true });
    expect(findMatchingCommand(inspectorEvent, COMMANDS, workspaceCtx, { mac: false })?.id).toBe(
      'view.toggleInspector',
    );
    expect(findMatchingCommand(inspectorEvent, COMMANDS, libraryCtx, { mac: false })?.id).toBe(
      'view.toggleInspector',
    );
    expect(
      findMatchingCommand(inspectorEvent, COMMANDS, settingsCtx, { mac: false }),
    ).toBeNull();
  });
});
