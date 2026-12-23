import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Gameball } from '@gameball/web-sdk';

export type CommandHandler = (params: URLSearchParams) => unknown;

/**
 * The driver's channel into the app, framework-free: the same contract as the Ionic Angular
 * sample's QaCommandService. Log lines are posted to the collector (buffered, because iOS
 * suspends the WebView mid-post) and commands are polled from it, since a driver cannot type
 * into a WebView. Nothing here is part of the SDK.
 */
export function startQaChannel(options: {
  reportUrl?: string;
  log: (line: string) => void;
  handlers: Record<string, CommandHandler>;
}): () => void {
  const { reportUrl, log, handlers } = options;
  const outbox: { t: number; line: string }[] = [];
  let draining = false;

  const drain = async (): Promise<void> => {
    if (draining || !reportUrl) return;
    draining = true;
    try {
      while (outbox.length > 0) {
        const response = await fetch(`${reportUrl}/log`, {
          method: 'POST',
          keepalive: true,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(outbox[0]),
        });
        if (!response.ok) break;
        outbox.shift();
      }
    } catch {
      // Suspended or no collector: the lines stay queued for the next drain.
    } finally {
      draining = false;
    }
  };

  const dispatch = async (name: string, params: URLSearchParams): Promise<void> => {
    const handler = handlers[name];
    if (!handler) { log(`cmd unknown ${name}`); return; }
    log(`cmd ${name} ${params.toString()}`.trim());
    try {
      await handler(params);
    } catch (error) {
      log(`cmd ${name} failed (${String(error)})`);
    }
  };

  const report = (line: string): void => {
    if (!reportUrl) return;
    outbox.push({ t: Date.now(), line });
    if (outbox.length > 500) outbox.splice(0, outbox.length - 500);
    void drain();
  };

  const poller = reportUrl
    ? setInterval(() => {
        void drain();
        void fetch(`${reportUrl}/cmd`, { cache: 'no-store' })
          .then(async (response) => {
            if (response.status !== 200) return;
            const command = (await response.json()) as { name?: string; query?: string };
            if (command?.name) await dispatch(command.name, new URLSearchParams(command.query ?? ''));
          })
          .catch(() => undefined);
      }, 500)
    : null;

  const stateListener = App.addListener('appStateChange', ({ isActive }) => log(`app state ${isActive ? 'active' : 'background'}`));
  const urlListener = App.addListener('appUrlOpen', ({ url }) => {
    try {
      const parsed = new URL(url);
      void dispatch(parsed.pathname.replace(/^\/+/, '') || parsed.host, parsed.searchParams);
    } catch {
      log(`cmd unparseable ${url}`);
    }
  });
  const onVisibility = () => log(`visibility ${document.visibilityState}`);
  document.addEventListener('visibilitychange', onVisibility);

  channelReport = report;
  if (reportUrl) log('cmd channel polling the QA collector');

  return () => {
    if (poller) clearInterval(poller);
    void stateListener.then((h) => h.remove());
    void urlListener.then((h) => h.remove());
    document.removeEventListener('visibilitychange', onVisibility);
    channelReport = null;
  };
}

let channelReport: ((line: string) => void) | null = null;

/** Called by the panel for every log line it records. */
export function reportLine(line: string): void {
  channelReport?.(line);
}

export async function closeBrowser(): Promise<void> {
  try {
    await Browser.close();
  } catch {
    // Nothing open, or no sheet on this platform.
  }
}

/** Clicks inside the SDK's shadow root: the only way a queued command can act on a message. */
export function tapInMessage(selector: string, index: number): boolean {
  const root = document.querySelector('gameball-iam')?.shadowRoot ?? null;
  const nodes = root ? Array.from(root.querySelectorAll<HTMLElement>(selector)) : [];
  const node = nodes[index];
  if (!node) return false;
  node.click();
  return true;
}

/**
 * Closes whatever is showing the way a person would: the close glyph, else the scrim (a modal
 * whose campaign ships no close button is dismissed by tapping outside it), else Escape delivered
 * to the layer itself — the presenter listens there, so a keydown on `document` never reaches it.
 * A slide-up carries none of the three and simply auto-dismisses.
 */
export function dismissMessage(): boolean {
  if (tapInMessage('.gb-close', 0)) return true;
  if (tapInMessage('.gb-scrim', 0)) return true;
  // Neither rung proves the message closed — a scrim tap only closes when the campaign allows
  // it — so the driver verifies the screen with `probe-dom` rather than trusting this result.
  const layer = document.querySelector('gameball-iam')?.shadowRoot?.querySelector('.gb-layer');
  if (!layer) return false;
  layer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

export function sdkStorageKeys(): string[] {
  return Object.keys(localStorage).filter((key) => key.startsWith('gameball_iam_'));
}

export { Gameball };
