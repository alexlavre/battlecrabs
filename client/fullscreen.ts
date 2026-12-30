// Fullscreen + install-to-home-screen support.
//
// Reality check by platform:
// - Android Chrome / desktop browsers: element Fullscreen API works,
//   and screen.orientation.lock('landscape') works once fullscreen.
// - iPhone Safari: NO element fullscreen API at all (only <video>).
//   The only true fullscreen is launching from a Home Screen icon,
//   which needs the PWA manifest + apple-mobile-web-app-capable metas
//   in index.html. So on iPhone we show Share -> Add to Home Screen
//   guidance instead of a button that would silently do nothing.
// - iPad Safari: fullscreen exists (standard or webkit-prefixed).

export interface FullscreenEnv {
  /** document.fullscreenEnabled or webkit equivalent, and a request method exists. */
  apiSupported: boolean;
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** Launched from home-screen icon / installed PWA. */
  standalone: boolean;
}

export interface FullscreenSupport {
  /** Fullscreen button will actually work. */
  supported: boolean;
  isIos: boolean;
  standalone: boolean;
  /** Show "Add to Home Screen" guidance instead of a button. */
  needsHomeScreen: boolean;
}

export function isIosDevice(
  userAgent: string,
  platform: string,
  maxTouchPoints: number
): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  // iPadOS 13+ reports a desktop Mac UA; touch points give it away.
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

export function detectFullscreenSupport(env: FullscreenEnv): FullscreenSupport {
  const ios = isIosDevice(env.userAgent, env.platform, env.maxTouchPoints);
  return {
    supported: env.apiSupported && !env.standalone,
    isIos: ios,
    standalone: env.standalone,
    needsHomeScreen: ios && !env.apiSupported && !env.standalone,
  };
}

const HINT_DISMISSED_KEY = 'battlecrabs.fsHintDismissed';

interface WebkitDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function readEnv(): FullscreenEnv {
  const doc = document as WebkitDocument;
  const el = document.documentElement as WebkitElement;
  const apiSupported = Boolean(
    (document.fullscreenEnabled && el.requestFullscreen) ||
      (doc.webkitFullscreenEnabled && el.webkitRequestFullscreen)
  );
  const standalone =
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return {
    apiSupported,
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    standalone,
  };
}

export class FullscreenController {
  private support: FullscreenSupport;
  private joinBtn: HTMLButtonElement | null;
  private hudBtn: HTMLButtonElement | null;
  private hint: HTMLElement | null;
  private hintSteps: HTMLElement | null;
  private onResize: () => void;
  private isTouch: () => boolean;
  private resizeTimers: number[] = [];

  constructor(opts: { onResize: () => void; isTouch: () => boolean }) {
    this.onResize = opts.onResize;
    this.isTouch = opts.isTouch;
    this.support = detectFullscreenSupport(readEnv());
    this.joinBtn = document.getElementById('fullscreen-btn') as HTMLButtonElement | null;
    this.hudBtn = document.getElementById('fullscreen-hud-btn') as HTMLButtonElement | null;
    this.hint = document.getElementById('fs-hint');
    this.hintSteps = document.getElementById('fs-hint-steps');

    this.joinBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void this.toggle();
    });
    this.hudBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void this.toggle();
    });
    document.getElementById('fs-hint-toggle')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.hintSteps?.classList.toggle('hidden');
    });
    document.getElementById('fs-hint-dismiss')?.addEventListener('click', (e) => {
      e.preventDefault();
      try {
        localStorage.setItem(HINT_DISMISSED_KEY, '1');
      } catch {
        /* private mode: hint just returns next visit */
      }
      this.hint?.classList.add('hidden');
    });

    document.addEventListener('fullscreenchange', this.handleChange);
    document.addEventListener('webkitfullscreenchange', this.handleChange);
    window.addEventListener('orientationchange', this.scheduleResize);
    window.visualViewport?.addEventListener('resize', this.scheduleResize);

    if (this.support.standalone) document.body.classList.add('standalone');
    this.refresh();
  }

  /** Re-evaluate button/hint visibility (e.g. touch UI revealed late). */
  refresh(): void {
    const { supported, needsHomeScreen, standalone } = this.support;
    const inFs = this.isFullscreen();
    if (this.joinBtn) {
      this.joinBtn.classList.toggle('hidden', !supported);
      this.joinBtn.textContent = inFs ? '⛶ Exit fullscreen' : '⛶ FULLSCREEN';
      this.joinBtn.setAttribute('aria-pressed', String(inFs));
      // Prominent on touch join screen: browser chrome eats the
      // landscape playfield, so this is the first tap we want.
      this.joinBtn.classList.toggle('fs-prominent', this.isTouch() && !inFs);
    }
    if (this.hudBtn) {
      this.hudBtn.classList.toggle('hidden', !supported);
      this.hudBtn.classList.toggle('fs-active', inFs);
      this.hudBtn.classList.toggle('fs-pulse', this.isTouch() && !inFs && !standalone);
      this.hudBtn.title = inFs ? 'Exit fullscreen' : 'Fullscreen';
      this.hudBtn.setAttribute('aria-pressed', String(inFs));
    }
    if (this.hint) {
      let dismissed = false;
      try {
        dismissed = localStorage.getItem(HINT_DISMISSED_KEY) === '1';
      } catch {
        dismissed = false;
      }
      this.hint.classList.toggle('hidden', !needsHomeScreen || dismissed);
    }
  }

  isFullscreen(): boolean {
    const doc = document as WebkitDocument;
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  }

  async toggle(): Promise<void> {
    if (this.isFullscreen()) {
      await this.exit();
    } else {
      await this.enter();
    }
    this.refresh();
    this.scheduleResize();
  }

  async enter(): Promise<boolean> {
    const el = document.documentElement as WebkitElement;
    try {
      if (el.requestFullscreen) {
        try {
          // navigationUI:'hide' asks Android Chrome to drop its
          // browser chrome entirely; older engines may reject the
          // options dict, so fall back to the plain call.
          await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        } catch {
          await el.requestFullscreen();
        }
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else {
        return false;
      }
    } catch {
      return false; // denied (no gesture, iframe policy, ...): stay windowed
    }
    // Landscape lock only makes sense for touch play; desktop
    // fullscreen keeps the user's orientation. Android Chrome
    // honours this in fullscreen; everywhere else it rejects.
    if (this.isTouch()) {
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        await orientation.lock?.('landscape');
      } catch {
        /* unsupported (iOS, desktop): rotate overlay still covers us */
      }
    }
    return true;
  }

  async exit(): Promise<void> {
    const doc = document as WebkitDocument;
    try {
      screen.orientation.unlock();
    } catch {
      /* not locked / unsupported */
    }
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
    } catch {
      /* already out */
    }
  }

  private handleChange = (): void => {
    this.refresh();
    this.scheduleResize();
  };

  // Renderer + HUD must follow the new viewport. Fullscreen and
  // rotation settle over a few frames (mobile browser chrome
  // animates), so resize now, next frame, and once more after.
  private scheduleResize = (): void => {
    this.onResize();
    requestAnimationFrame(() => this.onResize());
    for (const t of this.resizeTimers) window.clearTimeout(t);
    this.resizeTimers = [120, 350].map((ms) =>
      window.setTimeout(() => this.onResize(), ms)
    );
  };
}
