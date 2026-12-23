import { useCallback, useEffect, useRef, useState } from 'react';
import { Gameball, type InAppMessage } from '@gameball/web-sdk';
import type { GbConfig } from './gb-config';

/**
 * The same QA driver panel as examples/vanilla-site/qa-panel.js, as a React component: identical
 * `data-qa` ids and `window.__gbQA` so the Playwright suite drives both samples with one page object.
 */
export function QaPanel({ config }: { config: GbConfig | null }) {
  const [lines, setLines] = useState<string[]>([]);
  const [status, setStatus] = useState('Messages off');
  const [customer, setCustomer] = useState(config?.customerId ?? '');
  const [lang, setLang] = useState(config?.lang ?? 'en');
  const [eventName, setEventName] = useState('');
  const [meta, setMeta] = useState<[string, string][]>([['', ''], ['', ''], ['', '']]);
  const [product, setProduct] = useState('sku-1');
  const [price, setPrice] = useState('120');
  const [cache, setCache] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement>(null);
  const stateRef = useRef<{ log: string[]; lastMessage: unknown; pending: string | null; sdk: typeof Gameball }>({ log: [], lastMessage: null, pending: null, sdk: Gameball });

  const log = useCallback((line: string) => {
    const stamped = `${new Date().toISOString().slice(11, 23)} ${line}`;
    stateRef.current.log.push(stamped);
    setLines((prev) => [...prev.slice(-199), stamped]);
  }, []);

  useEffect(() => {
    window.__gbQA = stateRef.current;
    if (!config) {
      log('examples/config.local.js is missing or unfilled — copy examples/config.example.js and add the alpha API key');
      return;
    }
    // Mirror the SDK's console diagnostics into the panel.
    const nativeLog = console.log.bind(console);
    console.log = (...args: unknown[]) => {
      nativeLog(...args);
      if (typeof args[0] === 'string' && args[0].startsWith('[GameballIAM]')) log(args.join(' ').replace('[GameballIAM] ', ''));
    };
    const off = Gameball.onInAppMessage((m: InAppMessage) => {
      stateRef.current.lastMessage = m;
      log(`selected ${m.type} ${m.id}: ${m.header ?? ''} ${m.body ?? ''}`.trim());
    });
    const tick = setInterval(() => setStatus(Gameball.isInAppMessagingStarted ? 'Messages on' : 'Messages off'), 1000);
    log('ready — Identify, then Start');
    return () => { console.log = nativeLog; off(); clearInterval(tick); };
  }, [config, log]);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [lines]);

  const startOptions = () => ({
    onNavigate: (route: string, args?: Record<string, unknown>) => log(`onNavigate ${route} ${JSON.stringify(args ?? {})}`),
    onAction: (m: InAppMessage, button: { id: string } | null, action: { type: string }) => { log(`onAction ${m.id} ${button ? `button ${button.id}` : 'surface'} → ${action.type}`); return false; },
    beforeDisplay: (m: InAppMessage) => { log(`beforeDisplay ${m.id} → show`); return 'show' as const; },
  });

  const metadata = () => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of meta) {
      const key = k.trim();
      if (!key) continue;
      const value = v.trim();
      out[key] = value !== '' && !Number.isNaN(Number(value)) ? Number(value) : value;
    }
    return out;
  };

  const identify = async () => {
    await Gameball.identify(customer.trim(), { preferredLanguage: lang });
    log(`identified ${customer.trim()}`);
  };
  const fire = () => {
    const m = metadata();
    log(`fire ${eventName.trim()} ${JSON.stringify(m)}`);
    void Gameball.sendEvent(eventName.trim(), m);
  };
  const changeLang = async (next: string) => {
    setLang(next);
    document.documentElement.lang = next;
    document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
    await Gameball.identify(customer.trim(), { preferredLanguage: next });
    log(`language → ${next} (applies at the next session)`);
  };

  return (
    <section className="qa" aria-label="QA driver panel">
      <div className="qa-row">
        <span className="qa-chip" data-qa="qa-status">{status}</span>
        <label>Customer <input data-qa="qa-customer" value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
        <button data-qa="qa-identify" type="button" onClick={() => void identify()}>Identify</button>
        <button data-qa="qa-start" type="button" onClick={() => { Gameball.startInAppMessaging({ customerId: customer.trim(), ...startOptions() }); }}>Start</button>
        <button data-qa="qa-stop" type="button" onClick={() => Gameball.stopInAppMessaging()}>Stop</button>
        <label>Lang
          <select data-qa="qa-lang" value={lang} onChange={(e) => void changeLang(e.target.value)}>
            <option value="en">en</option><option value="ar">ar</option><option value="fr">fr</option>
          </select>
        </label>
        <label><input type="checkbox" data-qa="qa-overlay" onChange={(e) => { Gameball.setOverlayOpen(e.target.checked); log(`host overlay ${e.target.checked ? 'open' : 'closed'}`); }} /> Host overlay open</label>
      </div>
      <div className="qa-row">
        <label>Event <input data-qa="qa-event-name" placeholder="qa_show" value={eventName} onChange={(e) => setEventName(e.target.value)} /></label>
        {meta.map(([k, v], i) => (
          <span key={i}>
            <label>k{i + 1} <input data-qa={`qa-meta-key-${i + 1}`} value={k} onChange={(e) => setMeta((prev) => prev.map((pair, j) => (j === i ? [e.target.value, pair[1]] : pair)) as [string, string][])} /></label>
            <label>v{i + 1} <input data-qa={`qa-meta-value-${i + 1}`} value={v} onChange={(e) => setMeta((prev) => prev.map((pair, j) => (j === i ? [pair[0], e.target.value] : pair)) as [string, string][])} /></label>
          </span>
        ))}
        <button data-qa="qa-fire" type="button" onClick={fire}>Fire</button>
        <button data-qa="qa-fire-delayed" type="button" onClick={() => { log('firing in 5 s'); setTimeout(fire, 5000); }}>Fire in 5 s</button>
      </div>
      <div className="qa-row">
        <label>Product <input data-qa="qa-purchase-product" value={product} onChange={(e) => setProduct(e.target.value)} /></label>
        <label>Price <input data-qa="qa-purchase-price" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
        <button data-qa="qa-purchase" type="button" onClick={() => void Gameball.logPurchase({ productId: product, price: Number(price), currency: 'EGP' })}>Log purchase</button>
        <button data-qa="qa-clear-storage" type="button" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith('gameball_iam_')).forEach((k) => localStorage.removeItem(k)); log('SDK storage cleared'); }}>Clear SDK storage</button>
        <button data-qa="qa-show-cache" type="button" onClick={() => setCache((c) => (c === null ? localStorage.getItem('gameball_iam_campaign_cache') ?? '(no cache)' : null))}>Show cached sync</button>
      </div>
      <pre className="qa-log" data-qa="qa-log" aria-live="polite" ref={logRef}>{lines.join('\n')}</pre>
      <pre className="qa-cache" data-qa="qa-cache" hidden={cache === null}>{cache ?? ''}</pre>
    </section>
  );
}
