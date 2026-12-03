// The script a product's customers put on their site (`/widget.js?p=<slug>`, docs/feedback/SPEC.md, "Install"):
// plain JavaScript made by the server per product, with the launcher settings and widget domains written in, so it
// makes no API call. On a page whose origin is not one of the widget domains it draws nothing. It draws the launcher,
// adds the iframe hidden once the page is idle, relays the host's `FeedbackWidget` queue (`open`, `close`, `identify`,
// `logout`, `page`) to it, and shows the unread badge the iframe reports. Runs in the Worker; the result runs on the
// customer's page.
import { originAllowed, type Product } from '../contract'

export type LoaderConfig = {
  slug: string
  /** The deploy's origin: the iframe's address and the only origin whose messages the loader reads. */
  origin: string
  domains: string
  name: string
  color: string
  align: 'left' | 'right'
  bottom: number
  side: number
  close: 'none' | 'collapse' | 'hide'
}

export const loaderConfig = (product: Product, origin: string): LoaderConfig => ({
  slug: product.slug, origin, domains: product.widget_domains, name: product.name, color: product.settings.color,
  align: product.settings.launcherAlign, bottom: product.settings.launcherBottom, side: product.settings.launcherSide, close: product.settings.launcherClose,
})

/** A script that accepts the queue and does nothing: unknown, archived, or widget-off products. */
export const IDLE_LOADER = '/* Widget tidak aktif. */\n(function(){var q=window.FeedbackWidget=window.FeedbackWidget||[];q.push=function(){return 0}})();\n'

/** JSON inside a script: `<` escaped so the text can never close a `<script>` tag on the host page. */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

