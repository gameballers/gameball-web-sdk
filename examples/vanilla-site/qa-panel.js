/* global Gameball */
(function () {
  // ?customer=, ?lang= and ?platform= (web, ios, android) override the local config so a test run can pick its identity.
  const params = new URLSearchParams(window.location.search);
  const cfg = Object.assign({}, window.GB_CONFIG, params.get('customer') ? { customerId: params.get('customer') } : {}, params.get('lang') ? { lang: params.get('lang') } : {}, params.get('platform') ? { platform: params.get('platform') } : {});
  // ?widget=off: no widget. Default: the one hosted for alpha.
  const widgetMode = params.get('widget') === 'off' ? 'off' : 'hosted';
  // On a "localhost" page the widget looks for its templates in its own repo's dist/.
  if (widgetMode !== 'off' && window.location.hostname === 'localhost') {
    window.location.replace(window.location.href.replace('//localhost', '//127.0.0.1'));
    return;
  }
  const $ = (qa) => document.querySelector(`[data-qa="${qa}"]`);
  const logEl = $('qa-log');
  const state = { log: [], lastMessage: null, pending: null, sdk: Gameball };
  window.__gbQA = state;

  function log(line) {
    const stamped = `${new Date().toISOString().slice(11, 23)} ${line}`;
    state.log.push(stamped);
    logEl.textContent = state.log.slice(-200).join('\n');
    logEl.scrollTop = logEl.scrollHeight;
  }
  // Mirror the SDK's console diagnostics into the panel.
  const nativeLog = console.log.bind(console);
  console.log = (...args) => { nativeLog(...args); if (typeof args[0] === 'string' && args[0].startsWith('[GameballIAM]')) log(args.join(' ').replace('[GameballIAM] ', '')); };

  function status() {
    const chip = $('qa-status');
    chip.textContent = Gameball.isInAppMessagingStarted ? (state.pending ? `Waiting: ${state.pending}` : 'Messages on') : 'Messages off';
  }
  function setLang(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
  function metadata() {
    const out = {};
    for (let i = 1; i <= 3; i++) {
      const k = $(`qa-meta-key-${i}`).value.trim();
      const v = $(`qa-meta-value-${i}`).value.trim();
      if (!k) continue;
      out[k] = v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
    }
    return out;
  }

  if (!cfg || !cfg.apiKey || cfg.apiKey.startsWith('PASTE')) {
    log('examples/config.local.js is missing or unfilled — copy examples/config.example.js and add the alpha API key');
    return;
  }
  $('qa-customer').value = cfg.customerId;
  $('qa-lang').value = cfg.lang;
  setLang(cfg.lang);

  const widget = widgetMode === 'off' ? false : { scriptUrl: 'https://assets.gameball.co/alpha/widget/js/gameball-init.min.js' };
  Gameball.init({ apiKey: cfg.apiKey, apiBaseUrl: cfg.apiBaseUrl, lang: cfg.lang, platform: cfg.platform, debug: true, widget, sessionToken: cfg.sessionToken });
  Gameball.onInAppMessage((m) => { state.lastMessage = m; log(`selected ${m.type} ${m.id}: ${m.header ?? ''} ${m.body ?? ''}`.trim()); });

  const startOptions = () => ({
    onNavigate: (route, args) => log(`onNavigate ${route} ${JSON.stringify(args ?? {})}`),
    onAction: (m, button, action) => { log(`onAction ${m.id} ${button ? `button ${button.id}` : 'surface'} → ${action.type}`); return false; },
    beforeDisplay: (m) => { log(`beforeDisplay ${m.id} → show`); return 'show'; },
  });

  $('qa-identify').addEventListener('click', async () => {
    const id = $('qa-customer').value.trim();
    await Gameball.identify(id, { preferredLanguage: $('qa-lang').value });
    log(`identified ${id}`);
    status();
  });
  $('qa-start').addEventListener('click', () => { Gameball.startInAppMessaging({ customerId: $('qa-customer').value.trim(), ...startOptions() }); setTimeout(status, 50); });
  $('qa-stop').addEventListener('click', () => { Gameball.stopInAppMessaging(); status(); });
  $('qa-lang').addEventListener('change', async (e) => {
    setLang(e.target.value);
    await Gameball.identify($('qa-customer').value.trim(), { preferredLanguage: e.target.value });
    log(`language → ${e.target.value} (applies at the next session)`);
  });
  $('qa-overlay').addEventListener('change', (e) => { Gameball.setOverlayOpen(e.target.checked); log(`host overlay ${e.target.checked ? 'open' : 'closed'}`); });
  const fire = () => { const name = $('qa-event-name').value.trim(); const meta = metadata(); log(`fire ${name} ${JSON.stringify(meta)}`); return Gameball.sendEvent(name, meta); };
  $('qa-fire').addEventListener('click', fire);
  $('qa-fire-delayed').addEventListener('click', () => { log('firing in 5 s'); setTimeout(fire, 5000); });
  $('qa-purchase').addEventListener('click', () => Gameball.logPurchase({ productId: $('qa-purchase-product').value, price: Number($('qa-purchase-price').value), currency: 'EGP' }));
  $('qa-clear-storage').addEventListener('click', () => { Object.keys(localStorage).filter((k) => k.startsWith('gameball_iam_')).forEach((k) => localStorage.removeItem(k)); log('SDK storage cleared'); });
  $('qa-show-cache').addEventListener('click', () => { const pre = $('qa-cache'); pre.hidden = !pre.hidden; pre.textContent = localStorage.getItem('gameball_iam_campaign_cache') ?? '(no cache)'; });
  $('shop-add-to-cart').addEventListener('click', () => Gameball.sendEvent('add_to_cart', { price: 1200, category: 'shoes' }));
  $('shop-view-product').addEventListener('click', () => Gameball.sendEvent('view_product_page', { productId: 'backpack' }));

  // ---- widget
  const widgetStatus = () => {
    const open = !!document.querySelector('.gb_main_container.opened');
    $('qa-widget-status').textContent = widgetMode === 'off' ? 'Widget off' : open ? 'Widget open' : window.GbSdk?.app ? 'Widget loaded' : 'Widget loading';
  };
  document.addEventListener('gb:revealed', () => log(`widget ready for ${window.GbSdk.getSettings().playerUniqueId || 'a guest'}`));
  $('qa-widget-toggle').textContent = widgetMode === 'off' ? 'Turn widget on' : 'Turn widget off';
  $('qa-widget-toggle').addEventListener('click', () => {
    if (widgetMode === 'off') params.delete('widget'); else params.set('widget', 'off');
    window.location.search = params.toString();
  });
  $('qa-profile').addEventListener('click', () => Gameball.showProfile());
  $('qa-widget-open').addEventListener('click', () => Gameball.openWidget());
  $('qa-widget-close').addEventListener('click', () => { log('closing the widget in 3 s'); setTimeout(() => Gameball.closeWidget(), 3000); });
  setInterval(() => { status(); widgetStatus(); }, 1000);
  log('ready — Identify, then Start');
})();
