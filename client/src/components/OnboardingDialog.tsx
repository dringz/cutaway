import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePrefsStore, type LanguagePref, type ThemePref } from '@/state/prefsStore';
import { useUIStore } from '@/state/uiStore';
import { CutawayAppIcon, CutawayWordmark } from '@/components/brand/CutawayBrand';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

const TOTAL_STEPS = 4;

type OnboardingThemeId = 'mist-neutral' | 'graphite-neutral' | 'mist' | 'obsidian';

interface ThemeSwatchDef {
  id: OnboardingThemeId;
  app: string;
  surface1: string;
  surface2: string;
  stage: string;
  accent: string;
  line: string;
}

const QUICK_THEME_SWATCHES: readonly ThemeSwatchDef[] = [
  {
    id: 'mist-neutral',
    app: '#D0D0D0',
    surface1: '#E6E6E6',
    surface2: '#DADADA',
    stage: '#171717',
    accent: '#4E58E8',
    line: 'rgb(0 0 0 / 0.12)',
  },
  {
    id: 'graphite-neutral',
    app: '#1D1D1D',
    surface1: '#292929',
    surface2: '#333333',
    stage: '#141414',
    accent: '#7A84FF',
    line: 'rgb(255 255 255 / 0.12)',
  },
  {
    id: 'mist',
    app: '#CCD1DC',
    surface1: '#E4E7EE',
    surface2: '#D8DCE6',
    stage: '#171920',
    accent: '#4E58E8',
    line: 'rgb(15 23 42 / 0.12)',
  },
  {
    id: 'obsidian',
    app: '#07080B',
    surface1: '#14161D',
    surface2: '#1C1F28',
    stage: '#0B0D12',
    accent: '#6E77FF',
    line: 'rgb(255 255 255 / 0.12)',
  },
] as const;

const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: LanguagePref;
  labelKey: 'common:language.system' | 'common:language.zh-CN' | 'common:language.en';
}> = [
  { value: 'system', labelKey: 'common:language.system' },
  { value: 'zh-CN', labelKey: 'common:language.zh-CN' },
  { value: 'en', labelKey: 'common:language.en' },
];

/**
 * Step 1: Ceremonial 3D glass aperture framing Cutaway's emblem & sweeping light horizon.
 */
