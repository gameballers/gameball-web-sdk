import { Injectable, NgZone, OnDestroy, inject } from '@angular/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import type { PluginListenerHandle } from '@capacitor/core';

export type CommandHandler = (params: URLSearchParams) => unknown;

/**
 * The driver's channel into the app. A simulator cannot type into the QA panel, so the run sends
 * `gbqa://cmd/<name>?<params>` deep links (delivered by @capacitor/app as `appUrlOpen`) and reads
 * the panel's log lines back over HTTP. Both halves exist only in this sample; the SDK knows
 * nothing about either.
 */
@Injectable({ providedIn: 'root' })
export class QaCommandService implements OnDestroy {
  private readonly zone = inject(NgZone);
  private handlers: Record<string, CommandHandler> = {};
  private listener: PluginListenerHandle | null = null;
  private stateListener: PluginListenerHandle | null = null;
  private poller: ReturnType<typeof setInterval> | null = null;
  private reportUrl: string | null = null;
  private log: ((line: string) => void) | null = null;
  private readonly outbox: { t: number; line: string }[] = [];
  private draining = false;
  private visibilityBound = false;

  register(options: { handlers: Record<string, CommandHandler>; log: (line: string) => void; reportUrl?: string }): void {
    this.handlers = options.handlers;
    this.log = options.log;
    this.reportUrl = options.reportUrl ?? null;
    if (this.listener) return;
    // Cold launches arrive as a gbqa:// URL; everything during a run arrives over the poll below.
    App.addListener('appUrlOpen', ({ url }) => void this.handleUrl(url)).then(
      (handle) => { this.listener = handle; },
      (error) => this.log?.(`cmd channel unavailable (${String(error)})`),
    );
    if (!this.stateListener) {
      App.addListener('appStateChange', ({ isActive }) => this.log?.(`app state ${isActive ? 'active' : 'background'}`)).then(
        (handle) => { this.stateListener = handle; },
        (error) => this.log?.(`app state channel unavailable (${String(error)})`),
      );
    }
    if (!this.visibilityBound) {
      // Page Visibility is what actually fires in a Capacitor 8 iOS WebView; logging it beside the
      // plugin's own event shows a run which signal produced the session boundary.
      document.addEventListener('visibilitychange', () => this.log?.(`visibility ${document.visibilityState}`));
      this.visibilityBound = true;
    }
    if (this.reportUrl && !this.poller) {
      const url = `${this.reportUrl}/cmd`;
      this.zone.runOutsideAngular(() => {
        this.poller = setInterval(() => void this.poll(url), 500);
      });
      this.log?.('cmd channel polling the QA collector');
    }
  }

  private async poll(url: string): Promise<void> {
    try {
      void this.drain();
      const response = await fetch(url, { cache: 'no-store' });
      if (response.status !== 200) return;
      const command = (await response.json()) as { name?: string; query?: string };
      if (!command?.name) return;
      await this.zone.run(() => this.dispatch(command.name!, new URLSearchParams(command.query ?? '')));
    } catch {
      // No collector on the other end: this sample still works by hand.
    }
  }

  ngOnDestroy(): void {
    void this.listener?.remove();
    void this.stateListener?.remove();
    this.listener = null;
    this.stateListener = null;
    if (this.poller) clearInterval(this.poller);
    this.poller = null;
  }

  /**
   * Queues a line for the collector. Anything logged as iOS suspends the WebView (the app-state
   * change itself, the analytics flush) cannot be posted then, so lines stay buffered until a
   * later drain succeeds — the poll loop drains on every tick once the app is live again.
   */
  report(line: string): void {
    if (!this.reportUrl) return;
    this.outbox.push({ t: Date.now(), line });
    if (this.outbox.length > 500) this.outbox.splice(0, this.outbox.length - 500);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.draining || !this.reportUrl) return;
    this.draining = true;
    try {
      while (this.outbox.length > 0) {
        const entry = this.outbox[0]!;
        const response = await fetch(`${this.reportUrl}/log`, {
          method: 'POST',
          keepalive: true,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(entry),
        });
        if (!response.ok) break;
        this.outbox.shift();
      }
    } catch {
      // Suspended or no collector: the lines stay queued for the next drain.
    } finally {
      this.draining = false;
    }
  }

  private async handleUrl(raw: string): Promise<void> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      this.log?.(`cmd unparseable ${raw}`);
      return;
    }
    // gbqa://cmd/fire?event=qa_show → host "cmd", pathname "/fire".
    await this.dispatch(url.pathname.replace(/^\/+/, '') || url.host, url.searchParams);
  }

  private async dispatch(name: string, params: URLSearchParams): Promise<void> {
    const handler = this.handlers[name];
    if (!handler) { this.log?.(`cmd unknown ${name}`); return; }
    this.log?.(`cmd ${name} ${params.toString()}`.trim());
    try {
      await handler(params);
    } catch (error) {
      this.log?.(`cmd ${name} failed (${String(error)})`);
    }
  }

  /** Asks the native App plugin directly: proves whether the plugin's native half is loaded. */
  async probePlugin(): Promise<string> {
    const parts: string[] = [];
    try {
      const info = await App.getInfo();
      parts.push(`getInfo=${info.version}/${info.build}`);
    } catch (error) {
      parts.push(`getInfo failed (${String(error)})`);
    }
    try {
      const state = await App.getState();
      parts.push(`getState.isActive=${String(state.isActive)}`);
    } catch (error) {
      parts.push(`getState failed (${String(error)})`);
    }
    return parts.join(' ');
  }

  /** Closes the in-app browser sheet a message opened, so the next case starts on the app. */
  static async closeBrowser(): Promise<void> {
    try {
      await Browser.close();
    } catch {
      // Nothing open, or the platform has no sheet to close.
    }
  }
}
