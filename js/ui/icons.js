// Inline SVG icons (original, simple shapes).
const S = (body, vb = '0 0 24 24') => `<svg viewBox="${vb}" aria-hidden="true" class="ico">${body}</svg>`;
const K = 'stroke="rgba(0,0,0,0.35)" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"';

export const ICONS = {
  coin: S(`<circle cx="12" cy="12" r="9.5" fill="#ffd23f" ${K}/><circle cx="12" cy="12" r="6" fill="none" stroke="#c98a12" stroke-width="1.5"/><path d="M12 8.5v7M10 10.2c0-1 4-1 4 .3s-4 1-4 2.6 4 1.2 4 .1" fill="none" stroke="#a8650a" stroke-width="1.6" stroke-linecap="round"/>`),
  pearl: S(`<circle cx="12" cy="12" r="8.5" fill="#f1ecff" ${K}/><circle cx="9" cy="9" r="2.6" fill="#fff"/><path d="M15 17a6 6 0 0 0 2.5-4" stroke="#b9a6ff" stroke-width="1.6" fill="none" stroke-linecap="round"/>`),
  gear: S(`<path d="M12 2.8l1.6 2.3 2.7-.7.7 2.7 2.4 1.5-1.2 2.5 1.2 2.5-2.4 1.5-.7 2.7-2.7-.7L12 21.2l-1.6-2.3-2.7.7-.7-2.7-2.4-1.5L5.8 12 4.6 9.5 7 8l.7-2.7 2.7.7z" fill="#cfd8e3" ${K}/><circle cx="12" cy="12" r="3.2" fill="#7f8fa4" ${K}/>`),
  up: S(`<path d="M12 3l7 8h-4v9H9v-9H5z" fill="#3ee07a" ${K}/>`),
  book: S(`<path d="M4 5c3-1.5 5.5-1.5 8 .5 2.5-2 5-2 8-.5v14c-3-1.5-5.5-1.5-8 .5-2.5-2-5-2-8-.5z" fill="#4fc3f7" ${K}/><path d="M12 5.5v14" ${K}/><path d="M7 10.5c1 .8 2 .8 3 0-1-.8-2-.8-3 0zm2.9 0l1 -.8v1.6z" fill="#fff"/>`),
  shop: S(`<path d="M5 8h14l-1.2 12H6.2z" fill="#ff8a65" ${K}/><path d="M9 10V6.5a3 3 0 0 1 6 0V10" fill="none" ${K}/><path d="M9 14c1 1.5 5 1.5 6 0" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`),
  target: S(`<circle cx="12" cy="12" r="9" fill="#ff5d73" ${K}/><circle cx="12" cy="12" r="5.6" fill="#fff" ${K}/><circle cx="12" cy="12" r="2.3" fill="#ff5d73" ${K}/>`),
  rod: S(`<path d="M4 20L18 4" stroke="rgba(0,0,0,0.4)" stroke-width="3" stroke-linecap="round"/><path d="M4 20L18 4" stroke="#c8a165" stroke-width="2" stroke-linecap="round"/><path d="M18 4c2 4 1.5 9 .5 12" fill="none" stroke="#fff" stroke-width="1.2"/><circle cx="18.6" cy="17.5" r="2" fill="#ff3d3d" ${K}/><circle cx="7" cy="17" r="2.2" fill="#dfe6ee" ${K}/>`),
  bait: S(`<path d="M5 15c2-4 5-1 7-4s1-6 5-6" fill="none" stroke="rgba(0,0,0,0.3)" stroke-width="4.4" stroke-linecap="round"/><path d="M5 15c2-4 5-1 7-4s1-6 5-6" fill="none" stroke="#ff8fb1" stroke-width="3" stroke-linecap="round"/><path d="M6 19a3 3 0 0 0 5 0" fill="none" ${K}/>`),
  merge: S(`<path d="M5 5l6 7-6 7M19 5l-6 7 6 7" fill="none" stroke="rgba(0,0,0,0.3)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 5l6 7-6 7M19 5l-6 7 6 7" fill="none" stroke="#b07cff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`),
  tank: S(`<rect x="3" y="6" width="18" height="13" rx="3" fill="#4fc3f7" ${K}/><path d="M3 10c3-1.5 6 1.5 9 0s6-1.5 9 0" fill="none" stroke="#fff" stroke-width="1.4"/><path d="M8 15c1.5-1.5 3.5-1.5 5 0-1.5 1.5-3.5 1.5-5 0zm5 0l2-1.3v2.6z" fill="#ffb74d" ${K}/>`),
  bolt: S(`<path d="M13 2L5 14h6l-1 8 8-12h-6z" fill="#ffd23f" ${K}/>`),
  close: S(`<path d="M6 6l12 12M18 6L6 18" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>`),
  lock: S(`<rect x="5" y="10" width="14" height="10" rx="2.5" fill="#90a4ae" ${K}/><path d="M8 10V8a4 4 0 0 1 8 0v2" fill="none" ${K}/>`),
  check: S(`<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  gift: S(`<rect x="4" y="9" width="16" height="11" rx="2" fill="#ff5d73" ${K}/><rect x="3" y="7" width="18" height="4" rx="1.5" fill="#ff8a9b" ${K}/><path d="M12 7v13" stroke="#ffd23f" stroke-width="3"/><path d="M12 7c-2-4-6-3-4 0zm0 0c2-4 6-3 4 0z" fill="#ffd23f" ${K}/>`),
  trophy: S(`<path d="M7 4h10v4a5 5 0 0 1-10 0z" fill="#ffd23f" ${K}/><path d="M7 6H4.5a3 3 0 0 0 3 4M17 6h2.5a3 3 0 0 1-3 4" fill="none" ${K}/><path d="M10 13h4l1 5H9z" fill="#ffb300" ${K}/><rect x="7.5" y="18" width="9" height="3" rx="1" fill="#a0612b" ${K}/>`),
  calendar: S(`<rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="#fff" ${K}/><path d="M3.5 9.5h17" ${K}/><rect x="3.5" y="5" width="17" height="4.5" rx="2" fill="#ff5d73" ${K}/><path d="M8 3v4M16 3v4" ${K}/><circle cx="12" cy="14.5" r="2" fill="#4fc3f7"/>`),
  sound: S(`<path d="M4 9h4l5-4v14l-5-4H4z" fill="#4fc3f7" ${K}/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" ${K}/>`),
  music: S(`<path d="M9 17V6l10-2v11" fill="none" ${K}/><circle cx="6.5" cy="17.5" r="2.8" fill="#b07cff" ${K}/><circle cx="16.5" cy="15.5" r="2.8" fill="#b07cff" ${K}/>`),
  vibrate: S(`<rect x="8" y="3.5" width="8" height="17" rx="2" fill="#cfd8e3" ${K}/><path d="M4.5 8v8M19.5 8v8" ${K}/>`),
  star: S(`<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="#ffd23f" ${K}/>`),
  fish: S(`<path d="M3 12c3-5 10-6 14-1l4-3v8l-4-3c-4 5-11 4-14-1z" fill="#ffb74d" ${K}/><circle cx="7.5" cy="11" r="1.3" fill="#13202c"/>`),
  globe: S(`<circle cx="12" cy="12" r="9" fill="#3ee0a1" ${K}/><path d="M7 7c3 1 2 4 5 4s2 4 0 6M15 4.5c-1 2 1 3 3 3" fill="none" stroke="#1b7a52" stroke-width="1.6"/>`),
  hand: S(`<path d="M9 21c-2-2-4-5-4-7 0-1.2 1.6-1.6 2.4-.5L9 15V5.5a1.5 1.5 0 0 1 3 0V11a1.5 1.5 0 0 1 3 0v1a1.5 1.5 0 0 1 3 0V17c0 2-1 3-2 4z" fill="#fff" ${K}/>`),
};

export const icon = (name) => ICONS[name] || '';