function StageWelcome(): React.JSX.Element {
  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ perspective: '960px' }}
    >
      {/* Atmospheric cinema spotlights */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-52 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-90 blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--color-accent) 26%, transparent) 0%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[62%] h-24 w-64 -translate-x-1/2 rounded-full opacity-55 blur-2xl"
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--color-playhead) 22%, transparent) 0%, transparent 75%)',
        }}
      />

      {/* Sculptural 3D floating emblem composition */}
      <div className="cs-onboard-tilt relative flex items-center justify-center">
        {/* Back floating translucent film slice (left) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 h-24 w-28 rounded-xl border border-white/[0.08] bg-white/[0.03] shadow-2xl backdrop-blur-sm"
          style={{ transform: 'translateZ(-42px) rotateY(14deg)' }}
        >
          <div className="absolute inset-x-3 bottom-3 h-1 rounded-full bg-white/[0.08]" />
        </div>

        {/* Back floating translucent film slice (right) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 h-24 w-28 rounded-xl border border-white/[0.08] bg-white/[0.03] shadow-2xl backdrop-blur-sm"
          style={{ transform: 'translateZ(-42px) rotateY(-14deg)' }}
        >
          <div className="absolute inset-x-3 top-3 h-1 rounded-full bg-white/[0.08]" />
        </div>

        {/* Center ceremonial glass plaque */}
        <div
          className="relative flex flex-col items-center gap-3.5 rounded-2xl border border-white/[0.13] px-10 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.55)] backdrop-blur-md"
          style={{
            background:
              'linear-gradient(155deg, rgb(255 255 255 / 0.09) 0%, rgb(255 255 255 / 0.025) 55%, rgb(0 0 0 / 0.2) 100%)',
            transform: 'translateZ(18px)',
          }}
        >
          {/* Specular top hairline */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
          />

          <CutawayAppIcon className="h-14 w-14 rounded-[16px] shadow-[0_10px_28px_rgba(0,0,0,0.45)] ring-1 ring-white/15" />
          <CutawayWordmark className="h-[18px] w-auto text-white/95" />
        </div>
      </div>

      {/* Minimal sweeping light horizon along bottom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-14 bottom-5 h-[2px] overflow-hidden rounded-full bg-white/[0.07]"
      >
        <div className="cs-onboard-sweep relative h-full w-full">
          <div className="absolute inset-y-0 left-1/2 w-28 -translate-x-1/2 bg-gradient-to-r from-transparent via-playhead to-transparent" />
        </div>
      </div>
    </div>
  );
}

/**
 * Step 2: Sculptural 3D glass plane with luminous rhythm wave & vertical cut blades.
 */
function StageRhythm(): React.JSX.Element {
  const cutXs = [82, 166, 258, 332];

  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ perspective: '980px' }}
    >
      {/* Ambient glow beneath plane */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[56%] h-36 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--color-viz-pacing) 24%, transparent) 0%, transparent 72%)',
        }}
      />

      <div className="cs-onboard-plane relative w-[410px] max-w-[86%]">
        <div
          className="relative overflow-hidden rounded-2xl border border-white/[0.12] px-4 py-5 shadow-[0_28px_60px_rgba(0,0,0,0.52)]"
          style={{
            background:
              'linear-gradient(160deg, rgb(255 255 255 / 0.08) 0%, rgb(255 255 255 / 0.02) 60%, rgb(0 0 0 / 0.25) 100%)',
          }}
        >
          {/* Specular top edge */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
          />

          <svg
            viewBox="0 0 400 132"
            fill="none"
            aria-hidden="true"
            className="h-[132px] w-full overflow-visible"
          >
            <defs>
              <linearGradient id="cs-ob-wave-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-viz-pacing)" stopOpacity="0.34" />
                <stop offset="100%" stopColor="var(--color-viz-pacing)" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="cs-ob-wave-stroke" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.55" />
                <stop offset="48%" stopColor="var(--color-viz-pacing)" stopOpacity="1" />
                <stop offset="100%" stopColor="var(--color-playhead)" stopOpacity="0.95" />
              </linearGradient>
              <linearGradient id="cs-ob-cut-blade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-cut)" stopOpacity="0.95" />
                <stop offset="100%" stopColor="var(--color-cut)" stopOpacity="0.06" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal guide hairlines */}
            <line x1="10" y1="42" x2="390" y2="42" stroke="white" strokeOpacity="0.06" strokeWidth="1" />
            <line x1="10" y1="78" x2="390" y2="78" stroke="white" strokeOpacity="0.06" strokeWidth="1" />
            <line x1="10" y1="112" x2="390" y2="112" stroke="white" strokeOpacity="0.1" strokeWidth="1" />

            {/* Luminous pacing ribbon area */}
            <path
              d="M12 96 C 46 92, 62 56, 94 60 C 126 64, 144 26, 178 34 C 212 42, 226 16, 260 28 C 292 39, 310 20, 342 36 C 364 47, 376 58, 390 52 L 390 112 L 12 112 Z"
              fill="url(#cs-ob-wave-area)"
            />

            {/* Animated main rhythm curve */}
            <path
              d="M12 96 C 46 92, 62 56, 94 60 C 126 64, 144 26, 178 34 C 212 42, 226 16, 260 28 C 292 39, 310 20, 342 36 C 364 47, 376 58, 390 52"
              stroke="url(#cs-ob-wave-stroke)"
              strokeWidth="2.4"
              strokeLinecap="round"
              className="cs-onboard-draw"
            />

            {/* Sculptural vertical cut blades */}
            {cutXs.map((x, idx) => (
              <g key={x}>
                <line
                  x1={x}
                  y1={16}
                  x2={x}
                  y2={112}
                  stroke="url(#cs-ob-cut-blade)"
                  strokeWidth="1.5"
                />
                <circle
                  cx={x}
                  cy={16}
                  r="3"
                  fill="var(--color-cut)"
                  className="cs-onboard-pulse"
                  style={{
                    transformBox: 'fill-box',
                    transformOrigin: 'center',
                    animationDelay: `${idx * 0.45}s`,
                  }}
                />
              </g>
            ))}

            {/* Minimal segmented rhythm base strip */}
            <rect x="12" y="120" width="66" height="5" rx="2.5" fill="white" fillOpacity="0.14" />
            <rect x="84" y="120" width="78" height="5" rx="2.5" fill="white" fillOpacity="0.22" />
            <rect x="168" y="120" width="86" height="5" rx="2.5" fill="var(--color-accent)" fillOpacity="0.82" />
            <rect x="260" y="120" width="68" height="5" rx="2.5" fill="white" fillOpacity="0.2" />
            <rect x="334" y="120" width="56" height="5" rx="2.5" fill="white" fillOpacity="0.14" />
          </svg>
        </div>
      </div>
    </div>
  );
}