export function loaderScript(config: LoaderConfig): string {
  return `/* Widget ${config.name}. */
(function () {
  'use strict';
  var cfg = ${json(config)};
  var allowed = ${originAllowed.toString()};
  var queue = window.FeedbackWidget = window.FeedbackWidget || [];
  if (queue.__fw) return;
  if (!allowed(location.origin, cfg.domains)) { queue.push = function () { return 0 }; return; }
  var pending = [], frame = null, ready = false, open = false, unread = 0, dismissed = false;
  var side = cfg.align === 'left' ? 'left' : 'right';
  var root = document.createElement('div');
  root.setAttribute('data-feedback-widget', cfg.slug);
  var shadow = root.attachShadow ? root.attachShadow({ mode: 'open' }) : root;
  var style = document.createElement('style');
  style.textContent = ':host{all:initial}' +
    '.fw-btn{position:fixed;z-index:2147483646;' + side + ':' + cfg.side + 'px;bottom:' + cfg.bottom + 'px;width:56px;height:56px;border-radius:28px;border:0;' +
    'background:' + cfg.color + ';color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center;transition:transform .16s ease-out}' +
    '.fw-btn:active{transform:scale(.96)}.fw-btn:focus-visible{outline:3px solid #fff;outline-offset:-6px}' +
    '.fw-badge{position:absolute;top:-2px;' + (side === 'left' ? 'right' : 'left') + ':-2px;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:#dc2626;color:#fff;font:600 12px/20px system-ui,sans-serif;text-align:center}' +
    '.fw-x{position:fixed;z-index:2147483646;' + side + ':' + (cfg.side + 44) + 'px;bottom:' + (cfg.bottom + 44) + 'px;width:22px;height:22px;border-radius:11px;border:0;background:#fff;color:#333;' +
    'box-shadow:0 1px 4px rgba(0,0,0,.25);cursor:pointer;font:16px/22px system-ui,sans-serif;padding:0}' +
    '.fw-tab{position:fixed;z-index:2147483646;' + side + ':0;bottom:' + (cfg.bottom + 60) + 'px;border:0;padding:10px 8px;writing-mode:vertical-rl;background:' + cfg.color + ';color:#fff;' +
    'font:600 13px system-ui,sans-serif;cursor:pointer;border-radius:' + (side === 'left' ? '0 8px 8px 0' : '8px 0 0 8px') + '}' +
    '.fw-frame{position:fixed;z-index:2147483647;' + side + ':' + cfg.side + 'px;bottom:' + (cfg.bottom + 68) + 'px;width:380px;height:min(640px,calc(100vh - ' + (cfg.bottom + 88) + 'px));' +
    'border:0;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);background:#fff;color-scheme:normal;visibility:hidden;opacity:0;transform:translateY(8px);transition:opacity .18s ease-out,transform .18s ease-out}' +
    '.fw-frame.fw-open{visibility:visible;opacity:1;transform:none}' +
    '@media (max-width:480px){.fw-frame{left:0;right:0;bottom:0;top:0;width:100%;height:100%;border-radius:0}}' +
    '@media (prefers-reduced-motion:reduce){.fw-frame,.fw-btn{transition:none}}';
  shadow.appendChild(style);

  var chat = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var cross = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'fw-btn';
  var badge = document.createElement('span');
  badge.className = 'fw-badge';
  badge.hidden = true;
  var dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'fw-x';
  dismiss.textContent = '\\u00d7';
  dismiss.setAttribute('aria-label', 'Sembunyikan tombol bantuan');
  var tab = document.createElement('button');
  tab.type = 'button';
  tab.className = 'fw-tab';
  tab.textContent = 'Bantuan';
  tab.hidden = true;

  function draw() {
    button.innerHTML = open ? cross : chat;
    button.appendChild(badge);
    button.setAttribute('aria-label', open ? 'Tutup ' + cfg.name : 'Buka bantuan ' + cfg.name + (unread ? ', ' + unread + ' pesan baru' : ''));
    button.setAttribute('aria-expanded', String(open));
    badge.hidden = open || !unread;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    button.hidden = dismissed && !open;
    dismiss.hidden = cfg.close === 'none' || open || dismissed;
    tab.hidden = !(dismissed && cfg.close === 'collapse') || open;
    if (frame) frame.className = open ? 'fw-frame fw-open' : 'fw-frame';
  }

  function send(message) {
    if (frame && ready) frame.contentWindow.postMessage(message, cfg.origin);
    else pending.push(message);
  }

  function mount() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.className = 'fw-frame';
    frame.title = 'Bantuan ' + cfg.name;
    frame.setAttribute('allow', 'clipboard-write');
    frame.src = cfg.origin + '/widget/' + encodeURIComponent(cfg.slug);
    frame.addEventListener('load', function () { frame.contentWindow.postMessage({ fw: 1, type: 'hello' }, cfg.origin); });
    shadow.appendChild(frame);
    draw();
  }

  function setOpen(value) {
    if (value === open) return;
    mount();
    open = value;
    if (open) dismissed = false;
    send({ fw: 1, type: open ? 'open' : 'close' });
    draw();
    if (!open) button.focus();
  }

  window.addEventListener('message', function (event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== cfg.origin) return;
    var data = event.data;
    if (!data || data.fw !== 1) return;
    if (data.type === 'ready') {
      ready = true;
      send({ fw: 1, type: 'page', url: location.href, title: document.title });
      var waiting = pending; pending = [];
      for (var i = 0; i < waiting.length; i++) frame.contentWindow.postMessage(waiting[i], cfg.origin);
    } else if (data.type === 'unread') {
      unread = Math.max(0, Number(data.count) || 0);
      draw();
    } else if (data.type === 'close') {
      setOpen(false);
    }
  });
  document.addEventListener('keydown', function (event) { if (open && event.key === 'Escape') setOpen(false); });

  function run(item) {
    if (!item || typeof item[0] !== 'string') return;
    var name = item[0];
    if (name === 'open') setOpen(true);
    else if (name === 'close') setOpen(false);
    else if (name === 'identify' && typeof item[1] === 'string') { mount(); send({ fw: 1, type: 'identify', token: item[1] }); }
    else if (name === 'logout') { mount(); send({ fw: 1, type: 'logout' }); }
    else if (name === 'page') send({ fw: 1, type: 'page', url: location.href, title: document.title });
  }

  button.addEventListener('click', function () { setOpen(!open); });
  tab.addEventListener('click', function () { dismissed = false; draw(); setOpen(true); });
  dismiss.addEventListener('click', function () { dismissed = true; draw(); if (cfg.close === 'collapse') tab.focus(); });
  shadow.appendChild(button);
  shadow.appendChild(dismiss);
  shadow.appendChild(tab);
  draw();
  (document.body || document.documentElement).appendChild(root);

  var earlier = queue.slice ? queue.slice() : [];
  queue.length = 0;
  queue.__fw = true;
  queue.push = function (item) { run(item); return 0; };
  for (var j = 0; j < earlier.length; j++) run(earlier[j]);
  var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 1500); };
  if (document.readyState === 'complete') idle(mount, { timeout: 4000 });
  else window.addEventListener('load', function () { idle(mount, { timeout: 4000 }); });
})();
`
}