/**
 * Step 3: Three floating 3D translucent glass layers (Color Spectrum, Shot Frames, Playhead).
 */
function StagePerspectives(): React.JSX.Element {
  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ perspective: '1040px' }}
    >
      {/* Atmospheric glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-44 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--color-accent) 24%, transparent) 0%, transparent 72%)',
        }}
      />

      <div className="cs-onboard-layers relative h-[156px] w-[340px]">
        {/* Back layer: Cinema color spectrum ribbon */}
        <div
          className="absolute inset-x-4 top-1 h-[96px] overflow-hidden rounded-xl border border-white/[0.1] p-3 shadow-[0_18px_40px_rgba(0,0,0,0.45)] backdrop-blur-sm"
          style={{
            background:
              'linear-gradient(145deg, rgb(255 255 255 / 0.06) 0%, rgb(255 255 255 / 0.015) 100%)',
            transform: 'translate3d(-14px, -6px, -36px)',
          }}
        >
          <div
            className="h-full w-full rounded-lg opacity-80"
            style={{
              background:
                'linear-gradient(90deg, #27344d 0%, #4b5d8a 18%, #7a84ff 34%, #c77d52 52%, #e6a856 68%, #475b78 85%, #232836 100%)',
            }}
          />
        </div>

        {/* Middle layer: Minimal segmented shot strip */}
        <div
          className="absolute inset-x-2 top-8 flex h-[92px] items-center gap-2 rounded-xl border border-white/[0.15] p-3 shadow-[0_22px_50px_rgba(0,0,0,0.55)] backdrop-blur-md"
          style={{
            background:
              'linear-gradient(155deg, rgb(28 30 38 / 0.88) 0%, rgb(16 17 22 / 0.92) 100%)',
            transform: 'translate3d(0px, 0px, 8px)',
          }}
        >
          <div className="h-full flex-[22] rounded-lg bg-white/[0.06] ring-1 ring-white/[0.07]" />
          <div className="relative h-full flex-[34] overflow-hidden rounded-lg bg-accent/22 ring-1 ring-accent/70">
            <div className="absolute inset-x-2 bottom-2 h-1 rounded-full bg-accent/75" />
          </div>
          <div className="h-full flex-[19] rounded-lg bg-white/[0.06] ring-1 ring-white/[0.07]" />
          <div className="h-full flex-[25] rounded-lg bg-white/[0.06] ring-1 ring-white/[0.07]" />
        </div>

        {/* Front layer: Luminous sweeping playhead plane */}
        <div
          className="pointer-events-none absolute inset-x-0 top-5 h-[108px] overflow-hidden rounded-xl"
          style={{ transform: 'translate3d(10px, 6px, 34px)' }}
        >
          <div className="cs-onboard-sweep relative h-full w-full">
            <div className="absolute inset-y-0 left-1/2 w-16 -translate-x-full bg-gradient-to-r from-transparent to-playhead/18" />
            <div className="absolute top-0 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-playhead shadow-[0_0_12px_var(--color-playhead)]" />
            <div className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-playhead shadow-[0_0_14px_var(--color-playhead)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Step 4: Dedicated full-panel Quick Setup layout (unmistakably interactive, not a visual stage).
 */
function StepQuickSetup({
  stepLabel,
  title,
  description,
  animClass,
}: {
  stepLabel: string;
  title: string;
  description: string;
  animClass: string;
}): React.JSX.Element {
  const { t } = useTranslation(['onboarding', 'common']);
  const language = usePrefsStore((s) => s.language);
  const setLanguage = usePrefsStore((s) => s.setLanguage);
  const theme = usePrefsStore((s) => s.theme);
  const setTheme = usePrefsStore((s) => s.setTheme);

  return (
    <div className={cn('px-7 pt-7 pb-2', animClass)}>
      {/* Dedicated Header */}
      <div className="mb-6">
        <span className="font-mono text-[11px] font-medium tabular-nums tracking-wider text-fg-3">
          {stepLabel}
        </span>
        <h2 className="mt-1.5 text-[19px] font-semibold tracking-tight text-fg-1">
          {title}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-fg-2">{description}</p>
      </div>

      {/* Interactive Configuration Controls */}
      <div className="space-y-5">
        {/* Language */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-fg-2">
            {t('onboarding:steps.setup.languageLabel')}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLanguage(opt.value)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-[12.5px] transition-colors cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    active
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg-1',
                  )}
                >
                  {active && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />}
                  <span className="truncate">{t(opt.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Appearance */}
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-fg-2">
            {t('onboarding:steps.setup.appearanceLabel')}
          </div>
          <div className="grid grid-cols-4 gap-2.5">
            {QUICK_THEME_SWATCHES.map((swatch) => {
              const active = theme === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => setTheme(swatch.id as ThemePref)}
                  aria-pressed={active}
                  className={cn(
                    'group flex flex-col gap-2 rounded-lg p-2 text-left transition-colors cursor-pointer',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    active
                      ? 'bg-accent-soft/80 ring-1 ring-accent'
                      : 'bg-surface-2/85 hover:bg-surface-3/85',
                  )}
                >
                  <div
                    className="relative flex h-12 w-full flex-col overflow-hidden rounded-[5px] border p-1"
                    style={{ backgroundColor: swatch.app, borderColor: swatch.line }}
                  >
                    <div className="flex min-h-0 flex-1 gap-1">
                      <div
                        className="w-3 rounded-[2px]"
                        style={{ backgroundColor: swatch.surface1 }}
                      />
                      <div
                        className="flex-1 rounded-[2px]"
                        style={{ backgroundColor: swatch.stage }}
                      />
                    </div>
                    <div
                      className="mt-1 flex h-2.5 items-center gap-0.5 rounded-[2px] px-0.5"
                      style={{ backgroundColor: swatch.surface1 }}
                    >
                      <span
                        className="h-1 flex-1 rounded-[1px]"
                        style={{ backgroundColor: swatch.surface2 }}
                      />
                      <span
                        className="h-1 flex-1 rounded-[1px]"
                        style={{ backgroundColor: swatch.accent }}
                      />
                      <span
                        className="h-1 flex-1 rounded-[1px]"
                        style={{ backgroundColor: swatch.surface2 }}
                      />
                    </div>
                    {active && (
                      <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white shadow-sm">
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  <span
                    className={cn(
                      'truncate px-0.5 text-[11.5px]',
                      active ? 'font-medium text-fg-1' : 'text-fg-2 group-hover:text-fg-1',
                    )}
                  >
                    {t(`onboarding:steps.setup.themes.${swatch.id}`)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OnboardingDialog(): React.JSX.Element {
  const { t } = useTranslation('onboarding');
  const open = useUIStore((s) => s.onboardingOpen);
  const setOpen = useUIStore((s) => s.setOnboardingOpen);
  const setOnboardingCompleted = usePrefsStore((s) => s.setOnboardingCompleted);

  const [step, setStep] = React.useState(0);
  const [direction, setDirection] = React.useState<1 | -1>(1);

  React.useEffect(() => {
    if (open) {
      setStep(0);
      setDirection(1);
    }
  }, [open]);

  const goToStep = React.useCallback((nextStep: number) => {
    setStep((prev) => {
      const clamped = Math.max(0, Math.min(TOTAL_STEPS - 1, nextStep));
      if (clamped !== prev) {
        setDirection(clamped > prev ? 1 : -1);
      }
      return clamped;
    });
  }, []);

  const completeAndClose = React.useCallback(() => {
    setOnboardingCompleted(true);
    setOpen(false);
  }, [setOnboardingCompleted, setOpen]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        completeAndClose();
      } else {
        setOpen(true);
      }
    },
    [completeAndClose, setOpen],
  );

  React.useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowRight' && step < TOTAL_STEPS - 1) {
        e.preventDefault();
        goToStep(step + 1);
      } else if (e.key === 'ArrowLeft' && step > 0) {
        e.preventDefault();
        goToStep(step - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, step, goToStep]);

  const stepMeta = [
    {
      title: t('steps.welcome.title'),
      description: t('steps.welcome.description'),
    },
    {
      title: t('steps.neural.title'),
      description: t('steps.neural.description'),
    },
    {
      title: t('steps.workspace.title'),
      description: t('steps.workspace.description'),
    },
    {
      title: t('steps.setup.title'),
      description: t('steps.setup.description'),
    },
  ] as const;

  const activeMeta = stepMeta[step] ?? stepMeta[0];
  const isFirst = step === 0;
  const isLast = step === TOTAL_STEPS - 1;
  const isSetupStep = step === TOTAL_STEPS - 1;
  const stepLabel = t('stepCounter', {
    current: String(step + 1).padStart(2, '0'),
    total: String(TOTAL_STEPS).padStart(2, '0'),
  });
  const stageAnimClass = direction >= 0 ? 'cs-onboard-stage-next' : 'cs-onboard-stage-prev';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideClose
        className="w-[92vw] max-w-[568px] overflow-hidden rounded-xl p-0 cs-onboard-dialog"
      >
        <DialogTitle className="sr-only">{t('dialogTitle')}</DialogTitle>
        <DialogDescription className="sr-only">{t('dialogDescription')}</DialogDescription>

        {/* Adaptive Close Button (high contrast over both dark showcase stage & setup surface) */}
        <button
          type="button"
          aria-label="Close"
          onClick={completeAndClose}
          className={cn(
            'absolute right-3.5 top-3.5 z-20 inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
            isSetupStep
              ? 'text-fg-2 hover:bg-surface-3 hover:text-fg-1'
              : 'text-white/60 hover:bg-white/12 hover:text-white',
          )}
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>

        {/* Body switches cleanly between Showcase Layout (Steps 1-3) and Dedicated Setup Layout (Step 4) */}
        <div className="min-h-[382px]">
          {isSetupStep ? (
            <StepQuickSetup
              key="setup-step"
              stepLabel={stepLabel}
              title={activeMeta.title}
              description={activeMeta.description}
              animClass={stageAnimClass}
            />
          ) : (
            <>
              {/* Sculptural Studio Showcase Stage */}
              <div
                className="relative h-[248px] w-full overflow-hidden border-b border-line"
                style={{
                  background:
                    'radial-gradient(120% 100% at 50% 0%, #1b1d24 0%, #111216 62%, #0c0d10 100%)',
                }}
              >
                <div key={`stage-${step}`} className={cn('h-full w-full', stageAnimClass)}>
                  {step === 0 && <StageWelcome />}
                  {step === 1 && <StageRhythm />}
                  {step === 2 && <StagePerspectives />}
                </div>
              </div>

              {/* Restrained Animated Text Block */}
              <div key={`copy-${step}`} className="px-7 pt-6 pb-2">
                <div
                  className="cs-onboard-text-in font-mono text-[11px] font-medium tabular-nums tracking-wider text-fg-3"
                >
                  {stepLabel}
                </div>
                <h2
                  className="cs-onboard-text-in mt-1.5 text-[19px] font-semibold tracking-tight text-fg-1"
                  style={{ animationDelay: '35ms' }}
                >
                  {activeMeta.title}
                </h2>
                <p
                  className="cs-onboard-text-in mt-1.5 min-h-[42px] text-[13.5px] leading-relaxed text-fg-2"
                  style={{ animationDelay: '75ms' }}
                >
                  {activeMeta.description}
                </p>
              </div>
            </>
          )}
        </div>

        {/* Anchored Footer Bar */}
        <div className="flex items-center justify-between gap-3 px-7 pb-6 pt-4">
          <div className="flex min-w-[76px] items-center">
            <Button variant="ghost" size="sm" onClick={completeAndClose}>
              {t('actions.skip')}
            </Button>
          </div>

          <div className="flex items-center gap-1.5" role="tablist" aria-label={t('dialogTitle')}>
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => {
              const isActive = idx === step;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={t('stepDotAria', { step: idx + 1 })}
                  onClick={() => goToStep(idx)}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-250 cursor-pointer cs-onboard-motion',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                    isActive
                      ? 'w-5 bg-accent'
                      : 'w-1.5 bg-fg-3/35 hover:bg-fg-3/65',
                  )}
                />
              );
            })}
          </div>

          <div className="flex min-w-[152px] items-center justify-end gap-1.5">
            {!isFirst && (
              <Button variant="ghost" size="sm" onClick={() => goToStep(step - 1)}>
                <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{t('actions.back')}</span>
              </Button>
            )}

            {isLast ? (
              <Button variant="primary" size="sm" onClick={completeAndClose}>
                <span>{t('actions.getStarted')}</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => goToStep(step + 1)}>
                <span>{t('actions.next')}</span>
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
