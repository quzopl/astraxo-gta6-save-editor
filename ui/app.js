'use strict';
(() => {
  const MOCK = new URLSearchParams(location.search).get('mock') === '1';
  // Phone (owner's ask 2026-12-02): the page opened on a phone through "Use on phone" (the PC's address, not 127.0.0.1),
  // or ?phone=1 in the demo. It gets the phone layout; the PC page and the Astra XO frame never do.
  const PHONE = new URLSearchParams(location.search).get('phone') === '1'
    || /^(10\.\d+|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+$/.test(location.hostname || '');   // the phone link is always this PC's home-network IP
  if (PHONE) document.documentElement.classList?.add('phone');
  // Layout in two parts (owner 2026-12-06: "move them all under the GTA VI Save Editor ... make our Editor bigger"):
  // Astra XO 1.6.43 loads the page twice. ?part=side draws only the left column (in Astra XO's own sidebar, under the
  // GTA VI Save Editor tile), ?part=main the page without it (the whole width). The side sends every click to the main
  // page (same origin, BroadcastChannel 'axo-editor-parts'), which runs it as its own; the main page asks the side to
  // draw again after each change. No part (older Astra XO, the browser): the page as before.
  const PART = PHONE ? '' : (['side', 'main'].includes(new URLSearchParams(location.search).get('part')) ? new URLSearchParams(location.search).get('part') : '');
  const PARTS = PART && typeof BroadcastChannel === 'function' ? new BroadcastChannel('axo-editor-parts') : null;
  if (PART) document.documentElement.classList?.add('part-' + PART);
  let menuOpen = false;               // phone: the side menu (the PC sidebar) slid in
  let fsUi = {open:false,path:'',data:null,loading:false,error:''};   // phone: the PC-folder browser sheet
  let phoneAt = 0;                    // PC: when Use on phone last read its status (the state poll re-reads it every 3 s)
  const root = document.getElementById('app');
  const LANGUAGE_KEY = 'gta6-save-editor.language';
  let lang = 'en';
  try { const saved = localStorage.getItem(LANGUAGE_KEY); if (Object.hasOwn(window.UI_COPY,saved)) lang = saved; } catch { /* Storage may be disabled. */ }
  let exited = false, quitting = false, quitError = '', failures = 0;
  let state = null, consoles = [], searched = false, pending = false, offline = false, astraxoLocked = false;
  let pickConsole = false, openDd = '', ddAnim = '', chosenOwner = '', view = '', aux = {}, toasts = [], shownPct = null, pctTarget = null, pctAnim = 0, audio = null, selected = '', draft = {}, draftVersion = '', pack = {tier:'',money:0,on:new Set()}, armory = {who:0,cls:'All'}, swap = {pick:'',user:'',folder:'',want:'',multi:false,many:new Map(),tab:'',ren:'',info:'',infoAt:0,delAll:''}, keyUi = {value:'',error:'',keyError:'',readyOn:'',demoAt:0}, carUi = {cls:'All',q:''}, celebrated = '', celebratedAt = 0, outfitUi = {who:0,edit:''}, unlockTab = 'vehicles', wardUi = {who:0,cat:'All',q:'',page:1,data:{},runs:{},again:false,loading:'',error:'',sel:{0:new Set(),1:new Set()},synced:{0:false,1:false},group:'all',open:new Set(),rows:{},code:{key:'',hex:'',n:0,res:null,loading:false,err:'',slot:''},custom:{0:new Map(),1:new Map()},cur:new Map(),wide:new Set(),full:new Set()}, deleted = false, localError = null, dismissedError = '';
  let scenario = 'edit', powerStart = 0, powerJob = null, mutation = 0, readSerial = 0;
  let trialOpen = false, trialAt = 0;   // 0.5.1: New features (Trial) group, closed again each time a save loads
  let editAgain = false;   // back on the edit page while prepared changes wait for upload
  let accountRetry = null;   // {job, body}: the account switch this page posted (/api/account), so Retry of that job sends the same account
  let lastScreen = '', enterAt = 0;   // the card entrance plays when the screen changes; a redraw during it continues it
  let swapOpen = false, foldUi = new Map();   // foldUi: balance groups the user opened or closed (2026-12-04)   // presentation only: Save Swap stays as the user left it
  let restoreOn = false;   // 1.0.3 Restore my saves is under way (restoreView): Save Swap opens after its Download, restoreLine says what is next
  // (review 1): 'on' while the save is chosen, 'swapped' once the swap made in it is done (then the Upload page's last-step
  // line); restoreSwap: the job of that swap; restoreFail: its Download that failed (the job, or the refused request), whose
  // error card still offers Restore my saves
  let restoreSwap = null, restoreFail = null;
  let keyShown = false;                 // this redraw already placed the GarlicSaves key card (inside the no_key error card)
  // 0.4.0 catalog tabs: the phone list's way, class chip, search, page and Hide trials; the weapon kind chip and the open
  // Parts & finish panel; the saved outfits' character (the baskets themselves: basket, below)
  let vehUi = {way:'scooter',cls:'all',sub:'',q:'',page:1,hideTrials:false,side:''}, gunUi = {kind:'all',kit:null}, presetUi = {who:0}, policyKey = '';
  const copy = () => window.UI_COPY[lang];
  const t = key => copy()[key];
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => Number(value).toLocaleString('en-US');
  const running = () => state?.job?.status === 'running';
  // 2026-12-14 Trial: Xbox (VODKA emulator) saves on this PC are open (the engine's console says platform 'xbox'): no PS5,
  // no pairing, no GarlicSaves; Upload is Write to Xbox (xboxWriteView), Restore original is Put back my original
  const xbox = () => state?.console?.platform === 'xbox';
  // 2026-12-14 the Xbox (VODKA) edition of this fork (engine XBOX_ONLY; GSE_PS5=1 brings the PS5 editor back): no PS5,
  // GarlicSaves, Astra XO server, Discord or news anywhere; the start screen finds the saves (xoStartView), the steps are
  // Saves, Edit save, Write to Xbox, and the left column is the title, Save Doctor, the steps, Tools and the Xbox card
  // review 2026-12-15: before the first state (and with none), the edition index.html was served as (the engine marks the
  // Xbox one data-edition="xbox"), so the PS5 cards never show for a moment
  const BOOT_XO = document.documentElement?.dataset?.edition === 'xbox';
  const xboxOnly = () => state ? state.xboxOnly === true : BOOT_XO;
  // 2026-12-15 (the fork owner: no Trial anywhere, everything always on): the Xbox edition takes the Trial wording out of
  // the drawn page (maskHtml), in every language: "(Trial)", "· Trial" and a sentence that starts with "Trial:". The labels
  // themselves are hidden by styles.css (html.no-trial). Longer words first (Testphase before Test).
  const TRIAL_WORDS = 'Trial|Testphase|Teste|Test|Essai|Пробная версия|Проба|시험판|체험판|체험|Prueba|试用|试验|試用|試驗|お試し';
  const TRIAL_PAREN = new RegExp(`\\s?[(（]\\s*(?:${TRIAL_WORDS})\\s*[)）]`, 'gi');
  const TRIAL_SENT = new RegExp(`(^|[.。!！?？]\\s*)(?:${TRIAL_WORDS})\\s*[:：][^.。!！?？]*[.。!！?？]?\\s*`, 'gi');
  const TRIAL_DOT = new RegExp(`\\s*·\\s*(?:${TRIAL_WORDS})(?=$|\\s)`, 'gi');
  const untrial = s => s.replace(TRIAL_PAREN, '').replace(TRIAL_SENT, '$1').replace(TRIAL_DOT, '');

  let xoUi = {where:null,sig:'',loading:false,error:''};   // the folders in use (POST /api/xbox_paths {look:true}), a refusal
  const blocked = () => exited || quitting || pending || offline || running() || state?.network?.ok !== true;
  const subnetMismatch = () => state?.console?.sameSubnet === false;
  // Astra XO save limits (user build). The engine prices an upload by the bytes it sends (0.3.2): free when every save file is
  // the PS5's own file of this download, anything else holds 1 save first. The page cannot see those bytes, so the saves line
  // states that rule, and an upload counts as paid here only on the engine's own signs: a slot edited here (its file is no
  // longer the PS5's own), or a free upload that stopped with upload_changed (a file changed after Upload was pressed). It
  // counts as free only right after Restore original, with nothing edited since. The engine still decides (saves_* errors).
  const limits = () => state?.limits || null;
  const paidUpload = () => (state?.slots || []).some(s=>s.modified) || (state?.job?.kind === 'upload' && state.job.status === 'error' && state.job.error?.code === 'upload_changed');
  const justRestored = () => state?.job?.kind === 'restore' && state.job.status === 'done' && !paidUpload();
  const savesBlocked = () => { const l = limits(); return !!l && paidUpload() && (l.mode === 'off' || (l.mode === 'limited' && !(Number(l.left) > 0))); };
  const uploadBlocked = () => blocked() || !deleted || subnetMismatch() || savesBlocked();
  const errorKey = () => `${state?.job?.id}:${state?.job?.error?.code}`;
  const activeError = () => localError || (state?.job?.status === 'error' && dismissedError !== errorKey() ? state.job.error : null);
  const protectedTransfer = () => running() && ['console_connected','transferring','xbox_writing'].includes(state.job.stage);
  function stepOf(s) {
    if (s.job?.status === 'running') return ({pair:0,download:1,refresh_users:1,patch:2,swap_folder:2,friend:2,restore:3,upload:3,xbox_open:1,xbox_write:3,xbox_restore:3})[s.job.kind] ?? 0;
    if (s.job?.stage === 'uploaded' && s.job.status === 'done') return 3;
    if (!s.console || !s.paired) return 0;
    if (!s.hasSession) return 1;
    return s.readyToUpload ? 3 : 2;
  }
  // 2026-12-12 (the owner: "the game save and in tool should show the same timing! and recent saves etc"): a save's time is
  // the time the game's Load menu lists it with: menuSaved, the save folder's chives.dat header (UTC seconds; the editor never
  // changes it, so an edited save keeps its time in the game's list). Older engines send none: gameSaved, then saved.
  // okT (review 2026-12-12): only a time a save can have (2000..2099) counts; any other value (a damaged save's) is no time
  const okT = v => { const n = Number(v); return n >= 946684800 && n < 4102444800 ? n : 0; };
  const saveT = s => okT(s?.menuSaved) || okT(s?.gameSaved) || okT(s?.saved);
  // The revision is a time-based GUID stored little-endian: order by time_hi, time_mid, time_low, not by its text. It only
  // decides between saves of the same time (or when no time is known)
  const revKey = r => { const h = String(r ?? '').padEnd(16,'0'), le = s => s.match(/../g).reverse().join(''); return le(h.slice(12,16))+le(h.slice(8,12))+le(h.slice(0,8)); };
  function newestFirst(slots) {
    return [...slots].sort((a,b)=>saveT(b) - saveT(a) || revKey(b.revision).localeCompare(revKey(a.revision)));   // the game's Load menu: newest first
  }
  function latest(slots) { return newestFirst(slots)[0]; }
  // The PS5's clock: the time zone is in no save. The user's pick for this console (kept on this PC), else the engine's guess
  // from the PS5's screenshot names (console.tzGuess, minutes), else this PC's zone. Minutes east of UTC
  const TZ_KEY = 'ps5Tz:', tzPicks = new Map();
  const tzOk = v => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isInteger(n) && n % 15 === 0 && n >= -720 && n <= 840 ? n : null; };
  function tzPicked() {
    const host = state?.console?.hostId || '';
    if (!tzPicks.has(host)) { let v = null; try { v = localStorage.getItem(TZ_KEY + host); } catch { /* storage may be off */ } tzPicks.set(host, tzOk(v)); }
    return tzPicks.get(host);
  }
  function tzSet(v) {
    const host = state?.console?.hostId || '', n = tzOk(v);
    tzPicks.set(host, n);
    try { localStorage.setItem(TZ_KEY + host, n === null ? '' : String(n)); } catch { /* kept for this page only */ }
  }
  const tzAuto = () => tzOk(state?.console?.tzGuess) ?? -new Date().getTimezoneOffset();   // a guess that is no zone: this PC's
  const ps5Tz = () => tzPicked() ?? tzAuto();
  const tzLabel = (m, long = false) => { const a = Math.abs(m), h = Math.floor(a / 60), mm = String(a % 60).padStart(2,'0'); return `UTC${m < 0 ? '-' : '+'}${long ? `${String(h).padStart(2,'0')}:${mm}` : h + (mm === '00' ? '' : ':' + mm)}`; };
  // A save's time as the game's Load menu shows it: the PS5's clock, the page's language (English: 12/11/26 13:51)
  const gtFormats = new Map();
  function gameTime(t, dateOnly = false) {
    const n = okT(t);
    if (!n) return '';   // review 2026-12-12: no time a save can have (1e13 made Intl throw and stopped the page): nothing shown
    try {
      const loc = window.UI_LANGUAGES?.[lang]?.locale || 'en';
      if (!gtFormats.has(loc)) gtFormats.set(loc, new Intl.DateTimeFormat(loc, {timeZone:'UTC',year:'2-digit',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
      const parts = gtFormats.get(loc).formatToParts(new Date((n + ps5Tz() * 60) * 1000)), at = parts.findIndex(p=>p.type === 'hour'), join = list => list.map(p=>p.value).join('');
      if (at <= 0) return join(parts);
      const date = join(parts.slice(0, at)).replace(/[\s,]+$/, '');
      return dateOnly ? date : `${date} ${join(parts.slice(at))}`;
    } catch { return ''; }
  }
  // Library editor (owner build): Tools → Edit a library save opens a save from the Save Swap list as the slot 'LIBRARY';
  // the normal edit panel edits it and Prepare writes a NEW save into Documents\GTA VI Saves, which Save Swap then lists.
  const LIB = 'LIBRARY';
  let histConfirm = false;            // History: the "Clear history?" question is open
  let libSaveMode = '';               // library editor: 'new' for "Save as new copy", else Save overwrites
  let libPick = '', libWant = '', libUser = '', libAll = false, libHidden = false;   // library list: pick, folder just added, user shown, older copies, hidden view     // the save picked in the library list; the folder just added (its saves get picked)
  const libMode = () => view === 'libedit' && !!state?.libedit;
  // 0.7.0 (the owner: "just hide the autosave ... so people don't get confused"): the Autosave is left out of the save
  // list while the account has a normal save; with no normal save it stays (with the warning, autoWarn) so it can be edited.
  function isAuto(s) { return !!s && (/memory\.dat$/i.test(s.inner || '') || /sce_sdmemory/i.test(s.file || '') || s.auto === true); }   // 2026-12-14: an Xbox save the engine marks auto (its header's flag)
  function autoHidden(s) { return isAuto(s) && !xbox() && (state?.slots || []).some(x=>!x.locked && !isAuto(x)); }
  // 2026-12-15 Xbox (the fork owner: the money was not in the game; the edit went into a save the game did not start from):
  // the game starts from its newest save, the Autosave too. So on Xbox the Autosave is listed, that save is picked first and
  // marked (xoStartTag), and another save gets a warning with one click to it (autoWarn)
  const xoStart = () => xbox() ? latest((state?.slots || []).filter(s=>!s.locked)) : null;
  function currentSlot() { return libMode() ? state.libedit : state?.slots?.find(s=>s.file === selected); }
  // 2026-12-05 (Trial): the variants fix also goes into every other save of this PS5 user that hides variants (the
  // engine's _variants_other_saves); these are the ones the page names. Never in the library editor.
  function otherHidingSaves() { return libMode() ? [] : (state?.slots || []).filter(s=>s.file !== selected && !s.locked && (s.items || []).some(i=>i.kind === 'variants' && !i.value)); }
  function waitLeft(until) { const s = Math.max(0, Math.round((Number(until) || 0) - Date.now() / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2,'0')}`; }
  function itemKey(item) { return `${item.src || 'inv'}:${item.inv}:${item.idx}`; }
  function syncDraft() {
    const slots = state?.slots || [];
    if (libMode()) selected = LIB;
    else if (!slots.some(s=>s.file === selected && !s.locked && !autoHidden(s))) selected = (xbox() ? xoStart() : latest(slots.filter(s=>!s.locked && !isAuto(s))) || slots.find(s=>isAuto(s) && !s.locked))?.file || '';   // 0.7.0: the newest normal save first (the owner: hide the Autosave), else the Autosave
    const slot = currentSlot();
    const version = JSON.stringify([state?.console?.host, state?.user?.id, selected,slot?.revision,slot?.items]);
    if (version !== draftVersion) {
      draft = Object.fromEntries((slot?.items || []).map(i=>[itemKey(i),money(i.value)]));
      draftVersion = version;
      pack = {tier:'',money:0,on:new Set()};
      trialOpen = false;   // 0.5.1 (owner: "when we load any save should be minimzae"): another save, or this one read again
      resetBasket(); CX?.reset(); cat.data = {}; cat.error = {}; wardUi.synced = {0:false,1:false};   // 0.4.0: picks of another save (or of this one before a change) go
      wardUi.again = edCat === 'clothing' && Object.keys(wardUi.data).length > 0; wardUi.data = {}; wardUi.runs = {}; wardUi.loading = '';   // 2026-12-11 (review): another PS5 user's save can have the same file name: never the first one's clothes
      window.PopCard?.reset(); window.MoneyPage.reset();
      window.OutfitStudio?.reload?.();   // 2026-12-11 review (page-logic-3): the studio asks for this save's data again
    }
    const pk = JSON.stringify(pol() || null);   // 0.4.0: Test mode switched on or off: the picks were made under the other rules
    if (pk !== policyKey) { policyKey = pk; resetBasket(); syncPicks(); }
  }
  function parseAmount(value) {
    const raw = String(value).replace(/,/g,'');
    return /^\d+$/.test(raw) && Number(raw) <= 2147483647 ? Number(raw) : null;   // per-item caps are applied in getChanges and by the engine
  }
  function getChanges() {
    // 2026-12-11: an amount nobody touched is no change, also when the save holds more than `max` (a bank with stuck money can)
    return (currentSlot()?.items || []).map(i=>{ const d = draft[itemKey(i)], v = d === money(i.value) ? i.value : parseAmount(d), top = capOf(i); return {...i,newValue:v === null ? null : v === i.value ? v : Math.min(v, top ?? v)}; });
  }
  // 2026-12-12 (the owner's PS5 test: "i dont have both of them in the app"): on a full phone list he took 3 cars out (Remove)
  // and added 2 by code; Prepare sent the 3 out and no car in. The phone list's row max is its room BEFORE the changes (engine
  // neon_vehicles.phone_items: rows + room), but each car taken out frees its place first (money.patch: swap_out, then
  // patch_phone checks the room again), as phoneNow counts it. So those cars raise the row's cap, or the picks were cut off
  function capOf(i) {
    if (i?.kind !== 'phonecars' || i.inv !== 0 || !Number.isFinite(i.max)) return i?.max;
    return i.max + gpGone.size + scGone.size;
  }
  // a change to a car already owned (Car Studio tune) is a change too: it rides on the phone list's row, whose count stays
  const tuneRow = () => tunePicks().length || replOut('phone').length ? rowOf('phonecars', 0) : null;
  // 2026-12-05 "Wear it now" (owner): wearing an outfit the character already has rides on its saved-outfits row, whose count stays
  const wearOnly = n => basket.wear[n] != null && !basket.presets[n].has(basket.wear[n]) ? basket.wear[n] : null;
  // 2026-12-05 (owner): single clothes worn now. basket.pieces[n]: body slot -> wardrobe index. They change the worn
  // saved-outfit slot in place when it is an editor slot of an allowed kind (row activeSafe), else take one free slot.
  const pieceOf = (n, i) => (wardUi.data[wardKey(n)] || []).find(x=>x.i === i) || null;
  const piecesExtra = n => basket.pieces[n].size && !rowOf('presets', n)?.activeSafe ? 1 : 0;
  const keepsRow = i => (i.kind === 'presets' && (wearOnly(i.inv) !== null || basket.pieces[i.inv].size > 0 || basket.drops[i.inv].size > 0))
    || (i.kind === 'named' && basket.nclear[i.inv].size > 0)   // 0.6.5: a replace in the game's outfit list keeps its count
    || (i.kind === 'bank' && window.MoneyPage.keeps(itemKey(i)));   // 2026-12-11 "Make it spendable": the same amount, in the boxes shops look in
  // 2026-12-05 outfit replace (Trial): outfits this editor put into safe slots can be unticked to free their spots
  // the outfit worn now (dropWorn) only while another one is set to "Wear it now" (owner: "change the naked to something else")
  const dropsOf = (n, L) => (L?.items || []).filter(p=>p.have && p.slot && (p.drop || (p.dropWorn && basket.wear[n] != null && basket.wear[n] !== p.i)));
  const dropRoom = (n, L) => dropsOf(n, L).find(p=>p.drop && !basket.drops[n].has(p.slot) && basket.wear[n] !== p.i) || null;
  const presetCap = (n, L) => Math.max(0, Number(L?.room) || 0) + basket.drops[n].size;
  // 2026-12-12 (the owner lost an outfit change): after an Upload this download is on the PS5. A Prepare, Save Swap or Save
  // Doctor fix starts from the downloaded saves and Upload sends all of them, so a second Upload took the first one's
  // changes off again. The engine refuses them now (save_download_old, engine need_new_download); the page shows "Get your
  // newest saves first" with its download button (ssNoSave) and says why Prepare is off. The library editor is no download.
  const upOld = () => !!state?.hasSession && state.uploaded === true && !libMode();
  function canPatch() { if (upOld() || window.OutfitStudio?.blocked?.().length || window.OutfitStudio?.busy?.()) return false; const changes = getChanges(), oe = oeCount() + pkCount() + ttCount() + cxCount() + trCount() > 0; return (changes.length > 0 || oe) && changes.every(i=>i.newValue !== null) && (changes.some(i=>i.newValue !== i.value || keepsRow(i)) || !!tuneRow() || oe) && !catBlock(); }
  function button(label, action, style = '', disabled = false, extra = '') {
    return `<button type="button" class="btn ${style}" data-action="${action}" ${disabled ? 'disabled' : ''} ${extra}>${esc(label)}</button>`;
  }
  // 2026-12-11 (the owner: "more bigger, glowing and shows arrows down animated, so they know they can click it"): the one
  // Show more of every long list (looks: ui/browse.css)
  const moreBtn = (label, action) => `<div class="more-row"><button type="button" class="more-btn" data-action="${action}"><span class="more-arr" aria-hidden="true">${icon('chevron').repeat(3)}</span><span>${esc(label)}</span><span class="more-arr" aria-hidden="true">${icon('chevron').repeat(3)}</span></button></div>`;
  // Line icons (24px grid, stroke = currentColor).
  const ICONS = {
    plug:'<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/>',
    download:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    edit:'<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
    menu:'<path d="M4 7h16M4 12h16M4 17h11"/>',
    phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    up:'<path d="M12 19V5M6 11l6-6 6 6"/>',
    upload:'<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
    console:'<rect x="7" y="3" width="4" height="18" rx="1.5"/><rect x="13" y="3" width="4" height="18" rx="1.5"/>',
    check:'<path d="M5 12l5 5L20 7"/>',
    chevron:'<path d="M6 9l6 6 6-6"/>',
    key:'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    bolt:'<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
    money:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="3"/>',
    bank:'<path d="M3 10l9-6 9 6M5 10v8M19 10v8M9.5 10v8M14.5 10v8M3 20h18"/>',
    star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    ammo:'<path d="M8 21V9l2-5 2 5v12zM14 21V11l1.5-4 1.5 4v10z"/>',
    car:'<path d="M4 16h16l-1.6-6H5.6zM7 16v3M17 16v3M6 10l1.6-4h8.8L18 10"/>',
    scooter:'<circle cx="6" cy="17" r="2.6"/><circle cx="18" cy="17" r="2.6"/><path d="M8.6 17h6.8M15 17l-2.6-9H9.6M12.4 8l1.2-3h2.6M15.4 17l1.2-4.6h-4"/>',
  shirt:'<path d="M9 3 4 6l2 4 2-1v11h8V9l2 1 2-4-5-3a3 3 0 0 1-6 0z"/>',
  map:'<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  search:'<path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3 20 20"/>',
  thumbup:'<path d="M7 10.5V20H3.5v-9.5zM7 10.5 10.8 3a2.3 2.3 0 0 1 3 2.6L13.2 9H19a2 2 0 0 1 2 2.4l-1.3 6.8A2.2 2.2 0 0 1 17.5 20H7"/>',
  thumbdown:'<path d="M17 13.5V4h3.5v9.5zM17 13.5 13.2 21a2.3 2.3 0 0 1-3-2.6l.6-3.4H5a2 2 0 0 1-2-2.4l1.3-6.8A2.2 2.2 0 0 1 6.5 4H17"/>',
  chat:'<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5zM8 9h8M8 12h5"/>',
  eyeoff:'<path d="M3 3l18 18M10.6 6.1A9 9 0 0 1 12 6c5.5 0 9 6 9 6a16 16 0 0 1-2.8 3.4M6.2 7.7A16 16 0 0 0 3 12s3.5 6 9 6a8.5 8.5 0 0 0 4-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    save:'<path d="M5 3h11l3 3v15H5zM8 3v6h8M8 21v-7h8v7"/>',
    user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/>',
    users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1.2-3.6 3.8-5.5 6.5-5.5s5.3 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.6 14.6c2.3.3 4 1.9 4.9 4.9"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pulse:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    x:'<path d="M6 6l12 12M18 6L6 18"/>',
    alert:'<path d="M12 9v4M12 16.5v.5"/><path d="M10.3 3.9L2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    discord:'<path d="M8.6 6.2C7 6.5 5.6 7 4.4 7.8 2.6 10.8 2.1 13.8 2.4 16.7c1.5 1.1 3.1 1.9 4.7 2.3l1.1-1.8M15.4 6.2c1.6.3 3 .8 4.2 1.6 1.8 3 2.3 6 2 8.9-1.5 1.1-3.1 1.9-4.7 2.3l-1.1-1.8M6.6 16.4c3.4 1.5 7.4 1.5 10.8 0M8.4 7.6c2.4-.7 4.8-.7 7.2 0"/><circle cx="9.3" cy="12.6" r="1.25"/><circle cx="14.7" cy="12.6" r="1.25"/>',
    back:'<path d="M15 6l-6 6 6 6"/>',
    refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    power:'<path d="M12 3v9M6.4 6.4a8 8 0 1 0 11.2 0"/>',
    weapon:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    heart:'<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
    shield:'<path d="M12 3l7 3v5.5c0 4.4-3 8.1-7 9.5-4-1.4-7-5.1-7-9.5V6z"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    grid:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    swap:'<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/>',
    share:'<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.4 10.7l7.2-4.3M8.4 13.3l7.2 4.3"/>',
    trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    sparkle:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
    // 0.4.0: the class icons drawn where a picture is missing or still loading, a lock (trials), a hanger (saved outfits)
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    bike:'<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16h5l3.5-6h3l1.5 6M9 10h5M14 10l-1-3h2.5"/>',
    bicycle:'<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16L9 9h6l3.5 7M9 9l3 7h3.5M8 6h3M15 9l-1-3h2"/>',
    plane:'<path d="M10.5 3.5c.8-1 2.2-1 3 0L14 9l7 4v2l-7-2-.5 4.5 2.5 2V21l-4-1-4 1v-1.5l2.5-2L10 13l-7 2v-2l7-4z"/>',
    heli:'<path d="M3 5h18M12 5v3M4 11h9a5 5 0 0 1 5 5 2 2 0 0 1-2 2H9a5 5 0 0 1-5-5zM18 14h3M8 18l-1 3M14 18l1 3M5 21h12"/>',
    boat:'<path d="M3 16l2.5 4h13L21 16zM12 3v13M12 4l6.5 9H12"/>',
    siren:'<path d="M7 18v-5a5 5 0 0 1 10 0v5M5 18h14v3H5zM12 2.5V5M4.2 6.2l1.6 1.6M19.8 6.2l-1.6 1.6"/>',
    tank:'<path d="M3 15h18M4 15l2 4h12l2-4M7 15v-3h9l2 3M11 12V9.5h5M16 10.5h5"/>',
    truck:'<path d="M2 6h12v10H2zM14 9h4.5L22 12.5V16h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
    hanger:'<path d="M12 8.5V8c0-1 2-1.5 2-3a2 2 0 1 0-4 0M12 8.5L3 15a1.5 1.5 0 0 0 1 2.5h16a1.5 1.5 0 0 0 1-2.5z"/>',
    eyeoff:'<path d="M3 3l18 18M10.6 6.2A9.7 9.7 0 0 1 12 6c5 0 8.5 4 9.5 6-.5 1-1.5 2.5-3 3.7M6.6 6.7C4.6 8 3.3 10 2.5 12c1 2 4.5 6 9.5 6 1.7 0 3.2-.4 4.5-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    // 2026-12-10: the clothing groups of the Clothing page (drawn here)
    cap:'<path d="M3.5 16a8 8 0 0 1 14.7-4.3M3.5 16H21a4.5 4.5 0 0 0-4.5-4.5c-5 0-8.5 1.7-13 4.5zM11 8V6.5"/>',
    glasses:'<circle cx="6.5" cy="14" r="3.5"/><circle cx="17.5" cy="14" r="3.5"/><path d="M10 14a2 2 0 0 1 4 0M3 13.5 5 7M21 13.5 19 7"/>',
    headphones:'<path d="M4 15v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    jacket:'<path d="M8 3 4 6v8h2.5v7h11v-7H20V6l-4-3M8 3l4 5 4-5M12 8v13"/>',
    trousers:'<path d="M6 3h12l1 18h-5L12 10l-2 11H5zM6 7h12"/>',
    onepiece:'<path d="M8 3v4l-2 3 1 11h4l1-6 1 6h4l1-11-2-3V3M8 6c2 2 6 2 8 0"/>',
    briefs:'<path d="M4 7h16v3.5c-4 .5-6 3-6.5 6.5h-3C10 13.5 8 11 4 10.5z"/>',
    sock:'<path d="M8 3h7v9l-1 3-5 5a3 3 0 0 1-4.3-4.2L8 12zM8 7h7"/>',
    shoe:'<path d="M3 8v9.5h18V15c0-2-3-2.5-6-3.5L11 7c-1 2-5 3-8 1zM3 14.5h18"/>',
    gem:'<path d="M6 4h12l3 5-9 11L3 9zM3 9h18M9 9l3 11 3-11"/>',
    glove:'<path d="M7.5 21v-5L4 11l2-1 2 2V5a1.5 1.5 0 0 1 3 0v5-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v9l-1 7z"/>',
    list:'<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    flask:'<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 14h9"/>'
  };
  const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  // Custom dropdown: one open at a time (openDd), kept open across re-renders; options carry data-value.
  function dropdown(id, label, options, value, action, disabled = false) {
    const open = openDd === id && !disabled, sel = options.find(o=>o.value === value) || options[0] || {title:'—'};
    const badge = o => o.badge ? `<span class="tag ${o.badgeClass || ''}">${esc(o.badge)}</span>` : '';
    const body = o => `<span class="dd-value"><span class="dd-title ${o.titleClass || ''}">${esc(o.title)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>`;
    return `<div class="dd ${open ? 'open' : ''} ${id === 'account' || id === 'save' ? 'dd-hot' : ''}"><span class="dd-label">${esc(label)}</span><button type="button" class="dd-toggle" id="dd-${id}" data-action="ddToggle" data-dd="${id}" data-value="${esc(sel.value ?? '')}" aria-haspopup="listbox" aria-expanded="${open}" ${disabled ? 'disabled' : ''}>${body(sel)}${badge(sel)}${icon('chevron','dd-chevron')}</button>${open ? `<ul class="dd-menu ${ddAnim === id ? 'anim' : ''}" role="listbox" aria-label="${esc(label)}">${options.map((o,i)=>`<li role="option" aria-selected="${o.value === value}"${o.star ? ' class="dd-starrow"' : ''}><button type="button" class="dd-option" id="dd-${id}-${i}" data-action="${action}" data-value="${esc(o.value)}" ${o.disabled ? 'disabled' : ''}>${body(o)}${badge(o)}${o.star ? '<span class="dd-star-gap" aria-hidden="true"></span>' : ''}${o.value === value ? icon('check','dd-check') : ''}</button>${o.star ? `<button type="button" class="dd-star${o.star.on ? ' on' : ''}" data-action="ddStar" data-value="${esc(o.value)}" aria-pressed="${!!o.star.on}" aria-label="${esc(o.star.label)}" title="${esc(o.star.label)}">${o.star.on ? '★' : '☆'}</button>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
  }
  // 2026-12-04, the owner: a save can get its own name and a star, in this tool only (the game never sees them).
  // Kept in this browser/PC (localStorage), per PSN user and save file.
  const LABELS_KEY = 'axo.saveLabels';
  let saveLabels = {}, renameOpen = false;
  try { saveLabels = JSON.parse(localStorage.getItem(LABELS_KEY) || '{}') || {}; } catch { saveLabels = {}; }
  // 0.9.6 (the owner, 2026-12-12: "when i click favorite it click 2 saves in the same time"): the rows of "Choose a save"
  // keep the order the list opened with (favorites first then) while it stays open. A star put meanwhile moved its row to
  // the top at once, so the next click (a double click, or a second try) landed on the other save's star. null: closed
  let saveDdOrder = null;
  const ddOrder = rows => {
    if (openDd !== 'save') { saveDdOrder = null; return rows; }
    if (!saveDdOrder) saveDdOrder = rows.map(s=>s.file);
    const at = new Map(saveDdOrder.map((f, i)=>[f, i])), rank = s => at.has(s.file) ? at.get(s.file) : at.size;
    return [...rows].sort((a,b)=>rank(a) - rank(b));
  };
  const labelId = file => `${state?.user?.id || 'local'}|${file}`;
  const saveLabel0 = file => saveLabels[labelId(file)] || {};
  // 2026-12-11 review (page-logic-7): also a star kept by the PSN user's name (one set in Save Swap on the newest copy of a
  // save of a user who was not open then): it shows without Save Swap's list
  const slotFavByName = file => !!state?.user?.name && favIndex().slotFav.has(`${state.user.name}|${innerFile(file)}`);
  const saveLabel = file => { const L = saveLabel0(file); return !L.fav && (slotFavFromSwap(file) || slotFavByName(file)) ? {...L, fav:true} : L; };
  function setLabelById(id, patch) {
    const v = {...saveLabels[id], ...patch};
    if (!v.name) delete v.name;
    if (!v.fav) { delete v.fav; delete v.who; }
    if (Object.keys(v).length) saveLabels[id] = v; else delete saveLabels[id];
    favGen++;
    try { localStorage.setItem(LABELS_KEY, JSON.stringify(saveLabels)); } catch { /* kept for this page only */ }
  }
  const setSaveLabel = (file, patch) => setLabelById(labelId(file), patch.fav ? {...patch, who:state?.user?.name || ''} : patch);
  // 0.8.9, the owner: "a favorite star for the saves of the ps5 ... they have to show in the favorite down". One truth for
  // the star of a PS5 save (this browser, per PSN user + save file) and of its copy in Save Swap's list (engine
  // swap_labels.json, per downloaded file). A PS5 save maps to the Save Swap copy of the same PS5 user (by name) and the
  // same file (sdimg_SAVEDATASARC0001 = SARC0001, sdimg_sce_sdmemory = memory.dat) in the NEWEST download holding it, so
  // the star follows the save to each new download. Labels only: no save file changes, nothing goes to the PS5.
  let favGen = 0, favMemo = null;
  const innerFile = file => file === 'sdimg_sce_sdmemory' ? 'memory.dat' : String(file || '').replace(/^sdimg_SAVEDATA/, '');
  const isDownload = i => swapIsPs5(i.user) && /^\d{8}-\d{6}$/.test(i.where || '');
  function favIndex() {
    const items = aux.swap?.data?.items || [], labs = swapLabels();
    if (favMemo && favMemo.items === items && favMemo.labs === labs && favMemo.gen === favGen && favMemo.uid === state?.user?.id) return favMemo;
    const newest = new Map(), slotFav = new Set(), uid = state?.user?.id || 'local', me = state?.user?.name || '';
    for (const i of items) if (isDownload(i) && !labs[i.id]?.del) { const k = `${i.user}|${i.file}`, n = newest.get(k); if (!n || i.where > n.where) newest.set(k, i); }
    for (const [key, L] of Object.entries(saveLabels)) {
      if (!L?.fav) continue;
      const cut = key.indexOf('|'), who = L.who || (key.slice(0, cut) === uid ? me : '');
      if (who) slotFav.add(`${who}|${innerFile(key.slice(cut + 1))}`);
    }
    return favMemo = {items, labs, gen:favGen, uid:state?.user?.id, newest, slotFav};
  }
  // a Save Swap copy is a favorite: its own star, or it is the newest download of a starred PS5 save
  function swapFavOf(i) {
    if (!i) return false;
    if (swapLab(i.id).fav) return true;
    if (!isDownload(i)) return false;
    const x = favIndex(), k = `${i.user}|${i.file}`;
    return x.slotFav.has(k) && x.newest.get(k)?.id === i.id;
  }
  const swapLabOf = i => { const L = swapLab(i.id); return !L.fav && swapFavOf(i) ? {...L, fav:true} : L; };
  const swapFavId = id => swapLab(id).fav || swapFavOf((aux.swap?.data?.items || []).find(x=>x.id === id));
  // a PS5 save of the open user is a favorite when its newest Save Swap copy has its own star
  function slotFavFromSwap(file) {
    const me = state?.user?.name;
    if (!me || !aux.swap?.data) return false;
    const n = favIndex().newest.get(`${me}|${innerFile(file)}`);
    return !!(n && swapLab(n.id).fav);
  }
  // star or unstar a save from any of its three places (dropdown row, the button under the account box, Save Swap)
  async function setFav(on, {file = '', id = ''} = {}) {
    const items = aux.swap?.data?.items || [], it = id ? items.find(x=>x.id === id) : null;
    const who = file ? state?.user?.name || '' : it && isDownload(it) ? it.user : '', inner = file ? innerFile(file) : it && isDownload(it) ? it.file : '';
    if (on) {
      if (file) { setSaveLabel(file, {fav:true}); render(); return true; }
      const ok = await setSwapLabel([id], {fav:true});
      // the newest copy of a save of the open PS5 user: the PS5 save gets the star too, so it stays after the next download
      const slot = who && who === state?.user?.name && favIndex().newest.get(`${who}|${inner}`)?.id === id ? (state?.slots || []).find(s=>innerFile(s.file) === inner) : null;
      if (ok && slot) { setSaveLabel(slot.file, {fav:true}); render(); }
      // 2026-12-11 review (page-logic-7): the newest copy of another PS5 user's save: the star is kept by his name too, so his
      // "Choose a save" shows it without Save Swap's list and it follows his next download (unstar clears it by name)
      else if (ok && who && who !== state?.user?.name && favIndex().newest.get(`${who}|${inner}`)?.id === id) { setLabelById(`name:${who}|${inner}`, {fav:true, who}); render(); }
      return ok;
    }
    // unstar (review of 0.8.9): only the save itself, i.e. the PS5 save's star and its NEWEST Save Swap copy. A star the
    // user put by hand on an older copy in Save Swap stays (that copy is its own favorite; Clean up keeps it).
    const newestId = who ? favIndex().newest.get(`${who}|${inner}`)?.id || '' : '';
    if (id && !file && id !== newestId) { if (swapLab(id).fav) return setSwapLabel([id], {fav:false}); render(); return true; }
    if (file) setLabelById(labelId(file), {fav:false});
    if (who) {
      const uid = state?.user?.id || 'local';
      for (const [key, L] of Object.entries(saveLabels)) {
        const cut = key.indexOf('|');
        if (L?.fav && innerFile(key.slice(cut + 1)) === inner && (L.who || (key.slice(0, cut) === uid ? state?.user?.name : '')) === who) setLabelById(key, {fav:false});
      }
    }
    const ids = [...new Set([id, newestId].filter(x=>x && swapLab(x).fav))];
    if (ids.length) return setSwapLabel(ids, {fav:false});
    render(); return true;
  }
  function saveTools(slot) {
    if (!slot || slot.file === LIB) return '';
    const L = saveLabel(slot.file), star = `<button type="button" class="save-fav${L.fav ? ' on' : ''}" data-action="saveFav" aria-pressed="${!!L.fav}" title="${L.fav ? 'Remove from favorites' : 'Add to favorites'}">${L.fav ? '★' : '☆'}<span>${L.fav ? 'Favorite' : 'Favorite'}</span></button>`;
    if (renameOpen) return `<div class="save-tools">${star}<input class="text-input save-rename" id="save-rename" maxlength="40" placeholder="${esc(slot.subtitle || slotLabel(slot.file))}" value="${esc(L.name || '')}" autocomplete="off" spellcheck="false">${button('Save name','saveRenameDone','primary small-btn')}${button('Cancel','saveRenameCancel','ghost small-btn')}<span class="muted small">Only in this tool. The game still shows its own name.</span></div>`;
    return `<div class="save-tools">${star}<button type="button" class="save-ren" data-action="saveRename">✎<span>${L.name ? 'Rename' : 'Give it a name'}</span></button>${L.name ? `<span class="muted small">In the game: “${esc(slot.subtitle || slotLabel(slot.file))}”</span>` : ''}</div>`;
  }
  function itemName(item) {
    if (item.kind === 'trophyset') return `Trophies & challenges: ${item.name}`;
    if (item.kind === 'outfit') return `${WHO[item.inv] || ''}: ${outfitName(item)}`;
    if (item.kind === 'pending' || item.kind === 'stash') return t(item.kind === 'stash' ? 'mnyStash' : 'mnyPending');   // 2026-12-11 the Money page's rows
    if (NEW_KIND_LABEL[item.kind]) return `${t(NEW_KIND_LABEL[item.kind])} · ${WHO[item.inv] || ''}`;
    return ['wardrobe','fog','gun','ammotypes','health','armour','focus','relationship','record','clean','collect','carfix','phonefix','garagemove','gangops','tracker','variants','goldcamo','medals','properties','upgrades','profile','rellock','named','uniquecars','stunts','waink','activities','fishing','explore','playas','characters'].includes(item.kind) ? item.name : item.kind === 'car' ? `Car: ${item.name}` : item.kind === 'ammo' ? `Ammo: ${item.name}` : item.kind === 'skill' ? `Skill: ${item.name} (max 100)` : t(item.kind in {bank:1,cash:1,savings:1} ? item.kind : 'other');
  }
  // 0.4.0 kinds (and 'outfit', now Tattoo): their labels are translated; the 0.3.x ones stay as they were
  const NEW_KIND_LABEL = {phonecars:'kindPhone',gunkits:'kindKits',presets:'kindPresets',outfitwear:'kindWear',garments:'kindGarments',outfit:'kindTattoo',doctor:'docKind',characters:'kindCharacters'};
  // 2026-12-10: what "All collectibles" leaves for the game (engine money._coll_guard): Wyman's cars, their wrecks and the gang hideouts' watches always, the scan keys
  // while the scan gate is shut. 'held' = how many, 'heldScans' = the scan keys among them, 'waiting' = what the scans wait for.
  function collectLeft(r) {
    const held = Number(r.held) || 0;
    if (held <= 0) return '';
    if (r.heldScans == null) return `${money(held)} left for the game to keep missions safe (Wyman’s cars and locked WAiNK scans)`;
    const scans = Math.max(0, Math.min(held, Number(r.heldScans) || 0)), murals = Math.max(0, Math.min(held - scans, Number(r.heldMurals) || 0)), rest = held - scans - murals;
    const shells = Math.max(0, Math.min(rest, Number(r.heldShells) || 0)), watches = Math.max(0, Math.min(rest - shells, Number(r.heldWatches) || 0)), cars = rest - shells - watches;
    const why = (r.waiting || []).map(w=>({story:'finish the story (100%)', wyman:'collect Wyman’s 5 cars'})[w]).filter(Boolean);
    const parts = [cars > 0 && (cars === 5 ? 'Wyman’s 5 cars' : `${money(cars)} of Wyman’s cars`),
      shells > 0 && `${money(shells)} ${shells === 1 ? 'wreck' : 'wrecks'} for Wyman’s cars`, watches > 0 && `${money(watches)} ${watches === 1 ? 'watch' : 'watches'} in gang hideouts you have not cleared`,
      scans > 0 && `${money(scans)} WAiNK scans, locked ${why.length ? 'until you ' + why.join(' and ') : 'because the story state of this save could not be read'}`, murals > 0 && `${money(murals)} ${murals === 1 ? 'mural' : 'murals'} of the 1010 mission you have open`].filter(Boolean);
    return `${money(held)} left for the game to keep missions safe: ${parts.length > 2 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts.join(' and ')}`;
  }
  function kindLabel(kind) { if (NEW_KIND_LABEL[kind]) return t(NEW_KIND_LABEL[kind]); if (kind === 'pending' || kind === 'stash') return t(kind === 'stash' ? 'mnyStash' : 'mnyPending'); if (kind === 'tattoos') return t('ttTitle'); return ({named:'Outfit list',skill:'Skill',ammo:'Ammo',ammotypes:'Ammo types',wardrobe:'Clothing',gun:'Weapon',car:'Car',fog:'Map',tracker:'Trackers',variants:'Weapon variants',goldcamo:'Gold + camo',medals:'Medals',clothesshown:'Clothes shown',properties:'Garages',upgrades:'Car upgrades',profile:'Criminal profile',rellock:'Relationship',health:'Health',armour:'Body armor',focus:'Focus meter',relationship:'Relationship',record:'Clean record',gangops:'Gang operations',clean:'Scars & grime',collect:'Collectibles',carfix:'Car repair',swap:'Save swap',outfit:'Outfit',trophyset:'Trophies & challenges',uniquecars:'Unique cars',stunts:'Stunts',waink:'WAiNK scans',activities:'Activities',fishing:'Fishing log',explore:'Explore everything',completion:'Completion',trophies:'Trophies by name',pocket:'Pocket items',outfit_editor:'Outfit editor',playas:'Play as'})[kind] || t(kind === 'bank' ? 'mnyBank' : kind === 'savings' ? 'mnySavings' : kind === 'cash' ? 'cash' : 'other'); }   // 2026-12-11 the Money page's names
  const histAmount = (kind, n) => (['bank','savings','cash','pending','stash'].includes(kind) ? '$' : '') + money(n);   // 2026-12-11 money in History has its $, as in the Review
  function rowMaxValue(item) { return item.kind === 'other' ? null : item.max ?? ({ammo:9999,skill:100,bank:999999999,savings:999999999,cash:20000})[item.kind] ?? null; }
  // Toasts: short confirmations; they expire on the existing one-second tick (no extra timers).
  function toast(text, kind = 'ok') { toasts.push({text,kind,until:Date.now() + 3200,fresh:true}); toasts = toasts.slice(-4); paintToasts(); }
  function toastsHtml() { const html = toasts.map(x=>`<div class="toast ${x.kind} ${x.fresh ? 'in' : ''}" role="status">${icon(x.kind === 'error' ? 'x' : 'check')}<span>${esc(x.text)}</span></div>`).join(''); toasts.forEach(x=>{ x.fresh = false; }); return html; }
  function paintToasts() { const box = document.getElementById('toasts'); if (box) box.innerHTML = maskHtml(toastsHtml()); }
  function skeleton(n) { return `<div class="skeleton-list">${Array.from({length:n},()=>'<div class="skeleton"></div>').join('')}</div>`; }
  function emptyState(ic,title,text) { return `<div class="empty-state">${icon(ic)}<strong>${esc(title)}</strong><p>${esc(text)}</p></div>`; }
  // Join the Discord: the Astra XO loader's card, at the top of the menu (owner, 2026-12-04: "on top visible")
  const DC_PATH = 'M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z';
  function discordCard() {
    return `<button type="button" class="discord-card" id="nav-discord" data-action="openDiscord" title="Join the Astra XO Discord" ${exited || quitting ? 'disabled' : ''}><span class="dc-shine"></span><span class="dc-logo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DC_PATH}"/></svg></span><span class="dc-text"><b>Join the Discord</b><i><span class="dc-live"></span>Chat, help &amp; updates</i></span><span class="dc-go"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></button>`;
  }
  function toolsNav() {
    const item = (id,ic,label) => `<button type="button" class="nav-item ${view === id ? 'active' : ''}" id="nav-${id}" data-action="openView" data-view="${id}" ${exited || quitting ? 'disabled' : ''}>${icon(ic)}<span>${esc(label)}</span></button>`;
    // Edit a library save (owner build): first in Tools, in the Vice City rainbow (styles.css .nav-lib)
    const lib = state?.libeditAvailable === true ? item('libedit','edit','Edit a library save').replace('class="nav-item ','class="nav-item nav-lib ') : '';
    const labNav = state?.lab === true && !PHONE ? item('lab','sparkle','Claude Lab').replace('class="nav-item ','class="nav-item nav-clab ') : '';   // 0.6.0, owner copy only
    // 2026-12-14 the Xbox edition: History, Health check, About (no phone, Claude Lab, library, Restore my saves, Test mode)
    if (xboxOnly()) return `<div class="side-group"><div class="side-title">Tools</div><div class="nav-list">${item('history','clock','History')}${item('health','pulse','Health check')}${item('about','info',t('aboutTitle'))}</div></div>`;
    return `<div class="side-group"><div class="side-title">Tools</div><div class="nav-list">${labNav}${lib}${state?.phone?.available === true && !PHONE ? item('phone','phone','Use on phone').replace('</span></button>','</span><span class="nav-new">New</span></button>') : ''}${item('restore','refresh',t('restoreBtn'))}${item('history','clock','History')}${item('health','pulse','Health check')}${state?.policy?.testMode?.available === true ? item('testmode','flask',t('testModeTitle')) : ''}${item('about','info',t('aboutTitle'))}</div></div>`;
  }
  // Save Swap from a folder: the engine shows the system's folder dialog (the page cannot see this PC's folders), then a job
  // unlocks what it finds and adds it to the list under "Folder: <name>", which is then picked for the user.
  function folderLabel(path) { const n = String(path).trim().replace(/^["']|["']$/g,'').replace(/[\\/]+$/,'').split(/[\\/]/).pop() || ''; return 'Folder: ' + n.replace(/\.zip$/i,''); }
  function addFolder() {
    const path = swap.folder.trim();
    if (!path || blocked()) return;
    swap.want = folderLabel(path);
    cm.folderWant = view === 'community' ? swap.want : '';   // 0.6.2: started from Community "Share a save"
    fr.folderWant = view === 'friends' ? swap.want : '';     // 2026-12-06: started from Share with Friends, Upload a PS5 Save
    if (MOCK) { toast('Demo: the saves of that folder would be unlocked and added to Save Swap'); return; }
    void perform('swap_folder',{path});
  }
  // GarlicSaves key (0.3.2): GarlicSaves (free) unlocks PS5 saves and every PC needs its own key, once. The engine sends
  // state.garlic = {hasKey, login:{status: null | 'pending' | 'done' | 'error', code, url, error}} and fails any GarlicSaves
  // call made without a key with the error code 'no_key'. Without a key the key card sits on top of every screen (inside
  // the error card for 'no_key'), and Download and Pair wait for it. A: log in through the browser (the card shows the code
  // to approve and turns green by itself when the poll sees hasKey); B: open the dashboard and paste a key already there.
  const needKey = () => state?.garlic?.hasKey === false;
  const KEY_WAITS = ['pair','download','refresh_users'];      // the steps that wait for the key (their buttons say why)
  function keyMode() {
    const g = state?.garlic, l = g?.login || {};
    if (!g || exited || offline || xbox() || xboxOnly()) return '';
    if (PHONE && g.hasKey && (l.status === 'pending' || l.status === 'error')) return '';   // a new key is the PC's business: the phone cannot close that card
    if (l.status === 'pending') return 'wait';
    // a login that did not finish: the engine's own (l.error) or a request the engine refused (keyUi.error), also on a PC that
    // has a key (GarlicSaves rejected it: the key_rejected recovery, the Health check row): the card says so, with both routes
    if (l.status === 'error' || keyUi.error) return 'error';
    if (!g.hasKey) return 'need';
    return l.status === 'done' && keyUi.readyOn !== 'gone' ? 'ready' : '';   // green on the screen where the key arrived
  }
  // 0.8.9, a new key for a PC that has one (a GarlicSaves account that became a priority one): "Get a new key" in the left
  // column starts the same login. The old key stays in use until the new one is here; "Keep my old key" puts the card away.
  const keyInView = () => root.querySelector('.key-card')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});   // pressed far down the page
  const keySwap = () => state?.garlic?.hasKey === true;
  async function keepKey() {
    if (pending || offline || exited || quitting) return;
    keyUi.error = ''; keyUi.keyError = ''; keyUi.value = ''; keyUi.demoAt = 0;
    if (MOCK) { state.garlic = {...state.garlic,login:{status:null,code:null,url:null,error:null}}; render(); return; }
    pending = true; mutation++; render();
    try { const next = await request('garlic_login_cancel'); if (next && typeof next.paired === 'boolean') acceptState(next); }
    catch (error) { toast(error.detail || error.code || t('networkBad'),'error'); }
    finally { pending = false; render(); }
  }
  function keyCard(recover = false) {
    const mode = keyMode();
    if (!mode) return '';
    keyShown = true;
    const l = state.garlic.login || {}, off = pending || offline || exited, detail = keyUi.error || (l.status === 'error' ? l.error : '');
    const login = recover ? button(t('keyLogin'),'recover','primary',off || running(),'data-recovery="garlic_login"') : button(t('keyLogin'),'garlicLogin','primary',off || running());
    // the engine opens the code page in the browser itself, and opens it again when asked (POST /api/garlic_login while the
    // login waits): a link could not, as Astra XO's frame for this page has no allow-popups (the demo only says so)
    const reopen = MOCK || /^https:\/\/garlicsaves\.com\//.test(String(l.url || '')) ? button(t('keyReopen'),'keyReopen','link-btn',off) : '';
    const top = (letter, title, tag = '') => `<div class="key-opt-top"><span class="key-letter" aria-hidden="true">${letter}</span><strong>${esc(title)}</strong>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</div>`;
    const a = mode === 'wait' && l.approved ? `<div class="key-opt a wait">${top('A',t('keyLoginTitle'))}<p class="key-wait" role="status"><span class="dot"></span>${esc(t('keyApproved'))}</p></div>` : mode === 'wait'
      ? `<div class="key-opt a wait">${top('A',t('keyWaitTitle'))}<p class="key-code mono">${esc(l.code || '')}</p><p class="key-wait" role="status"><span class="dot"></span>${esc(t('keyWaiting'))}</p><p>${esc(t('keyWaitHint'))} ${reopen}</p></div>`
      : `<div class="key-opt a">${top('A',t('keyLoginTitle'),t('keyRecommended'))}<p>${esc(t('keyLoginDesc'))}</p><ol class="key-steps">${t('keyLoginSteps').map((s,i)=>`<li><span class="key-num" aria-hidden="true">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol>${mode === 'error' ? `<p class="inline-error" role="alert">${esc(t('keyLoginFailed'))}${detail && !MOCK ? ` <small class="mono">${esc(detail)}</small>` : ''}</p>` : ''}${login}</div>`;
    const b = `<div class="key-opt b">${top('B',t('keyHaveTitle'))}<p>${esc(t('keyHaveDesc'))}</p>${button(t('keyDashboard'),'garlicSite','small-btn ghost',off)}<form class="key-form" id="garlic-key-form"><label class="screen-reader" for="garlic-key">${esc(t('keyLabel'))}</label><input class="text-input" id="garlic-key" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(t('keyPaste'))}" value="${esc(keyUi.value)}" ${off || running() ? 'disabled' : ''}><button class="btn" type="submit" ${off || running() ? 'disabled' : ''}>${esc(t('keySave'))}</button></form><p class="inline-error" id="garlic-key-error" role="alert">${esc(keyUi.keyError)}</p><small>${esc(t('keyKept'))}</small></div>`;
    const same = l.replaced === 'same';    // bought priority, yet the login gave the key this PC had: the paste box is the way on
    if (mode === 'ready') return `<section class="key-card ready" role="status"><span class="key-plate" aria-hidden="true">${icon('check')}</span><div><strong>${esc(t('keyReady'))}</strong><p>${esc(t({new:'keyNewDesc',same:'keySameDesc'}[state.garlic.login?.replaced] || 'keyReadyDesc'))}</p></div></section>${same ? `<section class="key-card same"><div class="key-options">${b}</div></section>` : ''}`;
    return `<section class="key-card ${mode}" aria-labelledby="key-title"><div class="key-head"><span class="key-plate" aria-hidden="true">${icon('key')}</span><div><h2 id="key-title">${esc(t(keySwap() ? 'keyNewTitle' : 'keyTitle'))}</h2><p>${esc(t(keySwap() ? 'keyNewIntro' : 'keyIntro'))}</p></div>${keySwap() && !PHONE && !(l.approved && l.status === 'pending') ? button(t('keyKeepOld'),'keyKeep','small-btn ghost key-keep',off) : ''}</div><div class="key-options">${a}${b}</div></section>`;
  }
  // the visible reason beside a Download or Start pairing that waits for the key (the button points at it)
  const keyFirst = () => `<span class="need-key" id="key-first">${icon('key')}${esc(t('keyFirst'))}</span>`;
  async function startLogin() {
    if (PHONE) { toast(t('keyOnPc')); return; }      // the engine opens the browser on the PC
    if (pending || offline || exited || quitting || running()) return;
    localError = null; dismissedError = errorKey(); keyUi.error = '';   // a 'no_key' error page steps aside for the card
    if (MOCK) { state.garlic = {...state.garlic,login:{status:'pending',code:'WDJB-MJHT',url:'',error:null,replaced:null}}; keyUi.demoAt = Date.now(); render(); keyInView(); return; }
    pending = true; mutation++; render();
    try { const next = await request('garlic_login'); if (next && typeof next.paired === 'boolean') acceptState(next); }
    catch (error) { keyUi.error = error.detail || error.code || 'login_failed'; }
    finally { pending = false; render(); keyInView(); }
  }
  async function reopenLogin() {         // A, waiting: the engine opens the code's page in the browser again
    if (MOCK) { toast('Demo: the GarlicSaves page with the code would open again'); return; }
    if (pending || offline || exited || quitting) return;
    try { const next = await request('garlic_login'); toast(t('keySiteOpened')); if (next && typeof next.paired === 'boolean') acceptState(next); }
    catch (error) { toast(error.detail || error.code || t('keyNoBrowser'), 'error'); }
  }
  function demoKey() {     // demo only: an approved code turns the card green by itself, as the real state poll does
    if (!MOCK || !keyUi.demoAt || Date.now() - keyUi.demoAt < 5000) return;
    keyUi.demoAt = 0;
    if (state?.garlic?.login?.status !== 'pending') return;
    state.garlic = {hasKey:true,login:{status:'done',code:null,url:null,error:null,replaced:keySwap() ? 'new' : null}}; render();
  }
  async function openDiscord() {         // Join the Discord card (top of the menu): the engine opens the fixed invite in the user's browser
    if (MOCK) { toast('Demo: discord.gg/vmpcVMerAN would open in the browser'); return; }
    try { await request('open_discord'); toast('Discord opened in your browser'); }
    catch (error) { toast(error.detail || error.code || 'Could not open the browser', 'error'); }
  }
  async function openGarlicSite() {      // B: the user's GarlicSaves dashboard (sign-in first), to copy the key there
    if (MOCK) { toast('Demo: garlicsaves.com/dashboard would open in the browser'); return; }
    try { await request('garlic_site'); toast(t('keySiteOpened')); }
    catch (error) { toast(error.detail || error.code || t('keyNoBrowser'), 'error'); }
  }
  async function saveKey() {
    const key = (document.getElementById('garlic-key')?.value || keyUi.value || '').trim();
    if (!key || pending || offline || exited || running()) return;
    keyUi.keyError = '';
    if (MOCK) { keyUi.value = ''; keyUi.demoAt = 0; keyUi.error = ''; keyUi.readyOn = ''; state.garlic = {hasKey:true,login:{status:'done',code:null,url:null,error:null,replaced:keySwap() ? 'new' : null}}; render(); return; }
    pending = true; render();
    try { const next = await request('garlic_key',{key}); keyUi.value = ''; keyUi.error = ''; keyUi.readyOn = ''; if (next && typeof next.paired === 'boolean') acceptState(next); }   // the card turns green here, also after a failed login
    catch (error) { keyUi.keyError = t('keyNotSaved') + (error.detail || error.code ? ': ' + (error.detail || error.code) : ''); }
    finally { pending = false; render(); }
  }
  root.addEventListener('focusout', event => {      // leaving the name box saves it (Escape cancels first)
    if (event.target.id === 'outfit-name' && outfitUi.edit === event.target.dataset.item) void saveOutfitName(event.target.dataset.item, event.target.value.trim());
  });
  function browseButtons() {
    if (!PHONE) return button('Browse…','swapBrowse','small-btn ghost',blocked());
    return `${button('Browse PC folders','fsOpen','small-btn ghost',blocked())}${button('From this phone','phonePick','small-btn ghost',blocked())}<input type="file" id="phone-file" class="sr-only" accept=".zip,.dat,application/zip,application/octet-stream,*/*" tabindex="-1" aria-hidden="true">`;
  }
  // Phone: the PC's folders, read by the engine (/api/fs_list: names only); a folder or file picked goes to Save Swap's own
  // folder job, exactly as a path typed on the PC.
  async function fsGo(path) {
    fsUi = {...fsUi,open:true,loading:true,error:''}; render();
    try {
      const data = MOCK ? window.SaveDemo.fsList(path) : await request('fs_list',{path});
      fsUi = {...fsUi,path:data.path || '',data,loading:false};
    } catch (error) { fsUi = {...fsUi,loading:false,error:error.detail || error.code || String(error)}; }
    render();
    root.querySelector('.fs-list')?.scrollTo?.(0,0);
  }
  function fsUse(path) {
    if (!path || blocked()) return;
    fsUi.open = false; swap.folder = path; render(); addFolder();
  }
  function fsSheet() {
    if (!fsUi.open) return '';
    const d = fsUi.data || {}, places = d.places || [], dirs = d.dirs || [], files = d.files || [];
    const size = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
    const day = s => new Date(s * 1000).toLocaleString([], {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    const row = (action, path, ic, name, sub, cls = '') => `<button type="button" class="fs-row ${cls}" data-action="${action}" data-path="${esc(path)}">${icon(ic)}<span class="fs-text"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${action === 'fsGo' ? icon('chevron','fs-go') : `<span class="fs-use">Use</span>`}</button>`;
    const list = fsUi.loading && !d.path && !places.length ? skeleton(4)
      : fsUi.error ? `<div class="banner" role="alert"><span>${esc(fsUi.error)}</span></div>`
      : places.length ? `<div class="fs-group">Start here</div>${places.map(p=>row('fsGo',p.path,'folder',p.name,p.path)).join('')}`
      : `${files.length ? `<div class="fs-group">Saves and ZIPs here</div>${files.map(f=>row('fsUse',f.path,f.kind === 'zip' ? 'save' : 'save',f.name,`${size(f.size)} · ${day(f.time)}`,'file')).join('')}` : ''}${dirs.length ? `<div class="fs-group">Folders</div>${dirs.map(x=>row('fsGo',x.path,'folder',x.name,'')).join('')}` : ''}${!files.length && !dirs.length ? `<p class="muted small fs-empty">Nothing here. Go up, or pick another folder.</p>` : ''}`;
    const up = d.path ? button('','fsGo','fs-up ghost',false,`data-path="${esc(d.parent || '')}" aria-label="Up one folder"`).replace('</button>',`${icon('up')}</button>`) : '';
    const use = d.path ? `<div class="fs-foot"><small class="mono">${esc(d.path)}</small>${button('Use this folder','fsUse','primary',blocked(),`data-path="${esc(d.path)}"`)}</div>` : '';
    const fresh = Date.now() - (fsUi.enter || 0) < 300 ? ' enter' : '';   // the slide plays once, not on every redraw
    return `<div class="fs-scrim${fresh}" data-action="fsClose"></div><section class="fs-sheet${fresh}" role="dialog" aria-modal="true" aria-label="Folders on your PC"><header class="fs-head">${up}<div class="fs-title"><small>On your PC</small><b>${esc(d.path ? (d.name || d.path) : 'Pick a folder')}</b></div>${button('','fsClose','fs-x ghost',false,'aria-label="Close"').replace('</button>',`${icon('x')}</button>`)}</header><div class="fs-list">${list}</div>${use}</section>`;
  }
  // Phone: a save file or ZIP from the phone itself goes to the PC (kept as data in the editor's phone inbox) and Save Swap's
  // folder job reads it, as any folder on the PC.
  async function phoneUpload(file) {
    if (!file || blocked()) return;
    if (MOCK) { toast(`Demo: ${file.name} would be sent to the PC and added to Save Swap`); return; }
    pending = true; mutation++; render(); toast(`Sending ${file.name} to the PC…`);
    try {
      const r = await fetch('/api/phone_upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file,signal:AbortSignal.timeout(600000)});
      const result = await r.json().catch(()=>({}));
      if (!r.ok) throw {code:result.error || 'request_failed',detail:result.detail || `HTTP ${r.status}`};
      await readState();
    } catch (error) { toast(error.detail || error.code || 'The file could not be sent', 'error'); }
    finally { pending = false; render(); }
  }
  async function browseFolder() {
    if (MOCK) { swap.folder = 'C:\\Users\\Player\\Desktop\\PPSA01547'; render(); return; }
    try { const r = await request('pick_folder'); if (r.path) { swap.folder = r.path; render(); addFolder(); } }
    catch (error) { toast(error.detail || error.code || 'The folder dialog could not open', 'error'); }
  }
  async function loadAux(kind) {
    if (!['history','health','swap'].includes(kind)) return;
    aux[kind] = {...(aux[kind] || {}),loading:true,error:''}; render();
    try {
      const data = MOCK ? window.SaveDemo[kind === 'swap' ? 'swapSources' : kind]() : await request(kind === 'health' ? 'diagnose' : kind === 'swap' ? 'swap_sources' : 'history');
      aux[kind] = {loading:false,error:'',t:Date.now(),data};
    } catch (error) { aux[kind] = {loading:false,error:error.detail || error.code || String(error),data:aux[kind]?.data}; }
    render();
  }
  // Use on phone (PC page, owner build): Start opens the phone's door in the engine (its own port on this PC's home-network
  // address, a fresh key); the QR code is the link with that key. The page re-reads the status every 3 s while open.
  async function loadPhone(action = 'phone_info') {
    if (view !== 'phone') return;
    phoneAt = Date.now();
    aux.phone = {...(aux.phone || {}),loading:true,error:''}; if (action !== 'phone_info') render();
    try {
      const data = MOCK ? window.SaveDemo.phone(action === 'phone_stop' ? false : action === 'phone_start' ? true : aux.phone?.data?.on === true) : await request(action);
      aux.phone = {loading:false,error:'',data};
    } catch (error) { aux.phone = {loading:false,error:error.detail || error.code || String(error),data:aux.phone?.data}; }
    render();
  }
  function qrSvg(rows) {
    const n = rows.length, q = 4, s = n + q * 2;
    let d = '';
    rows.forEach((r,y)=>{ for (let x = 0; x < n; x++) if (r[x] === '1') d += `M${x + q} ${y + q}h1v1h-1z`; });
    return `<svg class="qr-svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img" aria-label="QR code: the link for your phone"><rect width="${s}" height="${s}" rx="2" fill="#fff"/><path d="${d}" fill="#120a2a"/></svg>`;
  }
  function phoneView() {
    const a = aux.phone || {}, p = a.data || {}, on = p.on === true, busy = !!a.loading && !p.on;
    const ago = s => { const m = Math.max(0, Math.round((Date.now() / 1000 - s) / 60)); return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : `${m} minutes ago`; };
    const head = `<header class="card-head"><h1 id="screen-title" tabindex="-1">Use on phone</h1><p>Edit from your phone: the same editor, sized for the phone. This PC stays on and does the PS5 work.</p></header>`;
    const back = `<div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}</div>`;
    const err = a.error ? `<div class="banner" role="alert"><span>${esc(a.error)}</span></div>` : '';
    if (!on) {
      return head + `<div class="card-body">${back}${err}<div class="phone-intro">${icon('phone')}<ol class="phone-steps"><li><b>Same Wi-Fi.</b> Your phone and this PC on the same router.</li><li><b>Start, then scan.</b> A QR code appears here: scan it with the phone camera and open the link.</li><li><b>First time only.</b> Windows may ask to let the GTA VI Save Editor use private networks: press <b>Allow</b>.</li></ol></div><div class="actions">${button(busy ? 'Starting…' : 'Start phone access','phoneStart','primary',busy || pending)}</div><p class="muted small phone-safe">${icon('lock')}Only a phone that scanned this code gets in, and only on your home network. Stop ends it; closing the editor ends it too.</p></div>`;
    }
    const seen = p.seen ? `<span class="chip ok"><span class="dot"></span>Phone connected · ${esc(ago(p.seen))}</span>` : `<span class="chip"><span class="dot"></span>Waiting for your phone</span>`;
    return head + `<div class="card-body">${back}${err}<div class="phone-live"><div class="qr-box">${qrSvg(p.qr || [])}</div><div class="phone-side">${seen}<ol class="phone-steps"><li>Phone on the <b>same Wi-Fi</b> as this PC.</li><li>Open the <b>camera</b>, point it at the code, tap the link.</li><li>The editor opens on the phone. Keep this PC on.</li></ol><div class="phone-addr"><small>This PC on your network</small><span class="mono">${esc(p.address || '')}</span></div><div class="actions">${button('New code','phoneNew','small-btn ghost',pending)}${button('Stop phone access','phoneStop','small-btn danger',pending)}</div></div></div><p class="muted small phone-safe">${icon('lock')}Do not share this code: anyone on your Wi-Fi who scans it can use the editor until you press Stop. New code locks out every phone that used the old one.</p></div>`;
  }
  function historyView() {
    const a = aux.history || {}, items = a.data?.items || [];
    const accounts = new Set(items.map(r=>r.owner || r.account)).size, last = items[0];
    const tiles = `<div class="stat-tiles"><div class="stat"><small>Uploads</small><strong>${items.length}</strong></div><div class="stat"><small>Accounts</small><strong>${accounts}</strong></div><div class="stat"><small>Last upload</small><strong class="stat-text">${last ? esc(new Date(last.t * 1000).toLocaleString()) : '—'}</strong></div></div>`;
    const rows = items.map(r=>{
      const changes = (r.slots || []).flatMap(sl=>(sl.changes || []).map(c=>({...c,save:sl.subtitle})));
      // The user build under Astra XO (0.3.2) also writes paid (the upload used a save) and notOwn (files that were not the
      // PS5's own, with no edit made here). Lines without them (owner build, outside Astra XO, 0.3.1) show as before.
      const outside = (Array.isArray(r.notOwn) ? r.notOwn : []).map(String).filter(Boolean), outsideOnly = outside.length > 0 && !changes.length;
      const tag = r.paid === true ? `<span class="tag paid">${esc(t('histSaveUsed'))}</span>` : r.restored ? '<span class="tag warn">Originals restored</span>' : outsideOnly ? '' : `<span class="tag">${changes.length} ${changes.length === 1 ? 'change' : 'changes'}</span>`;
      return `<article class="hist-item"><div class="hist-top"><div class="hist-who">${icon('user')}<div><strong>${esc(r.account || 'Unknown account')}</strong><small>${esc(r.console || '')} · ${esc(new Date(r.t * 1000).toLocaleString())}</small></div></div>${tag}</div>${changes.length ? `<ul class="hist-changes">${changes.slice(0,8).map(c=>`<li><span>${esc(kindLabel(c.kind))}${c.save ? ` <small>· ${esc(c.save)}</small>` : ''}</span><span class="mono">${c.kind === 'bank' && c.from === c.to ? `<b>${esc(t('mnyMade'))}</b>` : `${histAmount(c.kind, c.from)} → <b>${histAmount(c.kind, c.to)}</b>`}</span></li>`).join('')}${changes.length > 8 ? `<li class="muted">+${changes.length - 8} more</li>` : ''}</ul>` : ''}${outsideOnly ? `<p class="hist-outside">${icon('alert')}<span>${esc(t('histOutside'))} <span class="mono">${esc(outside.join(', '))}</span></span></p>` : ''}</article>`;
    }).join('');
    const body = a.loading && !items.length ? skeleton(3) : a.error && !items.length ? `<div class="banner" role="alert"><span>${esc(a.error)}</span></div>` : items.length ? tiles + `<div class="hist-list">${rows}</div>` : xboxOnly() ? emptyState('clock',t('xoHistNoneT'),t('xoHistNone')) : emptyState('clock','No uploads yet','Finished uploads appear here, newest first, with the account and what changed.');
    return `<header class="card-head"><h1 id="screen-title" tabindex="-1">History</h1><p>${xboxOnly() ? esc(t('xoHistDesc')) : 'Every upload this app finished: when, which PS5 and account, and what changed.'}</p></header><div class="card-body"><div class="actions toolbar">${button('← Back','closeView','ghost back-btn')}${button('Refresh','openView','',!!a.loading,'data-view="history"')}${items.length && !histConfirm ? button('Clear history','histClear','ghost',!!a.loading || running()) : ''}</div>${histConfirm ? `<div class="banner" role="alertdialog" aria-label="Clear history"><span><strong>Clear all ${items.length} ${items.length === 1 ? 'upload' : 'uploads'} from History?</strong> ${xboxOnly() ? esc(t('xoHistClear')) : 'Your saves and the PS5 are not touched; only this list is emptied (a copy is kept in the editor’s data folder).'}</span>${button('Cancel','histCancel','small-btn ghost')}${button('Yes, clear','histClearYes','small-btn primary',!!a.loading)}</div>` : ''}${body}</div>`;
  }
  const HEALTH_ICON = {ok:'check',warn:'alert',fail:'x',info:'info'};
  function healthView() {
    const a = aux.health || {}, checks = a.data?.checks || [], bad = checks.filter(c=>c.status === 'fail').length, warn = checks.filter(c=>c.status === 'warn').length;
    const summary = bad ? `${bad} ${bad === 1 ? 'problem' : 'problems'} to fix` : warn ? `${warn} ${warn === 1 ? 'thing' : 'things'} to look at` : 'Everything looks good';
    const fixButton = c => c.status !== 'ok' && ['xboxSaves','xboxGame'].includes(c.id) ? button(t(c.id === 'xboxGame' ? 'xoPickGame' : 'xoPickSaves'),'xoPick','small-btn primary',pending || running(),`data-what="${c.id === 'xboxGame' ? 'game' : 'saves'}"`) : c.status === 'fail' && c.id === 'key' ?button('Log in to GarlicSaves','garlicLogin','small-btn primary',pending) : c.status !== 'ok' && c.id === 'console' ? button('Change PS5','changeConsole','small-btn',pending || running()) : c.status === 'fail' && c.id === 'paired' ? button('Go to pairing','closeView','small-btn') : '';
    const RANK = {fail:0,warn:1,info:2,ok:3};
    const list = `<div class="health-list">${[...checks].sort((a,b)=>(RANK[a.status] ?? 4) - (RANK[b.status] ?? 4)).map(c=>`<div class="health-item ${esc(c.status)}"><span class="health-icon">${icon(HEALTH_ICON[c.status] || 'info')}</span><div class="health-text"><strong>${esc(c.title)}</strong><small>${esc(c.detail)}</small>${c.fix ? `<p class="health-fix">${esc(c.fix)}</p>` : ''}</div>${fixButton(c)}</div>`).join('')}</div>`;
    const top = checks.length ? `<div class="health-summary ${bad ? 'fail' : warn ? 'warn' : 'ok'}">${icon(bad ? 'x' : warn ? 'alert' : 'check')}<strong>${esc(a.loading ? 'Checking…' : summary)}</strong>${a.t ? `<small>checked ${esc(new Date(a.t).toLocaleTimeString())}</small>` : ''}</div>` : '';
    const body = a.loading && !checks.length ? skeleton(6) : a.error && !checks.length ? `<div class="banner" role="alert"><span>${esc(a.error)}</span></div>` : top + list;
    return `<header class="card-head"><h1 id="screen-title" tabindex="-1">Health check</h1><p>${xboxOnly() ? esc(t('xoHealthDesc')) : 'Checks internet, GarlicSaves, your PS5, pairing, network, other transfer apps and disk space, and says how to fix anything red.'}</p></header><div class="card-body"><div class="actions toolbar">${button('← Back','closeView','ghost back-btn')}${button(a.loading ? 'Checking…' : 'Run check again','rerunHealth','primary',!!a.loading)}</div>${body}</div>`;
  }
  // Save Doctor (Trial, 2026-12-05; the owner: "Save Doctor must be perfect and insanely good, in its own glowing tab with
  // Fix your save under it, not mixed with the editor"). Its own card at the top of the menu and its own page. It reads one
  // save (POST /api/doctor {slot}: what is prepared for it, else the downloaded save; engine/save_doctor.py), says in plain
  // lines what can stop the game, and fixes on request (POST /api/doctor_fix {slot, ids}: a patch job like any edit, then
  // Upload). The scan shows at least DOC_MIN ms; the page's one-second tick ends it (docTick; no timer of its own).
  const DOC_MIN = 1600;
  const DOC0 = {slot:'',data:null,loading:false,error:'',at:0,revealed:false,shownAt:0,stuck:'',before:null,after:false,fixIds:[],wait:false,jobBefore:0,mockFixed:[]};
  const docFresh = () => Date.now() - doc.shownAt < 900 ? ' in' : '';   // the result's entrance plays once (the page redraws)
  let doc = {...DOC0};
  const DOC_ICON = {story:'shirt',hidden:'shirt',variants:'bolt',tracker:'car',watch:'clock',size:'save',wheels:'car',aircraft:'plane',broken:'alert'};
  // 0.6.0 (the owner: "super advanced", "details reporting the issue", "dont want too many texts"): the save health
  // score, what was checked, a Details row on each card, Copy report
  const DOC_CHK = {structure:'docChkStructure',story:'docChkStory',wardrobe:'docChkWardrobe',variants:'docChkVariants',cars:'docChkCars',wheels:'docChkWheels',watch:'docChkWatch',size:'docChkSize'};
  const DOC_SIT = {other:'docSitOther',modshop:'docSitModshop',hideout:'docSitHideout',wardrobe:'docSitWardrobe',load:'docSitLoad'};
  const DOC_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="sd-heart" d="M12 20.4s-7.6-4.5-7.6-10.2A4.3 4.3 0 0 1 12 7.5a4.3 4.3 0 0 1 7.6 2.7c0 5.7-7.6 10.2-7.6 10.2z"/><path class="sd-ecg" d="M4.6 12.6h3.2l1.4-2.7 2.1 5.1 1.6-3.5h6.5"/></svg>';
  const docSlots = () => (state?.slots || []).filter(s=>!s.locked && !autoHidden(s));   // 0.7.1: the Autosave stays hidden here too (Save Doctor, Community's Put it in place of)
  function docSlot() {
    const list = docSlots();
    return list.find(s=>s.file === doc.slot)?.file || list.find(s=>s.file === selected)?.file || list[0]?.file || '';
  }
  const docWho = n => ['Lucia','Jason'][n] || '';
  const docMb = v => `${(Number(v) / 1048576).toFixed(1)} MB`;
  function doctorCard() {
    const d = doc.data, n = d?.ok && doc.revealed && !doc.loading ? d.count : null;
    const badge = n === null ? '' : n ? `<span class="sd-badge bad" aria-label="${esc(n === 1 ? t('docOne') : tv('docMany',{n}))}">${n}</span>` : `<span class="sd-badge ok" aria-label="${esc(t('docHealthy'))}">${icon('check')}</span>`;
    return `<button type="button" class="doctor-card ${view === 'doctor' ? 'active' : ''}" id="nav-doctor" data-action="openView" data-view="doctor" ${exited || quitting ? 'disabled' : ''}><span class="sd-shine" aria-hidden="true"></span><span class="sd-logo">${DOC_SVG}</span><span class="sd-text"><b>${esc(t('docName'))}</b><i>${esc(t('docTag'))}</i></span>${badge}</button>`;
  }
  function doctorOpen() {
    if (!state?.hasSession || !docSlot()) return;
    if (doc.wait || (doc.after && doc.data && doc.slot === docSlot())) return;
    void loadDoctor(docSlot());
  }
  async function loadDoctor(slot, keep = false) {
    if (!slot || doc.loading) return;
    doc = {...doc,slot,loading:true,error:'',at:Date.now(),revealed:false,data:null,...(keep ? {} : {before:null,after:false,fixIds:[]})};
    render();
    try {
      const data = MOCK ? window.SaveDemo.doctor(slot, doc.mockFixed) : await request('doctor',{slot});
      if (doc.slot === slot) { const now = Date.now() - doc.at >= DOC_MIN; doc = {...doc,loading:false,data,revealed:now,shownAt:now ? Date.now() : 0}; }
    } catch (error) { if (doc.slot === slot) doc = {...doc,loading:false,error:error.code || 'request_failed',revealed:true}; }
    render();
  }
  async function doctorFix(ids) {
    const d = doc.data;
    ids = ids.filter(id=>(d?.problems || []).some(p=>p.id === id && p.fix));
    if (!ids.length || blocked() || !d) return;
    if (upOld()) { upLead(); return; }   // 2026-12-12: after an Upload, a new download first (the card above says so)
    doc = {...doc,before:d,fixIds:ids,after:false};
    if (MOCK) {   // demo: the save is prepared at once, the scan again shows what is left
      doc.mockFixed = [...doc.mockFixed, ...ids];
      const s = state.slots.find(x=>x.file === doc.slot);
      if (s) { s.modified = true; s.changes = [...(s.changes || []).filter(c=>c.kind !== 'doctor'), {kind:'doctor',from:0,to:ids.length}]; }
      state.readyToUpload = true;
      doc = {...doc,data:window.SaveDemo.doctor(doc.slot, doc.mockFixed),revealed:true,shownAt:Date.now(),after:true};
      toast(t('docFixedT')); render(); return;
    }
    doc.wait = true; doc.jobBefore = state?.job?.id || 0;
    await perform('doctor_fix',{slot:doc.slot,ids});
    if (localError) doc.wait = false;
  }
  function docText(p, d) {
    const mission = (d?.stuck || []).find(s=>s.key === p.mission)?.name || '';
    if (p.kind === 'story') return [tv('docStoryT',{who:docWho(p.who)}), tv('docStoryD',{n:p.n,of:p.of,mission}), p.kept ? tv('docKept',{n:p.kept}) : ''];
    if (p.kind === 'watch') return [tv('docWatchT',{who:docWho(p.who),n:p.n}), t('docWatchD'), p.kept ? tv('docKept',{n:p.kept}) : ''];
    if (p.kind === 'hidden') return [tv('docHideT',{who:docWho(p.who),n:p.n}), t('docHideD'), ''];
    if (p.kind === 'variants') return [tv('docVarT',{n:p.n}), t('docVarD'), ''];   // 0.7.4: owned weapon variants the game keeps locked   // 2026-12-06: bought clothes the wardrobe hides
    if (p.kind === 'size') return [t(xbox() ? 'xoDocSizeT' : 'docSizeT'),tv('docSizeD',{size:docMb(p.size),room:docMb(p.room)}), t('docSizeFix')];
    if (p.kind === 'wheels') return [tv('docWheelT',{car:p.car || t('docCar')}), t('docWheelD'), p.fix ? '' : t('docTrackNo')];   // 2026-12-05: a car the game built without wheels
    if (p.kind === 'aircraft') return [tv('docAirT',{car:p.car || t('docCar')}), t('docAirD'), p.fix ? '' : t('docTrackNo')];   // 1.1.0: an aircraft in a colour or with parts it never has
    if (p.kind === 'broken') return [t('docBrk_' + p.what), t('docBrkD'), p.fix ? '' : t('docBrkNo')];   // 0.6.0: a broken save structure
    const place = [p.garageName, p.plate].filter(Boolean).join(' · ');
    return [tv('docTrackT',{car:p.car || t('docCar')}), t(p.level === 'tip' ? 'docTrackTip' : 'docTrackD'), p.fix ? place : t(p.why === 'not_parked' ? 'docTrackPark' : 'docTrackNo')];
  }
  // which cards' Details are open (kept when the page redraws)
  const docOpen = new Set();
  root.addEventListener('toggle', e=>{ const el = e.target; if (el?.matches?.('details.doc-more')) { if (el.open) docOpen.add(el.dataset.id); else docOpen.delete(el.dataset.id); } }, true);
  // the Details rows of one finding: [label, value]
  function docFacts(p) {
    const car = [p.car, p.garageName, p.plate].filter(Boolean).join(' · ');
    const where = p.kind === 'broken' ? (p.who != null ? docWho(p.who) : tv('docInv',{n:p.inv})) : p.kind === 'size' ? `${docMb(p.size)} / ${docMb(p.room)}` : ['tracker','wheels','aircraft'].includes(p.kind) ? car : p.kind === 'variants' ? `${docWho(0)} · ${docWho(1)}` : docWho(p.who);
    const does = !p.fix ? t('docNoFixHere') : p.kind === 'broken' ? tv('docDo_' + p.what,{n:p.n}) : ['tracker','wheels','aircraft'].includes(p.kind) ? t('docDo_' + p.kind) : p.kind === 'hidden' ? tv('docDo_hidden',{n:p.n}) : p.kind === 'variants' ? tv('docDo_variants',{n:p.n}) : tv('docDo_story',{n:p.take ?? p.n});
    return [[t('docWhere'), where], p.n != null ? [t('docFound'), tv('docItems',{n:p.n})] : null, [t('docFixDoes'), does], [t('docCode'), p.id]].filter(x=>x && x[1]);
  }
  function docCard(p, d, i, hit) {
    const [title, line, note] = docText(p, d);
    const more = `<details class="doc-more" data-id="${esc(p.id)}"${docOpen.has(p.id) ? ' open' : ''}><summary>${esc(t('docDetails'))}</summary><dl>${docFacts(p).map(([k,v])=>`<dt>${esc(k)}</dt><dd${k === t('docCode') ? ' class="mono"' : ''}>${esc(v)}</dd>`).join('')}</dl></details>`;
    const btn = p.fix ? button(t(p.kind === 'watch' ? 'docTakeOut' : 'docFix'), 'docFix', `small-btn ${p.level === 'problem' ? 'primary' : ''}`, blocked(), `data-id="${esc(p.id)}"`) : '';
    return `<article class="doc-card ${p.level === 'tip' ? 'tip' : 'bad'}${hit === true ? ' hit' : hit === false ? ' dim' : ''}" style="--i:${i}"><span class="doc-ic" aria-hidden="true">${icon(DOC_ICON[p.kind] || 'alert')}</span><div class="doc-text"><div class="doc-title"><strong>${esc(title)}</strong><span class="doc-level">${esc(t(p.level === 'tip' ? 'docTip' : 'docProblem'))}</span></div><p>${esc(line)}</p>${note ? `<small>${esc(note)}</small>` : ''}${more}</div>${btn}</article>`;
  }
  function docStuck(d) {
    const list = d.stuck || [], s = list.find(x=>x.key === doc.stuck);
    const chips = list.map(x=>`<button type="button" class="doc-chip${x.key === doc.stuck ? ' on' : ''}${x.ids.length ? ' has' : ''}" data-action="docStuck" data-k="${esc(x.key)}" aria-pressed="${x.key === doc.stuck}">${esc(x.name || t(DOC_SIT[x.key] || 'docSitOther'))}</button>`).join('');
    const res = !s ? '' : s.ids.length ? tv('docStuckFound',{n:s.ids.length}) : s.done === true ? t('docStuckDone') : t('docStuckNone');
    return `<section class="doc-stuck" aria-labelledby="doc-stuck-h"><h2 id="doc-stuck-h">${icon('map')}<span>${esc(t('docStuck'))}</span></h2><p>${esc(t('docStuckD'))}</p><div class="doc-chips">${chips}</div>${s ? `<p class="doc-stuck-res ${s.ids.length ? 'bad' : 'ok'}" role="status">${icon(s.ids.length ? 'alert' : 'check')}<span>${esc(res)}</span></p>` : ''}</section>`;
  }
  function docScan() {
    const el = ((Date.now() - doc.at) / 1000).toFixed(2), rows = ['docChkStructure','docChkStory','docChkWardrobe','docChkVariants','docChkCars','docChkWheels','docChkWatch','docChkSize'];
    return `<section class="doc-monitor scan" style="--sd:-${el}s" role="status"><div class="doc-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-bg" cx="60" cy="60" r="52"/><circle class="ring-sweep" cx="60" cy="60" r="52"/></svg><span class="doc-ring-ic">${DOC_SVG}</span></div><div class="doc-vitals"><strong>${esc(t('docScanning'))}</strong><svg class="doc-ecg" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 24h70l8-12 9 24 10-34 9 30 6-8h48l7-10 8 20 7-10h118"/></svg><ul class="doc-checks">${rows.map((k,i)=>`<li style="--k:${i}">${icon('check')}<span>${esc(t(k))}</span></li>`).join('')}</ul></div></section>`;
  }
  function docResult(d) {
    if (!d.ok) return `<section class="doc-monitor warn" role="status"><div class="doc-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-bg" cx="60" cy="60" r="52"/></svg><span class="doc-ring-ic">${icon('alert')}</span></div><div class="doc-vitals"><strong>${esc(t('docCantRead'))}</strong><small class="mono">${esc(d.error || '')}</small></div></section>`;
    const n = d.count, tone = n ? 'bad' : d.tips ? 'tip' : 'ok';
    const head = n ? (n === 1 ? t('docOne') : tv('docMany',{n})) : t('docHealthy');
    // 2026-12-05 (owner: "how it says 3 can be fixed now but 1 problem found?"): Fix all also takes car tips, so say which
    const autoP = (d.problems || []).filter(p=>p.auto && p.level === 'problem').length, autoT = Math.max(0, (d.fixable || 0) - autoP);
    const sub = n ? (d.fixable ? (autoT ? tv('docFixSplit',{n:d.fixable,p:autoP,t:autoT}) : tv('docCanFix',{n:d.fixable})) : t('docNoAuto')) : d.tips ? tv('docTipsSub',{n:d.tips}) : t('docAllGood');
    const fixAll = d.fixable ? button(tv('docFixAll',{n:d.fixable}),'docFixAll','primary doc-fixall',blocked()) : '';
    const sc = Number.isFinite(d.score) ? d.score : null, scTone = sc === null ? '' : sc >= 90 ? 'ok' : sc >= 60 ? 'tip' : 'bad';
    const score = sc === null ? '' : `<div class="doc-score ${scTone}"><span>${esc(t('docScoreLbl'))}</span><b>${sc}<small>/100</small></b><i aria-hidden="true"><em style="width:${sc}%"></em></i></div>`;
    const checked = (d.checks || []).length ? `<ul class="doc-checked" aria-label="${esc(t('docChecked'))}">${d.checks.map(c=>`<li class="${c.bad ? 'bad' : c.n ? 'tip' : 'ok'}">${icon(c.n ? 'alert' : 'check')}<span>${esc(t(DOC_CHK[c.key] || c.key))}</span>${c.n ? `<b>${c.n}</b>` : ''}</li>`).join('')}</ul>` : '';
    return `<section class="doc-monitor ${tone} done${docFresh()}" role="status"><div class="doc-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-bg" cx="60" cy="60" r="52"/><circle class="ring-fg" cx="60" cy="60" r="52"/></svg><span class="doc-ring-n">${n ? esc(String(n)) : icon('check')}</span></div><div class="doc-vitals"><strong>${esc(head)}</strong><small>${esc(sub)}</small>${score}<svg class="doc-ecg" viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 24h70l8-12 9 24 10-34 9 30 6-8h48l7-10 8 20 7-10h118"/></svg></div>${fixAll ? `<div class="doc-cta">${fixAll}</div>` : ''}</section>${checked}`;
  }
  function docAfter(d) {
    const b = doc.before;
    if (!doc.after || !b || !d?.ok) return '';
    const fixed = b.problems.filter(p=>doc.fixIds.includes(p.id));
    return `<section class="doc-after${docFresh()}" role="status"><div class="doc-after-head"><span class="doc-after-ic">${icon('check')}</span><div><strong>${esc(t('docFixedT'))}</strong><small>${esc(t(xbox() ? 'xoDocFixedD' : 'docFixedD'))}</small></div></div><div class="doc-ba"><div class="ba before"><small>${esc(t('docBefore'))}</small><b>${b.count}</b><span>${esc(t('docProblemsLbl'))}</span></div><span class="ba-arrow" aria-hidden="true">→</span><div class="ba after"><small>${esc(t('docAfter'))}</small><b>${d.count}</b><span>${esc(t('docProblemsLbl'))}</span></div></div>${fixed.length ? `<ul class="doc-fixed">${fixed.map(p=>`<li>${icon('check')}<span>${esc(docText(p, b)[0])}</span></li>`).join('')}</ul>` : ''}<div class="actions">${button(t(xbox() ? 'xoGoWrite' : 'docUpload'),'docUpload','primary')}</div></section>`;
  }
  // Claude Lab (0.6.0, owner copy only; the owner: "a section between me and you, admin and Claude, no one can see it
  // except me"). Pick a save this PC has (the Save Swap list), write what you want, Send: the editor copies the decrypted
  // save and the note into Documents\Astra XO Lab\inbox (POST /api/lab_send; nothing leaves this PC). Claude answers in
  // that folder (shown here) and puts the saves it makes into Save Swap as "Claude".
  let clab = {data:null,loading:false,error:'',pick:'',note:'',sending:false,all:false,at:0};
  // 2026-12-05 (the owner: "it keep showing this" - Waiting for Claude after Claude had answered): the open page looks
  // again every 10 s, quietly; it redraws only when something changed, and never while the note box is being typed in
  function clabTick() {
    if (MOCK || view !== 'lab' || state?.lab !== true || clab.loading || clab.sending || Date.now() - clab.at < 10000) return;
    if (document.activeElement?.id === 'clab-note') return;
    void clabLoad('lab', {}, true);
  }
  async function clabLoad(path = 'lab', body = {}, quiet = false) {
    clab.at = Date.now();
    if (quiet && !MOCK) {
      try { const data = await request(path, body); if (JSON.stringify(data) !== JSON.stringify(clab.data) && view === 'lab' && document.activeElement?.id !== 'clab-note') { clab = {...clab,data,error:''}; render(); } } catch { /* the next look tries again */ }
      return;
    }
    if (MOCK) { clab = {...clab,data:window.SaveDemo.lab ? window.SaveDemo.lab(clab) : {folder:'',requests:[],results:[],sources:[]}}; render(); return; }
    if (clab.loading) return;
    clab = {...clab,loading:true,error:''}; render();
    try { clab = {...clab,data:await request(path, body),loading:false}; }
    catch (error) { clab = {...clab,loading:false,error:error.code || 'request_failed'}; }
    render();
  }
  const clabWhen = v => v ? new Date(v * 1000).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '';
  const clabSrcLine = x => [x.user, x.file, Number.isFinite(x.progress) ? `${x.progress}%` : '', gameTime(saveT(x))].filter(Boolean).join(' · ');   // a save: the game's time; clabWhen: this PC's (sent, answered)
  function clabView() {
    const d = clab.data, back = button(t('toolBack'),'closeView','ghost back-btn');
    const head = `<header class="card-head doc-head clab-head"><div class="eyebrow doc-eyebrow clab-eyebrow">${icon('sparkle')}<span>Claude Lab</span><em class="clab-only">Only you</em></div><h1 id="screen-title" tabindex="-1">You and Claude</h1><p>Send a save with a note. Claude reads it, answers here, and puts the saves it makes in Save Swap. Nothing leaves this PC.</p></header>`;
    const tools = `<div class="actions toolbar">${back}${button(clab.loading ? 'Loading…' : 'Refresh','clabRefresh','',clab.loading)}</div>`;
    const err = clab.error ? `<div class="banner" role="alert"><span>${esc(copy().errors?.[clab.error] || clab.error)}</span></div>` : '';
    if (!d) return `${head}<div class="card-body">${tools}${err}${clab.loading ? skeleton(4) : ''}</div>`;
    const src = d.sources || [], shown = clab.all ? src : src.slice(0, 8);
    const pick = src.find(x=>x.id === clab.pick);
    const rows = shown.map(x=>`<button type="button" class="clab-src${x.id === clab.pick ? ' on' : ''}" role="radio" aria-checked="${x.id === clab.pick}" data-action="clabPick" data-id="${esc(x.id)}">${icon('save')}<span><b>${esc(x.subtitle || x.file)}</b><small>${esc(clabSrcLine(x))}</small></span></button>`).join('');
    const more = src.length > 8 ? button(clab.all ? 'Show fewer' : `Show all (${src.length})`,'clabAll','ghost small-btn') : '';
    const send = `<section class="clab-box"><h2>${icon('upload')}<span>1. Send a save</span></h2>${src.length ? `<div class="clab-srcs" role="radiogroup" aria-label="Save to send">${rows}</div>${more}` : '<p class="muted">No saves on this PC yet. Download from your PS5, or use Add a folder in Save Swap.</p>'}
      <label class="clab-note-l" for="clab-note">What should Claude do?</label><textarea id="clab-note" class="text-input clab-note" rows="3" maxlength="4000" placeholder="Example: change Lucia's outfit to the beach one, then check why the closet looks empty.">${esc(clab.note)}</textarea>
      <div class="actions">${button(clab.sending ? 'Sending…' : 'Send to Claude','clabSend','primary',!pick || !clab.note.trim() || clab.sending)}${pick ? `<small class="muted">${esc(pick.subtitle || pick.file)}</small>` : ''}</div></section>`;
    const reqs = (d.requests || []).map(r=>`<article class="clab-req${r.reply ? ' done' : ''}"><div class="clab-req-top"><b>${esc(r.source?.subtitle || r.file || r.id)}</b><span class="clab-st">${r.reply ? 'Answered' : 'Waiting for Claude'}</span>${button('Remove','clabDelete','ghost small-btn',false,`data-id="${esc(r.id)}"`)}</div><small class="muted">${esc([r.source?.user, r.file, clabWhen(r.sent)].filter(Boolean).join(' · '))}</small><p class="clab-q">${esc(r.note)}</p>${r.reply ? `<div class="clab-a"><span>${icon('sparkle')} Claude · ${esc(clabWhen(r.replied))}</span><p>${esc(r.reply)}</p></div>` : ''}</article>`).join('');
    const sent = `<section class="clab-box"><h2>${icon('clock')}<span>2. Your requests</span></h2>${reqs || '<p class="muted">Nothing sent yet.</p>'}</section>`;
    const res = (d.results || []).map(x=>`<li>${icon('save')}<span><b>${esc(x.subtitle || x.file)}</b><small>${esc(clabSrcLine(x))}</small></span></li>`).join('');
    const back2 = `<section class="clab-box"><h2>${icon('sparkle')}<span>3. Saves from Claude</span></h2>${res ? `<ul class="clab-res">${res}</ul><div class="actions">${button('Open in Save Swap','clabSwap','primary')}</div>` : '<p class="muted">None yet. They show here and in Save Swap as “Claude”.</p>'}</section>`;
    return `${head}<div class="card-body clab-page">${tools}${err}${send}${sent}${back2}<p class="clab-folder mono">${esc(d.folder || '')}</p></div>`;
  }
  async function clabSend() {
    if (!clab.pick || !clab.note.trim() || clab.sending) return;
    if (MOCK) { toast('Sent to Claude'); clab.note = ''; return; }
    clab.sending = true; render();
    await clabLoad('lab_send', {source:clab.pick, note:clab.note});
    clab.sending = false;
    if (!clab.error) { clab.note = ''; clab.pick = ''; toast('Sent to Claude'); }
    render();
  }
  // Copy report: the scan as plain text, in the page's language (to paste on Discord)
  function docReport(d) {
    const s = (state?.slots || []).find(x=>x.file === doc.slot);
    const head = d.count ? (d.count === 1 ? t('docOne') : tv('docMany',{n:d.count})) : t('docHealthy');
    const lines = [t('docReport'), [s?.subtitle, slotLabel(doc.slot), s ? slotMeta(s) : ''].filter(Boolean).join(' · '),
      `${t('docScoreLbl')}: ${d.score ?? '?'}/100 · ${head}`,
      `${t('docChecked')}: ${(d.checks || []).map(c=>`${t(DOC_CHK[c.key] || c.key)} ${c.n ? '✗ ' + c.n : '✓'}`).join(' · ')}`];
    for (const p of d.problems || []) {
      const [title, line, note] = docText(p, d);
      lines.push('', `[${t(p.level === 'tip' ? 'docTip' : 'docProblem')}] ${title}`, `  ${line}`);
      if (note) lines.push(`  ${note}`);
      lines.push('  ' + docFacts(p).map(([k,v])=>`${k}: ${v}`).join(' · '));
    }
    return lines.join('\n');
  }
  async function docCopy() {
    const d = doc.data;
    if (!d?.ok) return;
    const text = maskText(docReport(d));
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    toast(t('docCopied'));
  }
  function doctorView() {
    const head = `<header class="card-head doc-head"><div class="eyebrow doc-eyebrow">${DOC_SVG}<span>${esc(t('docName'))}</span><em class="trial-chip">${esc(t('trialTag'))}</em></div><h1 id="screen-title" tabindex="-1">${esc(t('docTag'))}</h1><p>${esc(t('docIntro'))}</p></header>`;
    const back = button(t('toolBack'),'closeView','ghost back-btn');
    const slots = docSlots(), slot = docSlot();
    // 2026-12-15 the Xbox edition: read the Xbox saves first (Open Xbox saves when the start screen found them), no download
    if (xboxOnly() && (!state?.hasSession || !slots.length)) return `${head}<div class="card-body"><div class="actions toolbar">${back}${button(t('insName'),'inspectOpen','ghost')}</div><div class="doc-empty">${DOC_SVG}<strong>${esc(t('xoDocNoSave'))}</strong><p>${esc(t('xoDocNoSaveD'))}</p><p class="muted small">${esc(t('xoDocNoSaveWhy'))}</p><div class="actions">${state?.xbox?.ready ? button(t(xbox() ? 'xbReread' : 'xbOpen'),'xbox_open','primary',blocked()) : button(t('toolBack'),'closeView','primary')}</div></div></div>`;
    if (!state?.hasSession || !slots.length) return `${head}<div class="card-body"><div class="actions toolbar">${back}${button(t('insName'),'inspectOpen','ghost')}</div><div class="doc-empty">${DOC_SVG}<strong>${esc(t('docNoSave'))}</strong><p>${esc(t('docNoSaveD'))}</p><p class="muted small">${esc(t('docNoSaveWhy'))}</p><div class="actions">${button(t('download'),'download','primary',blocked() || needKey())}</div></div></div>`;   // 0.7.5 (owner: "where to click"): download right here
    const d = doc.slot === slot ? doc.data : null, scanning = doc.loading || (d && !doc.revealed);
    const picker = slots.length > 1 ? `<div class="doc-slots" role="radiogroup" aria-label="${esc(t('docPick'))}">${slots.map(s=>`<button type="button" class="doc-slot${s.file === slot ? ' on' : ''}" role="radio" aria-checked="${s.file === slot}" data-action="docSlot" data-slot="${esc(s.file)}" ${blocked() || doc.loading ? 'disabled' : ''}>${icon('save')}<span><b>${esc(s.subtitle || slotLabel(s.file))}</b><small>${esc(slotLabel(s.file))}${s.modified ? ' · ' + esc(t('docPrepared')) : ''}</small>${slotMeta(s) ? `<small class="doc-when">${esc(slotMeta(s))}</small>` : ''}</span></button>`).join('')}</div>` : '';   // 2026-12-05 (owner): which save, date and time (2026-12-12: the game's, slotMeta), %
    const dd = doc.slot === slot && doc.revealed && !doc.loading && doc.data?.ok ? doc.data : null;
    const tools = `<div class="actions toolbar">${back}${button(t('docRescan'),'docRescan','',blocked() || scanning)}${dd ? button(t('docCopy'),'docCopy','ghost') : ''}${button(t('insName'),'inspectOpen','ghost')}</div>`;   // 2026-12-10: Inspect save
    const err = (doc.error && doc.slot === slot ? `<div class="banner" role="alert"><span>${esc(copy().errors[doc.error] || doc.error)}</span></div>` : '')
      + (upOld() ? ssNoSave('edit') : '');   // 2026-12-12: after an Upload a fix needs a new download first
    let main = '';
    if (scanning) main = docScan();
    else if (d) {
      const s = (d.stuck || []).find(x=>x.key === doc.stuck), ps = d.problems || [];
      main = docAfter(d) + docResult(d) + (ps.length ? `<div class="doc-list${docFresh()}">${ps.map((p,i)=>docCard(p, d, i, s ? s.ids.includes(p.id) : null)).join('')}</div>` : '') + (d.ok ? docStuck(d) : '');
    }
    return `${head}<div class="card-body doc-page">${tools}${picker}${err}${main}<p class="doc-trial">${icon('flask')}<span>${esc(t(xboxOnly() ? 'xoDocTrial' : 'docTrialNote'))}</span></p></div>`;
  }
  // Inspect save (2026-12-10; a user on Discord: "can i inspect whats in them?", the owner: "tell us exactly what the save
  // has"). Its own page, opened from Save Doctor's toolbar and from a save's card in Save Swap. Read only: POST /api/inspect
  // {slot} for a save of the page, {source} for any save of the Save Swap list (also one added from a folder or ZIP someone
  // sent). The report (engine/inspect_save.py) shows in groups; Copy as text gives the same groups as plain text, for
  // Discord. It writes nothing, so it has no Trial label.
  const INS0 = {kind:'',id:'',data:null,loading:false,error:'',all:false};
  let ins = {...INS0};
  const insSources = () => (aux.swap?.data?.items || []).filter(s=>!swapLab(s.id).del);
  // 2026-12-11 review (page-logic-6): which save a report of the page's save is of. The file name alone is the same for every
  // user and every download, so a new revision, prepared changes, another PSN user or another console is another save.
  // 2026-12-11 repair: each Prepare changes the file /api/inspect reads but keeps its revision (and modified stays true after
  // the first), so the time it was prepared (editedAt) and what changed are part of it too
  const insVer = (kind, id) => { if (kind !== 'slot') return ''; const s = (state?.slots || []).find(x=>x.file === id); return JSON.stringify([state?.console?.host, state?.user?.id, id, s?.revision, s?.modified, s?.editedAt, s?.changes]); };
  const insOld = () => !MOCK && ins.kind === 'slot' && ins.ver !== insVer('slot', ins.id);   // the demo's reports are its scenes' own
  function inspectOpen(src = '') {
    view = 'inspect'; swap.info = '';
    if (!aux.swap?.data && !aux.swap?.loading && (MOCK || state?.console) && !xboxOnly()) void loadAux('swap');   // the Xbox edition has no Save Swap list
    if (src) { void loadInspect('source', src); return; }
    const s = state?.hasSession ? docSlot() : '';                  // the save Save Doctor looks at (the page's save)
    if (s && !(ins.kind === 'slot' && ins.id === s && !insOld() && (ins.data || ins.loading))) { void loadInspect('slot', s); return; }
    render();
  }
  async function loadInspect(kind, id) {
    if (!id) return;
    const ver = insVer(kind, id);
    ins = {...ins,kind,id,ver,data:null,loading:true,error:''}; render();
    try {
      const data = MOCK ? window.SaveDemo.inspect(kind, id) : await request('inspect', kind === 'slot' ? {slot:id} : {source:id});
      if (ins.kind === kind && ins.id === id && ins.ver === ver) ins = {...ins,loading:false,data};
    } catch (error) { if (ins.kind === kind && ins.id === id && ins.ver === ver) ins = {...ins,loading:false,error:error.code || 'request_failed'}; }
    render();
  }
  const insOf = x => x && x.v != null ? (x.max != null ? `${money(x.v)} / ${money(x.max)}` : money(x.v)) : '—';
  const insPct = v => v != null && Number.isFinite(Number(v)) ? pctText(v) : '—';
  const insWhen = v => gameTime(v) || '—';   // 2026-12-12: as the game's Load menu shows it (the PS5's clock); no time (or an odd one): —
  // the Load menu's time of the save this report is of: the page's save or a save of Save Swap (menuSaved); else the report's
  const insMenuT = () => okT((ins.kind === 'slot' ? (state?.slots || []).find(x=>x.file === ins.id) : ins.kind === 'source' ? (aux.swap?.data?.items || []).find(x=>x.id === ins.id) : null)?.menuSaved);
  const insCap = s => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
  const INS_PART = {basics:'insBasics',money:'insMoney',cars:'insCars',clothes:'insClothes',weapons:'insWeapons',cheats:'insCheats',progress:'insProgress',watch:'insWatch'};
  // a name of 'missing': a part (cars), or a value inside one whose reader failed (basics.story, clothes.Lucia.owned, weapons.Jason.guns)
  const INS_SUB = {bank:'bank',savings:'savings',story:'insStory',completion:'insComplete',gameSaved:'insSavedAt',missions:'insMissions',owned:'insOwned',outfits:'insOutfits',guns:'insGuns',ammo:'insAmmo'};
  const insPart = k => { const [p, a, b] = String(k).split('.'); const sub = b || a; return sub && INS_SUB[sub] ? tv(INS_SUB[sub],{who:b ? a : ''}) : t(INS_PART[p] || p); };
  const insMissing = r => tv('insMissing',{list:r.missing.map(insPart).join(', ')});
  // The report as groups: {key, icon, title, rows: [[label, value]], lists: [{title, items}]}; the page and Copy as text
  // both show these, so the text says exactly what the page says.
  function insGroups(r) {
    const g = [], b = r.basics, m = r.money, c = r.cars, p = r.progress, w = r.watch;
    if (b) {
      const rows = [[t('insStory'), insPct(b.story)], [t('insComplete'), insPct(b.completion)], [t('insSavedAt'), insWhen(insMenuT() || b.gameSaved)]];
      if (b.missions) rows.push([t('insMissions'), `${b.missionsDone} / ${b.missions.length}`]);
      if (b.relationship) rows.push([t('insRel'), insOf(b.relationship)]);
      if (b.record) rows.push([t('insRecord'), `${money(b.record.deaths)} / ${money(b.record.arrests)}`]);
      for (const x of b.chars || []) {
        if (x.skills?.length) rows.push([tv('insSkills',{who:x.who}), x.skills.map(s=>`${s.name} ${insOf(s)}`).join(' · ')]);
        for (const [k, key] of [['health','insHealth'],['armour','insArmour'],['focus','insFocus']]) if (x[k]) rows.push([tv(key,{who:x.who}), insOf(x[k])]);
      }
      g.push({key:'basics',icon:'star',title:t('insBasics'),rows,lists:b.missions ? [{title:t('insMissions'),items:b.missions.map(x=>`${x.done === true ? '✓' : x.done === false ? '✗' : '?'} ${x.name}`)}] : []});
    }
    if (m) g.push({key:'money',icon:'bank',title:t('insMoney'),lists:[],rows:[[t('bank'), m.bank != null ? '$' + money(m.bank) : '—'], [t('savings'), m.savings != null ? '$' + money(m.savings) : '—'],
      ...(m.cash || []).map(x=>[tv('insCash',{who:x.who}), x.v != null ? '$' + money(x.v) : '—']),
      ...(m.other || []).map(x=>[x.name ? String(x.name) : `${t('other')} · ${x.who}`, '$' + money(x.v)])]});   // 2026-12-11: BuckMe pending and the bed stash by name; the rest as the money page lists it ("Other item")
    if (c) {
      const rows = [[t('insCarsN'), money(c.count)], [t('insGarages'), tv('insSpotsV',{n:money(c.spots),free:money(c.free)})]];
      if (c.properties) rows.push([t('insProps'), insOf(c.properties)]);
      rows.push([t('insTuned'), money(c.tuned)]);
      if (c.cut) rows.push([tv('insCut',{limit:c.limit}), money(c.cut)]);
      const line = x => [x.name, x.garage, x.plate, x.rim ? `${t('insRim')}: ${x.rim}` : '', x.parts?.length ? `${t('insParts')}: ${x.parts.join(', ')}` : '',
        x.paintJob ? t('insPaint') : '', (x.upgrades || []).map(insCap).join(', '), x.pending ? t('insPending') : '', x.tracker ? t('insTracker') : '', x.cut ? t('insDropped') : ''].filter(Boolean).join(' · ');
      g.push({key:'cars',icon:'car',title:t('insCars'),rows,lists:c.list?.length ? [{title:t('insCarsN'),items:c.list.map(line)}] : []});
    }
    if (r.clothes) {
      const rows = [], lists = [];
      for (const x of r.clothes) {
        rows.push([tv('insOwned',{who:x.who}), x.owned != null ? money(x.owned) : '—']);
        if (x.catalog) rows.push([tv('insCatalog',{who:x.who}), insOf(x.catalog)]);
        if (x.extras) rows.push([tv('insExtras',{who:x.who}), insOf(x.extras)]);
        if (x.locker) rows.push([tv('insLocker',{who:x.who}), money(x.locker)]);
        if (x.outfits) rows.push([tv('insOutfits',{who:x.who}), tv('insOutfitsV',{n:money(x.outfits.v),free:money(x.outfits.free)})]);
        if (x.named) rows.push([tv('insNamed',{who:x.who}), insOf(x.named)]);
        if (x.worn) rows.push([tv('insWorn',{who:x.who}), x.worn.name]);
      }
      g.push({key:'clothes',icon:'shirt',title:t('insClothes'),rows,lists});
    }
    if (r.weapons) {
      const rows = [], lists = [];
      for (const x of r.weapons) {
        rows.push([tv('insGuns',{who:x.who}), x.guns ? money(x.guns.length) : '—']);
        if (x.ammoTypes) rows.push([tv('insAmmoTypes',{who:x.who}), insOf(x.ammoTypes)]);
        if (x.kits) rows.push([tv('insKits',{who:x.who}), insOf(x.kits)]);
        if (x.guns?.length) lists.push({title:tv('insGuns',{who:x.who}),items:x.guns.map(y=>`${y.name}${y.finish ? ` (${y.finish})` : ''}${y.where === 'storage' ? ` · ${t('insStored')}` : ''}`)});
        if (x.ammo?.length) lists.push({title:tv('insAmmo',{who:x.who}),items:x.ammo.map(y=>`${y.name} ${insOf(y)}`)});
      }
      g.push({key:'weapons',icon:'weapon',title:t('insWeapons'),rows,lists});
    }
    if (r.cheats) g.push({key:'cheats',icon:'bolt',title:t('insCheats'),rows:[[t('insCheatsV'), insOf(r.cheats)]],lists:[]});
    if (p) g.push({key:'progress',icon:'map',title:t('insProgress'),rows:[[t('insCollect'), insOf(p.collectibles)], [t('insMap'), insOf(p.map)], ...(p.medals ? [[t('insMedals'), insOf(p.medals)]] : []),
      ...(p.records || []).map(x=>[x.name, insOf(x)])],lists:[]});
    if (w?.ok) {
      const ps = w.problems || [];
      g.push({key:'watch',icon:'alert',title:t('insWatch'),rows:[[t('docScoreLbl'), w.score != null ? `${w.score}/100` : '—'], ...(ps.length ? [] : [[t('insWatch'), t('insWatchNone')]])],
        lists:ps.length ? [{title:t('insWatchD'),items:ps.map(x=>{ const [a, l] = docText(x, w); return `[${t(x.level === 'tip' ? 'docTip' : 'docProblem')}] ${a}${l ? ' — ' + l : ''}`; })}] : []});
    }
    return g;
  }
  function insText(r) {
    const lines = [r.subtitle ? `${t('insName')}: ${r.subtitle}` : t('insName')];   // the save's in-game name only: no user, folder or file name (it goes to Discord)
    for (const x of insGroups(r)) {
      lines.push('', `== ${x.title} ==`, ...x.rows.map(([k, v])=>`${k}: ${v}`));
      for (const l of x.lists) lines.push(`${l.title}:`, ...l.items.map(i=>`  - ${i}`));
    }
    if (r.missing?.length) lines.push('', insMissing(r));
    return lines.join('\n');
  }
  async function insCopy() {
    if (!ins.data?.ok) return;
    const text = maskText(insText(ins.data));
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    toast(t(xboxOnly() ? 'xoInsCopied' : 'insCopied'));
  }
  function inspectView() {
    // 2026-12-11 review (page-logic-6): a report of an older state of the page's save is never shown; while that save is
    // still on the list it is read again (after this draw, not inside it)
    if (insOld() && !ins.loading) {
      const id = ins.id; ins = {...INS0, all:ins.all};
      if (state?.hasSession && docSlots().some(s=>s.file === id)) void Promise.resolve().then(()=>{ if (view === 'inspect' && !ins.kind) void loadInspect('slot', id); });
    }
    const head = `<header class="card-head doc-head ins-head"><div class="eyebrow doc-eyebrow">${icon('search')}<span>${esc(t('insName'))}</span></div><h1 id="screen-title" tabindex="-1">${esc(t('insTitle'))}</h1><p>${esc(t(xboxOnly() ? 'xoInsIntro' : 'insIntro'))}</p></header>`;
    const d = ins.data, ok = !ins.loading && d?.ok;
    const tools = `<div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}${ok ? button(t('insCopy'),'insCopy','ghost') : ''}</div>`;
    const pick = (kind, id, title, sub, extra = '') => `<button type="button" class="doc-slot${ins.kind === kind && ins.id === id ? ' on' : ''}" role="radio" aria-checked="${ins.kind === kind && ins.id === id}" data-action="insPick" data-kind="${kind}" data-id="${esc(id)}" ${ins.loading ? 'disabled' : ''}>${icon(kind === 'slot' ? 'save' : 'folder')}<span><b>${esc(title)}</b><small>${esc(sub)}</small>${extra ? `<small class="doc-when">${esc(extra)}</small>` : ''}</span></button>`;
    const slots = state?.hasSession ? docSlots() : [], src = insSources(), shown = ins.all ? src : src.slice(0, 8);
    const mine = slots.length ? `<h2 class="ins-pick-h">${esc(t('insYours'))}</h2><div class="doc-slots" role="radiogroup" aria-label="${esc(t('insYours'))}">${slots.map(s=>pick('slot', s.file, s.subtitle || slotLabel(s.file), slotLabel(s.file), slotMeta(s))).join('')}</div>` : '';
    const more = src.length > 8 ? button(ins.all ? t('insFewer') : tv('insShowAll',{n:src.length}),'insAll','ghost small-btn') : '';
    // 2026-12-15 the Xbox edition: the open Xbox saves only (the "On this PC" list is Save Swap's PS5 saves)
    const pc = xboxOnly() ? (slots.length ? '' : `<p class="muted">${esc(t('xoDocNoSave'))}</p>`) : `<h2 class="ins-pick-h">${esc(t('insOnPc'))}</h2>${src.length ? `<div class="doc-slots" role="radiogroup" aria-label="${esc(t('insOnPc'))}">${shown.map(s=>pick('source', s.id, s.subtitle || slotLabel(s.file), [s.user, slotLabel(s.file)].filter(Boolean).join(' · '), s.progress != null ? pctText(s.progress) : '')).join('')}</div>${more}` : `<p class="muted">${esc(aux.swap?.loading ? t('insReading') : !MOCK && !state?.console ? t('insNoPs5') : t('insNone'))}</p>`}<p class="ins-hint">${icon('info')}<span>${esc(t('insZipHint'))}</span></p>`;
    const err = ins.error ? `<div class="banner" role="alert"><span>${esc(copy().errors[ins.error] || ins.error)}</span></div>` : '';
    let main = '';
    if (ins.loading) main = `<div class="ins-wait" role="status">${skeleton(4)}<span class="muted">${esc(t('insReading'))}</span></div>`;
    else if (d && !d.ok) main = `<div class="banner" role="alert"><span>${esc(t('insCantRead'))}</span><small class="mono">${esc(d.error || '')}</small></div>`;
    else if (d) {
      const who = [d.subtitle, d.user, d.file].filter(Boolean).join(' · ');
      main = `<section class="ins-report" aria-label="${esc(t('insTitle'))}"><p class="ins-of"><b>${esc(who)}</b>${d.prepared ? ` · ${esc(t('docPrepared'))}` : ''}</p>${d.missing?.length ? `<div class="banner info" role="status"><span>${esc(insMissing(d))}</span></div>` : ''}<div class="ins-groups">${insGroups(d).map(x=>`<section class="ins-group" data-k="${x.key}"><h2>${icon(x.icon)}<span>${esc(x.title)}</span></h2><dl>${x.rows.map(([k, v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${x.lists.map(l=>`<details class="ins-list"><summary>${esc(l.title)} <b>${l.items.length}</b></summary><ul>${l.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></details>`).join('')}</section>`).join('')}</div></section>`;
    } else main = `<p class="muted">${esc(t('insPickOne'))}</p>`;
    return `${head}<div class="card-body doc-page ins-page">${tools}${mine}${pc}${err}${main}<p class="doc-trial">${icon('check')}<span>${esc(t('insReadOnly'))}</span></p></div>`;
  }
  // Community saves (Trial, 2026-12-05; the owner: "every user can share and every user can pick up saves", "a couple of
  // clicks", "make it top tier"). Its own glowing card under Save Doctor and its own page with two tabs. Get: the saves
  // users shared (POST /api/comm_list), a card each, a detail panel with photos and what's inside, and "Get this save"
  // (POST /api/comm_get {item, slot}: a job that downloads, checks and swaps it into the user's own save; then Upload as
  // after any edit; Restore original brings theirs back). Share: a save from the Save Swap list, its card and Save Doctor's
  // check (POST /api/comm_card), an optional fix (in memory only), title, text, tags and up to 4 photos (made small here:
  // canvas -> WebP, which drops the photo's hidden data; kept by the engine as drafts, POST /api/comm_photo, and shown by
  // picBox 'd'), then POST /api/comm_share. Only the game file is ever sent.
  const CM_TAGS = ['100%','story','money','cars','outfits','weapons','18+'];
  const CM_TAG_KEY = {'100%':'cmTag100',story:'cmTagStory',money:'cmTagMoney',cars:'cmTagCars',outfits:'cmTagOutfits',weapons:'cmTagWeapons','18+':'cmTag18'};
  const CM_SORTS = [['new','cmSortNew'],['top','cmSortTop'],['best','cmSortBest'],['mine','cmSortMine']];
  const CM_WHY = [['fake','cmWhyFake'],['broken','cmWhyBroken'],['bad','cmWhyBad']];
  const CM_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="cm-orbit" cx="12" cy="12" r="9.2"/><circle class="cm-dot a" cx="12" cy="2.8" r="1.6"/><circle class="cm-dot b" cx="20" cy="16.6" r="1.6"/><circle class="cm-dot c" cx="4" cy="16.6" r="1.6"/><path class="cm-save" d="M8.4 8h5.6l1.6 1.6V16H8.4zM10 8v2.6h3.4M10 16v-3h4v3"/></svg>';
  const CM_SHARE0 = () => ({source:'',card:null,loading:false,error:'',title:'',body:'',tags:new Set(),auto:'',fix:true,photos:[],adding:0,sending:false,step:'',done:null});
  // th: the open thread's comments; vu / vd: the admin's thumbs boxes
  const CM_TH0 = (id = '') => ({id,items:[],more:false,loading:false,error:'',count:0,text:'',sending:false,del:0});
  // 2026-12-06 login / user: the free GTA app's Community sign-in (state.commLogin); user null = as the editor says (state.commUser)
  const CM_LOGIN0 = () => ({name:'',pw:'',mode:'in',busy:false,error:''});
  const CM_BK0 = () => ({items:null,loading:false,error:'',open:'',slot:''});   // My backups (0.8.8)
  let cm = {sure:'',bk:CM_BK0(),folder:'',folderWant:'',glow:'',from:null,older:false,dlWant:false,tab:'get',sort:'new',q:'',items:[],more:false,me:null,loading:false,error:'',at:0,open:'',pic:0,slot:'',why:'',del:'',th:CM_TH0(),vu:'',vd:'',share:CM_SHARE0(),user:null,login:CM_LOGIN0()};
  const cmUser = () => cm.user ?? state?.commUser ?? '';
  const cmNeedLogin = () => state?.commLogin === true && !cmUser();
  // the free app's sign-in ended (password changed, account ended, editor restarted): show the sign-in again
  function cmLost(e) { if (state?.commLogin === true && ['comm_login','comm_login_bad'].includes(e?.code)) { cm = {...cm,user:'',items:[],at:0,open:'',loading:false,error:''}; return true; } return false; }
  const cmReq = (action, body = {}) => MOCK ? Promise.resolve(window.SaveDemo.community(action, body)) : request(action, body);
  const cmErr = e => copy().errors[e?.code] || e?.detail || e?.code || String(e);
  const cmTag = x => CM_TAG_KEY[x] ? t(CM_TAG_KEY[x]) : x;
  const cmPct = it => { const v = it?.info?.progress, p = v === null || v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(p) && p >= 0 ? Math.floor(Math.min(100, p)) : null; };   // 0.8.8: 99.6% is never shown as 100%
  const cmDate = s => new Date(Number(s) * 1000).toLocaleDateString(window.UI_LANGUAGES?.[lang]?.locale || [], {day:'numeric',month:'short'});
  const cmTime = s => new Date(Number(s) * 1000).toLocaleString(window.UI_LANGUAGES?.[lang]?.locale || [], {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  // a colour per name / save (FNV-1a, so ids that differ only at the end still get far-apart colours)
  const cmHue = x => { let h = 2166136261; for (const c of String(x || '?')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) % 360; };
  // a person: a round letter avatar, the name, a star OP by the sharer's name (the owner: "a star OP next to his name"), Admin
  const cmAva = name => `<span class="cm-ava" style="--h:${cmHue(name)}" aria-hidden="true">${esc(String(name || '?').slice(0,1).toUpperCase())}</span>`;
  const cmWho = (name, op, admin) => `<b class="cm-name">${esc(name || '?')}</b>${op ? `<span class="cm-op" title="${esc(t('cmOPTip'))}">${icon('star')}${esc(t('cmOP'))}</span>` : ''}${admin ? `<span class="cm-adm">${icon('shield')}${esc(t('cmAdminTag'))}</span>` : ''}`;
  // the cover: the first photo, or a picture of its own colour when the sharer added none
  const cmCover = (it, big = false) => it.photos > 0 ? picBox('k',{pic:`${it.id}_0`,credit:'own'},'','',big) : cmPoster(it);
  const CM_SKY = '<svg class="cm-sky" viewBox="0 0 320 180" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><circle class="sun" cx="232" cy="116" r="46"/><path class="far" d="M0 180V128h18v-20h20v28h14v-44h22v30h16v-18h24v34h14v-52h20v40h18v-24h22v34h16v-46h24v36h18v-22h20v30h16v-40h22v28h16v68z"/><path class="near" d="M0 180v-26h30v-16h26v22h30v-30h24v34h38v-18h30v12h34v-24h28v28h34v-16h46v34z"/><path class="palm" d="M52 180c2-30 5-52 12-74m0 0c-14-12-30-10-38 2m38-2c-8-18-24-24-36-20m36 20c2-18 14-30 28-30m-28 30c14-10 32-8 38 4m-38-4c12 0 24 10 26 22"/></svg>';
  const cmShort = v => { const n = Number(v); return !Number.isFinite(n) || n < 0 ? '' : n >= 1e9 ? `$${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${Math.floor(n / 1e6)}M` : n >= 1e3 ? `$${Math.floor(n / 1e3)}K` : `$${Math.floor(n)}`; };
  function cmNums(info) {
    const x = info?.summary || {}, ch = Array.isArray(x.chars) ? x.chars : [], top = k => Math.max(-1, ...ch.map(q=>Number(q?.[k]?.v ?? NaN)).filter(Number.isFinite));
    const m = x.money && Object.values(x.money).filter(v=>v !== null && v !== '').map(Number).filter(Number.isFinite), cars = Number(x.garage?.cars ?? NaN);
    return {pct:cmPct({info}),money:m?.length ? m.reduce((a,b)=>a + b, 0) : null,cars:Number.isFinite(cars) ? cars : null,weapons:top('weapons'),outfits:top('outfits')};
  }
  function cmPoster(it) {
    const n = cmNums(it.info), tags = it.tags || [], mission = String(it.info?.mission || '').replace(/^\(Autosave\)\s*/, '');
    const big = tags.includes('money') && n.money ? cmShort(n.money) : tags.includes('cars') && n.cars && !tags.includes('100%') ? tv('cmCars',{n:n.cars}) : n.pct === 100 ? '100%' : n.money >= 1e6 ? cmShort(n.money) : n.cars > 1 ? tv('cmCars',{n:n.cars}) : n.pct !== null ? `${n.pct}%` : '';
    return `<div class="cm-nopic cm-poster" style="--h:${cmHue(it.id)}" aria-hidden="true">${CM_SKY}<span class="cm-poster-t">${big ? `<b>${esc(big)}</b>` : ''}${mission ? `<i>${esc(mission)}</i>` : ''}</span></div>`;
  }
  // four numbers everyone understands: how far, how rich, how many cars, how many outfits
  function cmFacts(info) {
    const n = cmNums(info), f = [];
    if (n.pct !== null) f.push(['flag',`${n.pct}%`,t('cmProgress')]);
    if (n.money !== null) f.push(['bank',cmShort(n.money),t('cmMoney')]);
    if (n.cars !== null) f.push(['car',money(n.cars),t('cmGarage')]);
    if (n.weapons >= 0) f.push(['star',money(n.weapons),t('cmWeapons')]);
    if (n.outfits >= 0) f.push(['shirt',money(n.outfits),t('cmOutfits')]);
    return f.length ? `<ul class="cm-facts">${f.slice(0,5).map(([ic,v,l])=>`<li>${icon(ic === 'flag' ? 'map' : ic)}<b>${esc(v)}</b><small>${esc(l)}</small></li>`).join('')}</ul>` : '';
  }
  function cmFactLine(info) {
    const n = cmNums(info), f = [n.money !== null ? ['bank',cmShort(n.money)] : 0, n.cars !== null ? ['car',tv('cmCars',{n:money(n.cars)})] : 0].filter(Boolean);
    return f.length ? `<span class="cm-fl">${f.map(([ic,v])=>`<span>${icon(ic)}${esc(v)}</span>`).join('')}</span>` : '';
  }
  const cmChips = (tags, n = 99) => (tags || []).slice(0,n).map(x=>`<span class="cm-chip${x === '18+' ? ' adult' : ''}">${esc(cmTag(x))}</span>`).join('');
  function commCard() {
    if (state?.community === false) return '';   // the free edition has no Community saves (no Astra XO account)
    const n = cm.items.length && cm.at ? cm.items.filter(i=>!i.mine && Date.now() / 1000 - i.created_at < 86400).length : 0;
    return `<button type="button" class="comm-card ${view === 'community' ? 'active' : ''}" id="nav-community" data-action="openView" data-view="community" ${exited || quitting ? 'disabled' : ''}><span class="cm-shine" aria-hidden="true"></span><span class="cm-logo">${CM_SVG}</span><span class="cm-text"><b>${esc(t('cmName'))}</b><i>${esc(t('cmTag'))}</i></span>${n ? `<span class="cm-badge" aria-label="${esc(tv('cmNewToday',{n}))}">${n}</span>` : ''}</button>`;
  }
  function commOpen() { if (cm.tab === 'back') { void bkLoad(); return; } if (cmNeedLogin()) return; if (!cm.at && !cm.loading) void loadComm(); if (cm.tab === 'share' && !aux.swap) void loadAux('swap'); }
  async function loadComm(more = false) {
    if (cm.loading) return;
    cm = {...cm,loading:true,error:''}; render();
    try {
      const r = await cmReq('comm_list',{sort:cm.sort,q:cm.q,offset:more ? cm.items.length : 0});
      const items = more ? cm.items.concat((r.items || []).filter(x=>!cm.items.some(y=>y.id === x.id))) : (r.items || []);
      cm = {...cm,loading:false,items,more:r.more === true,me:r.me || cm.me,at:Date.now()};
    } catch (error) { if (!cmLost(error)) cm = {...cm,loading:false,error:cmErr(error),at:cm.at || Date.now()}; }
    render();
  }
  async function cmLogin() {
    const L = cm.login, make = L.mode === 'make';
    if (L.busy) return;
    cm.login = {...L,busy:true,error:''}; render();
    try {
      const r = await cmReq('comm_signin',{username:L.name.trim(),password:L.pw,create:make});
      cm = {...cm,user:String(r.name || L.name.trim()),login:CM_LOGIN0(),items:[],at:0,open:''};
      if (r.made) toast(tv('cmLoginMade',{name:cm.user}));
      if (view === 'friends') frOpen(); else void loadComm();
    } catch (error) { cm.login = {...cm.login,busy:false,error:cmErr(error)}; }
    render();
  }
  async function cmSignOut() {
    try { await cmReq('comm_signout'); } catch { /* the pass ends by itself on the server */ }
    cm = {...cm,user:'',items:[],at:0,open:'',error:'',th:CM_TH0(),login:CM_LOGIN0()}; render();
  }
  function cmLoginView() {
    const L = cm.login, make = L.mode === 'make';
    const tabs = `<div class="cm-tabs cm-login-tabs" role="tablist">${[['in','cmLoginIn','user'],['make','cmLoginMake','plus']].map(([k,l,ic])=>`<button type="button" class="cm-tabbtn${L.mode === k ? ' on' : ''}" role="tab" aria-selected="${L.mode === k}" data-action="cmLoginMode" data-k="${k}" ${L.busy ? 'disabled' : ''}>${icon(ic)}<span>${esc(t(l))}</span></button>`).join('')}</div>`;
    const err = L.error ? `<div class="banner" role="alert"><span>${esc(L.error)}</span></div>` : '';
    return `<section class="cm-login" aria-labelledby="cm-login-h"><span class="cm-login-ic" aria-hidden="true">${CM_SVG}</span><h2 id="cm-login-h">${esc(t('cmLoginT'))}</h2><p class="cm-muted">${esc(t('cmLoginD'))}</p>${tabs}`
      + `<label class="cm-field" for="cm-user"><span>${esc(t('cmLoginUser'))}</span><input id="cm-user" type="text" maxlength="64" autocomplete="username" spellcheck="false" value="${esc(L.name)}" ${L.busy ? 'disabled' : ''}></label>`
      + `<label class="cm-field" for="cm-pw"><span>${esc(t(make ? 'cmLoginPwNew' : 'cmLoginPw'))}</span><input id="cm-pw" type="password" maxlength="128" autocomplete="${make ? 'new-password' : 'current-password'}" ${L.busy ? 'disabled' : ''}></label>`
      + `${err}<div class="actions">${button(L.busy ? t('cmLoginBusy') : t(make ? 'cmLoginMakeGo' : 'cmLoginGo'),'cmLoginGo','primary',L.busy)}</div><p class="cm-privacy">${icon('shield')}<span>${esc(t('cmLoginPrivacy'))}</span></p></section>`;
  }
  function cmInside(info) {
    const s = info?.summary || {}, rows = [];
    const vm = x => x && Number.isFinite(Number(x.v)) ? (x.max ? `${money(x.v)} / ${money(x.max)}` : money(x.v)) : '';
    if (s.money) { const m = Object.entries(s.money).filter(([,v])=>Number.isFinite(Number(v))).map(([k,v])=>`${t({bank:'cmBank',cash:'cmCash',savings:'cmSavings'}[k] || 'cmMoney')} $${money(v)}`); if (m.length) rows.push(['bank',t('cmMoney'),m.join(' · ')]); }
    if (s.garage && Number.isFinite(Number(s.garage.cars))) rows.push(['car',t('cmGarage'),tv('cmCars',{n:money(s.garage.cars)})]);
    (s.chars || []).forEach((c,n)=>{
      const bits = [c.weapons && `${t('cmWeapons')} ${vm(c.weapons)}`, c.variants && `${t('cmVariants')} ${vm(c.variants)}`, c.outfits && `${t('cmOutfits')} ${vm(c.outfits)}`].filter(Boolean);
      if (bits.length) rows.push([n ? 'who-j' : 'who-l',['Lucia','Jason'][n],bits.join(' · ')]);
    });
    const p = s.progress || {}, pb = [p.map && `${t('cmMap')} ${vm(p.map)}`, p.collectibles && `${t('cmCollect')} ${vm(p.collectibles)}`, p.records && `${t('cmRecords')} ${vm(p.records)}`].filter(Boolean);
    if (pb.length) rows.push(['map',t('cmProgress'),pb.join(' · ')]);
    if (info?.mission) rows.push(['flag',t('cmMission'),info.mission]);
    return rows.length ? `<dl class="cm-inside">${rows.map(([ic,k,v])=>`<div class="cm-row ${ic.startsWith('who') ? ic : ''}"><dt>${ic.startsWith('who') ? icon('star') : icon(ic === 'flag' ? 'map' : ic)}<span>${esc(k)}</span></dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '';
  }
  function cmRing(p) {
    if (p === null) return '';
    const c = 2 * Math.PI * 16, off = (c * (1 - p / 100)).toFixed(1);
    return `<span class="cm-ring" role="img" aria-label="${esc(tv('slotPct',{p:p + '%'}))}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle class="bg" cx="20" cy="20" r="16"/><circle class="fg" cx="20" cy="20" r="16" style="stroke-dasharray:${c.toFixed(1)};stroke-dashoffset:${off}"/></svg><b>${p}<small>%</small></b></span>`;
  }
  // a thread card (Discord style): the cover picture, who shared it, the title, the start of the text, thumbs and comments
  function cmTile(it, i) {
    const p = cmPct(it);
    return `<button type="button" class="cm-tile${it.hidden ? ' hidden' : ''}" style="--i:${i % 12}" data-action="cmOpen" data-id="${esc(it.id)}" aria-label="${esc(it.title)}"><span class="cm-photo">${cmCover(it)}${cmRing(p)}${it.checked ? `<span class="cm-checked" title="${esc(t('cmChecked'))}">${icon('shield')}</span>` : ''}${it.hidden ? `<span class="cm-hidtag">${icon('eyeoff')}${esc(t('cmHidden'))}</span>` : ''}</span><span class="cm-body"><span class="cm-op-line">${cmAva(it.author)}<span class="cm-who">${cmWho(it.author,true,false)}</span>${it.mine ? `<em class="cm-mine">${esc(t('cmMine'))}</em>` : ''}<small>${esc(cmDate(it.created_at))}</small></span><b class="cm-title">${esc(it.title)}</b>${cmFactLine(it.info)}${it.body ? `<span class="cm-desc">${esc(it.body)}</span>` : ''}<span class="cm-chips">${cmChips(it.tags,3)}</span><span class="cm-stats"><span class="up${it.vote === 'up' ? ' on' : ''}" title="${esc(t('cmUp'))}">${icon('thumbup')}${esc(money(it.ups || 0))}</span><span class="down${it.vote === 'down' ? ' on' : ''}" title="${esc(t('cmDown'))}">${icon('thumbdown')}${esc(money(it.downs || 0))}</span><span title="${esc(t('cmComments'))}">${icon('chat')}${esc(money(it.comments || 0))}</span><span title="${esc(tv('cmGets',{n:money(it.downloads || 0)}))}">${icon('download')}${esc(money(it.downloads || 0))}</span>${it.got ? `<span class="cm-got">${icon('check')}${esc(t('cmGot'))}</span>` : ''}</span></span></button>`;
  }
  // the thread: the sharer's post (photos, text, what's inside), thumbs, Get this save, the admin's tools, then the comments
  function cmDetail(it) {
    const me = cm.me || {}, slot = ssPick(cm.slot);
    const n = Math.min(cm.pic, Math.max(0, it.photos - 1));
    const pics = it.photos > 0 ? `<div class="cm-gallery"><div class="cm-big">${picBox('k',{pic:`${it.id}_${n}`,credit:'own'}, '', '', true)}</div>${it.photos > 1 ? `<div class="cm-thumbs">${Array.from({length:it.photos},(_,k)=>`<button type="button" class="cm-thumb${k === n ? ' on' : ''}" data-action="cmPic" data-n="${k}" aria-label="${esc(tv('cmPhotoN',{n:k + 1}))}" aria-pressed="${k === n}">${picBox('k',{pic:`${it.id}_${k}`,credit:'own'})}</button>`).join('')}</div>` : ''}</div>` : `<div class="cm-gallery"><div class="cm-big">${cmCover(it)}</div></div>`;
    const getBox = ssReady()
      ? `<div class="cm-get" id="cm-getbox"><div class="cm-get-head">${icon('download')}<strong>${esc(t('cmGetInto'))}</strong></div>${ssSteps()}${ssTip(slot)}${ssSlots(slot, 'cmSlot', t('cmGetInto'))}${ssSwap(slot, it.title, cmPct(it))}${ssWarn(slot, ssKey(it.id, slot))}${button(t('cmGet'),'cmGet','primary cm-getbtn',blocked() || !slot || ssMustTick(slot) && cm.sure !== ssKey(it.id, slot),`data-id="${esc(it.id)}" data-slot="${esc(slot)}"`)}<p class="cm-note">${icon('shield')}<span>${esc(t('cmGetNote'))}</span></p></div>`
      : ssNoSave('get');
    const why = cm.why === it.id ? `<div class="cm-why" role="group" aria-label="${esc(t('cmReportWhy'))}"><span>${esc(t('cmReportWhy'))}</span>${CM_WHY.map(([k,l])=>button(t(l),'cmReportSend','small-btn',false,`data-id="${esc(it.id)}" data-why="${k}"`)).join('')}${button(t('cmCancel'),'cmReport','small-btn ghost',false,`data-id="${esc(it.id)}"`)}</div>` : '';
    const del = cm.del === it.id ? `<div class="cm-why danger" role="alert"><span>${esc(t('cmDeleteQ'))}</span>${button(t('cmDeleteSave'),'cmDeleteYes','small-btn danger',false,`data-id="${esc(it.id)}"`)}${button(t('cmCancel'),'cmDeleteNo','small-btn')}</div>` : '';
    const rate = `<div class="cm-rate" role="group" aria-label="${esc(t('cmRate'))}"><button type="button" class="cm-vote up${it.vote === 'up' ? ' on' : ''}" data-action="cmVote" data-id="${esc(it.id)}" data-v="up" aria-pressed="${it.vote === 'up'}" aria-label="${esc(t('cmUp'))}">${icon('thumbup')}<b>${esc(money(it.ups || 0))}</b></button><button type="button" class="cm-vote down${it.vote === 'down' ? ' on' : ''}" data-action="cmVote" data-id="${esc(it.id)}" data-v="down" aria-pressed="${it.vote === 'down'}" aria-label="${esc(t('cmDown'))}">${icon('thumbdown')}<b>${esc(money(it.downs || 0))}</b></button><span class="cm-ccount">${icon('chat')}${esc(tv('cmCommentsN',{n:money(cm.th.id === it.id ? cm.th.count : it.comments || 0)}))}</span><span class="cm-gap"></span>${!it.mine ? button(t('cmReport'),'cmReport','small-btn ghost',false,`data-id="${esc(it.id)}"`) : ''}${it.mine && !me.admin ? button(t('cmDeleteSave'),'cmDelete','small-btn ghost danger',false,`data-id="${esc(it.id)}"`) : ''}</div>`;
    const p = cmPct(it), meta = [p !== null ? tv('slotPct',{p:p + '%'}) : '', it.size ? docMb(it.size) : '', tv('cmGets',{n:money(it.downloads || 0)})].filter(Boolean).join(' · ');
    const post = `<article class="cm-post"><header class="cm-post-h">${cmAva(it.author)}<div><div class="cm-who">${cmWho(it.author,true,false)}</div><small>${esc(cmTime(it.created_at))} · ${esc(meta)}</small></div></header><h2 id="cm-d-title">${esc(it.title)}</h2>${it.hidden ? `<p class="cm-hidnote">${icon('eyeoff')}<span>${esc(t('cmHiddenNote'))}</span></p>` : ''}${it.checked ? `<p class="cm-checkline">${icon('shield')}<span>${esc(t('cmChecked'))}</span></p>` : ''}${button(t('cmGet'),'cmJump','primary cm-jump')}${pics}${cmFacts(it.info)}${it.body ? `<p class="cm-text">${esc(it.body)}</p>` : ''}<div class="cm-chips">${cmChips(it.tags)}</div>${rate}${why}${me.admin ? '' : del}<h3 class="cm-h3">${esc(t('cmInside'))}</h3>${cmInside(it.info) || `<p class="cm-muted">${esc(t('cmNoInfo'))}</p>`}</article>`;
    const admin = me.admin ? `<section class="cm-admin" aria-labelledby="cm-adm-h"><h3 id="cm-adm-h">${icon('shield')}<span>${esc(t('cmAdminTools'))}</span></h3><div class="cm-adm-row"><span class="cm-adm-l">${esc(t('cmSetVotes'))}</span><label class="cm-num up">${icon('thumbup')}<input id="cm-vu" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${esc(cm.vu)}" aria-label="${esc(t('cmUp'))}"></label><label class="cm-num down">${icon('thumbdown')}<input id="cm-vd" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${esc(cm.vd)}" aria-label="${esc(t('cmDown'))}"></label>${button(t('cmVotesSave'),'cmVotes','small-btn',false,`data-id="${esc(it.id)}"`)}</div>${it.real ? `<small class="cm-real">${esc(tv('cmVotesReal',{up:money(it.real.ups),down:money(it.real.downs)}))}${it.reports ? ' · ' + esc(tv('cmReports',{n:it.reports})) : ''}</small>` : ''}<div class="cm-adm-row">${button(t(it.hidden ? 'cmPutBack' : 'cmHideLater'),'cmModerate','small-btn',false,`data-id="${esc(it.id)}" data-act="${it.hidden ? 'show' : 'hide'}"`)}${button(t('cmDeleteSave'),'cmDelete','small-btn danger',false,`data-id="${esc(it.id)}"`)}</div>${del}</section>` : '';
    const th = cm.th.id === it.id ? cm.th : CM_TH0(it.id);
    const list = th.loading && !th.items.length ? skeleton(2) : th.error ? `<div class="banner" role="alert"><span>${esc(th.error)}</span>${button(t('cmRetry'),'cmThread','small-btn',false,`data-id="${esc(it.id)}"`)}</div>`
      : !th.items.length ? `<p class="cm-muted cm-nocmt">${esc(t('cmNoComments'))}</p>`
      : th.items.map(c=>`<div class="cm-cmt${c.op ? ' op' : ''}">${cmAva(c.author)}<div class="cm-cmt-b"><div class="cm-cmt-h">${cmWho(c.author,c.op,c.admin)}<small>${esc(cmTime(c.created_at))}</small>${c.mine || me.admin ? `<button type="button" class="cm-cmt-x" data-action="cmCmtDel" data-n="${c.n}" aria-label="${esc(t('cmDelComment'))}" title="${esc(t('cmDelComment'))}">${icon('trash')}</button>` : ''}</div><p>${esc(c.body)}</p>${th.del === c.n ? `<div class="cm-why danger" role="alert"><span>${esc(t('cmDelCommentQ'))}</span>${button(t('cmDelete'),'cmCmtDelYes','small-btn danger',false,`data-n="${c.n}"`)}${button(t('cmCancel'),'cmCmtDelNo','small-btn')}</div>` : ''}</div></div>`).join('');
    const compose = `<div class="cm-compose">${cmAva(me.name)}<textarea id="cm-cmt" rows="2" maxlength="500" placeholder="${esc(t('cmWrite'))}" aria-label="${esc(t('cmWrite'))}" ${th.sending ? 'disabled' : ''}>${esc(th.text)}</textarea>${button(t('cmSend'),'cmSend','primary cm-sendbtn',th.sending || !th.text.trim(),`data-id="${esc(it.id)}"`)}</div>`;
    const comments = `<section class="cm-comments" aria-labelledby="cm-c-h"><h3 id="cm-c-h">${icon('chat')}<span>${esc(t('cmComments'))}</span><em>${esc(money(th.count || it.comments || 0))}</em></h3><div class="cm-cmts">${list}</div>${th.more ? `<div class="actions cm-more">${button(t('cmMoreComments'),'cmThreadMore','small-btn',th.loading,`data-id="${esc(it.id)}"`)}</div>` : ''}${compose}</section>`;
    return `<section class="cm-thread" aria-labelledby="cm-d-title"><div class="cm-th-bar">${button('← ' + t('cmBackThreads'),'cmClose','ghost small-btn cm-back')}</div><div class="cm-cols"><div class="cm-main">${post}</div><aside class="cm-side" aria-label="${esc(t('cmGet'))}">${getBox}</aside></div>${admin}${comments}</section>`;
  }
  function cmGetTab() {
    const sorts = CM_SORTS.map(([k,l])=>`<button type="button" class="cm-sort${cm.sort === k ? ' on' : ''}" data-action="cmSort" data-k="${k}" aria-pressed="${cm.sort === k}">${esc(t(l))}</button>`).join('');
    const bar = `<div class="cm-bar"><label class="cm-search">${icon('search')}<input id="cm-q" type="search" maxlength="60" value="${esc(cm.q)}" placeholder="${esc(t('cmSearch'))}" aria-label="${esc(t('cmSearch'))}"></label><div class="cm-sorts" role="group" aria-label="${esc(t('cmSortBy'))}">${sorts}</div>${button(t('cmRefresh'),'cmRefresh','small-btn',cm.loading)}</div>`;
    const err = cm.error ? `<div class="banner" role="alert"><span>${esc(cm.error)}</span>${button(t('cmRetry'),'cmRefresh','small-btn')}</div>` : '';
    const open = cm.items.find(x=>x.id === cm.open);
    let grid;
    if (cm.loading && !cm.items.length) grid = `<div class="cm-grid">${Array.from({length:6},(_,i)=>`<div class="cm-tile skel" style="--i:${i}"></div>`).join('')}</div>`;
    else if (!cm.items.length && !cm.error) grid = `<div class="cm-empty">${CM_SVG}<strong>${esc(t(cm.q ? 'cmNoHit' : cm.sort === 'mine' ? 'cmNoMine' : 'cmEmpty'))}</strong><p>${esc(t(cm.q ? 'cmNoHitD' : 'cmEmptyD'))}</p>${cm.q ? '' : button(t('cmTabShare'),'cmTab','primary',false,'data-k="share"')}</div>`;
    else grid = `<div class="cm-grid">${cm.items.map(cmTile).join('')}</div>${cm.more ? `<div class="actions cm-more">${button(cm.loading ? t('cmLoading') : t('cmMore'),'cmMore','',cm.loading)}</div>` : ''}`;
    return open ? cmDetail(open) : bar + err + grid;
  }
  // 0.5.6, the owner: "what my current download have it will show": per PS5 user only its newest download, plus ★ saves
  // and the one picked; saves moved to Deleted stay out. Folders show every save.
  // 0.7.5, the owner: "too many saves ... only what we browse folder add by folder and by the user account like we choose":
  // PS5 saves only of the account in use (none open: the account of the newest download), plus saves added from a folder.
  function cmSources() {
    const items = (aux.swap?.data?.items || []).filter(s=>!/^Community: /.test(s.user || '') && !swapLab(s.id).del), newest = {};
    for (const s of items) if (/^\d{8}-\d{6}$/.test(s.where || '') && s.where > (newest[s.user] || '')) newest[s.user] = s.where;
    const ps5 = (s) => !/^(Folder|Friend|Community): /.test(s.user || '');
    let me = state?.user?.name || '', best = '';
    if (!me) for (const s of items) if (ps5(s) && /^\d{8}-\d{6}$/.test(s.where || '') && s.where > best) { best = s.where; me = s.user; }
    const mine = (s) => ps5(s) ? !me || s.user === me : /^Folder: /.test(s.user || '');
    const keep = items.filter(s=>s.id === cm.share?.source || swapFavOf(s) || (mine(s) && (!newest[s.user] || s.where === newest[s.user])));
    return cm.folder ? [...keep.filter(s=>s.user === cm.folder), ...keep.filter(s=>s.user !== cm.folder)] : keep;   // a folder just added: first
  }
  // the saves that just came for Share a save: the folder picked with Browse, or the PS5 download started here
  function cmFresh() {
    const f = cm.from;
    if (!f) return [];
    return (aux.swap?.data?.items || []).filter(s=>!swapLab(s.id).del && s.user === f.user && (f.kind !== 'ps5' || s.where === f.where));
  }
  // Safe swap (0.8.8, the owner: "better do 2 saves of ur progression so u swap it with one of them so u dont loose ur main
  // save", "they have option to backup save and they can restore later if they didnt like that save"). "Spare" is never
  // guessed from the percent alone: a shared 100% save from last week is not the user's main game, and their own 40% game is
  // not spare. A save can go with one click only when it still holds an earlier shared save (slot.took, the engine's note)
  // or when the user has both more progress and later play in another one; every other choice asks for a tick.
  // The engine keeps the replaced save first, always (app.py safe_backup).
  const ssPct = s => s?.progress !== null && s?.progress !== undefined && Number.isFinite(Number(s.progress)) ? Number(s.progress) : -1;
  const ssTook = s => s?.took !== undefined && s?.took !== null;
  const ssWas = s => s?.tookWas !== undefined && s?.tookWas !== null;   // a shared save somebody played on in, or not known whose
  const ssMarks = s => {   // why this save looks important: 'most' (progress), 'last' (played), 'one' (the only own one), 'some' (unknown)
    const own = docSlots().filter(x=>!ssTook(x) && !ssWas(x));
    if (ssTook(s)) return [];
    if (ssWas(s)) return ['was'];
    if (own.length < 2) return ['one'];
    if (ssPct(s) < 0 || !saveT(s)) return ['some'];
    const rest = own.filter(x=>x.file !== s.file), out = [];
    if (rest.every(x=>ssPct(x) < ssPct(s))) out.push('most');
    if (rest.every(x=>saveT(x) <= saveT(s))) out.push('last');   // 2026-12-12: played last = the newest in the game's Load menu
    return out;
  };
  const ssRank = () => [...docSlots()].sort((a,b)=>ssMarks(a).length - ssMarks(b).length || ssTook(b) - ssTook(a) || ssWas(b) - ssWas(a) || ssPct(a) - ssPct(b) || saveT(a) - saveT(b));   // the one that can go first
  const ssPick = want => { const r = ssRank(); return (r.find(s=>s.file === want) || r[0])?.file || ''; };
  const ssMustTick = file => { const s = docSlots().find(x=>x.file === file); return !!s && ssMarks(s).length > 0; };
  // a shared save or a backup goes in only on top of a fresh download (the engine says the same: save_download_old)
  const ssReady = () => state?.hasSession && docSlots().length > 0 && !state.downloadOld && state.uploaded !== true;
  const ssKey = (id, slot) => `${id}|${slot}`;
  const ssName = file => { const s = docSlots().find(x=>x.file === file); return s ? saveLabel(s.file).name || s.subtitle || slotLabel(s.file) : ''; };
  function ssSteps() {
    return `<ol class="ss-steps">${[['save','ssStep1'],['shield','ssStep2'],['console','ssStep3']].map(([ic,k],i)=>`<li><span class="ss-n">${i + 1}</span>${icon(ic)}<b>${esc(t(k))}</b></li>`).join('')}</ol>`;
  }
  function ssTip(slot) {   // one save: how to make a second one; more: the one that can go is picked, or the user is asked
    const n = docSlots().length, r = ssRank()[0];
    if (n > 1 && !ssMarks(r).length && ssMustTick(slot)) return '';   // another one was picked: the warning below speaks
    return n > 1 && r && !ssMarks(r).length ? `<div class="ss-tip ok">${icon('check')}<div><strong>${esc(tv('ssMany',{n}))}</strong><p>${esc(t('ssManyD'))}</p></div></div>`
      : n > 1 ? `<div class="ss-tip" role="note">${icon('alert')}<div><strong>${esc(t('ssPickT'))}</strong><p>${esc(t('ssPickD'))}</p></div></div>`
      : `<div class="ss-tip" role="note">${icon('alert')}<div><strong>${esc(t('ssOneT'))}</strong><p>${esc(t('ssOneD'))}</p><ol>${['ssHow1','ssHow2','ssHow3'].map(k=>`<li>${esc(t(k))}</li>`).join('')}</ol>${button(t('ssDownload'),'cmDownload','small-btn',blocked(),'data-to="get"')}</div></div>`;
  }
  function ssSlots(slot, action, label) {
    const chips = s => { const m = ssMarks(s), n = docSlots().length;
      return ssTook(s) ? `<em class="ss-chip shared">${icon('download')}${esc(t('ssShared'))}</em>` : n > 1 && !m.length ? `<em class="ss-chip spare">${icon('check')}${esc(t('ssSpare'))}</em>`
        : (m.includes('most') ? `<em class="ss-chip main">${icon('star')}${esc(t('ssMost'))}</em>` : '') + (m.includes('last') ? `<em class="ss-chip main">${icon('clock')}${esc(t('ssLast'))}</em>` : ''); };
    return `<div class="cm-slots" role="radiogroup" aria-label="${esc(label)}">${docSlots().map(s=>`<button type="button" class="cm-slot${s.file === slot ? ' on' : ''}" role="radio" aria-checked="${s.file === slot}" data-action="${action}" data-slot="${esc(s.file)}" ${blocked() ? 'disabled' : ''}>${ssPct(s) >= 0 ? cmRing(Math.floor(Math.min(100, ssPct(s)))) : icon('save')}<span><b>${esc(ssName(s.file))}</b><small>${esc(slotLabel(s.file))}</small>${saveT(s) ? `<small class="doc-when">${esc(tv('shSaved',{time:gameTime(saveT(s))}))}</small>` : ''}<span class="ss-chips">${chips(s)}</span></span></button>`).join('')}</div>`;
  }
  // what happens, in one picture: this one goes (to My backups), that one comes in
  function ssSwap(slot, title, pct) {
    const s = docSlots().find(x=>x.file === slot);
    if (!s) return '';
    const p = ssPct(s), one = (cls, ic, label, name, n) => `<div class="ss-sw ${cls} ss-${cls}"><small>${icon(ic)}${esc(label)}</small><b>${esc(name)}</b>${n !== null && n >= 0 ? `<span>${esc(tv('slotPct',{p:pctText(Math.min(100, n))}))}</span>` : ''}</div>`;
    return `<div class="ss-swap">${one('old','shield',t('ssOld'),ssName(slot),p)}<span class="ss-arrow" aria-hidden="true">${icon('undo')}</span>${one('new','download',t('ssNew'),title,pct)}</div>`;
  }
  function ssWarn(slot, key) {
    if (!slot || !ssMustTick(slot)) return '';
    const label = tv('ssSure',{name:ssName(slot)});
    return `<div class="ss-warn" role="alert">${icon('alert')}<div>${docSlots().length > 1 ? `<strong>${esc(t('ssMainT'))}</strong>` : ''}<label><input type="checkbox" id="ss-sure" data-k="${esc(key)}" aria-label="${esc(label)}" ${cm.sure === key ? 'checked' : ''} ${blocked() ? 'disabled' : ''}><span>${esc(label)}</span></label></div></div>`;
  }
  const ssOldD = () => state?.hasSession && (state.downloadOld === true || state.uploaded === true);   // uploaded: 2026-12-12 (upOld)
  const ssNoSave = to => `<div class="cm-get none" id="cm-getbox">${icon('download')}<div><strong>${esc(t(ssOldD() ? 'ssOldT' : 'cmNeedSave'))}</strong><p>${esc(t(ssOldD() ? 'ssOldD' : to === 'back' ? 'bkNeed' : 'cmNeedSaveD'))}</p>${button(t('ssDownload'),'cmDownload','primary small-btn',blocked(),`data-to="${to}"`)}</div></div>`;
  // 2026-12-12 (upOld): Save Swap or a Save Doctor fix after an Upload leads to that card (the edit page and Save Doctor show
  // it), with the reason; nothing is sent
  function upLead() {
    if (!document.getElementById('cm-getbox')) { view = ''; editAgain = !!state?.readyToUpload; openDd = ''; render(); }
    toast(t('upWhy'), 'error');
    const box = document.getElementById('cm-getbox');
    box?.scrollIntoView?.({block:'center',behavior:'smooth'});
    box?.querySelector?.('[data-action="cmDownload"]')?.focus?.({preventScroll:true});
  }
  // on the Upload screen and after it: the own save is kept, and where to find it
  function ssKept() {
    const s = (state?.slots || []).find(x=>x.modified && x.swappedFrom?.user && x.swappedFrom.user !== 'your backup');
    if (!s || state?.community === false) return '';
    return `<div class="ss-kept" role="status">${icon('shield')}<div><strong>${esc(t('ssKeptT'))}</strong><small>${esc(t('ssKeptD'))}</small></div>${button(t('ssTab'),'bkOpen','small-btn',running())}</div>`;
  }
  // My backups: every save kept on this PC before a swap; Restore puts one back into a save of the download on the page
  async function bkLoad() {
    if (cm.bk.loading) return;
    cm.bk = {...cm.bk,loading:true,error:''}; render();
    try { const r = await cmReq('backups'); cm.bk = {...cm.bk,loading:false,items:Array.isArray(r.items) ? r.items : []}; }
    catch (error) { cm.bk = {...cm.bk,loading:false,error:cmErr(error)}; }
    render();
  }
  const bkSlot = b => ssPick(cm.bk.slot || (b.mine ? b.slot : ''));   // the save it came from, else the one that can go
  const bkKey = (b, slot) => ssKey('back-' + b.id, slot);
  function bkRow(b) {
    const open = cm.bk.open === b.id, name = b.save || slotLabel(b.slot), slot = open ? bkSlot(b) : '';
    const meta = [Number.isFinite(b.progress) ? tv('slotPct',{p:pctText(Math.min(100, b.progress))}) : '', gameTime(saveT(b)), b.mine ? '' : b.user].filter(Boolean).join(' · ');   // the save's game time; b.when (kept) stays this PC's
    const box = !open ? '' : !ssReady() ? ssNoSave('back')
      : `<div class="cm-get bk-box"><div class="cm-get-head">${icon('undo')}<strong>${esc(t('bkInto'))}</strong></div>${ssSlots(slot, 'bkSlot', t('bkInto'))}${ssSwap(slot, name, Number.isFinite(b.progress) ? b.progress : null)}${ssWarn(slot, bkKey(b, slot))}<p class="cm-note">${icon('shield')}<span>${esc(t('bkNote'))}</span></p>${button(t('bkGo'),'bkGo','primary cm-getbtn',blocked() || !slot || ssMustTick(slot) && cm.sure !== bkKey(b, slot),`data-id="${esc(b.id)}" data-slot="${esc(slot)}"`)}</div>`;
    return `<li class="bk-row${open ? ' open' : ''}"><div class="bk-line">${Number.isFinite(b.progress) ? `<span class="bk-ring">${cmRing(Math.floor(Math.min(100, b.progress)))}</span>` : `<span class="bk-ic">${icon('save')}</span>`}<div class="bk-t"><b>${esc(name)}</b>${b.edited ? `<em class="ss-chip spare">${esc(t('bkEdited'))}</em>` : ''}<small>${esc(meta)}</small><small class="bk-when">${icon('clock')}<span>${esc(b.before ? tv('bkBefore',{time:cmTime(b.when),name:b.before}) : cmTime(b.when))}</span></small></div>${button(t(open ? 'cmCancel' : 'bkPut'),'bkPut',open ? 'small-btn ghost' : 'small-btn primary',running(),`data-id="${esc(b.id)}" aria-expanded="${open}"`)}</div>${box}</li>`;
  }
  function bkTab() {
    const k = cm.bk, items = k.items || [], mine = items.filter(b=>b.mine || !state?.user), other = items.filter(b=>!mine.includes(b));
    const list = l => `<ul class="bk-list">${l.map(bkRow).join('')}</ul>`;
    const body = k.error ? `<div class="banner" role="alert"><span>${esc(k.error)}</span>${button(t('cmRetry'),'bkLoad','small-btn')}</div>`
      : !k.items ? skeleton(3) : !items.length ? `<div class="cm-empty">${CM_SVG}<strong>${esc(t('bkEmpty'))}</strong><p>${esc(t('bkEmptyD'))}</p></div>`
      : (mine.length ? list(mine) : '') + (other.length ? `<h3 class="cm-h3">${esc(t('bkOthers'))}</h3>${list(other)}` : '');
    return `<section class="bk" aria-labelledby="bk-h"><h2 id="bk-h">${icon('shield')}<span>${esc(t('bkT'))}</span></h2><p class="cm-muted">${esc(t('bkD'))}</p>${body}</section>`;
  }
  async function bkRestore(id, slot) {
    if (!id || !slot || blocked()) return;
    if (MOCK) { mockAction('swap'); toast(t('bkReady')); return; }
    view = ''; cm.bk = CM_BK0(); cm.sure = '';
    await perform('backup_restore',{id,slot});
    if (localError) { view = 'community'; cm.tab = 'back'; }
  }
  // a title from what is inside, so sharing needs no typing: the sharer can change it
  function cmAutoTitle(info) {
    const s = info?.summary || {}, p = cmPct({info}), bank = Number(s.money?.bank), cars = Number(s.garage?.cars);
    const short = v => v >= 1e9 ? `$${+(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${Math.floor(v / 1e6)}M` : '';
    return [p !== null ? `${p}%` : '', short(bank), cars > 1 ? tv('cmCars',{n:cars}) : ''].filter(Boolean).join(' · ').slice(0, 60);
  }
  function cmShareTab() {
    const sh = cm.share, a = aux.swap || {}, list = cmSources(), fresh = cmFresh();
    if (sh.done) return `<section class="cm-done" role="status"><span class="cm-done-ic">${icon('check')}</span><strong>${esc(t('cmSharedT'))}</strong><p>${esc(t('cmSharedD'))}</p><div class="actions">${button(t('cmSeeIt'),'cmSeeIt','primary')}${button(t('cmShareAnother'),'cmShareAgain','')}</div></section>`;
    const step = (n, title, sub, body, on) => `<section class="cm-step${on ? ' on' : ''}"><div class="cm-step-h"><span class="cm-step-n">${n}</span><div><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>${body}</section>`;
    const src = [...fresh, ...list].find(s=>s.id === sh.source);
    // 2026-12-08 owner: "why all these saves ... either he can browse from folder or download the save from his ps5! and then it
    // shows": two big choices; only the saves that just came (that folder, or that PS5 download) show, the older ones fold away
    const when = saveT, byNew = l => [...l].sort((x,y)=>when(y) - when(x));   // 2026-12-12: newest in the game's Load menu first
    const tile = (s, i, l) => { const p = Number(s.progress), has = s.progress !== null && s.progress !== undefined && Number.isFinite(p);
      return `<button type="button" class="cm-src${s.id === sh.source ? ' on' : ''}${s.id === cm.glow ? ' glow' : ''}" role="radio" aria-checked="${s.id === sh.source}" data-action="cmSource" data-id="${esc(s.id)}" ${sh.sending ? 'disabled' : ''}>${has ? cmRing(Math.floor(Math.min(100, p))) : icon('save')}<span>${s.id === cm.glow ? `<em class="cm-new">${icon('check')} ${esc(t('shJust'))}</em>` : ''}<b>${esc(s.subtitle || slotLabel(s.file) || s.file)}</b>${has ? `<small class="cm-src-p">${esc(tv('slotPct',{p:pctText(p)}))}</small>` : ''}<small class="doc-when">${esc(tv('shSaved',{time:gameTime(when(s))}))}</small><small>${esc([String(s.user || '').replace(/^Folder: /, ''), slotLabel(s.file)].filter(Boolean).join(' · '))}</small>${l.length > 1 && !i ? `<span class="ss-chips"><em class="ss-chip spare">${icon('clock')}${esc(t('shNewest'))}</em></span>` : ''}</span></button>`; };   // 2026-12-05 (owner): which save, from where, %, date and time (2026-12-12: the game's)
    const grid = l => `<div class="cm-srcs" role="radiogroup" aria-label="${esc(t('cmStep1'))}">${byNew(l).map(tile).join('')}</div>`;
    const freshIds = new Set(fresh.map(s=>s.id)), mine = list.filter(s=>s.id === sh.source && !freshIds.has(s.id)), older = byNew(list.filter(s=>!freshIds.has(s.id) && s.id !== sh.source));
    const fromWord = cm.from?.kind === 'folder' ? tv('shFromF',{name:String(cm.from.user || '').replace(/^Folder: /, '')}) : t('shFromP');
    const freshBox = fresh.length ? `<div class="cm-fresh"><h4>${icon(cm.from?.kind === 'folder' ? 'folder' : 'download')}<span>${esc(fromWord)}</span><small>${esc(t(sh.source && freshIds.has(sh.source) ? 'shPicked' : 'shTap'))}</small></h4>${grid([...fresh, ...mine])}</div>` : mine.length ? grid(mine) : '';
    const olderBox = older.length ? `<button type="button" class="cm-older-btn" data-action="cmOlder" aria-expanded="${!!cm.older}">${icon('chevron')}<span>${esc(t(cm.older ? 'shHide' : 'shOlder'))}</span><small>${older.length}</small></button>${cm.older ? grid(older.slice(0,30)) : ''}` : '';
    const pick = a.loading && !list.length && !fresh.length ? skeleton(3) : freshBox + olderBox;
    const c = sh.card, d = c?.doctor;
    const docLine = !c ? '' : !d || !d.ok ? `<p class="cm-doc warn">${icon('alert')}<span>${esc(t('cmDocNone'))}</span></p>`
      : !d.count ? `<p class="cm-doc ok">${icon('shield')}<span>${esc(t('cmDocOk'))}</span></p>`
      : `<div class="cm-doc bad">${icon('alert')}<div><strong>${esc(tv('cmDocBad',{n:d.count}))}</strong>${(d.problems || []).length ? `<ul class="cm-doc-list">${d.problems.slice(0,6).map(p=>`<li>${esc(docText(p, d)[0] || '')}</li>`).join('')}</ul>` : ''}${d.fixable ? `<label class="cm-fix"><input type="checkbox" id="cm-fix" aria-label="${esc(t('cmDocFix'))}" ${sh.fix ? 'checked' : ''}><span>${esc(t('cmDocFix'))}</span></label><small>${esc(t('cmDocOwn'))}</small>` : ''}<small>${esc(t('cmDocOptional'))}</small></div></div>`;
    const check = sh.loading ? `<div class="cm-scan">${DOC_SVG}<span>${esc(t('docScanning'))}</span></div>` : sh.error ? `<div class="banner" role="alert"><span>${esc(sh.error)}</span></div>` : c ? docLine + cmInside(c.info) : `<p class="cm-muted">${esc(t('cmPickFirst'))}</p>`;
    const tags = CM_TAGS.map(x=>`<button type="button" class="cm-chip pick${sh.tags.has(x) ? ' on' : ''}${x === '18+' ? ' adult' : ''}" data-action="cmTagPick" data-k="${esc(x)}" aria-pressed="${sh.tags.has(x)}">${esc(cmTag(x))}</button>`).join('');
    const photos = sh.photos.map((p,n)=>`<div class="cm-ph">${picBox('d',{pic:p,credit:'own'})}<button type="button" class="cm-ph-x" data-action="cmPhotoDel" data-n="${n}" aria-label="${esc(t('cmPhotoRemove'))}">${icon('x')}</button></div>`).join('');
    const room = 4 - sh.photos.length - sh.adding;
    const addPh = room > 0 ? `<label class="cm-ph add${sh.adding ? ' busy' : ''}" for="cm-photo">${icon('plus')}<span>${esc(t(sh.adding ? 'cmPhotoMaking' : 'cmAddPhoto'))}</span></label><input id="cm-photo" class="cm-file" type="file" accept="image/*" multiple aria-label="${esc(t('cmAddPhoto'))}" ${sh.sending || sh.adding ? 'disabled' : ''}>` : '';
    const ready = !!(src && sh.card && !sh.loading && sh.title.trim().length >= 3 && !sh.sending && !sh.adding);
    const steps = sh.sending || sh.step ? `<ol class="cm-progress" role="status">${['check','send','done'].map((k,i)=>{ const at = ['check','send','done'].indexOf(sh.step); return `<li class="${i < at ? 'done' : i === at ? 'now' : ''}">${icon(i < at ? 'check' : k === 'send' ? 'upload' : k === 'check' ? 'shield' : 'star')}<span>${esc(t({check:'cmStepCheck',send:'cmStepSend',done:'cmStepDone'}[k]))}</span></li>`; }).join('')}</ol>` : '';
    const form = `<label class="cm-field" for="cm-title"><span>${esc(t('cmTitle'))}</span><input id="cm-title" type="text" maxlength="60" value="${esc(sh.title)}" placeholder="${esc(t('cmTitlePh'))}" ${sh.sending ? 'disabled' : ''}>${sh.auto && sh.title === sh.auto ? `<small class="cm-auto">${esc(t('cmAutoT'))}</small>` : ''}</label><label class="cm-field" for="cm-body"><span>${esc(t('cmText'))}</span><textarea id="cm-body" maxlength="600" rows="3" placeholder="${esc(t('cmTextPh'))}" ${sh.sending ? 'disabled' : ''}>${esc(sh.body)}</textarea></label><div class="cm-field"><span>${esc(t('cmTags'))}</span><div class="cm-chips">${tags}</div></div><div class="cm-field"><span>${esc(tv('cmPhotos',{n:sh.photos.length}))}</span><div class="cm-phs">${photos}${addPh}</div>${sh.photos.length ? '' : `<small class="cm-auto">${esc(t('shPhotoTip'))}</small>`}</div>`;
    // the card as players will see it, live while the sharer types
    const look = c ? {id:String(sh.source),title:sh.title.trim() || t('cmTitlePh'),body:sh.body.trim(),tags:[...sh.tags],info:c.info,photos:0,author:cmUser() || cm.me?.name || t('cmMine')} : null;
    const preview = look ? `<aside class="cm-prev" aria-label="${esc(t('shPrev'))}"><h3 class="cm-h3">${esc(t('shPrev'))}</h3><div class="cm-tile look"><span class="cm-photo">${sh.photos.length ? picBox('d',{pic:sh.photos[0],credit:'own'}) : cmPoster(look)}${cmRing(cmPct(look))}</span><span class="cm-body"><span class="cm-op-line">${cmAva(look.author)}<span class="cm-who">${cmWho(look.author,true,false)}</span></span><b class="cm-title">${esc(look.title)}</b>${cmFactLine(look.info)}<span class="cm-desc">${esc(look.body)}</span><span class="cm-chips">${cmChips(look.tags,3)}</span></span></div></aside>` : '';
    // 0.6.2 (owner: "why there is no browse folder"): share a save from a folder, ZIP or file on this PC (Save Swap's folder job)
    const off = blocked() || sh.sending ? 'disabled' : '', who = state?.user?.name || '';
    const folderRow = `<div class="cm-choose"><button type="button" class="cm-choice" data-action="${PHONE ? 'fsOpen' : 'cmBrowse'}" ${off}><span class="cm-choice-ic">${icon('folder')}</span><span><b>${esc(t('shBrowse'))}</b><small>${esc(t('shBrowseD'))}</small></span></button><button type="button" class="cm-choice ps5" data-action="cmDownload" ${off}><span class="cm-choice-ic">${icon('download')}</span><span><b>${esc(t('ssDownload'))}</b><small>${who ? esc(tv('shUser',{name:who})) + ' · ' : ''}${esc(t('shPs5D'))}</small></span></button></div><p class="cm-note cm-kinds">${icon('check')}<span>${esc(t('shKinds'))}</span></p>`;
    return step(1,t('cmStep1'),t('cmStep1D'),folderRow + pick,!src) + step(2,t('cmStep2'),src ? (src.subtitle || src.file) : '',check,!!src && !c) + step(3,t('cmStep3'),'',preview ? `<div class="cm-tell"><div class="cm-form">${form}</div>${preview}</div>` : form,!!c)
      + `<p class="cm-privacy">${icon('shield')}<span>${esc(t('cmPrivacy'))}</span></p>${steps}<div class="actions cm-share-go">${button(sh.sending ? t('cmSharing') : t('cmShare'),'cmShare','primary cm-sharebtn',!ready)}</div>`;
  }
  function communityView() {
    const head = `<header class="card-head cm-head"><div class="eyebrow cm-eyebrow">${CM_SVG}<span>${esc(t('cmName'))}</span><em class="trial-chip">${esc(t('trialTag'))}</em></div><h1 id="screen-title" tabindex="-1">${esc(t('cmTitleBig'))}</h1><p>${esc(t('cmIntro'))}</p></header>`;
    const tabs = `<div class="cm-tabs" role="tablist">${[['get','cmTabGet','download'],['share','cmTabShare','upload'],['back','ssTab','shield']].map(([k,l,ic])=>`<button type="button" class="cm-tabbtn${cm.tab === k ? ' on' : ''}" role="tab" aria-selected="${cm.tab === k}" data-action="cmTab" data-k="${k}">${icon(ic)}<span>${esc(t(l))}</span></button>`).join('')}</div>`;
    // 0.5.6, the owner: "when i press back in the community save it get me the console download, should get me back where
    // i was". In an open thread Back goes back to the list (same tab, same tile); only on the list it leaves Community.
    // My backups are on this PC: they open with no sign-in
    if (cmNeedLogin()) return `${head}<div class="card-body cm-page"><div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}</div>${tabs}${cm.tab === 'back' ? bkTab() : cmLoginView()}</div>`;
    const me = state?.commLogin === true ? `<span class="cm-me">${cmAva(cmUser())}<span>${esc(tv('cmSignedAs',{name:cmUser()}))}</span>${button(t('cmSignOut'),'cmSignOut','small-btn ghost')}</span>` : '';
    return `${head}<div class="card-body cm-page"><div class="actions toolbar">${button(t('toolBack'),cm.open && cm.tab === 'get' ? 'cmClose' : 'closeView','ghost back-btn')}${me}</div>${tabs}${cm.tab === 'back' ? bkTab() : cm.tab === 'share' ? cmShareTab() : cmGetTab()}</div>`;
  }
  async function cmLoadCard(id) {
    cm.share = {...cm.share,source:id,card:null,loading:true,error:''}; render();
    try { const c = await cmReq('comm_card',{source:id}); if (cm.share.source === id) { const auto = cmAutoTitle(c.info), keep = cm.share.title.trim() && cm.share.title !== cm.share.auto; cm.share = {...cm.share,card:c,loading:false,fix:true,auto,title:keep ? cm.share.title : auto}; } }
    catch (error) { if (cm.share.source === id) cm.share = {...cm.share,loading:false,error:cmErr(error)}; }
    render();
  }
  // a photo made small in the page: at most 1600 px on its long side, WebP, under 500 KB (smaller and smaller until it fits)
  async function cmWebp(file) {
    const bmp = await createImageBitmap(file);
    let max = 1600, q = .82;
    for (let i = 0; i < 7; i++) {
      const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(ok=>c.toBlob(ok, 'image/webp', q));
      if (!blob || blob.type !== 'image/webp') throw {code:'comm_photo_browser'};
      if (blob.size <= 500 * 1024) return await new Promise((ok,no)=>{ const r = new FileReader(); r.onload = ()=>ok(String(r.result).split(',')[1] || ''); r.onerror = ()=>no({code:'comm_bad_photo'}); r.readAsDataURL(blob); });
      max = Math.round(max * .8); q = Math.max(.5, q - .08);
    }
    throw {code:'comm_bad_photo'};
  }
  async function cmAddPhotos(files) {
    const room = 4 - cm.share.photos.length - cm.share.adding, list = [...files].filter(f=>/^image\//.test(f.type)).slice(0, Math.max(0, room));
    if (!list.length) return;
    if (MOCK) { toast(t('cmDemoPhoto')); return; }
    cm.share.adding += list.length; render();
    for (const f of list) {
      try { const data = await cmWebp(f), r = await request('comm_photo',{data}); if (r.stem && cm.share.photos.length < 4) cm.share.photos.push(r.stem); }
      catch (error) { toast(cmErr(error), 'error'); }
      finally { cm.share.adding--; render(); }
    }
  }
  async function cmShare() {
    const sh = cm.share;
    if (sh.sending || !sh.card || sh.title.trim().length < 3) return;
    cm.share = {...sh,sending:true,step:'check'}; render();
    try {
      cm.share.step = 'send'; render();
      const r = await cmReq('comm_share',{source:sh.source,title:sh.title.trim(),body:sh.body.trim(),tags:[...sh.tags],fix:sh.fix === true && !!sh.card?.doctor?.fixable,photos:sh.photos});
      cm.share = {...cm.share,sending:false,step:'done',done:r}; cm.at = 0;
      toast(t('cmSharedT'));
    } catch (error) {
      cm.share = {...cm.share,sending:false,step:''};
      toast(error?.code === 'comm_already' ? t('cmAlreadyT') : cmErr(error), 'error');
      if (error?.code === 'comm_already' && /^[0-9a-f]{12}$/.test(error.detail || '')) { cm.tab = 'get'; cm.open = error.detail; void loadComm(); }
    }
    render();
  }
  async function cmGet(id, slot) {
    const it = cm.items.find(x=>x.id === id);
    if (!it || !slot || blocked()) return;
    if (MOCK) { mockAction('swap'); toast(t('cmGotT')); return; }
    view = '';
    cm.sure = '';
    await perform('comm_get',{item:{id:it.id,sha256:it.sha256,size:it.size,title:it.title,info:{mission:it.info?.mission || ''}},slot});
    if (localError) view = 'community';
    else { it.got = true; }
  }
  async function loadThread(id, more = false) {
    if (cm.th.id !== id) cm.th = CM_TH0(id);
    if (cm.th.loading) return;
    cm.th = {...cm.th,loading:true,error:''}; render();
    try {
      const r = await cmReq('comm_comments',{id,offset:more ? cm.th.items.length : 0});
      if (cm.th.id !== id) return;
      const items = more ? cm.th.items.concat((r.items || []).filter(x=>!cm.th.items.some(y=>y.n === x.n))) : (r.items || []);
      cm.th = {...cm.th,loading:false,items,more:r.more === true,count:Number.isFinite(r.count) ? r.count : items.length};
    } catch (error) { if (cm.th.id === id) cm.th = {...cm.th,loading:false,error:cmErr(error)}; }
    render();
  }
  async function cmAct(kind, id, extra = {}) {
    const it = cm.items.find(x=>x.id === id);
    if (!it) return;
    const before = {ups:it.ups,downs:it.downs,vote:it.vote};
    if (kind === 'vote') {   // shown at once, put back if the server says no
      const was = it.vote || '', v = extra.vote;
      if (was === 'up') it.ups = Math.max(0, (it.ups || 0) - 1); if (was === 'down') it.downs = Math.max(0, (it.downs || 0) - 1);
      if (v === 'up') it.ups = (it.ups || 0) + 1; if (v === 'down') it.downs = (it.downs || 0) + 1;
      it.vote = v === 'none' ? '' : v; render();
    }
    if (kind === 'comment') { cm.th = {...cm.th,sending:true}; render(); }
    try {
      const r = await cmReq('comm_' + kind,{id,...extra});
      if (kind === 'vote' || kind === 'votes') { it.ups = r.ups; it.downs = r.downs; if (kind === 'vote') it.vote = r.vote || ''; else { cm.vu = String(r.ups); cm.vd = String(r.downs); toast(t('cmVotesSet')); } }
      if (kind === 'comment' && cm.th.id === id) { cm.th = {...cm.th,sending:false,text:'',items:cm.th.items.concat(r.comment ? [r.comment] : []),count:r.count}; it.comments = r.count; }
      if (kind === 'comment_del' && cm.th.id === id) { cm.th = {...cm.th,del:0,items:cm.th.items.filter(c=>c.n !== extra.n),count:r.count}; it.comments = r.count; }
      if (kind === 'report') { cm.why = ''; toast(t('cmReported')); if (r.hidden) it.hidden = true; }
      if (kind === 'delete') { cm.items = cm.items.filter(x=>x.id !== id); cm.open = ''; cm.del = ''; cm.th = CM_TH0(); toast(t('cmDeleted')); }
      if (kind === 'moderate') it.hidden = r.hidden === true;
    } catch (error) {
      if (kind === 'vote') Object.assign(it, before);
      if (kind === 'comment') cm.th = {...cm.th,sending:false};
      if (cmLost(error)) { render(); return; }
      toast(cmErr(error), 'error');
      if (error?.code === 'comm_gone') { cm.items = cm.items.filter(x=>x.id !== id); cm.open = ''; cm.th = CM_TH0(); }
      if (error?.code === 'comm_comment_gone') void loadThread(id);
    }
    render();
  }
  function cmClick(action, el) {
    const id = el.dataset.id;
    if (action === 'cmBrowse') { if (!blocked()) void browseFolder(); return true; }
    if (action === 'cmOlder') { cm.older = !cm.older; render(); return true; }
    if (action === 'cmDownload') {
      if (blocked() || cm.share.sending) return true;
      if (!state?.console || !state?.paired) { view = ''; render(); toast('Connect your PS5 first, then press Download from my PS5 again.'); return true; }
      if ((state.readyToUpload || changeCount() > 0) && !window.confirm('Download from your PS5 now? Changes you have not uploaded yet are dropped.')) return true;
      if (MOCK) { toast('Demo: your PS5 saves would be downloaded, then you come back here'); return true; }
      if (el.dataset.to === 'edit') { cm.dlWant = false; view = ''; doc = {...DOC0}; }   // 2026-12-12 after an Upload (upOld): the edit page again, Save Doctor scans the new download
      else cm.dlWant = ['get','back','friends'].includes(el.dataset.to) ? el.dataset.to : 'share';
      editAgain = false; void perform('download'); return true;
    }
    if (action === 'cmLoginMode') { cm.login = {...cm.login,mode:el.dataset.k === 'make' ? 'make' : 'in',error:''}; render(); document.getElementById('cm-user')?.focus?.(); return true; }
    if (action === 'cmLoginGo') { void cmLogin(); return true; }
    if (action === 'cmSignOut') { void cmSignOut(); return true; }
    if (action === 'cmJump') { document.getElementById('cm-getbox')?.scrollIntoView?.({block:'start',behavior:'smooth'}); return true; }
    if (action === 'bkOpen') { view = 'community'; cm.tab = 'back'; cm.bk = CM_BK0(); openDd = ''; void bkLoad(); return true; }
    if (action === 'bkLoad') { void bkLoad(); return true; }
    if (action === 'bkPut') { cm.bk = {...cm.bk,open:cm.bk.open === id ? '' : id,slot:''}; render(); return true; }
    if (action === 'bkSlot') { cm.bk = {...cm.bk,slot:el.dataset.slot}; render(); return true; }
    if (action === 'bkGo') { void bkRestore(id, el.dataset.slot); return true; }
    if (action === 'cmTab' && el.dataset.k === 'back') { cm.tab = 'back'; cm.bk = CM_BK0(); void bkLoad(); return true; }
    if (action === 'cmTab' && cmNeedLogin()) { cm.tab = el.dataset.k; render(); return true; }
    if (action === 'cmTab') { cm.tab = el.dataset.k; if (cm.tab === 'share' && !aux.swap) void loadAux('swap'); if (cm.tab === 'get' && !cm.at) void loadComm(); render(); return true; }
    if (action === 'cmSort') { if (cm.sort !== el.dataset.k) { cm.sort = el.dataset.k; cm.open = ''; void loadComm(); } return true; }
    if (action === 'cmRefresh') { void loadComm(); return true; }
    if (action === 'cmMore') { void loadComm(true); return true; }
    if (action === 'cmOpen') { const it = cm.items.find(x=>x.id === id); if (!it) return true; cm.open = id; cm.pic = 0; cm.why = ''; cm.del = ''; cm.vu = String(it.ups || 0); cm.vd = String(it.downs || 0); void loadThread(id); document.getElementById('screen-title')?.scrollIntoView?.({block:'start'}); return true; }
    if (action === 'cmClose') { const was = cm.open; cm.open = ''; cm.th = CM_TH0(); render(); if (was) document.querySelector?.(`.cm-tile[data-id="${String(was).replace(/[^\w-]/g,'')}"]`)?.scrollIntoView?.({block:'center'}); return true; }   // back where you were: the tile you opened
    if (action === 'cmThread') { void loadThread(id); return true; }
    if (action === 'cmThreadMore') { void loadThread(id, true); return true; }
    if (action === 'cmVote') { const it = cm.items.find(x=>x.id === id); if (it) void cmAct('vote', id, {vote:it.vote === el.dataset.v ? 'none' : el.dataset.v}); return true; }
    if (action === 'cmVotes') { const ups = Number(cm.vu), downs = Number(cm.vd); if ([ups,downs].every(x=>Number.isInteger(x) && x >= 0 && x <= 1000000)) void cmAct('votes', id, {ups,downs}); else toast(t('cmSetVotes') + ': 0 – 1,000,000', 'error'); return true; }
    if (action === 'cmSend') { const text = cm.th.text.trim(); if (text && !cm.th.sending) void cmAct('comment', id, {body:text}); return true; }
    if (action === 'cmCmtDel') { const n = Number(el.dataset.n); cm.th = {...cm.th,del:cm.th.del === n ? 0 : n}; render(); return true; }
    if (action === 'cmCmtDelNo') { cm.th = {...cm.th,del:0}; render(); return true; }
    if (action === 'cmCmtDelYes') { void cmAct('comment_del', cm.th.id, {n:Number(el.dataset.n)}); return true; }
    if (action === 'cmPic') { cm.pic = Number(el.dataset.n) || 0; render(); return true; }
    if (action === 'cmSlot') { cm.slot = el.dataset.slot; render(); return true; }
    if (action === 'cmGet') { void cmGet(id, el.dataset.slot); return true; }
    if (action === 'cmReport') { cm.why = cm.why === id ? '' : id; cm.del = ''; render(); return true; }
    if (action === 'cmReportSend') { void cmAct('report', id, {why:el.dataset.why}); return true; }
    if (action === 'cmDelete') { cm.del = cm.del === id ? '' : id; cm.why = ''; render(); return true; }
    if (action === 'cmDeleteYes') { void cmAct('delete', id); return true; }
    if (action === 'cmDeleteNo') { cm.del = ''; render(); return true; }
    if (action === 'cmModerate') { void cmAct('moderate', id, {action:el.dataset.act}); return true; }
    if (action === 'cmSource') { if (!cm.share.sending) { if (id !== cm.glow) cm.glow = ''; void cmLoadCard(id); } return true; }
    if (action === 'cmTagPick') { const k = el.dataset.k, s = cm.share.tags; if (s.has(k)) s.delete(k); else if (s.size < 6) s.add(k); render(); return true; }
    if (action === 'cmPhotoDel') { cm.share.photos.splice(Number(el.dataset.n), 1); render(); return true; }
    if (action === 'cmShare') { void cmShare(); return true; }
    if (action === 'cmSeeIt') { cm = {...cm,tab:'get',sort:'mine',open:cm.share.done?.id || '',share:CM_SHARE0()}; void loadComm(); return true; }
    if (action === 'cmShareAgain') { cm.share = CM_SHARE0(); render(); return true; }
    return false;
  }
  // Share with Friends (Trial, 2026-12-06; the owner: "highly visible ... a premium gradient and a friends icon", "three simple
  // options", "animated when it's sending between the friends"). A private code instead of a public post:
  //   1. Share from My PS5: a save of this page's PS5 download (POST /api/friend_send {slot});
  //   2. Upload a PS5 Save: a save of a folder, ZIP or file on this PC (Save Swap's folder job takes it out and checks it,
  //      then POST /api/friend_send {source});
  //   -> {code, exp}: only the game file goes, under friend/<code> on the server, for 24 hours (then it is deleted).
  //   3. Receive from a Friend: the code and the save it replaces -> POST /api/friend_get {code, slot}, a job: get, check,
  //      back up the user's own save on this PC, put the friend's game in with the user's own account (Save Swap), then
  //      the usual Upload screen sends it to the PS5 (it says so on top). Uses the Community sign-in (cmNeedLogin).
  const FR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="fr-h a" cx="7.2" cy="8.2" r="2.9"/><path class="fr-b a" d="M2.4 19.2c0-3.1 2.1-5.2 4.8-5.2s4.8 2.1 4.8 5.2"/><circle class="fr-h b" cx="16.8" cy="8.2" r="2.9"/><path class="fr-b b" d="M12 19.2c0-3.1 2.1-5.2 4.8-5.2s4.8 2.1 4.8 5.2"/><path class="fr-spark" d="M12 2.6v2.2M10.9 3.7h2.2"/></svg>';
  const FR_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const FR_SEND = [['frStCheck','shield'],['frStSend','upload'],['frStCode','key']];
  const FR_GET = [['frStGet','download'],['frStCheck','shield'],['frStBackup','save'],['frStSwap','swap'],['frStPs5','console']];
  const FR0 = () => ({mode:'',slot:'',source:'',folder:'',folderWant:'',sending:false,step:'',at:0,got:null,demoAt:0,sent:null,error:'',items:null,itemsAt:0,listing:false,code:'',target:'',arrived:null,back:'',del:'',demo:-1});
  let fr = FR0();
  const frClean = v => String(v || '').toUpperCase().split('').filter(ch=>FR_ABC.includes(ch)).join('').slice(0,8);
  const frShow = c => { const s = frClean(c); return s.length > 4 ? s.slice(0,4) + '-' + s.slice(4) : s; };
  const frMe = () => cmUser() || state?.user?.name || t('frYou');
  const frLeft = exp => Math.max(0, Math.ceil((Number(exp) - Date.now() / 1000) / 3600));
  // the friend job's error is shown on this page (not the error screen): it is about the code, and Try again is here
  const frJobErr = () => view === 'friends' && !localError && state?.job?.kind === 'friend' && state.job.status === 'error' && dismissedError !== errorKey() ? state.job.error : null;
  const frLive = () => running() && state.job.kind === 'friend';
  function frCard() {
    if (state?.community === false) return '';
    const n = (fr.items || []).length;
    return `<button type="button" class="fr-card ${view === 'friends' ? 'active' : ''}" id="nav-friends" data-action="openView" data-view="friends" ${exited || quitting ? 'disabled' : ''}><span class="fr-shine" aria-hidden="true"></span><span class="fr-logo">${FR_SVG}</span><span class="fr-text"><b>${esc(t('frName'))}</b><i>${esc(t('frTag'))}</i></span>${n ? `<span class="fr-badge" aria-label="${esc(tv('frCodesN',{n}))}">${n}</span>` : ''}</button>`;
  }
  function frOpen() { if (cmNeedLogin()) return; if (!fr.itemsAt && !fr.listing) void frLoadList(); if (fr.mode === 'file' && !aux.swap?.data) void loadAux('swap'); }
  async function frLoadList() {
    fr.listing = true;
    try { const r = await cmReq('friend_sent'); fr.items = r.items || []; }
    catch { fr.items = fr.items || []; }   // only this PC's list: nothing to tell
    fr.listing = false; fr.itemsAt = Date.now(); render();
  }
  function frFolderSaves() {
    const items = (aux.swap?.data?.items || []).filter(s=>/^Folder: /.test(s.user || '') && !swapLab(s.id).del);
    return fr.folder ? [...items.filter(s=>s.user === fr.folder), ...items.filter(s=>s.user !== fr.folder)] : items;
  }
  // two people and a save flying between them: the sender on the left, the one who gets it on the right
  function frBeam(from, to, live, done) {
    const who = n => n ? `${cmAva(n)}<small>${esc(n)}</small>` : `<span class="cm-ava fr-q" aria-hidden="true">?</span><small>${esc(t('frAFriend'))}</small>`;
    const dots = Array.from({length:6},(_,i)=>`<i style="--i:${i}"></i>`).join('');
    return `<div class="fr-beam${live ? ' live' : ''}${done ? ' done' : ''}" aria-hidden="true"><span class="fr-p">${who(from)}</span><span class="fr-wire"><span class="fr-track"></span>${dots}<span class="fr-pack">${icon(done ? 'check' : 'save')}</span></span><span class="fr-p">${who(to)}</span></div>`;
  }
  function frSteps(list, at, bad) {
    return `<ol class="fr-steps" role="status">${list.map(([k,ic],i)=>`<li class="${i < at ? 'done' : i === at ? (bad ? 'bad' : 'now') : ''}" style="--i:${i}"><span class="fr-dot">${icon(i < at ? 'check' : bad && i === at ? 'alert' : ic)}</span><span>${esc(t(k))}</span></li>`).join('')}</ol>`;
  }
  const frSaveBtn = (id, title, sub, pct, on, action, off) => `<button type="button" class="fr-save${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-action="${action}" data-id="${esc(id)}" ${off ? 'disabled' : ''}><span class="fr-save-ic">${icon('save')}</span><span class="fr-save-t"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${typeof pct === 'number' && Number.isFinite(pct) ? `<span class="fr-pct">${esc(pctText(Math.min(100, pct)))}</span>` : ''}<span class="fr-tick">${icon('check')}</span></button>`;
  function frNoPs5(textKey) {
    return `<div class="fr-empty">${icon('console')}<div><strong>${esc(t('frNoPs5'))}</strong><p>${esc(t(textKey))}</p></div>${button(t('frGetSaves'),'frGetSaves','primary small-btn',blocked())}</div>`;
  }
  function frHome() {
    const opt = (k, ic, title, desc, n) => `<button type="button" class="fr-opt fr-o-${k}" style="--i:${n}" data-action="frMode" data-k="${k}" ${exited || quitting ? 'disabled' : ''}><span class="fr-opt-ic">${icon(ic)}</span><span class="fr-opt-t"><b>${esc(t(title))}</b><small>${esc(t(desc))}</small></span><span class="fr-opt-go" aria-hidden="true">→</span></button>`;
    const how = `<ol class="fr-how">${['frHow1','frHow2','frHow3'].map((k,i)=>`<li><span>${i + 1}</span>${esc(t(k))}</li>`).join('')}</ol>`;
    return `<div class="fr-opts">${opt('ps5','console','frOptPs5','frOptPs5D',0)}${opt('file','upload','frOptFile','frOptFileD',1)}${opt('get','download','frOptGet','frOptGetD',2)}</div>${how}${frList()}<p class="cm-privacy">${icon('shield')}<span>${esc(t('frPrivacy'))}</span></p>`;
  }
  // Your codes: the codes this PC made that still work, Copy and Take back (deleted from the server at once)
  function frList() {
    const items = fr.items || [];
    if (!items.length) return '';
    const row = it => `<li class="fr-row"><span class="fr-row-code mono">${esc(frShow(it.code))}</span><span class="fr-row-t"><b>${esc(it.label || '')}</b><small>${esc(tv('frHoursLeft',{n:frLeft(it.exp)}))}</small></span>${fr.del === it.code
      ? `<span class="fr-row-q">${button(t('frTakeBack'),'frDelYes','small-btn danger',false,`data-code="${esc(it.code)}"`)}${button(t('cmCancel'),'frDelNo','small-btn ghost')}</span>`
      : `${button(t('frCopy'),'frCopy','small-btn',false,`data-code="${esc(it.code)}"`)}${button(t('frTakeBack'),'frDel','small-btn ghost',false,`data-code="${esc(it.code)}"`)}`}</li>`;
    return `<section class="fr-mine" aria-labelledby="fr-mine-h"><h3 id="fr-mine-h">${icon('key')}<span>${esc(t('frYourCodes'))}</span><em>${items.length}</em></h3><ul>${items.map(row).join('')}</ul></section>`;
  }
  function frSendView() {
    const ps5 = fr.mode === 'ps5', slots = docSlots(), list = ps5 ? [] : frFolderSaves(), a = aux.swap || {};
    if (fr.sent) {
      const s = fr.sent, code = frShow(s.code);
      const tiles = code.split('').map((ch,i)=>ch === '-' ? `<span class="fr-dash" aria-hidden="true">–</span>` : `<span class="fr-tile" style="--i:${i}" aria-hidden="true">${esc(ch)}</span>`).join('');
      return `<section class="fr-sent" role="status" aria-labelledby="fr-sent-h">${frBeam(frMe(),'',false,true)}<h2 id="fr-sent-h">${esc(t('frCodeReady'))}</h2><p>${esc(tv('frCodeReadyD',{label:s.label || ''}))}</p><div class="fr-code" role="img" aria-label="${esc(code)}">${tiles}</div><div class="actions fr-code-acts">${button(t('frCopy'),'frCopy','primary',false,`data-code="${esc(s.code)}"`)}${button(t('frShareAnother'),'frAgain','')}</div><p class="fr-exp">${icon('clock')}<span>${esc(tv('frUntil',{time:cmTime(s.exp)}))}</span></p><p class="cm-privacy">${icon('shield')}<span>${esc(t('frPrivacy'))}</span></p></section>`;
    }
    let pick;
    if (ps5) {
      const u = state?.user?.name;
      pick = !state?.hasSession || !slots.length ? frNoPs5('frNoPs5D')
        : `${u ? `<p class="fr-who">${icon('user')}<span>${esc(tv('frFromUser',{name:u}))}</span>${button(t('abSwitch'),'frSwitch','small-btn ghost',blocked() || fr.sending)}</p>` : ''}<div class="fr-saves" role="radiogroup" aria-label="${esc(t('frPickSave'))}">${slots.map(s=>frSaveBtn(s.file, s.subtitle || slotLabel(s.file), slotLabel(s.file), s.progress, fr.slot === s.file, 'frSlot', fr.sending)).join('')}</div>`;
    } else {
      const browse = `<div class="fr-browse">${icon('upload')}<span><b>${esc(t('frBrowseT'))}</b><small>${esc(t('frBrowseD'))}</small></span>${button(t('cmBrowse'),PHONE ? 'fsOpen' : 'frBrowse','primary small-btn',blocked() || fr.sending)}</div>`;
      pick = browse + (a.loading && !list.length ? skeleton(2) : !list.length ? '' : `<div class="fr-saves" role="radiogroup" aria-label="${esc(t('frPickSave'))}">${list.slice(0,20).map(s=>frSaveBtn(s.id, s.subtitle || s.file, [String(s.user || '').replace(/^Folder: /,''), slotLabel(s.file)].filter(Boolean).join(' · '), s.progress, fr.source === s.id, 'frSource', fr.sending)).join('')}</div>`);
    }
    const ready = ps5 ? slots.some(s=>s.file === fr.slot) : list.some(s=>s.id === fr.source);
    const at = FR_SEND.findIndex(([k])=>k === {check:'frStCheck',send:'frStSend',code:'frStCode'}[fr.step]);
    const live = fr.sending || fr.error ? frBeam(frMe(),'',fr.sending,false) + frSteps(FR_SEND, Math.max(0, at), !!fr.error) : '';
    const err = fr.error ? `<div class="banner" role="alert"><span>${esc(fr.error)}</span></div>` : '';
    return `<section class="fr-panel" aria-labelledby="fr-p-h"><div class="fr-panel-h"><span class="fr-panel-ic">${icon(ps5 ? 'console' : 'upload')}</span><div><h2 id="fr-p-h">${esc(t(ps5 ? 'frOptPs5' : 'frOptFile'))}</h2><p>${esc(t(ps5 ? 'frOptPs5D' : 'frOptFileD'))}</p></div></div><div class="fr-src-tabs" role="group" aria-label="${esc(t('frPickSave'))}"><button type="button" class="fr-src-tab${ps5 ? ' on' : ''}" data-action="frMode" data-k="ps5" aria-pressed="${ps5}" ${fr.sending ? 'disabled' : ''}>${icon('console')}<span>${esc(t('frOptPs5'))}</span></button><button type="button" class="fr-src-tab${ps5 ? '' : ' on'}" data-action="frMode" data-k="file" aria-pressed="${!ps5}" ${fr.sending ? 'disabled' : ''}>${icon('folder')}<span>${esc(t('frBrowseT'))}</span></button></div>${pick}${live}${err}<div class="actions fr-go">${button(fr.sending ? t('frSending') : t('frMakeCode'),'frSend','primary fr-gobtn',!ready || fr.sending || exited || quitting || running())}</div></section>`;
  }
  function frGetView() {
    const j = state?.job, live = frLive() || fr.demo >= 0, jerr = frJobErr();
    const slots = docSlots(), target = ssPick(fr.target), fkey = ssKey('friend', target);   // 0.8.8: the save that can go first, as in Community
    const head = `<div class="fr-panel-h"><span class="fr-panel-ic">${icon('download')}</span><div><h2 id="fr-p-h">${esc(t('frOptGet'))}</h2><p>${esc(t('frOptGetD'))}</p></div></div>`;
    if (live) {
      const at = fr.demo >= 0 ? fr.demo : ({friend_get:0,friend_check:1,friend_backup:2}[j.stage] ?? 3);
      const pct = Math.round(((at + .5) / FR_GET.length) * 100);
      return `<section class="fr-panel fr-live" aria-labelledby="fr-p-h">${head}${frBeam('',frMe(),true,false)}<div class="fr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(t('frImporting'))}"><span style="width:${pct}%"></span></div>${frSteps(FR_GET, at, false)}<p class="fr-safe">${icon('shield')}<span>${esc(t('frSafe'))}</span></p></section>`;
    }
    const code = frClean(fr.code), off = blocked();
    const err = jerr ? `<div class="banner" role="alert"><span>${esc(copy().errors[jerr.code] || jerr.detail || jerr.code)}</span>${button(t('cmRetry'),'frErrOk','small-btn')}</div>` : '';
    const box = `<label class="fr-codebox" for="fr-code"><span>${esc(t('frCodeLabel'))}</span><input id="fr-code" type="text" maxlength="9" autocomplete="off" spellcheck="false" autocapitalize="characters" inputmode="text" placeholder="ABCD-2345" value="${esc(frShow(code))}" ${off ? 'disabled' : ''}></label>`;
    const into = !state?.hasSession || !slots.length ? frNoPs5('frNoPs5Get') : ssOldD() ? ssNoSave('friends')
      : `<div class="fr-into"><strong>${icon('swap')}<span>${esc(t('frInto'))}</span></strong>${state.user?.name ? `<p class="fr-who">${icon('user')}<span>${esc(tv('frToUser',{name:state.user.name}))}</span>${button(t('abSwitch'),'frSwitch','small-btn ghost',off)}</p>` : ''}<div class="fr-saves" role="radiogroup" aria-label="${esc(t('frInto'))}">${slots.map(s=>frSaveBtn(s.file, s.subtitle || slotLabel(s.file), slotLabel(s.file), s.progress, s.file === target, 'frTarget', off)).join('')}</div>${ssWarn(target, fkey)}</div>`;
    return `<section class="fr-panel" aria-labelledby="fr-p-h">${head}${box}${into}${err}<p class="fr-safe">${icon('shield')}<span>${esc(t('frSafe'))}</span></p><div class="actions fr-go">${button(t('frImport'),'frImport','primary fr-gobtn',code.length !== 8 || !ssReady() || !target || off || needKey() || ssMustTick(target) && cm.sure !== fkey,`data-slot="${esc(target)}"`)}</div></section>`;
  }
  function friendsView() {
    const head = `<header class="card-head fr-head"><div class="eyebrow fr-eyebrow">${FR_SVG}<span>${esc(t('frName'))}</span><em class="trial-chip">${esc(t('trialTag'))}</em></div><h1 id="screen-title" tabindex="-1">${esc(t('frTitle'))}</h1><p>${esc(t('frIntro'))}</p></header>`;
    if (cmNeedLogin()) return `${head}<div class="card-body fr-page"><div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}</div>${cmLoginView()}</div>`;
    const busy = fr.sending || frLive() || fr.demo >= 0;
    const back = button(t('toolBack'),fr.mode ? 'frHome' : 'closeView','ghost back-btn',busy);
    const me = state?.commLogin === true ? `<span class="cm-me">${cmAva(cmUser())}<span>${esc(tv('cmSignedAs',{name:cmUser()}))}</span>${button(t('cmSignOut'),'cmSignOut','small-btn ghost',busy)}</span>` : '';
    const main = !fr.mode && !frLive() && !frJobErr() ? frHome() : fr.mode === 'get' || frLive() || frJobErr() ? frGetView() : frSendView();
    return `${head}<div class="card-body fr-page"><div class="actions toolbar">${back}${me}</div>${main}</div>`;
  }
  // on top of the Upload screen after a friend's save came in: whose it is, that the old one is backed up, the last step
  function frArrivedLine() {
    const a = fr.arrived;
    if (!a || !state?.readyToUpload) return '';
    return `<div class="fr-arrived" role="status">${FR_SVG}<div><strong>${esc(tv('frArrivedT',{name:a.from || t('frAFriend')}))}</strong><small>${esc(t('frArrivedD'))}</small></div></div>`;
  }
  async function frSend() {
    const ps5 = fr.mode === 'ps5', body = ps5 ? {slot:fr.slot} : {source:fr.source};
    if (fr.sending || !(body.slot || body.source)) return;
    fr = {...fr,sending:true,step:'check',error:'',at:Date.now(),got:null}; render();
    try { fr.got = await cmReq('friend_send', body); frTick(); }   // frTick shows the code once the animation played a little
    catch (error) {
      fr = {...fr,sending:false,step:fr.step || 'check'};
      if (!cmLost(error)) fr.error = cmErr(error);
      render();
    }
  }
  // the 1-second tick (no timers of its own): Check -> Send while it sends, the code after at least 2 s of animation,
  // and the demo import's steps
  function frTick() {
    if (fr.sending) {
      const age = Date.now() - (fr.at || 0);
      if (fr.got && age >= 2000) { const r = fr.got; fr = {...fr,sending:false,got:null,step:'code',sent:r,items:[r, ...(fr.items || []).filter(x=>x.code !== r.code)]}; chime(); render(); }
      else if (fr.step === 'check' && age >= 700) { fr.step = 'send'; render(); }
    }
    if (fr.demo >= 0 && Date.now() - fr.demoAt >= 900) {
      if (fr.demo < 3) { fr.demo++; fr.demoAt = Date.now(); render(); }
      else { const slot = fr.target; fr.demo = -1; fr.arrived = {from:'Friend_99',slot}; view = ''; mockAction('swap'); toast(tv('frArrivedT',{name:'Friend_99'})); }
    }
  }
  async function frCopy(code) {
    const text = frShow(code);
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    toast(tv('frCopied',{code:text}));
  }
  async function frTakeBack(code) {
    try { await cmReq('friend_delete',{code}); fr.items = (fr.items || []).filter(x=>x.code !== code); if (fr.sent?.code === code) fr.sent = null; toast(t('frTookBack')); }
    catch (error) { if (!cmLost(error)) toast(cmErr(error), 'error'); }
    fr.del = ''; render();
  }
  async function frImport(slot) {
    const code = frClean(fr.code);
    if (code.length !== 8 || !slot || blocked()) return;
    fr.target = slot;
    if (MOCK) {   // the demo: the steps play, then the Upload screen as after a real one
      fr.demo = 0; fr.demoAt = Date.now(); render(); return;   // frTick plays the steps
    }
    fr.arrived = null;
    cm.sure = '';   // one tick, one import
    await perform('friend_get',{code,slot});
  }
  function frClick(action, el) {
    if (action === 'frMode') { fr = {...fr,mode:el.dataset.k,sent:null,error:'',step:''}; if (fr.mode === 'file' && !aux.swap?.data) void loadAux('swap'); if (fr.mode === 'ps5' && !fr.slot) fr.slot = docSlots().find(s=>s.file === selected)?.file || docSlots()[0]?.file || ''; render(); return true; }
    if (action === 'frHome') { fr = {...fr,mode:'',sent:null,error:'',step:''}; render(); return true; }
    if (action === 'frSlot') { fr.slot = el.dataset.id; fr.error = ''; render(); return true; }
    if (action === 'frSource') { fr.source = el.dataset.id; fr.error = ''; render(); return true; }
    if (action === 'frTarget') { fr.target = el.dataset.id; render(); return true; }
    if (action === 'frBrowse') { if (!blocked()) void browseFolder(); return true; }
    if (action === 'frSend') { void frSend(); return true; }
    if (action === 'frCopy') { void frCopy(el.dataset.code); return true; }
    if (action === 'frAgain') { fr = {...fr,sent:null,step:'',error:''}; render(); return true; }
    if (action === 'frDel') { fr.del = el.dataset.code; render(); return true; }
    if (action === 'frDelNo') { fr.del = ''; render(); return true; }
    if (action === 'frDelYes') { void frTakeBack(el.dataset.code); return true; }
    if (action === 'frImport') { void frImport(el.dataset.slot); return true; }
    if (action === 'frErrOk') { dismissedError = errorKey(); render(); document.getElementById('fr-code')?.focus?.(); return true; }
    // the PS5's saves first (the usual Download screen), then back here when they are on this PC
    if (action === 'frGetSaves') { if (!blocked()) { fr.back = 'friends'; view = ''; editAgain = false; render(); } return true; }
    if (action === 'frSwitch') { if (!blocked()) { fr.back = 'friends'; view = 'accounts'; openDd = ''; pickConsole = false; render(); } return true; }
    return false;
  }
  // Tools > About & credits (0.4.0): the version, the licence and where the source is, what this editor is based on, and
  // where its names, builds and pictures come from. Plain text only: the page holds no link (Astra XO's frame opens no
  // pop-ups); each picture's own label opens its source page through the engine.
  const GPL_SOURCE = 'github.com/jazzbuzz/astraxo-gta6-save-editor (every release names the source it is built from)';   // 0.7.3: the source is published there
  // Save Garage's additional terms 1 and 2 (NOTICE-SaveGarage): this exact line, unchanged, always in English, in About &
  // credits, plus the note that this is a modified version and not the official Save Garage. Never translate or shorten.
  // 2026-12-10, the owner's decision ("just remove the line in front page thats all keep evverything else"): the page footer
  // no longer carries the line. Term 1 names the footer too; he was told. About & credits, the README and the NOTICE files keep it.
  // Confirmed by the owner again on 2026-12-10.
  const SG_LINE = 'Based on Save Garage by NotHGM (https://github.com/NotHGM/save-garage)';
  function aboutView() {
    const sec = (title, lines) => `<section class="about-sec"><h2>${esc(title)}</h2>${lines.filter(Boolean).map(l=>`<p>${l}</p>`).join('')}</section>`;
    const labels = ['via GTA Wiki','via XenoKing','(c) GTABase.com','via six.mics.dev','DKSus17 via Save Garage','via Game8.co'].map(l=>`<span class="pic-label">${esc(l)}</span>`).join('');
    return `<header class="card-head"><h1 id="screen-title" tabindex="-1">${esc(t('aboutTitle'))}</h1><p>${esc(t('aboutIntro'))}</p></header><div class="card-body"><div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}</div><div class="about">`
      + (xboxOnly() ? sec(t('xoAboutTitle'), [esc(t('xoAbout')), esc(t('xoAboutCredit')), '<span class="mono">github.com/jazzbuzz/astraxo-gta6-save-editor · github.com/NotHGM/save-garage</span>', esc(t('xoAboutPs5'))]) : '')   // 2026-12-14: the fork, its credits first
      + sec(t('aboutEditor'),[esc(tv('aboutVersion',{v:state?.version || '—'})), esc(t('aboutGpl')), esc(GPL_SOURCE ? tv('aboutSource',{where:GPL_SOURCE}) : t('aboutSourceAsk')), esc(t('aboutGarlic'))])
      + sec(t('aboutNeonTitle'), [esc(t('aboutNeon')), '<span class="mono">github.com/NeonTideVI/neon-tide</span>'])
      + sec(t('aboutNamesTitle'), [esc(t('aboutNames')), esc(t('aboutClasses')), esc(t('aboutBuilds'))])
      + sec('Unique cars, Car Studio, clothes and weapon pictures', [esc('The game’s one-off cars (names, preset ids and paint jobs), the tuning parts, every Car Studio picture (cars, rims, and each car with a tuning part), the clothes pictures in Clothing and 33 weapon pictures in the Armory come from GTA VI Explorer by Mic Scripts, used with their permission.'), '<span class="mono">via six.mics.dev (Mic Scripts)</span>'])
      + sec('Save Garage', [esc(SG_LINE), esc('Copyright (C) 2026 NotHGM. GPL-3.0 with the additional terms in NOTICE-SaveGarage, which ships with this editor.'), esc('Which save values Randy’s “¡Dale Mamba!” sets (“Remove car trackers”) where the Criminal Profile is stored, the unlock state that makes weapon variants show in the game, how the game stores owned garages, how Turbo, Transmission and Nitrous are stored on parked cars, and which story mission gives each story clothing set (used by Save Doctor) were first found by Save Garage. Also from Save Garage’s data (0.6.5): the license plate layout, the police and emergency configurations, which clothes a PS5 keeps or drops, that owned clothes listed at unlock state 0 stay hidden in the wardrobe, and the named outfits and rules of the game’s Saved Outfits list. Our own code; checked on 269 saves.'), esc('Also from Save Garage’s data (0.8.9, Save Garage 1.56.0): the Car Studio’s mod slots and parts, the stock part lists of 14 more cars, and the part lists of the game’s one-off cars (some of them recipes that DKSus17 put together from the XenoKing car library, SaveRift’s vehicle catalog and Save Garage’s own research). From Save Garage 1.57.0: the steering wheels, shifters, roll cages, plaques, side steps, tyre lettering and more plate designs, and the game’s names of parts and rims. Plate designs that no shop sells have no name in the game: the names here are Save Garage’s own.'), esc('The layout of the Clothing page and of the Game outfit list, the garment families, colour names and colour dots are from Save Garage 1.56.0, modified by Astra XO. So are the ideas of the Garage page and of the Money page (which money shops can spend, and the fix for stuck money).' + (state?.sgPics ? ' The clothes pictures on these two pages load from savegarage.dev when they are shown: they are Save Garage’s, not under the GPL, and not part of this editor.' : '')), esc('The fonts Archivo and Onest are under the SIL Open Font License 1.1 (ui/fonts).'), esc('This editor is a modified version that uses Save Garage material (changed by Astra XO, 2026-11 to 2026-12). It is not the official Save Garage, and NotHGM does not make, check or support it. Official releases: github.com/NotHGM/save-garage/releases'), esc('Support the original: savegarage.dev/support')])
      + sec('Bulletproof cars (Trial)', [esc('The idea, the armor parts and the rules for putting them on a car come from Save Garage 1.61.0 by NotHGM, GPL-3.0 (engine/car_armour.py is adapted from it). Written there by LeeXDA21, with the Car Studio row by RH-J3. Found and tested in the game by RH-J3, LeeXDA21, KillerBoy001, fmla9 and ViolenTech.'), '<span class="mono">github.com/NotHGM/save-garage/issues/370</span>'])
      + sec('Tattoo editor (Trial)', [esc('Written by lm3dptfy (github.com/lm3dptfy), GPL-3.0, and adapted for this editor.'), esc('Which tattoos each character’s parlours sell, their names, and the way a tattoo is added or taken off in a save come from Save Garage by NotHGM, GPL-3.0 (engine/sgx/tattoos.py and tattoodata.py, unchanged). The tattoo pictures and their places on the body come from Game8’s list of all GTA 6 tattoos, used with their permission and shown with “via Game8.co”: they are not under the GPL and not part of this editor’s source licence.'), '<span class="mono">via Game8.co (game8.co/games/GTA-6/archives/640512)</span>'])
      + sec('Exploration pack (Trial)', [esc('Unique cars, stunts, WAiNK scans, races / ranges / drones, the fishing log and Explore everything were written by Whiteshark (github.com/whiteshark-1975), GPL-3.0, and adapted for this editor (engine/contrib).')])
      + sec('Trophies (Trial)', [esc('The trophy list (names, grades, what to do) and most of the code that sets trophy progress come from Save Garage by NotHGM, GPL-3.0 (engine/sgx, unchanged; the page layout is adapted). All stunts and the race and drone lines use Whiteshark’s modules (engine/contrib).')])
      + sec('Outfit editor (Trial)', [esc('The Outfit editor is Save Garage’s Custom Outfit Editor by NotHGM, with its checks, running inside this editor unchanged (engine/sgx). Found through Sidesave / GTA 6 Unlocks by JTA2K.'), '<span class="mono">github.com/NotHGM/save-garage · github.com/Gabaniasty/sidesave</span>'])
      + sec('Completion tab (Trial)', [esc('The Completion tab, with its 100% checklist, missed events, cheats and every option in it, comes from Save Garage by NotHGM (GPL-3.0): the same rules and the same save code, in this editor’s own look.'), '<span class="mono">github.com/NotHGM/save-garage</span>'])
      + (state?.characters ? sec('Characters (Trial)', [esc('The looks of the other characters (which face, hair, body and clothes each one wears) and the way to write them come from Save Garage by NotHGM, GPL-3.0.'), '<span class="mono">github.com/NotHGM/save-garage</span>']) : '')
      + sec('Share codes (Trial)', [esc('The share code formats are Save Garage’s, by NotHGM (GPL-3.0): SG1 for outfits, SGV1 for vehicles. Save Garage reads the codes made here, and this editor reads its codes.'),
        esc('Its short codes, SG2 for outfits and SGV2 for vehicles, work here too.'),
        esc('The cars in Community cars and the outfits marked as made by the community are shared codes that were sent to us, some with a picture. Where no name stands with one, we do not know who made the code or took the picture. The pictures show game content © Rockstar Games.')])
      + sec('Outfit studio 3D view (Trial)', [esc('The 3D models are Save Garage’s, by NotHGM (github.com/NotHGM/save-garage). They are downloaded from savegarage.dev only after you turn on “Show in 3D”, and are never part of this editor. The 3D viewer is Save Garage’s (GPL-3.0); three.js and meshoptimizer are MIT.')])
      + sec('Car parts codes and share files (Trial)', [esc('The car parts codes (SGP1, SGP2, SGP3) and the files with several outfits or cars are Save Garage’s formats, by NotHGM (GPL-3.0). The parts codes come from its Car Editor Studio, by expcodes.'), '<span class="mono">github.com/NotHGM/save-garage · github.com/expcodes/save-garage</span>'])
      + sec('Car Editor (Trial)', [esc('Based on Save Garage by NotHGM (GPL-3.0), changed for this editor. The Car Editor Studio and Merge Cars in it, the one-click looks and the handling idea are by expcodes.'), '<span class="mono">github.com/NotHGM/save-garage · github.com/expcodes/save-garage</span>'])
      + sec('Outfit photos', [esc('The photos of Jason in his outfits (Outfits page) are our own PS5 screenshots, except the photo of Blue Fur Mascot: that one came with its share code (see Share codes). Each one shows only on the outfit with exactly the garments in the photo.')])
      + sec('Lucia and Jason paintings', [esc('The Lucia and Jason paintings in the Character bar are by dyln, used and animated with the artist’s permission.'), '<span class="mono">by dyln (@houseofdyln) · houseofdyln.com</span>'])
      + sec(t('aboutPicturesTitle'), [esc(t('aboutPictures')), esc(t('aboutStandouts')), `<span class="pic-labels">${labels}</span>`, esc(t('aboutPicturesNot'))])
      + sec(t('aboutRockstarTitle'), [esc(t('aboutRockstar'))])
      + `</div></div>`;
  }
  // Tools > Test mode (owner build only: state.policy.testMode.available). It is kept per PS5 account by the engine, so it
  // never reaches another PS5 user the owner edits for. One button with aria-pressed (never a switch role).
  function testModeView() {
    const tm = pol()?.testMode || {}, on = tm.on === true, user = state?.user;
    const who = user ? `<div class="test-user">${icon('user')}<div><strong>${esc(user.name || '—')}</strong><small>${esc(t('testModeUser'))}</small></div></div>` : `<p class="inline-error">${esc(copy().errors.no_test_account)}</p>`;
    const off = pending || exited || quitting || running() || tm.available !== true || (!on && !tm.account);
    const btn = `<button type="button" class="btn ${on ? 'primary' : ''} test-toggle" id="test-toggle" data-action="testMode" aria-pressed="${on}" ${off ? 'disabled' : ''}>${icon('flask')}<span>${esc(t('testModeButton'))}</span></button>`;
    return `<header class="card-head"><h1 id="screen-title" tabindex="-1">${esc(t('testModeTitle'))}</h1><p>${esc(t('testModeIntro'))}</p></header><div class="card-body"><div class="actions toolbar">${button(t('toolBack'),'closeView','ghost back-btn')}</div>${who}<div class="test-switch">${btn}<p class="${on ? 'test-on' : 'muted'}" role="status">${esc(t(on ? 'testModeOn' : 'testModeOff'))}</p></div><ul class="test-list">${['testModeWhat1','testModeWhat2','testModeWhat3'].map(k=>`<li>${esc(t(k))}</li>`).join('')}</ul></div>`;
  }
  async function setTestMode(on) {
    if (pending || exited || quitting || running() || pol()?.testMode?.available !== true) return;
    if (on && !pol().testMode.account) { toast(copy().errors.no_test_account,'error'); return; }
    if (MOCK) { state.policy = window.SaveDemo.testPolicy(state.policy, on); render(); toast(t(on ? 'testModeOn' : 'testModeOff')); return; }
    pending = true; mutation++; render();
    try { const next = await request('test_mode',{on}); if (next && typeof next.paired === 'boolean') acceptState(next); toast(t(on ? 'testModeOn' : 'testModeOff')); }
    catch (error) { toast(copy().errors[error.code] || error.detail || error.code || t('catFailed'),'error'); }
    finally { pending = false; render(); }
  }
  // Live timeline for running tasks; optional steps show only once they happen.
  const FLOWS = {download:['connecting','need_power','reading_list','choose_account','downloading','decrypting','ready'],account:['decrypting','ready'],
    upload:['preparing','waiting_console','console_connected','transferring','uploaded'],patch:['patching','encrypting','importing','ready_to_upload'],
    pair:['pair_waiting_console','pair_reading','paired'],restore:['importing','ready_to_upload'],
    refresh_users:['connecting','need_power','reading_list','ready'],swap_folder:['reading_list','decrypting','ready'],friend:['friend_get','friend_check','friend_backup','patching','encrypting','importing','ready_to_upload'],
    xbox_open:['xbox_reading','ready'],xbox_write:['xbox_packing','xbox_writing','xbox_written'],xbox_restore:['xbox_packing','xbox_writing','xbox_written']};
  const STAGE_EN = {friend_get:'Getting your friend’s save',friend_check:'Checking the save',friend_backup:'Backing up your save',connecting:'Connecting to the PS5',need_power:'Waiting for the power button',reading_list:'Reading the save list',choose_account:'Choosing the console user',downloading:'Downloading saves',decrypting:'Decrypting saves',ready:'Ready to edit',preparing:'Preparing the upload',waiting_console:'Waiting for the PS5 transfer',console_connected:'PS5 connected',transferring:'Sending saves',uploaded:'Upload complete',patching:'Applying changes',encrypting:'Encrypting',importing:'Packing for upload',ready_to_upload:'Ready to upload',pair_waiting_console:'Waiting for pairing on the PS5',pair_reading:'Reading pairing',paired:'Paired'};
  function elapsedText(j) { const sec = Math.max(0,Math.floor(Date.now() / 1000 - (j.started || Date.now() / 1000))); const p2 = n => String(n).padStart(2,'0'); return sec >= 3600 ? `${Math.floor(sec / 3600)}:${p2(Math.floor(sec / 60) % 60)}:${p2(sec % 60)}` : `${Math.floor(sec / 60)}:${p2(sec % 60)}`; }
  function timeline(j) {
    const flow = FLOWS[j.kind]; if (!flow) return '';
    const seen = new Set((j.log || []).map(l=>/^stage: (\w+)/.exec(l.m)?.[1]).filter(Boolean));
    const steps = flow.filter(st=>!['need_power','choose_account'].includes(st) || st === j.stage || seen.has(st));
    const at = steps.indexOf(j.stage);
    return `<div class="timeline-card"><div class="timeline-head"><strong>Progress</strong><span class="chip">${icon('clock')}<span id="elapsed" class="mono">${elapsedText(j)}</span></span></div><ol class="timeline">${steps.map((st,i)=>`<li class="tl ${at < 0 ? (i === 0 ? 'active' : '') : i < at ? 'done' : i === at ? 'active' : ''}"><span class="tl-dot">${i < at ? icon('check') : ''}</span><span>${esc(copy().stages[st] || STAGE_EN[st] || st)}</span></li>`).join('')}</ol></div>`;
  }
  // "What to do next": one clear instruction for every state, including while a task runs.
  function coach() {
    if (!state || exited || offline) return '';
    const j = state.job || {}, st = j.stage, PS5 = 'On the PS5: Settings → System → System Software → Data Transfer';
    let c = null;
    if (activeError()) c = ['alert','Something needs attention','Read the message below and use its button. The Health check page shows what is wrong.'];
    else if (running()) c = ({
      pair_waiting_console:['console','Pair on the PS5 now',`${PS5} → GarlicTransfer Pairing (within 5 minutes).`],
      pair_reading:['console','Pairing…','Keep the PS5 on that screen.'],
      connecting:['console','Connecting to the PS5','Keep the PS5 on the home screen.'],
      need_power:['power','Press the PS5 power button','On the console itself, not the controller: hold it about 1 second, then let go.'],
      reading_list:['clock','The PS5 is preparing the save list','“Preparing to transfer” on the TV is normal and can take a minute.'],
      choose_account:['user','Choose the console user','Pick whose GTA VI saves to download, then press the download button.'],
      downloading:['download','Downloading the saves','Don’t use the PS5. It restarts by itself when this finishes.'],
      decrypting:['key','Unlocking the saves','GarlicSaves, a free service, is decrypting them.'],
      patching:['edit','Applying your changes','A few seconds.'],
      encrypting:['key','Locking the saves again','GarlicSaves is re-encrypting them.'],
      importing:['save','Packing for upload','A few seconds.'],
      preparing:['upload','Getting the upload ready','A few seconds.'],
      waiting_console:['console','Start the transfer on the PS5',`${PS5} → choose this PC (“AstraXO”).`],
      console_connected:['console','PS5 connected','Don’t turn off the PS5 or close this app.'],
      transferring:['upload','Sending the saves','Don’t turn off the PS5. It restarts by itself when done.']
    })[st] || ['clock','Working…','Please wait.'];
    else if (!view && keyMode() === 'wait') c = state.garlic.login.approved ? ['key',t('keyNewTitle'),t('keyApproved')] : ['key',t('keyWaitTitle'),t('keyWaitHint')];
    else if (!view && needKey()) c = ['key',t('keyFirst'),t('keyCoach')];
    else if (view === 'accounts') c = ['user','Pick the user account','Open one from your last download, or download again for a new user.'];
    else if (view) c = null;
    else if (xboxOnly() && !xbox()) c = state.xbox?.ready && !state.xbox?.lastError ?['folder',t('xoStartTitle'),t('xoStartReady')] : ['folder',t('xoCoachT'),t('xoCoachD')];   // 2026-12-14 the Xbox edition's start
    else if (!state.console) c = ['console','Find your PS5','Turn it on (same router as this PC), then press Search.'];
    else if (!state.paired) c = ['console','Pair once with this PS5',`Press Start pairing, then ${PS5} → GarlicTransfer Pairing.`];
    else if (st === 'uploaded' && j.status === 'done') c = ['check','Done — load the save in GTA VI','The PS5 restarts once; then load the top save. For the next user press Edit again.'];
    else if (!state.hasSession) c = ['download','Download the save','Have the user save in GTA VI and return to the PS5 home screen, then press Download.'];
    else if (state.readyToUpload && editAgain) c = ['edit','Change, then prepare again','Pick another save to change it too, or change this one again. Every prepared save goes up in one upload. Or press Go to upload.'];
    else if (state.readyToUpload && xbox()) c = ['upload',t('xbCoachT'),t('xbCoachD')];
    else if (state.readyToUpload && v6Off() && (state.ipv6.last === 'restart' || !state.ipv6.fix)) c = ['upload',t(state.ipv6.last === 'restart' ? 'v6Restart' : 'noIpv6'),state.ipv6.last === 'restart' ? '' : t('v6HandOther')];   // 0.9.1: first this, then delete (0.9.2: only what the upload cannot do by itself)
    else if (state.readyToUpload) c = ['upload','Delete, then upload','On the PS5 delete this account’s GTA VI saves, tick the box below, then press Upload.'];
    else c = changeCount() ? ['edit','Review, then prepare','Check the list of changes, then press Prepare changes.'] : ['bolt','Pick what to change','Pick a category, then press Prepare changes.'];
    if (!c) return '';
    return `<div class="coach" role="status"><span class="coach-icon">${icon(c[0])}</span><div class="coach-text"><small>Next</small><strong>${esc(c[1])}</strong>${c[2] ? `<p>${esc(c[2])}</p>` : ''}</div></div>`;
  }
  // Live percentage: real numbers from the engine (bytes downloaded, saves decrypted, files sent), eased on screen.
  function pctOf(p) {
    if (!p) return null;
    if (Number.isFinite(p.percent)) return Math.max(0,Math.min(100,p.percent));
    if (Number.isFinite(p.total) && p.total > 0) return Math.max(0,Math.min(100,(Number(p.done ?? p.files) || 0) / p.total * 100));
    return null;
  }
  const mb = n => (Number(n) / 1048576).toFixed(Number(n) >= 104857600 ? 0 : 1) + ' MB';
  function animatePct() {
    const num = document.getElementById('pct-num');
    if (!num || pctTarget === null) { if (!num) shownPct = null; return; }
    const ring = document.getElementById('pct-ring'), bar = document.getElementById('pct-bar'), to = pctTarget, from = shownPct ?? to;
    const paint = v => { num.textContent = Math.round(v) + '%'; if (ring) ring.setAttribute('stroke-dashoffset',(100 - v).toFixed(2)); if (bar) bar.setAttribute('style',`width:${v.toFixed(2)}%`); };
    const raf = window.requestAnimationFrame;
    if (!raf || Math.abs(to - from) < 0.2) { shownPct = to; paint(to); return; }
    const id = ++pctAnim, t0 = Date.now();
    const step = () => { if (id !== pctAnim) return; const k = Math.min(1,(Date.now() - t0) / 700), v = from + (to - from) * (1 - Math.pow(1 - k,3)); shownPct = v; paint(v); if (k < 1) raf(step); };
    raf(step);
  }
  // Animated PS5 (front view). The phase offset keeps animations smooth across redraws.
  let ps5Seq = 0;   // ids for each drawing's mask and gradient
  function ps5Art(mode, extraClass = '', label = '') {
    const ph = `style="--t:-${((Date.now() % 4000) / 1000).toFixed(2)}s"`;
    // the real console (ps5-real.webp, cut out of a PS5 photo), floating; a light sweeps over it inside its own outline
    const id = 'p5r' + (++ps5Seq);
    const pic = cls => `<image ${cls ? `class="${cls}" ` : ''}href="ps5-real.webp" x="74.4" y="16" width="91.2" height="192" preserveAspectRatio="xMidYMid meet"/>`;
    // the aura and the floor shadow are gradients, not blur filters: the drawing repaints on every frame of its loops
    const body = `<defs><radialGradient id="${id}a"><stop class="aura-stop" offset="0"/><stop class="aura-stop" offset=".55"/><stop class="aura-stop edge" offset="1"/></radialGradient><radialGradient id="${id}f"><stop offset="0" stop-color="#000" stop-opacity=".72"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><ellipse class="ps5-aura" cx="121" cy="112" rx="84" ry="114" fill="url(#${id}a)"/><ellipse class="ps5-floor" cx="121" cy="210" rx="46" ry="6.5" fill="url(#${id}f)"/>`;
    const unit = `<defs><mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="340" height="230" style="mask-type:alpha">${pic('')}</mask><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>${pic('ps5-photo')}<g mask="url(#${id}m)"><rect class="ps5-sheen" x="22" y="-10" width="38" height="250" fill="url(#${id}g)"/></g><g class="ps5-light"><path class="ps5-glow" d="M131.5 46 L138.5 186"/><path d="M131.5 46 L138.5 186"/></g>`;
    const power = mode === 'power' ? '<circle class="pwr-wave w1" cx="122" cy="170" r="13"/><circle class="pwr-wave w2" cx="122" cy="170" r="13"/><circle class="pwr-ring" cx="122" cy="170" r="11"/><rect class="pwr-btn" x="120" y="163" width="4" height="14" rx="2"/><path class="press" d="M186 150 L172 164 M172 164 L172 152 M172 164 L184 164"/><text class="pwr-label" x="196" y="148">press</text>' : '';
    const flow = mode === 'transfer' ? '<rect class="pc" x="236" y="128" width="78" height="52" rx="6"/><path class="pc-base" d="M226 190 L324 190"/><path class="flow" d="M146 150 C186 150 200 156 236 156"/><circle class="flow-dot" cx="0" cy="0" r="3.5"/>' : '';
    const restart = mode === 'restart' ? '<path class="restart-arc" d="M268 78 a28 28 0 1 1 -24 14"/><path class="restart-head" d="M240 80 L244 94 L256 86"/>' : '';
    return `<svg class="ps5-art ${mode} ${extraClass}" viewBox="0 0 340 230" ${ph} ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}>${body}<g class="ps5-unit">${unit}${power}</g>${flow}${restart}</svg>`;
  }
  const STAGE_ART = {connecting:'idle',need_power:'power',reading_list:'idle',choose_account:'idle',downloading:'transfer',pair_waiting_console:'idle',pair_reading:'idle',waiting_console:'idle',console_connected:'transfer',transferring:'transfer'};
  function unlockAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { audio = null; } }
  function chime() {
    if (!audio) return;
    try {
      const now = audio.currentTime;
      for (const [f,d] of [[880,0],[1318.5,.13]]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001,now + d); g.gain.exponentialRampToValueAtTime(0.11,now + d + .02); g.gain.exponentialRampToValueAtTime(0.0001,now + d + .5);
        o.connect(g); g.connect(audio.destination); o.start(now + d); o.stop(now + d + .55);
      }
    } catch { /* sound is optional */ }
  }
  function heading(title,desc,step) {
    if (xboxOnly()) return `<header class="card-head"><div class="eyebrow">${esc(t('step'))} 0${Math.max(1,step)} / 03</div><h1 id="screen-title" tabindex="-1">${esc(title)}</h1><p>${esc(desc)}</p></header>`;   // Saves, Edit save, Write to Xbox
    return `<header class="card-head"><div class="eyebrow">${esc(t('step'))} 0${step+1} / 04</div><h1 id="screen-title" tabindex="-1">${esc(title)}</h1><p>${esc(desc)}</p></header>`;
  }
  // PS5 menu routes as waypoint chips; the arrows stay real text, so screen readers still hear the route.
  const crumbs = s => String(s).split(/\s*→\s*/).map(p=>`<span class="crumb">${esc(p)}</span>`).join('<span class="crumb-sep">→</span>');
  function logs() {
    const rows = state?.job?.log || [];
    return `<details class="logs" id="logs"><summary>${esc(t('logs'))}</summary><pre>${rows.length ? rows.map(r=>esc(`${new Date(r.t*1000).toLocaleTimeString(window.UI_LANGUAGES[lang].locale)}  ${MOCK ? t('demo') + ': ' + (copy().stages[state.job.stage] || copy().errors[state.job.error?.code] || t('wait')) : r.m}`)).join('\n') : esc(t('noLogs'))}</pre></details>`;
  }
  // What's new (PC page): one small animated notice for Use on phone, until it is followed (Try it) or closed; the engine
  // remembers it (state.news.phone true), so it never comes back on this PC.
  function newsBar() {
    if (PHONE || exited || offline || state?.phone?.available !== true || state?.news?.phone !== false || view === 'phone') return '';
    return `<div class="news-pill" role="status"><span class="np-ico" aria-hidden="true">${icon('phone')}<i class="np-spark s1"></i><i class="np-spark s2"></i><i class="np-spark s3"></i></span><span class="np-text"><b>New</b>Use the editor on your phone: scan a QR code and edit from the couch.</span>${button('Try it','newsTry','small-btn primary')}<button type="button" class="np-x" data-action="newsClose" aria-label="Close">${icon('x')}</button></div>`;
  }
  // 0.6.3, the owner: "all the new pop up it flashes like 2 times". The page draws itself again whenever the state changes
  // (often twice in the first second), and every popup started its entrance again. Now each popup remembers when it first
  // showed (popVar: --pop, a negative delay), so a redraw lets the entrance go on where it was, or stay finished.
  const pops = {};
  function popVar(slot, id = 1) {
    const p = pops[slot];
    if (!p || p.id !== id) pops[slot] = {id,at:Date.now()};
    const s = Math.min(60, Math.max(0, (Date.now() - pops[slot].at) / 1000));
    return `--pop:-${s.toFixed(2)}s`;
  }
  const popOff = slot => { delete pops[slot]; return ''; };
  // What's new after an update: a popup with short notes, grouped by version, until closed (the engine remembers it).
  let wnClosed = false;
  function whatsNewView() {
    const w = state?.whatsNew || (MOCK && new URLSearchParams(location.search).has('wn') ? {version:'0.4.4',notes:[{v:'0.4.4',items:[{tag:'Fixed',text:'After a PS5 system update, the editor tells you so and gives a "Change PS5" button to pair again.'},{tag:'New',text:'A What’s new window after each update.'}]},{v:'0.4.2',items:[{tag:'New',text:'Garage planner (Trial).'}]}]} : null);   // demo: ?mock=1&wn=1
    if (!w || wnClosed || PHONE || exited || offline || running() || !Array.isArray(w.notes) || !w.notes.length) return popOff('wn');
    const pv = popVar('wn');
    const tagCls = tg => tg === 'New' ? 'new' : tg === 'Fixed' ? 'fix' : 'imp';
    const groups = w.notes.map(n=>`<div class="wn-ver"><div class="wn-vtag">v${esc(n.v)}</div><ul>${(n.items || []).map(i=>`<li><span class="wn-tag ${tagCls(i.tag)}">${esc(i.tag)}</span><span>${esc(i.text)}</span></li>`).join('')}</ul></div>`).join('');
    return `<div class="wn-scrim" data-action="wnClose" style="${pv}"></div><section class="wn-card" style="${pv}" role="dialog" aria-modal="true" aria-labelledby="wn-title"><button type="button" class="wn-x" data-action="wnClose" aria-label="Close">${icon('x')}</button><div class="wn-glow" aria-hidden="true"></div><div class="wn-eyebrow">✦ Updated to v${esc(w.version)}</div><h2 id="wn-title">What's new</h2><div class="wn-body">${groups}</div><div class="actions">${button('Got it','wnClose','primary')}</div></section>`;
  }
  async function whatsNewSeen() {
    wnClosed = true; render();
    if (MOCK) return;
    try { await request('news_seen',{id:'whatsnew'}); } catch { /* shown again next start: harmless */ }
  }
  async function newsSeen() {
    state.news = {...(state.news || {}),phone:true}; render();
    if (MOCK) return;
    try { const next = await request('news_seen',{id:'phone'}); if (next && typeof next.paired === 'boolean') acceptState(next); } catch { /* shown again next time: harmless */ }
  }
  // 0.6.3: Join our Discord, once per PC. The owner, 2026-12-05: "for new people ... please join Discord ... only one time
  // ... animated, very nice, attractive ... to get help, to fix bugs, and more things are coming". It waits for What's new,
  // never shows during a task or over another screen; Join or Maybe later and the engine remembers it (state.news.discord).
  let dcwClosed = false;
  function discordWelcome() {
    const demo = MOCK && new URLSearchParams(location.search).has('dcw');        // demo: ?mock=1&dcw=1
    if (dcwClosed || PHONE || exited || offline || !state || running() || view) return popOff('dcw');
    if (!demo && state.news?.discord !== false) return popOff('dcw');
    if (state.whatsNew && !wnClosed) return popOff('dcw');
    const pv = popVar('dcw');
    const pts = [['🛟','dcwHelp','dcwHelpD'],['🐞','dcwBugs','dcwBugsD'],['🚀','dcwSoon','dcwSoonD'],['🎮','dcwSaves','dcwSavesD']];
    const logo = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DC_PATH}"/></svg>`;
    const stars = [1,2,3,4,5,6,7,8].map(n=>`<i class="dcw-star s${n}"></i>`).join('');
    return `<div class="dcw-scrim" data-action="dcwLater" style="${pv}"></div><section class="dcw-card" style="${pv}" role="dialog" aria-modal="true" aria-labelledby="dcw-title"><button type="button" class="dcw-x" data-action="dcwLater" aria-label="${esc(t('dcwLater'))}">${icon('x')}</button><div class="dcw-sky" aria-hidden="true">${stars}</div><div class="dcw-hero" aria-hidden="true"><span class="dcw-ring r1"></span><span class="dcw-ring r2"></span><span class="dcw-ring r3"></span><span class="dcw-logo">${logo}</span></div><div class="dcw-eyebrow">✦ ${esc(t('dcwEyebrow'))}</div><h2 id="dcw-title">${esc(t('dcwTitle'))}</h2><p class="dcw-lead"><span class="dcw-live"></span>${esc(t('dcwLead'))}</p><ul class="dcw-list">${pts.map(([e,a,b],i)=>`<li style="--i:${i}"><span class="dcw-ico" aria-hidden="true">${e}</span><span><b>${esc(t(a))}</b><small>${esc(t(b))}</small></span></li>`).join('')}</ul><button type="button" class="dcw-join" data-action="dcwJoin"><span class="dcw-shine"></span>${logo}<span>${esc(t('dcwJoin'))}</span><svg class="dcw-go" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button><button type="button" class="dcw-later" data-action="dcwLater">${esc(t('dcwLater'))}</button><p class="dcw-once">${esc(t('dcwOnce'))}</p></section>`;
  }
  async function dcwSeen(join) {
    dcwClosed = true;
    if (state) state.news = {...(state.news || {}),discord:true};
    render();
    if (join) await openDiscord();
    if (MOCK) return;
    try { await request('news_seen',{id:'discord'}); } catch { /* shown again next start: harmless */ }
  }
  // 0.6.3 (owner copy): new members. The owner, 2026-12-05: "make me on my tool notification when someone joined, like it
  // pops up like ring ... and the count was joining every day". The engine asks the server every minute (engine/members.py);
  // here a bell rings and a popup shows who joined, and a menu card shows today's count and the last 7 days.
  let mbRung = 0, mbPop = null, mbOpen = false, mbFresh = new Set();
  const mbAgo = at => { const s = Math.max(0, Math.round(Date.now() / 1000 - at)); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
  const mbDay = d => { const x = new Date(`${d}T12:00:00`); return isNaN(x) ? String(d) : x.toLocaleDateString('en-GB',{weekday:'short'}); };
  function membersRing() {      // a bright bell, four notes up (C6 E6 G6 C7) with a soft overtone: "someone joined"
    unlockAudio();
    if (!audio) return;
    try {
      const now = audio.currentTime;
      for (const [f,d] of [[1046.5,0],[1318.5,.11],[1568,.22],[2093,.33]]) for (const [mul,vol,type] of [[1,.1,'sine'],[2,.025,'triangle']]) {
        const o = audio.createOscillator(), g = audio.createGain();
        o.type = type; o.frequency.value = f * mul;
        g.gain.setValueAtTime(0.0001,now + d); g.gain.exponentialRampToValueAtTime(vol,now + d + .015); g.gain.exponentialRampToValueAtTime(0.0001,now + d + .9);
        o.connect(g); g.connect(audio.destination); o.start(now + d); o.stop(now + d + .95);
      }
    } catch { /* sound is optional */ }
  }
  function membersNews(next) {  // from acceptState: ring and pop up once for accounts newer than the last ring
    const mb = next?.members;
    if (!mb?.on || !(mb.newCount > 0) || !(mb.newTop > mbRung)) return;
    const fresh = (mb.new || []).filter(m=>m.id > mbRung);
    mbRung = mb.newTop;
    if (!fresh.length) return;
    mbPop = {list:fresh,at:Date.now(),until:Date.now() + 30000};
    membersRing();
  }
  function mbTick() { if (mbPop && Date.now() > mbPop.until) { mbPop = null; render(); } }
  function membersCard() {
    const mb = state?.members;
    if (!mb?.on || PHONE) return '';
    const days = mb.days || [], max = Math.max(1, ...days.map(d=>d.n));
    const bars = days.map((d,i)=>`<i class="${i === days.length - 1 ? 'today' : ''}" style="--h:${Math.max(8, Math.round(d.n / max * 100))}%"></i>`).join('');
    return `<button type="button" class="mb-card${mb.newCount ? ' has-new' : ''}" id="nav-members" data-action="mbOpen" title="New members: who joined, and how many per day"><span class="mb-ico">${icon('users')}${mb.newCount ? `<b class="mb-badge" style="${popVar('mbBadge', mb.newCount)}">${mb.newCount > 99 ? '99+' : mb.newCount}</b>` : popOff('mbBadge')}</span><span class="mb-text"><b>${mb.today} joined today</b><i>${mb.total} members · last 7 days</i></span><span class="mb-bars" aria-hidden="true">${bars}</span></button>`;
  }
  function membersView() {
    const mb = state?.members;
    if (!mbOpen || !mb?.on || PHONE) return popOff('mb');
    const days = mb.days || [], max = Math.max(1, ...days.map(d=>d.n)), week = days.reduce((a,d)=>a + d.n, 0), pv = popVar('mb');
    const chart = days.map((d,i)=>`<div class="mb-col${i === days.length - 1 ? ' today' : ''}" style="--i:${i}"><span class="mb-n">${d.n}</span><span class="mb-bar" style="--h:${Math.max(4, Math.round(d.n / max * 100))}%"></span><span class="mb-d">${esc(i === days.length - 1 ? 'Today' : mbDay(d.d))}</span></div>`).join('');
    const list = (mb.latest || []).map(m=>`<li class="${mbFresh.has(m.id) ? 'fresh' : ''}"><span class="mb-av" aria-hidden="true">${esc(String(m.name || '?').slice(0,1).toUpperCase())}</span><span class="mb-nm">${esc(m.name)}</span>${mbFresh.has(m.id) ? '<span class="mb-new">NEW</span>' : ''}<span class="mb-at">${esc(mbAgo(m.at))}</span></li>`).join('');
    return `<div class="wn-scrim" data-action="mbClose" style="${pv}"></div><section class="wn-card mb-panel" style="${pv}" role="dialog" aria-modal="true" aria-labelledby="mb-title"><button type="button" class="wn-x" data-action="mbClose" aria-label="Close">${icon('x')}</button><div class="wn-glow" aria-hidden="true"></div><div class="wn-eyebrow">✦ Only in your copy</div><h2 id="mb-title">New members</h2><div class="mb-big"><b>${mb.today}</b><span>joined today</span></div><div class="mb-stats"><span><b>${week}</b> in 7 days</span><span><b>${mb.total}</b> members in all</span></div><div class="mb-chart">${chart}</div><div class="mb-sub">Newest</div><ul class="mb-list">${list || '<li class="muted">No new accounts in the last 7 days.</li>'}</ul><div class="actions">${button('Close','mbClose','primary')}</div></section>`;
  }
  function membersPop() {
    if (!mbPop || PHONE || mbOpen) return popOff('mbPop');
    const l = mbPop.list, names = l.slice(-3).reverse().map(m=>m.name), more = l.length - names.length, mb = state?.members || {};
    const conf = [1,2,3,4,5,6].map(n=>`<i class="mb-conf c${n}"></i>`).join('');
    return `<aside class="mb-pop" style="${popVar('mbPop', mbPop.at)}" role="status" aria-live="polite"><span class="mb-pop-ico" aria-hidden="true">${icon('users')}<i class="mb-wave w1"></i><i class="mb-wave w2"></i></span><span class="mb-confs" aria-hidden="true">${conf}</span><div class="mb-pop-text"><b>${l.length === 1 ? 'New member joined!' : `${l.length} new members joined!`}</b><span>${esc(names.join(', '))}${more > 0 ? ` +${more} more` : ''}</span><small>${mb.today ?? 0} today · ${mb.total ?? 0} in all</small></div><button type="button" class="small-btn primary" data-action="mbOpen">See</button><button type="button" class="np-x" data-action="mbPopClose" aria-label="Close">${icon('x')}</button></aside>`;
  }
  async function membersSeen() {
    const top = state?.members?.newTop;
    if (MOCK || typeof top !== 'number') return;
    try { const next = await request('members_seen',{id:top}); if (next && typeof next.paired === 'boolean') acceptState(next); } catch { /* asked again next time it opens */ }
  }
  // the AstraXO mark (the sidebar's brand and the phone bar): the page's one image besides picBox
  const brandMark = cls => `<svg class="${cls}" viewBox="0 0 128 128" aria-hidden="true"><image href="astraxo-mark.png" width="128" height="128"/></svg>`;
  // Phone: a slim bar on top (menu, AstraXO, the PS5 user) and the step in one line; the sidebar becomes the slide-in menu.
  function phoneBar(step) {
    const u = state?.user, names = t('steps') || [], name = names[step] || '';
    const dots = names.map((n,i)=>`<i class="${i === step ? 'on' : i < step ? 'done' : ''}"></i>`).join('');
    const who = u ? `<button type="button" class="pb-user" data-action="openView" data-view="accounts" ${blocked() ? 'disabled' : ''}><span class="acct-avatar" aria-hidden="true">${esc(String(u.name || '?').slice(0,1).toUpperCase())}</span><span class="pb-name">${esc(u.name)}</span></button>` : '';
    return `<header class="phone-bar"><button type="button" class="pb-menu" data-action="phoneMenu" aria-label="Menu" aria-expanded="${menuOpen}">${icon('menu')}</button><div class="pb-brand">${brandMark('pb-logo')}<span class="wordmark" aria-label="AstraXO"><span class="wm-a">Astra</span><span class="wm-xo">XO</span></span></div>${who}</header>${state && !view ? `<div class="pb-steps"><span class="pb-step"><b>0${step + 1}</b>${esc(name)}</span><span class="pb-dots" aria-hidden="true">${dots}</span></div>` : ''}`;
  }
  const xoSteps = () => [t('xoStepSaves'), t('steps')[2], t('xbWrite')];   // the Xbox edition's steps 1-3 (no Connect)
  function stepsNav(step) {
    if (xboxOnly()) { const cur = Math.max(1, step), icons = ['folder','edit','upload'];
      return `<nav class="side-group" aria-label="${esc(t('workflow'))}"><div class="side-title">${esc(t('workflow'))}</div><ol class="steps">${xoSteps().map((name,k)=>{ const i = k + 1; return `<li class="step ${i === cur ? 'active' : i < cur ? 'done' : ''}${canGo(i,step) ? ' go' : ''}" ${i === cur ? 'aria-current="step"' : ''} ${canGo(i,step) ? `data-action="goStep" data-step="${i}" role="button" tabindex="0" title="${esc(i === 3 ? t('xoGoWrite') : GO_TITLE[i])}"` : ''}>${icon(i < cur ? 'check' : icons[k])}<span class="step-name">${esc(name)}</span><span class="step-num">0${k+1}</span></li>`; }).join('')}</ol></nav>`; }
    const icons = ['plug','download','edit','upload'];
    return `<nav class="side-group" aria-label="${esc(t('workflow'))}"><div class="side-title">${esc(t('workflow'))}</div><ol class="steps">${t('steps').map((name,i)=>`<li class="step ${i === step ? 'active' : i < step ? 'done' : ''}${canGo(i,step) ? ' go' : ''}" ${i === step ? 'aria-current="step"' : ''} ${canGo(i,step) ? `data-action="goStep" data-step="${i}" role="button" tabindex="0" title="${esc(GO_TITLE[i])}"` : ''}>${icon(i < step ? 'check' : icons[i])}<span class="step-name">${esc(name)}</span><span class="step-num">0${i+1}</span></li>`).join('')}</ol></nav>`;
  }
  function consoleCard() {
    const c = state?.console;
    if (xboxOnly()) return xoCard();
    if (!c) return`<div class="side-group"><div class="side-title">${esc(t('device'))}</div><div class="side-card"><span class="muted small">No PS5 selected yet</span></div></div>`;
    if (xbox()) { const x = state.xbox || {}, off = pending || running();
      return `<div class="side-group"><div class="side-title">${esc(t('device'))}</div><div class="side-card xbox-side"><div class="console-row">${icon('console')}<div><strong>${esc(t('xbTitle'))}</strong><small>${esc(tv('xbSaves',{n:money(x.slots || 0)}))}</small></div></div><span class="chip"><em class="trial-chip">${esc(t('trialTag'))}</em></span>${button(t('xbReread'),'xbox_open','small-btn ghost',off,'id="xbox-reread"')}${x.canRestore ? button(t('xbRestore'),'restore','small-btn ghost',off,'id="xbox-restore-side"') : ''}${button('Change PS5','changeConsole','small-btn ghost',off)}</div></div>`; }
    return `<div class="side-group"><div class="side-title">${esc(t('device'))}</div><div class="side-card"><div class="console-row">${icon('console')}<div><strong>${esc(c.name)}</strong><small class="mono">${esc(c.host)}</small></div></div><span class="chip ${state.paired ? 'ok' : ''}"><span class="dot"></span>${esc(state.paired ? t('paired') : t('unpaired'))}</span>${button('Change PS5','changeConsole','small-btn ghost',pending || running())}</div></div>`;
  }
  function garlicCard() {
    // the key's state only: getting a key happens in the key card on the page (keyCard)
    const g = state?.garlic;
    if (!g || xbox()) return '';
    const chip = PHONE && g.hasKey ? `<span class="chip ok">${icon('key')}${esc(t('keyReady'))}</span>` : g.login?.status === 'pending' && !g.login.approved ? `<span class="chip warn"><span class="dot"></span>${esc(t('keyWaiting'))}</span>`
      : g.hasKey ? `<span class="chip ok">${icon('key')}${esc(t('keyReady'))}</span>` : `<span class="chip warn">${icon('key')}${esc(t('keyMissing'))}</span>`;
    const change = g.hasKey && !PHONE && !['wait','error'].includes(keyMode()) ? `${button(t('keyChange'),'garlicLogin','small-btn ghost',pending || offline || running(),'id="key-change"')}<small class="muted key-change-hint">${esc(t('keyChangeHint'))}</small>` : '';
    return `<div class="side-group"><div class="side-title">GarlicSaves</div><div class="side-card">${chip}${change}</div></div>`;
  }
  // User account: who is being edited, and one button to switch (works on every step, also after Prepare).
  // 0.6.4, the owner: "why am I getting double account like that on same user". One PSN account can have saves of both
  // GTA VI versions (NA / EU and AU / NZ): one entry each. Such entries name their version, and only the entry that is
  // open counts as open (the other one can be opened).
  const accOpen = a => !!a && !a.noSave && (state?.entryId != null ? a.entryId === state.entryId : a.owner === state?.user?.id);
  const accVer = a => !a || a.noSave || !(state?.accounts || []).some(b=>b !== a && !b.noSave && b.owner === a.owner) ? '' : String(a.region || a.title || '');
  const accSaved = (a, day) => (accVer(a) ? accVer(a) + ' · ' : '') + (a?.saved ? 'GTA VI saved ' + gameTime(a.saved, day) : 'GTA VI save');   // 2026-12-12: the PS5's clock
  function accountCard() {
    if (!state?.console || !state.paired || xbox()) return '';
    const u = state.user, cur = (state.accounts || []).find(accOpen);
    const off = pending || running() || exited || offline;
    const body = u ? `<div class="console-row"><span class="acct-avatar" aria-hidden="true">${esc(String(u.name || '?').slice(0,1).toUpperCase())}</span><div><strong>${esc(u.name)}</strong><small>${esc(cur ? accSaved(cur, true) : 'GTA VI save')}</small></div></div>${state.readyToUpload ? '<span class="chip warn"><span class="dot"></span>Not uploaded yet</span>' : ''}` : `<span class="muted small">${esc(t('abNone'))}</span>`;
    return `<div class="side-group"><div class="side-title">${esc(t('abTitle'))}</div><div class="side-card acct-card${u ? '' : ' none'}">${body}${button(u ? t('abSwitch') : t('chooseAccount'),'openView','small-btn acct-btn',off,'data-view="accounts" id="switch-account"')}</div></div>`;
  }
  // 0.6.3, the owner: "if someone want to switch account its not visible for him at all ... and better fonts!" A bar on top
  // of every step page: whose PSN account is open (or that none is), and one big Switch account / Choose account button.
  function acctBar() {
    if (PHONE || view || exited || !state?.console || !state.paired || xbox() || xboxOnly()) return '';
    const u = state.user, cur = (state.accounts || []).find(accOpen), off = pending || running() || offline;
    const saved = cur?.saved || accVer(cur) ? ` <i>· ${esc(accSaved(cur, true))}</i>` : '';
    const who = u ? `<span class="ab-avatar" aria-hidden="true">${esc(String(u.name || '?').slice(0,1).toUpperCase())}</span><span class="ab-text"><small>${esc(tv('abPsn',{ps5:state.console.name || 'PS5'}))}</small><b>${esc(u.name)}${saved}</b></span>`
      : `<span class="ab-avatar" aria-hidden="true">${icon('user')}</span><span class="ab-text"><small>${esc(tv('abPsn',{ps5:state.console.name || 'PS5'}))}</small><b>${esc(t('abNone'))}</b></span>`;
    return `<div class="acct-bar${u ? '' : ' none'}" role="region" aria-label="${esc(t('abTitle'))}">${who}<button type="button" class="ab-switch" data-action="openView" data-view="accounts" id="switch-account-top" ${off ? 'disabled' : ''}>${icon('swap')}<span>${esc(u ? t('abSwitch') : t('chooseAccount'))}</span></button></div>`;
  }
  function accountsView() {
    const accs = state.accounts || [], cur = state.user?.id, ps5 = state.console?.name || 'the PS5', off = blocked();
    const prepared = state.readyToUpload && state.user ? `<div class="banner" role="note"><span><strong>${esc(state.user.name)}’s changes are not uploaded yet.</strong>Opening another account drops them. Nothing was sent to the PS5, and you can prepare them again any time.</span></div>` : '';
    const card = a => {
      const isCur = accOpen(a);
      const sub = a.noSave ? (a.new ? 'New user' : 'On this PS5')+' · no GTA VI save yet' : a.downloaded === false ? (accVer(a) ? accVer(a) + ' · ' : '') + 'Not on this PC yet · downloads only this account' : accSaved(a);
      const tag = isCur ? '<span class="tag ok">Open now</span>' : a.noSave ? '<span class="tag warn">No save</span>' : a.new ? '<span class="tag">New user</span>' : '';
      const main = `<button type="button" class="acct-main" data-action="switchTo" data-entry="${esc(a.entryId ?? '')}" ${a.noSave || isCur || off ? 'disabled' : ''}><span class="acct-avatar" aria-hidden="true">${esc(String(a.name || '?').slice(0,1).toUpperCase())}</span><span class="acct-text"><strong>${esc(a.name)}</strong><small>${esc(sub)}</small></span>${tag}${isCur || a.noSave ? '' : `<span class="acct-go" aria-hidden="true">${a.downloaded === false ? 'Download →' : 'Open →'}</span>`}</button>`;
      const remove = isCur || (a.owner === cur && !a.noSave) ? '' : `<button type="button" class="acct-x" data-action="forgetUser" data-owner="${esc(a.owner)}" data-name="${esc(a.name)}" title="Remove from this list (deleted on the PS5)" aria-label="Remove ${esc(a.name)} from this list" ${pending || offline || exited || running() ? 'disabled' : ''}>${icon('x')}</button>`;
      return `<div class="acct ${isCur ? 'current' : ''} ${a.noSave ? 'nosave' : ''}">${main}${remove}</div>`;
    };
    const tools = `<div class="acct-tools"><p><strong>Deleted or added users on the PS5?</strong><small>Refresh from PS5 reads its user list again: when asked, hold the PS5 power button about 1 second, then let go; the PS5 restarts after. Or press ✕ to take a deleted user off this list.</small></p>${button('↻ Refresh from PS5','refresh_users','small-btn',off || !state.paired || needKey())}</div>`;
    const list = accs.length ? `<div class="acct-list">${accs.map(card).join('')}</div><p class="muted small">${accs.length} ${accs.length === 1 ? 'account' : 'accounts'} on ${esc(ps5)} (from your last download or refresh).</p>` : emptyState('user','No accounts yet',`Download or refresh from ${ps5} to see its users.`);
    const fresh = `<div class="instruction acct-new acct-hero"><i class="acct-ring" aria-hidden="true"></i><strong>${icon('download')}New user, or not in the list?</strong><span>On the PS5: sign in as the new user, open GTA VI and save once, then go back to the PS5 home screen. Press Download from PS5 and choose their account.</span><div class="actions">${button('Download from PS5','download','primary',off || needKey())}</div></div>`;
    return `<header class="card-head"><div class="eyebrow">${esc(t('step'))} 02 / 04 · User account</div><h1 id="screen-title" tabindex="-1">Switch account</h1><p>Pick whose GTA VI save to edit on ${esc(ps5)}.</p></header><div class="card-body"><div class="actions toolbar">${button('← Back','closeView','ghost back-btn')}</div>${prepared}${fresh}${list}${tools}</div>`;   // 2026-12-05, the owner: the new-user download box comes first
  }
  function preparedNote() {
    if (xboxOnly()) return editAgain && state.readyToUpload ? `<div class="banner info prepared-note" role="status"><span>${esc(t('xoPrepared'))}</span>${button(t('xoGoWrite') + ' →','toUpload','small-btn',blocked())}</div>` : '';   // 2026-12-15: Write to Xbox, not upload
    return editAgain && state.readyToUpload ?`<div class="banner info prepared-note" role="status"><span><strong>Changes for ${esc(state.user?.name || 'this account')} are prepared.</strong>Change amounts and press Prepare changes again, or upload what is prepared.</span>${button('Go to upload →','toUpload','small-btn',blocked())}</div>` : '';
  }
  // 0.6.4, the owner: "many texts and not very clear here? when someone is swapping ... he will get confused". The swap
  // sentence above the list is gone: each save's card says what replaces it and where to open it in the game, in short.
  function uploadWho() {
    const u = state.user;
    return u ? `<div class="who-line">${icon('user')}<span>Uploading <strong>${esc(u.name)}</strong>’s save to ${esc(state.console?.name || 'the PS5')}</span>${button('Switch account','openView','small-btn ghost',blocked(),'data-view="accounts"')}</div>${preparedList()}` : '';
  }
  // 2026-12-04 (a user's idea on Discord): one upload already sends every prepared save of this account; the page now shows
  // them and offers to change another save too, so nobody pairs again just to send a second save.
  // 0.6.0 had an "In the game: Load Game → ..." box on each save's card (Upload page and Upload complete). 2026-12-12 the
  // owner, with a screenshot of it: "remove this no need to always show it here". Gone (gameWhere, .game-where, gwIn,
  // gwLoadWord, gwContWord, gwNot); the save lists already show each save's time as the game's Load menu does.
  // 0.6.10 (the owner: "always warn them about the autosave ... say to switch it to the normal one"): the game writes the
  // Autosave again while you play, and Continue / Load Game pick different saves, so edits to it look lost. A warning
  // under the save picker, with one click to the newest normal save of the same account.
  const isAutosave = isAuto;
  function autoWarn(s) {
    if (xbox()) return xoStartWarn(s);
    if (!isAutosave(s)) return '';
    const other = latest((state?.slots || []).filter(x=>!x.locked && !isAutosave(x)));
    const L = other ? saveLabel(other.file) : null;
    const name = other ? (L.name || other.subtitle || slotLabel(other.file)) : '';
    return `<div class="banner warn autosave-warn" role="alert">${icon('alert')}<span><strong>${esc(t('autoWarnTitle'))}</strong> ${esc(t('autoWarnBody'))}</span>${other ? `<button class="btn" data-action="pickSlot" data-value="${esc(other.file)}">${esc(tv('autoWarnSwitch',{name}))}</button>` : `<em class="muted small">${esc(t(xbox() ? 'xoAutoNone' : 'autoWarnNone'))}</em>`}</div>`;
  }
  function xoStartWarn(s) {
    const st = xoStart();
    if (!s || !st || st.file === s.file) return '';
    const L = saveLabel(st.file), name = L.name || st.subtitle || slotLabel(st.file), meta = slotMeta(st);
    return `<div class="banner warn autosave-warn" role="alert">${icon('alert')}<span><strong>${esc(t('xoNotStartTitle'))}</strong> ${esc(tv('xoNotStartBody',{name:meta ? `${name} (${meta})` : name}))}</span><button class="btn" data-action="pickSlot" data-value="${esc(st.file)}">${esc(tv('autoWarnSwitch',{name}))}</button></div>`;
  }
  // 2026-12-12 (a known cause of "my edit is gone"): PS Plus auto-sync can put an older copy of the save back. One line
  // under the list of saves that go up, and under the list on Upload complete
  const syncTip = () => `<p class="gw-sync" role="note">${icon('info')}<span>${esc(t('gwSync'))}</span></p>`;
  // 2026-12-12 (audit: "the page never says how to wear a saved outfit"): an outfit saved into a wardrobe place (an outfit of
  // the game's list, or one made in Create) is not worn when the save loads, the character wears what was worn. In the game
  // it is picked at a wardrobe. placeNum: a place's number as My wardrobe shows it (the list's; else the Outfit editor's own
  // list of the places; 0: not known)
  function placeNum(n, slot) {
    const N = catGet('outfits', n)?.named;
    if (N?.slots?.length) return placeNo(N, N.slots.find(x=>x.slot === slot));
    const c = (aux.oedit?.data?.characters || [])[n];
    return Array.isArray(c?.slots) ? c.slots.filter(x=>x.listed !== false).findIndex(x=>x.slot === slot) + 1 : 0;
  }
  // the numbers of the places that get a new outfit in this edit (null: none; []: some whose number is not known)
  function wearPlaces(n) {
    const N = catGet('outfits', n)?.named, slots = [...(N ? namedPlan(n, N).keys() : []), ...[...basket.oedit[n]].filter(([, x])=>x.kits.length).map(([s])=>s)];
    if (!slots.length) return null;
    const k = [...new Set(slots.map(s=>placeNum(n, s)))];
    return k.includes(0) ? [] : k.sort((a, b)=>a - b);
  }
  const wearText = list => list.length === 1 ? tv('wearOne',{n:list[0]}) : list.length ? tv('wearMany',{list:list.join(', ')}) : t('wearAny');
  const wearLine = (n, list, tag = 'p', cls = 'wear-how') => `<${tag} class="${cls}">${icon('shirt')}<span><b>${esc(WHO[n] || '')}</b> · ${esc(wearText(list))}</span></${tag}>`;
  // the Upload pages: what the Prepare this page posted put into the wardrobe of a save (wearSent when it is posted, the
  // picks cannot change while it runs; wearPrep once its job ended done, with the save's changes then, so a later Save Swap
  // or fix of that save drops it), or one general line when a save's changes put outfits in and that is not known here (the
  // page was opened again since)
  let wearPrep = new Map(), wearSent = null;
  const wearKey = (user, file) => `${user || ''}|${file}`, wearSig = s => JSON.stringify([s?.editedAt ?? null, s?.changes || []]);
  const outfitIn = s => (s.changes || []).some(c=>c && (c.kind === 'outfit_editor' || (c.kind === 'named' && Number(c.to) > Number(c.from))));
  function wearSend(body, result) {
    const job = result?.job && typeof result.job === 'object' ? result.job.id : result?.job;
    wearSent = body?.slot && body.slot !== LIB ? {job:job ?? null, file:body.slot, user:state?.user?.id, list:[0, 1].map(n=>[n, wearPlaces(n)]).filter(([, p])=>p)} : null;
  }
  function wearKeep(next) {
    const s = (next.slots || []).find(x=>x.file === wearSent.file), key = wearKey(next.user?.id ?? wearSent.user, wearSent.file);
    if (s?.modified && wearSent.list.length) wearPrep.set(key, {sig:wearSig(s), list:wearSent.list}); else wearPrep.delete(key);
  }
  function wearDone(s) {
    const snap = wearPrep.get(wearKey(state?.user?.id, s.file));
    if (snap && snap.sig === wearSig(s)) return snap.list.map(([n, list])=>wearLine(n, list)).join('');
    return outfitIn(s) ? `<p class="wear-how">${icon('shirt')}<span>${esc(t('wearAny'))}</span></p>` : '';
  }
  // 0.6.2 (the owner: "how can I know which car is added, I have no idea! It should automatically remove it"): cars the save
  // already had (or picked twice) were left out by the engine and the rest went in; it names them (slot.skipped)
  const skippedLine = s => Array.isArray(s.skipped) && s.skipped.length ? `<p class="muted small cars-skipped" role="note">${icon('info')}<span>${esc(tv('carsSkipped',{names:s.skipped.slice(0, 40).map(String).join(', ')}))}</span></p>` : '';
  function preparedList() {
    const mods = (state.slots || []).filter(s=>s.modified);
    if (!mods.length || !state.readyToUpload) return '';
    const row = s=>{ const L = saveLabel(s.file), n = (s.changes || []).length, sw = s.swappedFrom;
      const swapTo = sw ? `<p class="swap-upload">${icon('refresh')}<span>Replaced by <b>“${esc(sw.subtitle || slotLabel(sw.file))}”</b> from ${esc(sw.user || 'another user')}</span></p>` : '';
      return `<li><span>${icon('save')}<b>${esc(L.name || s.subtitle || slotLabel(s.file))}</b><small>${esc(L.name ? (s.subtitle || slotLabel(s.file)) : slotLabel(s.file))}</small></span><span class="mono">${sw ? 'Swapped' : n ? `${money(n)} ${n === 1 ? 'change' : 'changes'}` : 'Changed'}</span>${swapTo}${wearDone(s)}${skippedLine(s)}</li>`; };
    return `<div class="prepared-saves"><div class="ps-head"><strong>${mods.length === 1 ? '1 save goes up' : `${money(mods.length)} saves go up together`}</strong>${button('+ Change another save too','editAgain','small-btn ghost',blocked(),`title="${esc(`Another save of ${state.user?.name || 'this user'} goes up in the same upload, no new pairing`)}"`)}</div><ul>${mods.map(row).join('')}</ul>${syncTip()}</div>`;
  }
  // The step shown as current: Switch account belongs to Download, Back to edit to Edit save.
  function shownStep() {
    const s = stepOf(state);
    if (running() || activeError()) return s;
    if (view === 'accounts') return 1;
    if (editAgain && state.readyToUpload) return 2;
    return s;
  }
  // Steps you can jump to: Download (switch account / download again), Edit save, Upload.
  const GO_TITLE = ['', 'Switch account or download again', 'Back to editing', 'Go to upload'];
  function canGo(i, step) {
    if (i === step || !state || exited || offline || pending || running()) return false;
    if (i === 1) return !!(state.console && state.paired) && !xbox();
    if (i === 2) return !!state.hasSession;
    if (i === 3) return !!state.readyToUpload;
    return false;
  }
  function goStep(i) {
    if (!canGo(i, shownStep())) return;
    openDd = ''; pickConsole = false;
    if (i === 1) view = 'accounts';
    else { view = ''; editAgain = i === 2 && !!state.readyToUpload; }
    render();
    document.getElementById('screen-title')?.focus({preventScroll:true});
  }
  function progressHead(step) {
    if (xboxOnly()) { const names = xoSteps(), cur = Math.max(1, step);   // the Xbox edition: 3 steps, no online chip (nothing goes online)
      return `<section class="stepper"><div class="stepper-top" aria-hidden="true"><div><div class="stepper-eyebrow">${esc(t('step'))} ${cur} / 3</div><div class="stepper-name">${esc(names[cur - 1])}</div></div></div><div class="segments" aria-hidden="true">${names.map((n,k)=>`<span class="seg ${k + 1 < cur ? 'done' : k + 1 === cur ? 'active' : ''}"></span>`).join('')}</div>${coach()}</section>`; }
    const names = t('steps'), ok = state?.network?.ok === true;
    return `<section class="stepper"><div class="stepper-top" aria-hidden="true"><div><div class="stepper-eyebrow">${esc(t('step'))} ${step+1} / 4</div><div class="stepper-name">${esc(names[step])}</div></div><span class="chip ${ok ? 'ok' : ''}"><span class="dot"></span>${ok ? 'Online' : 'Offline'}</span></div><div class="segments" aria-hidden="true">${names.map((n,i)=>`<span class="seg ${i < step ? 'done' : i === step ? 'active' : ''}"></span>`).join('')}</div>${coach()}</section>`;
  }
  function subnetWarning(step) {
    return subnetMismatch() && [0,1,3].includes(step) ? `<div class="banner subnet-warning" id="subnet-warning" role="alert"><span aria-hidden="true">⚠</span><p>${esc(t('subnetWarning'))}</p></div>` : '';
  }
  function connectView() {
    return heading(t('connectTitle'),t('connectDesc'),0)+`<div class="card-body"><div class="empty-visual radar">${ps5Art('idle')}</div><p class="muted small">${esc(searched && !consoles.length ? t('noConsoles') : t('searchHint'))}</p>${consoles.map((c,i)=>`<button type="button" class="btn device-option" data-action="console" data-index="${i}" ${pending || offline || running() ? 'disabled' : ''}><span>${esc(c.name)}<small class="mono">${esc(c.host)}</small></span><span>${esc(t('selectConsole'))} →</span></button>`).join('')}<div class="actions">${button(searched ? t('searchAgain') : t('search'),'discover','primary',pending || offline || running())}</div><details class="manual" id="manual"><summary>${esc(t('manual'))}</summary><form id="ip-form"><label class="screen-reader" for="ip">${esc(t('ip'))}</label><input class="text-input mono" id="ip" name="ip" placeholder="192.168.1.20" inputmode="decimal" autocomplete="off" required ${pending || offline || running() ? 'disabled' : ''}><button class="btn" type="submit" ${pending || offline || running() ? 'disabled' : ''}>${esc(t('selectConsole'))}</button></form><p id="ip-error" class="inline-error" role="alert"></p></details>${xboxCard()}</div>`;
  }
  // 2026-12-14 Trial: Xbox (VODKA emulator) saves on this PC, no PS5 (engine/xbox_saves.py); not on the phone (PC folders)
  function xboxCard() {
    const x = state?.xbox || {};
    if (PHONE || x.available === false) return '';
    return `<div class="instruction xbox-card" id="xbox-card"><strong>${icon('console')}${esc(t('xbTitle'))} <em class="trial-chip">${esc(t('trialTag'))}</em></strong><span>${esc(t(x.dataFound === false ? 'xbNotFound' : 'xbDesc'))}</span><div class="actions">${button(t('xbOpen'),'xbox_open','ghost',pending || offline || running(),'id="xbox-open"')}</div></div>`;
  }
  // 2026-12-14 the Xbox edition. Its start screen: the two folders the editor needs (VODKA's saves, the game's files), each
  // found or not, with Choose / Change (the system's folder dialog: POST /api/xbox_paths {pick}), and Search again. The engine
  // reads the saves by itself as soon as both are there (at start too), so this shows only when something is missing or the
  // reading failed. The folders' last two names come from POST /api/xbox_paths {look:true} (xoLook), never from the state.
  const xoWhere = () => xoUi.where || {};
  const XO_FROM = {env:'xoFromEnv',chosen:'xoFromChosen',vodka:'xoFromVodka',default:'xoFromDefault'};
  // review 2026-12-15: a game build the helper refused is "not supported" (not found is something else); a chosen folder that
  // is gone says so (VODKA's settings are used then); a chosen one can be taken back (Use VODKA's settings)
  function xoRow(what, ok, path, from, off, side = false) {
    const x = state?.xbox || {}, bad = what === 'game' && ok && x.gameOk === false, gone = what === 'game' ? x.gameGone : x.dataGone;
    const label = t(what === 'game' ? 'xoGameLabel' : 'xoSavesLabel'), pick = t(what === 'game' ? 'xoPickGame' : 'xoPickSaves');
    const line = bad ? t('xoGameVersion') : ok ? (path || '') : t('xoNotFound'), src = ok && XO_FROM[from] ? t(XO_FROM[from]) : '';
    const btn = ok && !bad ? button(t('xoChange'),'xoPick','link-btn xo-change',off,`data-what="${what}" aria-label="${esc(`${t('xoChange')}: ${label}`)}"`) : button(pick,'xoPick',side ? 'small-btn ghost' : 'small-btn primary',off,`data-what="${what}"`);
    const forget = !side && from === 'chosen' ? button(t('xoForget'),'xoForget','link-btn xo-forget',off,`data-what="${what}"`) : '';
    return `<div class="xo-row ${ok && !bad ? 'ok' : 'missing'}" id="xo-${side ? 'side-' : ''}${what}">${icon(ok && !bad ? 'check' : 'alert')}<span class="xo-text"><strong>${esc(label)}</strong>${line ? `<small class="${bad ? '' : 'mono'}">${esc(line)}</small>` : ''}${src ? `<small>${esc(src)}</small>` : ''}${gone && !side ? `<small class="xo-gone">${esc(t('xoChosenGone'))}</small>` : ''}${forget}</span>${btn}</div>`;
  }
  // why Read from Xbox refused last time, for the folders in use now (state.xbox.lastError; the engine keeps it)
  const xoLastError = () => { const e = state?.xbox?.lastError; return e?.code ? copy().errors[e.code] || e.detail || e.code : ''; };
  function xoStartView() {
    const x = state?.xbox || {}, w = xoWhere(), off = pending || offline || running(), savesOk = !!x.savesFound, gameOk = !!x.gameFound;
    const last = xoLastError(), ready = savesOk && gameOk && x.gameOk !== false && !last;
    const why = x.available === false ? t('xoWindows') : x.dataFound && !savesOk ? t('xoNoSaves') : !savesOk ? t('xoSavesHint') : !gameOk ? t('xoGameHint') : x.gameOk === false ? t('xoGameVersionHint') : last ? t('xoLastHint') : t('xoReadyDesc');
    return heading(t('xoStartTitle'),t(ready ? 'xoStartReady' : last && savesOk && gameOk ? 'xoStartBlocked' : 'xoStartMissing'),1)+`<div class="card-body"><div class="xo-paths">${xoRow('saves',savesOk,w.dataPath,x.dataFrom,off)}${xoRow('game',gameOk,w.gamePath,x.gameFrom,off)}</div>${xoUi.error ? `<p class="inline-error" id="xo-error" role="alert">${esc(xoUi.error)}</p>` : ''}${last ? `<div class="banner warn" id="xo-last" role="alert">${icon('alert')}<span>${esc(last)}</span></div>` : ''}<p class="muted small xo-why">${esc(why)}</p><div class="actions">${button(t('xoSearch'),'xoSearch','ghost',off,'id="xo-search"')}${ready ? button(t('xbOpen'),'xbox_open','primary',off,'id="xbox-open"') : ''}</div></div>`;
  }
  // the left column's Xbox card: the saves open (Read again, Put back my original) and the two folders with Change
  function xoCard() {
    const x = state?.xbox || {}, w = xoWhere(), off = pending || running() || offline, on = xbox() && state.hasSession;
    const sub = on ? tv('xbSaves',{n:money(x.slots || 0)}) : t('xoNoSession');
    return `<div class="side-group"><div class="side-title">${esc(t('device'))}</div><div class="side-card xbox-side" id="xo-card"><div class="console-row">${icon('console')}<div><strong>${esc(t('xbTitle'))}</strong><small>${esc(sub)}</small></div></div><span class="chip"><em class="trial-chip">${esc(t('trialTag'))}</em></span><div class="xo-side-paths">${xoRow('saves',!!x.savesFound,w.dataPath,x.dataFrom,off,true)}${xoRow('game',!!x.gameFound,w.gamePath,x.gameFrom,off,true)}</div>${on || x.ready ? button(t('xbReread'),'xbox_open','small-btn ghost',off,'id="xbox-reread"') : ''}${on && x.canRestore ? button(t('xbRestore'),'restore','small-btn ghost',off,'id="xbox-restore-side"') : ''}</div></div>`;
  }
  // POST /api/xbox_paths: {pick:'saves'|'game'} (the folder dialog), {} (Search again), {look:true} (the folders' names only)
  async function xoPaths(body) {
    if (pending || offline || exited || quitting || running()) return;
    if ((body.pick || body.forget) && xbox()) {   // a new folder reads the saves again: what is not written yet is dropped (as Read from Xbox again)
      if (state?.xbox?.written && !window.confirm(t('xbRereadAsk'))) return;
      if ((state?.readyToUpload || changeCount() > 0) && !window.confirm(t('xbDropAsk'))) return;
    }
    if (MOCK) { mockAction('xbox_paths', body); return; }
    pending = true; xoUi.error = ''; mutation++; render();
    if (body.pick) toast(t('xoPickOpen'));
    try {
      const r = await request('xbox_paths', body);
      if (r?.where) xoUi.where = r.where;
      if (r?.envWins?.length) toast(t('xoEnvWins'));   // kept, but GSE_XBOX_DATA / GSE_XBOX_GAME names the folder in use
      if (view === 'health' && r && !r.cancelled) void Promise.resolve().then(()=>loadAux('health'));
      await readState();
    } catch (error) {
      const text = copy().errors[error.code] || error.detail || error.code || t('networkBad');
      if (xbox() || view) toast(text, 'error'); else xoUi.error = text;
    } finally { pending = false; render(); }
  }
  async function xoLook(next) {   // the folders' names when what the engine found changes (never in the demo)
    const x = next?.xbox || {}, sig = JSON.stringify([x.dataFound, x.gameFound, x.savesFound, x.dataFrom, x.gameFrom]);
    if (MOCK || !next?.xboxOnly || xoUi.loading || sig === xoUi.sig) return;
    xoUi.sig = sig; xoUi.loading = true;
    try { const r = await request('xbox_paths',{look:true}); if (r?.where) { xoUi.where = r.where; render(); } }
    catch { /* the rows say found / not found without the names; asked again when that changes */ }
    finally { xoUi.loading = false; }
  }
  // Write to Xbox: what goes, that VODKA must be closed, that each save folder is copied first (no PS5 steps)
  function xboxWriteView() {
    return heading(t('xbWriteTitle'),t('xbWriteDesc'),3)+`<div class="card-body">${preparedList() ? `<div class="manifest">${preparedList()}</div>` : ''}<div class="mission-steps"><div class="instruction"><div class="instruction-number">01</div><span><strong>${esc(t('xbQuit'))}</strong><small>${esc(t('xbQuitWhy'))}</small></span></div><div class="instruction"><div class="instruction-number">02</div><span><strong>${esc(t('xbBackupLine'))}</strong></span></div></div><div class="actions">${button('← Back to edit','editAgain','ghost back-btn',blocked())}${button(t('xbRestore'),'restore','ghost',blocked(),'id="xbox-restore"')}<em class="trial-chip">${esc(t('trialTag'))}</em>${button(t('xbWrite')+' →','xbox_write','primary',blocked(),'id="xbox-write"')}</div></div>`;
  }
  // Pair and Download wait for the GarlicSaves key: the button is off and the reason stands beside it (the key card is above).
  function pairView() {
    const noKey = needKey();
    return heading(t('pairTitle'),t('pairDesc'),0)+`<div class="card-body"><div class="empty-visual">${ps5Art('idle')}</div><div class="instruction"><strong>${esc(t('consoleSteps'))}</strong><span class="route">${crumbs(t('pairPath'))}</span></div><div class="note">${esc(t('pairNormal'))}</div><div class="actions">${button(t('pair'),'pair','primary',blocked() || noKey,noKey ? 'aria-describedby="key-first"' : '')}${noKey ? keyFirst() : ''}</div></div>`;
  }
  function downloadView() {
    const noKey = needKey();
    return heading(t('downloadTitle'),t('downloadDesc'),1)+`<div class="card-body"><div class="empty-visual">${ps5Art('idle')}</div><div class="instruction">${esc(t('downloadInfo'))}<span class="route">${esc(t('restartInfo'))}</span></div><div class="actions"><span class="muted small">${esc(state.job?.stage === 'paired' ? copy().stages.paired : '')}</span>${button(t('download'),'download','primary',blocked() || noKey,noKey ? 'aria-describedby="key-first"' : '')}${noKey ? keyFirst() : ''}</div><div class="restore-ask"><span>${esc(t('restoreAsk'))}</span>${button(t('restoreBtn'),'restoreOpen','ghost small-btn')}</div></div>`;
  }
  const KIND_ICON = {bank:'bank',savings:'bank',cash:'money',ammo:'ammo',ammotypes:'ammo',skill:'star',wardrobe:'shirt',gun:'weapon',car:'car',fog:'map',tracker:'car',doctor:'pulse',variants:'weapon',goldcamo:'weapon',properties:'car',upgrades:'car',profile:'star',rellock:'heart',other:'save',health:'heart',armour:'shield',focus:'bolt',relationship:'heart',record:'check',gangops:'check',clean:'sparkle',collect:'star',carfix:'car',phonecars:'car',gunkits:'weapon',presets:'shirt',named:'shirt',outfitwear:'shirt',garments:'shirt',uniquecars:'car',stunts:'bike',waink:'search',activities:'star',fishing:'boat',explore:'map',playas:'user',characters:'user'};
  // 2026-12-05, the owner: each closed group bar carries a moving banner that shows what the group is (like Discord's
  // animated banners). Decoration only (aria-hidden, CSS transforms, stops with reduced motion).
  // the two dyln paintings (Character bar) are the only pictures besides picBox and the brand mark; ptImg draws nothing else
  // (the pictures of the Characters cards, 2026-12-11, are drawn by ui/characters.js: files of this build only)
  const PT_FILES = new Set(['dyln-lucia.webp','dyln-jason.webp']);
  const ptImg = f => PT_FILES.has(f) ? `<svg class="fa-pimg" viewBox="0 0 64 64"><image href="${f}" width="64" height="64" preserveAspectRatio="xMidYMid slice"/></svg>` : '';
  // 2026-12-05, the owner: "whenever there is Lucia and Jason, always put the pictures of them ... small, like an icon".
  // face(0) / face(1): the same two dyln paintings as a small round face next to the name (decoration, aria-hidden).
  const FACES = ['dyln-lucia.webp','dyln-jason.webp'];
  const face = n => FACES[n] ? `<span class="who-face" aria-hidden="true">${ptImg(FACES[n])}</span>` : '';
  // 2026-12-05 (the owner): Lucia's and Jason's rows (skills, health, armor, focus ...) show their face on a glowing,
  // moving background (Lucia pink, Jason blue) with a coloured badge for the stat, instead of the plain icon.
  function statFace(item) {
    const n = item.inv;
    if (!FACES[n] || !['skill','health','armour','focus','profile'].includes(item.kind)) return '';
    const s = String(item.name || '').toLowerCase();
    const stat = item.kind === 'skill' ? (/melee/.test(s) ? 'melee' : /stamina/.test(s) ? 'stamina' : /focus/.test(s) ? 'focus' : /health/.test(s) ? 'health' : 'skill') : item.kind;
    const ic = {health:'heart',armour:'shield',focus:'sparkle',stamina:'bolt',melee:'star',relationship:'heart',profile:'star',skill:'star'}[stat];
    return `<span class="money-icon stat-face ${n ? 'who-j' : 'who-l'}" aria-hidden="true"><span class="sf-glow"></span><span class="sf-pic">${ptImg(FACES[n])}</span><span class="sf-badge st-${stat}">${icon(ic)}</span></span>`;
  }
  function foldArt(g) {
    const R = (i, a, b) => (a + ((i * 7919 + g.length * 104729) % 997) / 997 * (b - a)).toFixed(2);   // steady "random"
    const many = (n, f) => Array.from({length:n}, (_, i) => f(i)).join('');
    const svgIco = n => `<svg viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;
    let inner = '';
    if (g === 'money') inner = many(9, i=>`<i class="fa-coin" style="--x:${R(i,4,96)}%;--d:${R(i+3,3.2,5.6)}s;--w:-${R(i+9,0,5)}s;--s:${R(i+5,.7,1.15)}"><b>$</b></i>`)
      + many(3, i=>`<i class="fa-bill" style="--y:${18 + i * 26}%;--d:${R(i+1,6,9)}s;--w:-${R(i+4,0,8)}s"></i>`) + '<i class="fa-shine"></i>';
    else if (g === 'skills') inner = [['bolt','Stamina',.92],['sparkle','Focus',.78],['shield','Armor',1],['heart','Health',.86]].map(([n,l,v],i)=>`<span class="fa-stat" style="--v:${v};--w:-${(i * .6).toFixed(1)}s"><span class="fa-sico">${svgIco(n)}</span><span class="fa-slab">${l}</span><span class="fa-smeter"><b></b></span></span>`).join('')
      + many(8, i=>`<i class="fa-star" style="--x:${R(i,3,97)}%;--d:${R(i+2,2.4,4.4)}s;--w:-${R(i+7,0,4)}s;--s:${R(i+1,.6,1.1)}">★</i>`);
    // Lucia and Jason, painted by dyln (@houseofdyln), used with permission (credit in About & credits), at a neon sunset
    else if (g === 'character') inner = '<i class="fa-sun"></i><i class="fa-sea"></i>'
      + many(2, k=>`<span class="fa-palms" style="--w:-${k * 9}s">${many(4, i=>`<svg class="fa-palm" style="--x:${i * 25 + R(i+k,0,10)}%" viewBox="0 0 40 60"><path d="M21 60c-1-16 0-30 3-42"/><path d="M24 18c-8-6-16-5-22 1 7-3 14-2 21 2M24 18c7-7 15-7 20-2-6-2-13-1-19 3M24 18c-2-8-8-13-15-14 6 3 10 8 13 14M24 18c4-7 10-10 16-9-6 2-10 5-14 10"/></svg>`)}</span>`)
      + `<span class="fa-pt fa-lucia">${ptImg('dyln-lucia.webp')}</span><span class="fa-pt fa-jason">${ptImg('dyln-jason.webp')}</span>`   // paintings by dyln (@houseofdyln), with permission
      + '<svg class="fa-ecg" viewBox="0 0 600 40" preserveAspectRatio="none"><path d="M0 26H200l8-10 9 18 9-24 8 16H600"/></svg>';
    // cartoon ammo: a crate pops chunky bullets up, "+30" style counts float, a clip meter fills up
    else if (g === 'ammo') inner = '<span class="fa-crate"><i class="fa-lid"></i><b>AMMO</b></span>'
      + many(9, i=>`<i class="fa-cb" style="--x:${R(i,22,80)}%;--d:${R(i+2,1.6,2.6)}s;--w:-${R(i+5,0,2.6)}s;--r:${R(i+3,-30,30)}deg"></i>`)
      + ['+30','+60','+90','MAX'].map((t,i)=>`<i class="fa-plus" style="--x:${30 + i * 14}%;--w:-${(i * .7).toFixed(1)}s">${t}</i>`).join('')
      + `<span class="fa-clip">${many(10, i=>`<i style="--i:${i}"></i>`)}</span>`;
    // a neon clothes rail: hoodie, flower shirt, tank top, jacket, then cap, shades, sneakers; the rail slides, each piece swings
    else if (g === 'wardrobe') { const W = {
        hoodie:'<path d="M14 6c2-3 10-3 12 0l8 5-3 8-4-2v19H13V17l-4 2-3-8z"/><path class="fa-dk" d="M16 6c1 4 7 4 8 0"/>',
        flower:'<path d="M15 5l5 3 5-3 9 6-3 7-4-2v20H13V16l-4 2-3-7z"/><circle class="fa-dot" cx="16" cy="18" r="2"/><circle class="fa-dot" cx="24" cy="24" r="2"/><circle class="fa-dot" cx="18" cy="30" r="2"/><circle class="fa-dot" cx="25" cy="14" r="1.6"/>',
        tank:'<path d="M14 5h3c0 5 6 5 6 0h3c0 6 3 8 3 12v19H11V17c0-4 3-6 3-12z"/>',
        jacket:'<path d="M14 5l6 4 6-4 9 6-3 8-3-1v18H11V18l-3 1-3-8z"/><path class="fa-dk" d="M20 9v27M14 5l6 10 6-10"/>',
        cap:'<path d="M8 26c0-9 5-14 12-14s12 5 12 14z"/><path d="M30 26c4 0 7 1 8 3H20"/>',
        shades:'<path d="M5 20h30M7 20c0 6 2 8 6 8s6-3 6-8M21 20c0 5 2 8 6 8s6-2 6-8"/>',
        shoe:'<path d="M6 28c0-5 1-9 4-11 3 3 7 4 11 4l9 3c4 1 5 3 5 6H6z"/><path class="fa-dk" d="M6 30h29"/>' };
      const piece = (n,i) => `<span class="fa-hang${['cap','shades','shoe'].includes(n) ? ' fa-acc' : ''}" style="--w:-${(i * .41).toFixed(2)}s"><svg viewBox="0 0 40 40"><path class="fa-hook" d="M20 0v3a2 2 0 1 1-2 2M10 9l10-5 10 5"/>${W[n]}</svg></span>`;
      const set = ['hoodie','cap','flower','shades','tank','shoe','jacket','flower'];
      inner = '<i class="fa-rail"></i><span class="fa-rack">' + [0,1].map(()=>set.map(piece).join('')).join('') + '</span><i class="fa-glint"></i>'; }
    // a neon sunshine-state style peninsula (our own drawing), a route being driven, mission blips and a radar sweep
    else if (g === 'map') inner = '<i class="fa-grid"></i><svg class="fa-land" viewBox="0 0 600 44" preserveAspectRatio="xMaxYMid meet"><path class="fa-coast" d="M330 4h170c10 0 14 4 12 9-3 6-10 8-12 14 3 6 10 10 8 14l-12 3c-8-3-12-10-20-12-6-1-10 3-16 1-8-3-10-10-18-11-10-1-16 5-26 4-10-1-14-8-24-9-10-1-18 4-26 0-6-3-6-8-2-11 6-4 0-10 4-14z"/><path class="fa-keys" d="M500 41c6 1 12-1 18-3 6-2 12-1 18-3"/><path class="fa-drive" d="M352 12C380 20 400 8 430 16S470 30 496 22"/><circle class="fa-pin" cx="496" cy="22" r="3"/><circle class="fa-pin p2" cx="398" cy="14" r="2.4"/><circle class="fa-pin p3" cx="452" cy="26" r="2.4"/></svg><i class="fa-radar"><b></b></i>'
      + many(4, i=>`<i class="fa-blip" style="--x:${R(i,6,40)}%;--y:${R(i+4,15,80)}%;--w:-${R(i+2,0,2.5)}s"></i>`);
    else inner = many(7, i=>`<i class="fa-orb" style="--x:${R(i,4,96)}%;--d:${R(i+2,4,7)}s;--w:-${R(i+5,0,6)}s"></i>`);
    return `<span class="fold-art fa-${g}" aria-hidden="true">${inner}</span>`;
  }
  const GROUPS = [['money','Money','money'],['skills','Skills','star'],['character','Character','heart'],['ammo','Ammo','ammo'],['wardrobe','Wardrobe','shirt'],['map','Map','map'],['more','More','save']];
  const groupOf = item => ({bank:'money',savings:'money',cash:'money',pending:'money',stash:'money',skill:'skills',ammo:'ammo',ammotypes:'ammo',wardrobe:'wardrobe',fog:'map',health:'character',armour:'character',focus:'character',relationship:'character',collect:'map'})[item.kind] || 'more';
  // cars and weapons are ticked in their own cards; the death & arrest record and scars & grime are switched in Packages
  // 0.4.0: the phone list, weapon kits, saved outfits, the outfit worn and the new clothes are picked on their catalog tabs
  const HIDDEN_KINDS = new Set(['car','gun','outfit','trophyset','record','gangops','tracker','variants','goldcamo','medals','properties','upgrades','profile','rellock','clean','carfix','phonefix','garagemove','phonecars','gunkits','presets','outfitwear','garments','named','uniquecars','stunts','waink','activities','fishing','explore','playas','characters']);
  const GUN_CLASSES = ['Pistols','Revolvers','SMGs','Shotguns','Assault rifles','Tactical rifles','Sniper rifles','Heavy','Launchers','Throwables','Melee','Tools','Other'];
  const WHO = ['Lucia','Jason'];
  // Jason & Lucia's relationship levels (relationshipLevel 0-3) and the lowest value the game writes with each one.
  const REL_LEVELS = ['Running on Empty','Partners in Crime','Crazy in Love','Hot Together'];
  const relLevel = v => v >= 90 ? 3 : v >= 66 ? 2 : v >= 25 ? 1 : 0;
  // Packages: a tier turns a set of features on; any feature can then be turned on or off by itself. A feature only
  // raises values (never lowers one) and turning it off puts its rows back to what the save has.
  // Money (2026-12-04, the owner: "money exactly as it mentions"): a tier's money is the TOTAL of BuckMe Checking + Savings
  // after the edit ($25M, $100M, $500M, $1B). It is only raised (never lowered) and wallet cash is not touched.
  const FEATURES = [
    {id:'money',name:'Max money',icon:'money',kinds:['bank','savings','pending','stash','cash']},
    {id:'weapons',name:'All weapons & attachments',icon:'weapon',kinds:['gun']},
    {id:'ammo',name:'Max ammo (all types)',icon:'ammo',kinds:['ammo','ammotypes']},
    {id:'wardrobe',name:'All clothing',icon:'shirt',kinds:['wardrobe']},
    {id:'cars',name:'Cars (hyper & luxury)',icon:'car',kinds:['car']},
    {id:'skills',name:'Max skills',icon:'star',kinds:['skill']},
    {id:'health',name:'240 health & full body armor',icon:'shield',kinds:['health','armour']},
    {id:'focus',name:'Focus meter full',icon:'bolt',kinds:['focus']},
    {id:'map',name:'Full map revealed',icon:'map',kinds:['fog']},
    {id:'relationship',name:'Hot Together relationship',icon:'heart',kinds:['relationship']},
    {id:'record',name:'Clean record (no deaths or arrests)',icon:'check',kinds:['record']},
    {id:'clean',name:'Scars & grime removed',icon:'sparkle',kinds:['clean']},
    {id:'collect',name:'All collectibles',icon:'star',kinds:['collect']},
    {id:'tattoos',name:'Tattoo set: 17 for Lucia, 16 for Jason',icon:'user',kinds:['outfit'],trial:true},     // 0.8.5: the Tattoos category's Get all ("All tattoos" until 2026-12-14: the parlours sell 772)
    {id:'trophies',name:'All trophies & challenges (platinum)',icon:'star',kinds:['trophyset']},
    // Test-mode trial (engine tested.json 'gangops'): the row only exists in a released or Test-mode policy, so the feature shows only then
    {id:'gangops',name:'Gang operations 39/39',icon:'check',kinds:['gangops'],trial:true},
    // 2026-12-05 trial (engine neon_tracker): what Randy's "¡Dale Mamba!" unlocks; not in Tier 4 (Randy may not offer it after)
    {id:'tracker',name:'Remove car trackers',icon:'car',kinds:['tracker'],trial:true},
    // 2026-12-04 trial (engine neon_variants): owned weapon variants the game hides (unlock state not 15) are shown and
    // can be equipped; found by Save Garage, PS5-confirmed there. Not in Tier 4 until the owner tests it on his PS5
    // 0.6.5: also owned clothes listed at unlock state 0 (hidden in the wardrobe; Save Garage #100) -> 15
    {id:'variants',name:'Weapon variants + clothes shown in game',icon:'weapon',kinds:['variants'],trial:true},
    // 2026-12-04 trial (engine neon_goldcamo): the 3 unlock ids all 42 shooting-range golds turn on (gold plating) and the
    // 3 camo unlock ids; the medals and their trophy are not touched. Not in Tier 4 until the owner tests it on his PS5
    {id:'goldcamo',name:'Gold plating + camo unlocked',icon:'weapon',kinds:['goldcamo'],trial:true},
    // 2026-12-05 trial (engine neon_medals; the owner's ask after Neon Tide 0.6.25's "Set all medals"): all 42 shooting-range
    // challenges get a gold medal (stats copied from a game-written 100% save). Unlocks the trophy The Shootist: the
    // page asks first (MEDAL_WARN). Not in Tier 4
    {id:'medals',name:'Gold medals: shooting range',icon:'star',kinds:['medals'],trial:true},
    // 2026-12-04 trial (engine neon_properties): give garages by name or all; the list shows which ones the save owns
    {id:'properties',name:'Garages & properties',icon:'car',kinds:['properties'],trial:true},
    // 2026-12-04 trial (engine neon_upgrades): Turbo / Transmission / Nitrous on cars parked in a garage spot, per car or all
    {id:'upgrades',name:'Car upgrades: Turbo, Transmission, Nitrous',icon:'car',kinds:['upgrades'],trial:true},
    // 2026-12-05 trial (engine neon_profile): Lucia's and Jason's Criminal Profile; which number shows Professional is being tested
    {id:'profile',name:'Criminal profile: Professional',icon:'star',kinds:['profile'],trial:true},
    // 2026-12-04 trial (engine money 'rellock', a user's idea): the story locked the relationship below 100; writes the game's
    // own locked Hot Together state. Shows only on such saves; not in Tier 4 (the story may still set it back later)
    {id:'rellock',name:'Locked relationship: Hot Together',icon:'heart',kinds:['rellock'],trial:true},
    // 0.5.1 trial (owner: "when u finish main story you unlock cheat ... we can add this"): only the "Cheat unlocks" record
    // set (62, the same set a 100% save has; trophies writes it too), so cheats come before the story ends. Not in Tier 4
    {id:'cheats',name:'Cheats unlocked: all 62',icon:'sparkle',kinds:['trophyset'],only:'Cheat unlocks',trial:true},
    // Exploration pack (Trophies & Map, its own group: XPACK). 0/1 rows; a row is missing when the save cannot take it
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution)
    {id:'uniquecars',name:'Unique cars discovered',icon:'car',kinds:['uniquecars'],trial:true},
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution)
    {id:'stunts',name:'All stunts completed',icon:'bike',kinds:['stunts'],trial:true},
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution); a locked row (locked:true) can never be turned on
    {id:'waink',name:'WAiNK scans + map',icon:'search',kinds:['waink'],trial:true},
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution); gives trophies: the page asks first (ACT_WARN)
    {id:'activities',name:'Races, ranges & drones completed',icon:'star',kinds:['activities'],trial:true},
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution)
    {id:'fishing',name:'Fishing log filled',icon:'boat',kinds:['fishing'],trial:true},
    // 2026-12-10 trial (engine explore_trials, Whiteshark's contribution); also does activities: the page asks first
    {id:'explore',name:'Explore everything (one click)',icon:'map',kinds:['explore'],trial:true},
  ];
  // the Exploration pack's own titled group in Trophies & Map (owner: new Trial features in their own group, never mixed in)
  const XPACK = ['uniquecars','stunts','waink','activities','fishing','explore'];
  const ACT_WARN_END = 'when the game loads this save it gives the trophies for them ("Earn Cash, Not Kudos", "Top Fun", "The Shootist") on your PlayStation account. A trophy cannot be taken back. Turn it on?';
  const ACT_WARN = {activities:'Races, ranges & drones (Trial): ' + ACT_WARN_END, explore:'Explore everything (Trial) also completes races, ranges and drones: ' + ACT_WARN_END};
  // a row the engine marks locked (WAiNK before the story is done): shown, never turned on, by hand or in bulk
  const featureLocked = f => featureItems(f).some(i=>i.locked === true);
  const MEDAL_WARN = 'Gold medals (Trial): all 42 shooting-range challenges get a gold medal. When the game loads this save it gives the trophy "The Shootist" on your PlayStation account. A trophy cannot be taken back. Turn it on?';
  const TIER1 = ['money','weapons','ammo','wardrobe','cars'], TIER2 = [...TIER1,'skills','health','focus'];
  const shortMoney = n => n >= 1e9 ? `$${n / 1e9}B` : `$${n / 1e6}M`;
  function featureItems(f) { return (currentSlot()?.items || []).filter(i=>f.kinds.includes(i.kind) && (!f.only || i.name === f.only)); }
  function featureOpen(f) {   // can this feature still raise anything in this save?
    if (featureLocked(f)) return false;      // 2026-12-10: a locked Trial row (WAiNK) stays as the save has it
    if (f.id === 'cars') return ((Number(currentSlot()?.garageFree) || 0) > 0 && featureItems(f).some(c=>!c.value)) || !!carFix();
    if (f.id === 'money') return window.MoneyPage.open(moneyHost());
    if (f.id === 'wardrobe' && [0, 1].some(n=>{ const g = rowOf('garments', n), p = rowOf('presets', n); return (g && g.value < g.max) || (p && p.max > p.value); })) return true;
    if (f.id === 'properties') return featureItems(f).some(i=>(i.garages || []).some(g=>!g.owned && !g.wait));   // a waiting garage alone is nothing to add
    return featureItems(f).some(i=>i.value < (rowMaxValue(i) ?? i.value));
  }
  function setFeature(id, on) {
    const f = FEATURES.find(x=>x.id === id), slot = currentSlot();
    if (!f || !slot) return;
    if (on && featureLocked(f)) on = false;   // 2026-12-10: a locked row is never turned on (by hand, Max everything or a preload)
    if (on) pack.on.add(id); else pack.on.delete(id);
    if (id === 'cars') {
      const fix = carFix();                      // cars an older version added get their garage info repaired too
      if (fix) draft[itemKey(fix)] = on ? '1' : money(fix.value);
      for (const c of carItems()) draft[itemKey(c)] = money(c.value);
      let left = Number(slot.garageFree) || 0;
      const phoneBy = phoneByGarage();          // one of each model: a car picked on the phone list is not copied again
      if (on) for (const c of carItems()) if (!c.value && left > 0 && !phoneBy.has(c.idx)) { draft[itemKey(c)] = '1'; left--; }
      return;
    }
    const rows = featureItems(f);
    if (id === 'upgrades') { upFill(on); return; }
    if (id === 'properties') { const r = rows[0]; propPick.clear(); if (on && r) for (const g of r.garages) if (!g.owned && !g.wait) propPick.add(g.id); propSync(); return; }
    if (id === 'money') { window.MoneyPage[on ? 'maxAll' : 'undoAll'](moneyHost()); return; }   // 2026-12-11: every amount to the most shops can spend (ui/money-page.js)
    for (const i of rows) {
      // 0.5.1: a row two features share (the cheat set: Cheats and All trophies) stays raised while the other one is on
      const keep = !on && [...pack.on].some(o=>{ const g = FEATURES.find(x=>x.id === o); return g && g.id !== 'money' && g.id !== 'cars' && featureItems(g).includes(i); });
      const v = on || keep ? rowMaxValue(i) ?? i.value : i.value;
      draft[itemKey(i)] = money(Math.max(i.value, v));
    }
    if (id === 'wardrobe') void fillClothes(on);
  }
  // 2026-12-05 (owner): "unlock all clothes = everything ticked, all clothes for Lucia and Jason and outfits", without going
  // down to the Clothing and Outfits tabs: every piece of both lists (garments too) and outfits into every free slot
  let clothesRun = 0;
  async function fillClothes(on) {
    // 2026-12-11: undone (or another save opened) while the lists still load: this run ends, it puts nothing back
    const run = ++clothesRun, was = pack, gone = () => run !== clothesRun || pack !== was;
    for (const n of [0, 1]) {
      if (!on) { wardUi.sel[n].clear(); basket.pieces[n].clear(); basket.presets[n].clear(); basket.wear[n] = null; basket.made[n] = ''; basket.drops[n].clear(); lookKept[n] = null; continue; }
      if (wardItem(n) || rowOf('garments', n)) await loadWardrobe(n);
      if (gone()) return;
      for (const x of wardUi.data[wardKey(n)] || []) if (bulkOpen(n, x)) wardUi.sel[n].add(x.i);
      wornOwn(n);
      if (rowOf('presets', n) && catOk()) await loadCatalog('outfits', n);
      if (gone()) return;
      fillOutfits(n);
    }
    syncPicks(); render();   // syncPicks takes the outfits out again for a character with a "Play as" look
  }
  // "All clothing", the outfits part: outfits into every free slot of character n (the list must be loaded)
  function fillOutfits(n) {
    const L = catGet('outfits', n);
    if (!L || L.ok === false) return;
    // 2026-12-11 (review of the share codes): never an own trial outfit (ownTrial: from a share code, not tried on a PS5).
    // It is picked on its own tile, where its note shows. Nor one that is blocked on this save, itself or its twin in the
    // game's list (presetBlock, the rule of a pick by hand: the Outfits rules, review of round 1)
    const list = (L.items || []).filter(p=>!p.have && !p.locked && !p.ownTrial && !(p.trial && !trialsOpen()) && !presetBlock(L, p)).sort((a,b)=>(a.uncensored ? 1 : 0) - (b.uncensored ? 1 : 0));
    for (const p of list) { if (basket.presets[n].size + piecesExtra(n) >= presetCap(n, L)) break; basket.presets[n].add(p.i); }
  }
  // One click, everything: Tier 4 Ultimate, every whole outfit for both characters and every trophy/challenge record set.
  // It only fills in the page (nothing is written yet): Review shows it all and Prepare changes applies it.
  // 2026-12-05 (owner): "Max Everything should max literally everything ... cars clothes ... BuckMe to 999 mill and savings
  // to 2 mill and cash to 20k, max stamina": Tier 4, every trial feature too, the money as he said (never lowered), all
  // clothes and outfits of both, and the phone list filled with cars.
  // 2026-12-11: the money follows the Money page's Max: all of it can be spent. 999,999,999 is still there, behind its switch
  // Max everything leaves out Gold medals: they give the trophy The Shootist, which cannot be taken back (by hand the
  // switch asks first, MEDAL_WARN). 2026-12-10: the six Exploration pack Trials stay off too: two of them (Races, ranges &
  // drones and Explore everything) give trophies that cannot be taken back (by hand they ask first, ACT_WARN), and none
  // is tested on the owner's PS5 yet
  // 2026-12-10: the look of another character ('playas', since 2026-12-11 the Characters category) is never in it either
  const MAX_LEAVE_OUT = ['medals','uniquecars','stunts','waink','activities','fishing','explore','playas'];
  async function maxEverything() {
    const was = pack;   // undone, or another save opened, while a list is still read: nothing comes back
    pack.tier = ''; pack.money = Infinity;
    for (const f of FEATURES) if (!MAX_LEAVE_OUT.includes(f.id) && featureItems(f).length > 0 && featureOpen(f)) setFeature(f.id, true);
    pack.on.add('money');
    for (const i of outfitItems()) if (!i.value) draft[itemKey(i)] = '1';
    for (const r of recordItems()) if (r.value < r.max) draft[itemKey(r)] = money(r.max);
    render();
    toast('Everything is filled in: review it, then press ' + t('generate'));
    await fillClothes(true);
    if (pack !== was) return;
    if (phoneOpen()) {
      await loadCatalog('vehicles');
      if (pack !== was) return;
      for (const c of vehCat()?.items || []) {
        if (phoneNow().left <= 0) break;
        if (rpCanIn(c) && !isCrash(c)) basket.veh.add(c.id);
      }
    }
    syncPicks(); render();
  }
  // ---- Preloads (2026-12-04, the owner): a user's own package, saved on this PC and loaded again in one click ----------
  // A preload keeps: the money (BuckMe Checking + Savings total and each wallet's cash, exactly as typed), the Packages
  // features, the garage cars (by model), the phone-list cars and the weapons picked (with their finishes). Loading one
  // starts from the save as it is, like Undo all, then puts all of that back; what a save cannot take is skipped.
  const PRELOADS_KEY = 'axo.preloads', TIERS_KEY = 'axo.hideTiers';
  let preloads = [], hideTiers = false, preloadUi = {naming:false, del:''};
  try { preloads = JSON.parse(localStorage.getItem(PRELOADS_KEY) || '[]'); if (!Array.isArray(preloads)) preloads = []; } catch { preloads = []; }
  try { hideTiers = localStorage.getItem(TIERS_KEY) === '1'; } catch { hideTiers = false; }
  const keepPreloads = () => { try { localStorage.setItem(PRELOADS_KEY, JSON.stringify(preloads)); } catch { /* this page only */ } };
  const moneyRows = () => (currentSlot()?.items || []).filter(i=>i.kind === 'bank' || i.kind === 'savings');
  const cashRow = n => (currentSlot()?.items || []).find(i=>i.kind === 'cash' && i.inv === n);
  // checking + savings set to exactly `total` (also lower): split evenly, each within its limit
  function moneyExact(rows, total) {
    const caps = rows.map(i=>rowMaxValue(i) ?? 999999999), out = rows.map(()=>0);
    let left = Math.max(0, Math.min(total, caps.reduce((a,b)=>a + b, 0)));
    for (let k = 0; k < rows.length; k++) { const share = Math.min(caps[k], Math.ceil(left / (rows.length - k))); out[k] = share; left -= share; }
    return out;
  }
  function preloadNow() {
    const amt = i => parseAmount(draft[itemKey(i)]) ?? i.value, mr = moneyRows();
    const guns = [0, 1].flatMap(n=>[...basket.guns[n]].map(([id,k])=>[n, id, {add:!!k.add, finish:k.finish || '', parts:{...k.parts}, wear:!!k.wear, ...(k.finishes?.length ? {finishes:[...k.finishes]} : {})}]));
    return {money:mr.length ? mr.reduce((a,i)=>a + amt(i), 0) : null, cash:[0, 1].map(n=>cashRow(n) ? amt(cashRow(n)) : null),
      features:[...pack.on].filter(id=>id !== 'money'), garage:carItems().filter(c=>!c.value && draft[itemKey(c)] === '1').map(c=>c.model || c.name),
      veh:[...basket.veh], guns};
  }
  const preloadSum = p => [p.money != null ? `$${shortNum(p.money)} money` : '', p.features?.length ? `${p.features.length} features` : '', (p.garage?.length || 0) + (p.veh?.length || 0) ? `${(p.garage?.length || 0) + (p.veh?.length || 0)} cars` : '', p.guns?.length ? `${p.guns.length} weapons` : ''].filter(Boolean).join(' · ') || 'Nothing picked';
  const shortNum = n => n >= 1e9 ? `${+(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n);
  function savePreload(name) {
    const p = {id:Date.now().toString(36), name:String(name || '').trim().slice(0, 32) || `Preload ${preloads.length + 1}`, ...preloadNow()};
    preloads.push(p); keepPreloads(); pack.tier = 'pre:' + p.id; return p;
  }
  async function usePreload(id) {
    const p = preloads.find(x=>x.id === id), slot = currentSlot();
    if (!p || !slot || blocked()) return;
    pack = {tier:'pre:' + p.id, money:0, on:new Set()};
    for (const i of slot.items) draft[itemKey(i)] = money(i.value);
    resetBasket(); window.MoneyPage.reset();
    for (const f of FEATURES) if (f.id !== 'money') setFeature(f.id, (p.features || []).includes(f.id) && featureItems(f).length > 0 && featureOpen(f));
    const mr = moneyRows();
    if (p.money != null && mr.length) moneyExact(mr, p.money).forEach((v,k)=>{ draft[itemKey(mr[k])] = money(v); });
    for (const n of [0, 1]) { const c = cashRow(n), v = p.cash?.[n]; if (c && v != null) draft[itemKey(c)] = money(Math.min(v, rowMaxValue(c) ?? v)); }
    let left = (Number(slot.garageFree) || 0) - carItems().filter(c=>!c.value && draft[itemKey(c)] === '1').length;
    for (const m of p.garage || []) { const c = carItems().find(x=>!x.value && (x.model || x.name) === m && draft[itemKey(x)] !== '1'); if (c && left > 0) { draft[itemKey(c)] = '1'; left--; } }
    render();
    const need = [];
    if ((p.veh || []).length && phoneOpen()) need.push(loadCatalog('vehicles'));
    for (const n of new Set((p.guns || []).map(g=>g[0]))) need.push(loadCatalog('weapons', n));
    await Promise.all(need);
    let skipped = 0;
    for (const old of p.veh || []) { const id = vehId(old, vehCat()), c = (vehCat()?.items || []).find(x=>x.id === id); if (c && !c.owned && !c.locked && !isCrash(c) && !famShut(c) && phoneNow().left > 0) basket.veh.add(id); else skipped++; }
    for (const [n, id, k] of p.guns || []) { const g = gunOf(n, id); if (!g) { skipped++; continue; } const q = gunPick(n, id); Object.assign(q, {add:!g.owned, finish:'', parts:{}, wear:false}, k || {}, {add:!g.owned}); if (!g.owned && !canKit(n, g) && !gunRowOf(g)) { basket.guns[n].delete(id); skipped++; } else gunSettle(n, g); }
    syncPicks(); render();
    toast(`Preload “${p.name}” filled in${skipped ? ` (${skipped} not possible in this save)` : ''}: review, then prepare`);
  }
  function preloadsBlock() {
    const cards = preloads.map(p=>{ const on = pack.tier === 'pre:' + p.id, del = preloadUi.del === p.id;
      return `<div class="preload-card${on ? ' active' : ''}"><button type="button" class="preload-use" data-action="preloadUse" data-id="${esc(p.id)}" aria-pressed="${on}" ${blocked() ? 'disabled' : ''}><span class="tier-badge">${esc(p.money != null ? '$' + shortNum(p.money) : '★')}</span><span class="tier-name">${esc(p.name)}</span><span class="tier-desc">${esc(preloadSum(p))}</span></button><button type="button" class="preload-del${del ? ' sure' : ''}" data-action="preloadDel" data-id="${esc(p.id)}" title="Delete this preload">${del ? 'Delete?' : '✕'}</button></div>`; }).join('');
    const now = preloadNow(), any = now.features.length || now.garage.length || now.veh.length || now.guns.length || moneyRows().some(i=>(parseAmount(draft[itemKey(i)]) ?? i.value) !== i.value) || [0, 1].some(n=>cashRow(n) && (parseAmount(draft[itemKey(cashRow(n))]) ?? cashRow(n).value) !== cashRow(n).value);
    const form = preloadUi.naming ? `<div class="preload-form"><input class="text-input" id="preload-name" maxlength="32" placeholder="Name it, e.g. My 10M starter" autocomplete="off" spellcheck="false">${button('Save preload','preloadSave','primary small-btn')}${button('Cancel','preloadCancel','ghost small-btn')}<span class="muted small">Saves: ${esc(preloadSum(now))}</span></div>` : '';
    return `<div class="preloads"><div class="preload-head">${icon('star')}<b>My preloads</b><small>Your own packages: type the money, pick features, cars and weapons, then save them here. Saved on this PC.</small><span class="preload-btns">${button('＋ Save my picks as a preload','preloadNew','row-btn',blocked() || !any || preloadUi.naming)}${button(hideTiers ? 'Show tiers' : 'Hide tiers','tiersToggle','ghost small-btn')}</span></div>${form}${cards ? `<div class="tier-cards preload-cards">${cards}</div>` : `<p class="muted small preload-empty">No preloads yet. Pick what you want below (money, features, cars, weapons), then press “Save my picks as a preload”.</p>`}</div>`;
  }
  function featureNote(f) {
    const rows = featureItems(f), per = rows.filter(i=>i.src).map(i=>`${['Lucia','Jason'][i.inv] || 'Character ' + (i.inv + 1)} ${money(i.value)}/${money(i.max)}`).join(' · ');
    if (f.id === 'cars' && carFix() && !((Number(currentSlot()?.garageFree) || 0) > 0 && rows.some(c=>!c.value))) return `Repairs ${money(carFix().cars || 0)} added ${carFix().cars === 1 ? 'car' : 'cars'} Scooter Bros can’t deliver`;
    if (f.id === 'cars') { const free = Number(currentSlot()?.garageFree) || 0, left = rows.filter(c=>!c.value).length; return free ? `Fills ${Math.min(free, left)} of ${free} free garage ${free === 1 ? 'spot' : 'spots'}` : 'No free garage spot in this save'; }
    if (f.id === 'skills') return 'Every stat bar to 100';
    if (f.id === 'ammo') return per ? `Types held: ${per} · every type to its full load` : 'Every type to its full load';
    if (f.id === 'map') { const r = rows[0]; return r ? `${money(r.value)} of ${money(r.max)} regions revealed now${trMapNote()}` : ''; }   // trMapNote: The Goodtime State's area
    if (f.id === 'weapons') return [0, 1].map(n=>{ const g = rows.filter(i=>i.inv === n); return g.length ? `${WHO[n]} owns ${g.filter(i=>i.value).length}/${g.length}` : ''; }).filter(Boolean).join(' · ');
    if (f.id === 'health') { const h = rows.find(i=>i.kind === 'health'), a = rows.filter(i=>i.kind === 'armour');
      return [h ? `${h.name} ${money(h.value)} → ${money(h.max)}` : '', a.length ? `armor ${a.map(i=>`${WHO[i.inv] || 'Character ' + (i.inv + 1)} ${money(i.value)}`).join(', ')} → 150` : ''].filter(Boolean).join(' · '); }
    if (f.id === 'focus') return `Meter now ${rows.map(i=>`${WHO[i.inv] || 'Character ' + (i.inv + 1)} ${money(i.value)}`).join(', ')} → 100`;
    if (f.id === 'relationship') { const r = rows[0]; return `${REL_LEVELS[r.level] || 'Level ' + r.level} (${money(r.value)}) → ${REL_LEVELS[Math.max(r.level, relLevel(r.max))]} (${money(r.max)})${r.max < 90 ? ', the most the story allows yet' : ''}`; }
    if (f.id === 'profile') return rows.map(r=>`${WHO[r.inv] || 'Character ' + (r.inv + 1)} ${r.value ? 'already set' : Number(r.profile).toFixed(1) + ' → 100'}`).join(' · ') + ' (Jason & Lucia menu)';
    if (f.id === 'rellock') { const r = rows[0]; return `The story locked it at ${REL_LEVELS[r.level] || 'level ' + r.level} (${money(r.rel)}) → Hot Together (100). The lock stays; the story may change it again later.`; }
    if (f.id === 'upgrades') { const r = rows[0], n = r.cars.filter(c=>upFree(c).length).length; return n ? `${money(upLeft())} upgrades can be added to ${money(n)} of your ${money(r.cars.length)} parked garage cars · turn on to add all, or pick per car below` : `All ${money(r.cars.length)} parked garage cars have every upgrade they can take`; }
    if (f.id === 'properties') { const r = rows[0]; return `You own ${money(r.value)} of ${money(r.max)} garages · turn on to add all the others, or pick them in the list below`; }
    if (f.id === 'variants') { const r = rows[0], o = otherHidingSaves(), also = o.length ? ` · also fixes ${o.length} other save${o.length === 1 ? '' : 's'} of this account${o.some(s=>/sdmemory/.test(s.file)) ? ' (autosave too)' : ''}` : '';
      const cl = r && !r.value && r.clothes ? ` · ${money(r.clothes)} clothing item${r.clothes === 1 ? '' : 's'} you own hidden in the wardrobe → shown` : '';
      return (r && r.value ? `All ${money(r.owned)} variants you own are shown in the game` : r.hidden ? `${money(r.hidden)} of the ${money(r.owned)} variants you own are hidden in the game (Progress › Weapons › Variants) → shown and ready to equip` : `All ${money(r.owned)} variants you own are shown in the game`) + cl + also; }
    if (f.id === 'medals') { const r = rows[0]; return r && r.value >= r.max ? `All ${money(r.max)} shooting-range challenges have a gold medal` : `${money(r ? r.value : 0)} of ${money(r ? r.max : 42)} gold medals now → all ${money(r ? r.max : 42)}. The game then gives the trophy “The Shootist”, which cannot be taken back.`; }
    if (f.id === 'goldcamo') { const r = rows[0]; if (r && r.value) return 'Gold plating and camo are unlocked'; const p = [r && r.gold ? 'gold plating (what all 42 shooting-range golds unlock; your medals stay as they are)' : '', r && r.camo ? `${money(r.camo)} camo${r.camo === 1 ? '' : 's'}` : ''].filter(Boolean); return 'Unlocks ' + p.join(' and '); }
    if (f.id === 'tracker') { const r = rows[0]; if (!r) return ''; if (r.value) return 'No car of yours has a tracker' + (r.state === 'done' ? ' · tracker removal unlocked by Randy’s “¡Dale Mamba!”' : '');
      const n = r.fixable || 0, left = (r.cars || 0) - n, names = (r.carNames || []).slice(0, 3).join(', ') + ((r.carNames || []).length > 3 ? ` +${r.carNames.length - 3}` : '');
      return [n ? `${money(n)} car${n === 1 ? '' : 's'} with a tracker${names ? ` (${names})` : ''} → no tracker` : '', r.state === 'available' ? 'mod shops take cars with a red tracker (what Randy’s “¡Dale Mamba!” unlocks; he may not offer it after)' : '', left > 0 ? `${money(left)} car${left === 1 ? '' : 's'} not in a garage or out with you: Save Doctor says what to do` : ''].filter(Boolean).join(' · '); }
    if (f.id === 'gangops') { const r = rows[0]; return `${money(r.value)} of ${money(r.max)} cleared now → ${money(r.max)}/${money(r.max)} in the stats menu (counter only)`; }
    if (f.id === 'record') { const r = rows[0]; return `${money(r.deaths || 0)} deaths, ${money(r.arrests || 0)} arrests now → all 0`; }
    if (f.id === 'clean') { const r = rows[0]; return `Both characters: ${money(r.marks || 0)} marks${r.dirt ? `, dirt ${money(r.dirt)}` : ''} now → clean`; }
    if (f.id === 'trophies') { const done = rows.reduce((a,r)=>a + (r.done ?? r.value),0), all = rows.reduce((a,r)=>a + (r.total || r.max),0); return `${money(done)} of ${money(all)} records now · achievements, cheats, action awards & every challenge to complete`; }
    if (f.id === 'collect') { const r = rows[0]; const left = collectLeft(r); return `${money(r.value)} of ${money(r.max)} found now · ${left ? left + '. The checklist lines fill up when the game gives these' : 'checklist lines to 100%'}`; }
    if (f.id === 'cheats') { const r = rows[0]; return r ? `${money(r.done ?? r.value)} of ${money(r.total || r.max)} cheats unlocked now → all ${money(r.total || r.max)} (the game gives them when the story ends)` : ''; }
    // 2026-12-10 Exploration pack (Trial, Whiteshark's contribution)
    if (f.id === 'uniquecars') { const r = rows[0]; if (!r) return ''; return Number(r.have) >= Number(r.all) && Number(r.pages) > 0 ? 'All unique cars are listed → fixes the Standout page counts' : `${money(r.have || 0)} of ${money(r.all || 0)} unique cars discovered now → all ${money(r.all || 0)}`; }
    if (f.id === 'stunts') { const r = rows[0]; return r ? `${money(r.have || 0)} of ${money(r.all || 0)} stunts done now → all, with their map marks. No made-up records.` : ''; }
    if (f.id === 'waink') { const r = rows[0]; if (!r) return '';
      if (r.locked) { const why = (r.waiting || []).map(w=>({story:'finish the story (100%)', wyman:'collect Wyman’s 5 cars'})[w]).filter(Boolean); return 'Locked for safety: ' + (why.length ? why.join(' and ') : 'finish the story (100%)') + ' first'; }
      return `${money(r.have || 0)} of ${money(r.all || 0)} scans found now → all, with the map`; }
    if (f.id === 'activities') { const r = rows[0]; if (!r) return ''; const LBL = {races:'Races', racechallenges:'Race challenges', shootingranges:'Ranges', drones:'Drones'};
      return (r.lines || []).map(l=>`${LBL[l.key] || l.name} ${money(l.have || 0)}/${money(l.all || 0)}`).join(' · ') + ' → all. The game then gives trophies that cannot be taken back.' + (Number(r.closed) > 0 ? ` · ${money(r.closed)} shooting ranges were never opened in the game: open them once, then turn this on again` : ''); }
    if (f.id === 'fishing') { const r = rows[0]; return r ? `${money(r.have || 0)} of ${money(r.all || 0)} fish have a largest catch now → all. The weights are made up (the game needs a number).` : ''; }
    if (f.id === 'explore') { const r = rows[0]; return 'Does all of these in one click, plus animals, weapons, vehicles and shops on the map.' + (r && r.wainkLocked ? ' WAiNK stays locked until the story is done.' : ''); }
    return per;
  }
  // ---- 0.8.5 (owner: "no packages ... categories from up ... very smooth, very bright"): one row of bright category
  // tiles; a tile opens only its category. A category holds its rows, its catalog tabs and its "Get all" switches (the old
  // Packages features, each one alone: all of it in one click, or pick below). Tiers and preloads are gone.
  const CATS = [
    {id:'money', icon:'money', name:'Money', hint:'Bank, savings, cash', groups:['money'], feats:['money']},
    {id:'character', icon:'heart', name:'Character & Skills', hint:'Skills, health, focus', groups:['skills','character','more'], feats:['skills','health','focus','relationship','record','clean','profile','rellock']},
    // 2026-12-11 Characters (Trial; every build since 1.0.5): be Mandy, Vicki and the others, and go back (ui/characters.js)
    {id:'characters', icon:'users', trial:true, get name() { return CH?.name() || ''; }, get hint() { return CH?.hint() || ''; }},
    {id:'vehicles', icon:'car', name:'Vehicles', hint:'Cars, garages, swap', tabs:['vehicles'], feats:['properties','upgrades','tracker']},
    // 2026-12-14 Car Editor (Trial; the owner: "same a section only for car editor like a tab category"): ui/careditor.js
    {id:'careditor', icon:'car', trial:true, get name() { return window.CarEditor?.words(carEditorHost()).name || ''; }, get hint() { return window.CarEditor?.words(carEditorHost()).hint || ''; }},
    {id:'weapons', icon:'weapon', name:'Weapons', hint:'Guns, ammo, items', groups:['ammo'], tabs:['weapons'], feats:['weapons','ammo','variants','goldcamo','medals']},
    // 2026-12-11 (the owner: "Outfits have to have its own category ... why unlock all cloth in the clothes, remove it"): two
    // categories. "All clothing" stays a part of Max everything, without a box of its own here
    {id:'clothing', icon:'shirt', name:'Clothes', hint:'Tops, shoes, jewelry', groups:['wardrobe'], tabs:['wardrobe']},
    {id:'outfits', icon:'hanger', name:'Outfits', hint:'Ready-made, your own', get intro() { return t('ozIntro'); }, tabs:['presets']},
    // 2026-12-11 Share codes (Trial): ui/share.js, a tab of its own (the owner: "maybe we have to have its own tab")
    {id:'share', icon:'share', trial:true, get name() { return t('shcName'); }, get hint() { return t('shcHint'); }},
    {id:'tattoos', icon:'user', name:'Tattoos', hint:'Every tattoo', tabs:['tattoos'], feats:['tattoos']},
    {id:'trophies', icon:'star', name:'Trophies & Map', hint:'Trophies, finds, map', groups:['map'], tabs:['trophies'], feats:['map','collect','trophies','gangops','cheats'],
      // 2026-12-10: the Exploration pack, its own titled group below the cards (shown when the save has one of its rows)
      pack:{title:'Exploration pack · Trial', note:'Added by Whiteshark (community). New: keep a backup of your save.', feats:XPACK}},
    // 2026-12-10 Completion (Trial): Save Garage's Completion tab by NotHGM, ui/completion.js. Not in a library copy
    {id:'completion', icon:'check', trial:true, get name() { return t('cxTab'); }, get hint() { return t('cxHint'); }},
  ];
  let edCat = 'money';
  const CX = typeof window.CompletionTab === 'function' ? window.CompletionTab({esc, icon, t, tv:(k, v)=>tv(k, v), money, skeleton, render, request, blocked, root, MOCK, lang:()=>lang, file:()=>selected === LIB ? '' : selected}) : null;
  const cxCount = () => CX && selected !== LIB ? CX.count() : 0;
  // 2026-12-11 Characters (Trial): ui/characters.js and its pictures were in the owner's build only (every build has them
  // since 1.0.5), so index.html does not name the file. It is asked for when the engine sends the looks (state.characters):
  // a build without it shows no tile and asks for nothing. If it does not come, there is no tile either.
  let CH = null, chAsked = false;
  function chLoad() {
    if (CH || PART === 'side' || !state?.characters?.looks?.length) return;
    if (typeof window.CharactersTab === 'function') {
      CH = window.CharactersTab({esc, icon, face, who:WHO, blocked, lang:()=>lang, trial:()=>t('trialTag'), trialTag:()=>t('reviewTrial'), looks:()=>state?.characters?.looks || [],
        row:n=>rowOf('characters', n), kept:n=>state?.characters?.kept?.[selected]?.[n] || null, slotName:slotLabel, seen:f=>PIC_SEEN.has(f),
        hold:lookKeep, release:lookBack, held:n=>!!lookKept[n], changed:()=>{ syncPicks(); render(); }});
      return;
    }
    if (chAsked) return;
    chAsked = true;
    const el = document.createElement('script');
    el.src = 'characters.js'; el.onload = ()=>render();
    document.head.append(el);
  }
  const chCount = () => CH && selected !== LIB ? CH.count() : 0;
  // A card's picture stays unseen (styles: .feature-pic .fa-pimg) until its file has loaded once (PIC_SEEN, set by the load
  // listener on root): what sits under it shows meanwhile, and for good where the file is not there (no broken-picture sign)
  const PIC_SEEN = new Set();
  function featureCard(f) {
    const on = pack.on.has(f.id), open = featureOpen(f), none = !featureItems(f).length, locked = featureLocked(f);   // 2026-12-10: a locked row says why
    return `<button type="button" class="feature ecat-feat ${on ? 'on' : ''} ${open ? '' : 'full'}${f.trial ? ' trial-feat' : ''}${locked ? ' locked' : ''}" data-action="toggleFeature" data-feature="${f.id}" aria-pressed="${on}" ${blocked() || locked || (!open && !on) ? 'disabled' : ''}><span class="feature-check" aria-hidden="true">${on ? icon('check') : ''}</span>${icon(f.icon)}<span class="feature-text"><strong>${esc(f.name)}${f.trial ? ' <em class="trial-chip">Trial</em>' : ''}</strong><small>${esc(open || locked ? featureNote(f) : none ? 'Nothing to add in this save' : 'Already full in this save')}</small></span></button>`;
  }
  const catFeats = c => (c.feats || []).map(id=>FEATURES.find(f=>f.id === id)).filter(f=>f && (featureItems(f).length || f.id === 'money'));
  // what a category holds in this save: its rows (by group), its catalog tabs that exist, its switches
  function catParts(c, slot, rowsOf, tabsHere) {
    const rows = (c.groups || []).flatMap(g=>rowsOf(g)), tabs = (c.tabs || []).filter(t=>tabsHere.has(t)), feats = catFeats(c);
    if (c.id === 'share') return {rows, tabs, feats, xfeats:[], any:!!window.ShareCodes && (tabsHere.has('vehicles') || tabsHere.has('presets'))};   // 2026-12-11 Share codes: there when cars or outfits can go in
    if (c.id === 'careditor') return {rows, tabs, feats, xfeats:[], any:!!window.CarEditor && tabsHere.has('vehicles') && slot.file !== LIB};
    const xfeats = catFeats({feats:c.pack?.feats});   // 2026-12-10: the category's own Trial group (Exploration pack)
    return {rows, tabs, feats, xfeats, any:(c.id === 'completion' && !!CX && slot.file !== LIB) || (c.id === 'characters' && !!CH && slot.file !== LIB && !!(rowOf('characters', 0) || rowOf('characters', 1))) || rows.length > 0 || tabs.length > 0 || feats.length > 0 || xfeats.length > 0};
  }
  // 2026-12-10: a category's own Trial group (Trophies & Map: the Exploration pack), titled, below its other cards
  function xpackBlock(c, Q) {
    if (!c.pack || !Q.xfeats?.length) return '';
    return `<section class="veh-more xpack" id="xpack-${c.id}"><h3 class="veh-h">${icon(c.pack.icon || 'map')}<span>${esc(c.pack.title)}</span><small>${esc(c.pack.note)}</small></h3><div class="ecat-feats">${Q.xfeats.map(featureCard).join('')}</div></section>`;
  }
  function catPicked(c, picked, rows) {
    const tabN = (c.tabs || []).reduce((a,t)=>a + (picked[t] || 0), 0);
    const rowN = rows.filter(i=>{ const v = parseAmount(draft[itemKey(i)]); return v !== null && (v !== i.value || i.kind === 'bank' && keepsRow(i)); }).length;
    return tabN + rowN + (c.id === 'completion' ? cxCount() : c.id === 'characters' ? chCount() : 0);
  }
  // 2026-12-11 (the owner: "better images with animated photos of what they offer ... super organized and in line together"):
  // every tile has the same build: one photo (the first of its strip ui/cats/<id>.webp, made by tools/make_cat_pics.py), the
  // name, one short line. 2026-12-12 the photo stands still (the owner: "dont switch it keep it static man", "like dont switch
  // images"): it used to fade through the strip's four photos. --ecat-h: the half row (two even rows on a narrower page);
  // --ecat-c: the longest name, so all names have one size that fits on one line. Looks: ui/cats.css
  const catPic = (id, frames) => frames.map(k=>`<svg class="ecat-f" viewBox="0 0 320 320" preserveAspectRatio="xMidYMid slice" focusable="false"><image href="cats/${id}.webp" x="${k ? -320 * k : 0}" width="1280" height="320"/></svg>`).join('');
  const catHint = (c, k) => k ? th('tabPicked',{n:`<b>${money(k)}</b>`}) : esc(c.hint);
  function catBar(list, picked, partsOf) {
    const n = list.length;
    return `<div class="ecat-bar" style="--ecat-n:${n};--ecat-h:${Math.ceil(n / 2)};--ecat-c:${Math.max(8, ...list.map(c=>c.name.length))}" role="tablist" aria-label="Categories">${list.map(c=>{ const on = edCat === c.id, k = catPicked(c, picked, partsOf(c).rows);
      return `<button type="button" role="tab" class="ecat-tile ecat-${c.id}${on ? ' on' : ''}" id="cat-${c.id}" data-action="edCat" data-cat="${c.id}" aria-selected="${on}" aria-controls="ecat-pane-${c.id}"><span class="ecat-pic" aria-hidden="true">${catPic(c.id, [0])}</span><span class="ecat-rim" aria-hidden="true"></span><span class="ecat-name">${esc(c.name)}</span>${c.trial ? `<em class="trial-chip ecat-trial">${esc(t('trialTag'))}</em>` : ''}<small class="ecat-hint">${catHint(c, k)}</small></button>`; }).join('')}</div>`;
  }
  // 2026-12-11 The rail: all categories in one slim row at the top of the page once the tiles have scrolled away (spyChapter).
  // It took the place of the strip in the bottom bar (the owner: "remove this as well")
  function catRail(list) {
    return `<nav class="cat-rail" id="cat-rail" aria-label="Categories"><div class="cat-rail-in" id="cat-rail-in">${list.map(c=>{ const on = edCat === c.id;
      return `<button type="button" class="rail-btn ecat-${c.id}${on ? ' on' : ''}" id="rail-${c.id}" data-action="edCat" data-cat="${c.id}" data-jump="1"${on ? ' aria-current="true"' : ''}><span class="rail-pic" aria-hidden="true">${catPic(c.id, [0])}</span><span>${esc(c.name)}</span></button>`; }).join('')}</div></nav>`;
  }
  function exportNote() {
    // Every download also leaves dated, decrypted copies in Documents (for other save tools such as XenoSaves).
    const d = state?.exportDir;
    if (!d || PHONE) return '';
    const shown = d.includes('GTA VI Saves') ? 'Documents › GTA VI Saves › ' + d.split(/[\\/]/).pop() : d;
    // 2026-12-05, the owner: say it is for advanced users only, so everyone else can ignore it
    return `<div class="export-note">${icon('folder')}<span><span class="adv-tag">Advanced users only</span> Decrypted copies of these saves: <b>${esc(shown)}</b><small class="adv-hint">For other save tools. Don’t know what this is? You can ignore it.</small></span>${button('Open folder','open_export','row-btn',blocked())}</div>`;
  }
  // 2026-12-12 (audit): a manual save is named as the game numbers it, from 1 (SARC0000 is Manual save 1, SARC0001 Manual save 2)
  function slotLabel(file) { const m = String(file || '').match(/SARC0*(\d+)/i); return m ? `Manual save ${Number(m[1]) + 1}` : 'Autosave'; }
  // 2026-12-05 (owner): the save list shows the game's own completion and when the game saved it. 2026-12-12: the time the
  // game's Load menu lists, in the PS5's clock (an edited save keeps it in the game, so it keeps it here; "Prepared" marks it)
  function slotMeta(s) {
    return [s.progress == null ? '' : tv('slotPct',{p:pctText(s.progress)}), gameTime(saveT(s))].filter(Boolean).join(' · ');
  }
  function pctText(p) { return `${Number(p).toFixed(1).replace(/\.0$/, '')}%`; }
  // 2026-12-05 (0.5.0), the owner: every save in Save Swap's list gets a star, a name of his own, an info card (what is
  // inside) and Delete. Kept on this PC (engine swap_labels.json, POST /api/swap_label). Delete only takes a save off this
  // list (the Deleted tab puts it back): no file is deleted. The game never sees any of it.
  let swapLabelsDemo = {};
  const swapLabels = () => (MOCK ? swapLabelsDemo : aux.swap?.data?.labels) || {};
  const swapLab = id => swapLabels()[id] || {};
  // 0.7.6, the owner: other PS5 users (his users) must not show; "i want only the ones i upload from
  // folders and from my main ps5". Save Swap lists only MY PS5 accounts (kept on this PC) and folders; every other PS5
  // user waits, hidden, behind "Other PS5 users" where one can be marked as mine. Nothing is deleted.
  const SWAP_MINE_KEY = 'axo.swapMine';
  let swapMineList = [];
  try { swapMineList = JSON.parse(localStorage.getItem(SWAP_MINE_KEY) || '[]'); if (!Array.isArray(swapMineList)) swapMineList = []; } catch { swapMineList = []; }
  const swapIsPs5 = u => !/^(Folder|Friend|Community): /.test(u || '');
  const swapShown = (i, mineSet) => !swapIsPs5(i.user) || mineSet.has(i.user || 'Unknown user');   // my PS5 accounts, every folder, friend's and Community save
  // 2026-12-12 (the owner: "recent saves"): ★ first (0.5.0), then the newest in the game's Load menu, the % last
  const swapOrder = (a,b)=>(swapFavOf(b) ? 1 : 0) - (swapFavOf(a) ? 1 : 0) || saveT(b) - saveT(a) || (b.progress ?? -1) - (a.progress ?? -1);
  // 0.5.6: a save copied in again and again (the same file, name, time and %) counts once; the first of the list stays
  // (Save Swap's older downloads, and the Restore my saves guide: review 2 of 1.0.3)
  const swapOnce = list => { const k = new Set(); return list.filter(i=>{ const key = `${i.file}|${i.subtitle}|${i.gameSaved || ''}|${i.progress ?? ''}`; if (k.has(key)) return false; k.add(key); return true; }); };
  function swapMineSet(items) {
    if (swapMineList.length) return new Set(swapMineList);
    let me = state?.user?.name || '', best = '';     // none marked yet: the account in use (else the newest download's)
    if (!me) for (const s of items || []) if (swapIsPs5(s.user) && /^\d{8}-\d{6}$/.test(s.where || '') && s.where > best) { best = s.where; me = s.user; }
    return new Set(me ? [me] : []);
  }
  function swapMineToggle(u, items) {
    const set = swapMineSet(items);
    if (set.has(u)) set.delete(u); else set.add(u);
    swapMineList = [...set];
    try { localStorage.setItem(SWAP_MINE_KEY, JSON.stringify(swapMineList)); } catch { /* this page only */ }
  }
  const SWAP_KEEP_DAYS = 7;   // 0.5.6 Clean up: what is newer than this (on this PC) or ★ stays in the list
  const swapStale = list => { const cut = Date.now() / 1000 - SWAP_KEEP_DAYS * 86400; return list.filter(i=>!swapLab(i.id).del && !swapFavOf(i) && (i.saved || 0) < cut); };
  async function setSwapLabel(ids, patch) {
    if (MOCK) {
      const now = Math.floor(Date.now() / 1000);
      for (const id of ids) {
        const v = {...swapLabelsDemo[id]};
        if ('name' in patch) { if (patch.name) v.name = patch.name; else delete v.name; }
        if ('fav' in patch) { if (patch.fav) v.fav = true; else delete v.fav; }
        if ('del' in patch) { if (patch.del) v.del = now; else delete v.del; }
        if (Object.keys(v).length) swapLabelsDemo[id] = v; else delete swapLabelsDemo[id];
      }
      render(); return true;
    }
    try {
      const d = await request('swap_label', {ids, ...patch});
      if (aux.swap?.data && d && typeof d.labels === 'object' && d.labels) aux.swap.data.labels = d.labels;
      render(); return true;
    } catch (e) { toast(e?.detail || e?.code || 'That change was not saved', 'error'); render(); return false; }
  }
  // the info card (ⓘ on a save): its name, PS5 user or folder, a completion ring and what it holds (POST /api/swap_cars)
  function swapInfoView() {
    const items = aux.swap?.data?.items || [], i = swap.info ? items.find(x=>x.id === swap.info) : null;
    if (!i || exited || offline) return '';
    const L = swapLabOf(i), game = i.subtitle || slotLabel(i.file), title = L.name || game, who = i.user || 'Unknown user', folder = /^Folder: /.test(who);
    const fresh = Date.now() - (swap.infoAt || 0) < 400 ? ' enter' : '';   // the pop plays once, not on every redraw
    const p = i.progress != null && Number.isFinite(Number(i.progress)) ? Math.max(0, Math.min(100, Number(i.progress))) : null;
    const ring = p == null ? '' : `<div class="si-ring${p >= 99.5 ? ' full' : ''}${fresh}" style="--si-p:${p.toFixed(1)}" role="img" aria-label="${esc(pctText(p) + ' complete')}"><b>${esc(pctText(p))}</b><small>complete</small></div>`;
    const when = gameTime(saveT(i));   // 2026-12-12: as the game's Load menu lists it
    const sum = swapCarsView(i.id) || `<div class="swap-sum">${skeleton(1)}</div>`;
    const acts = L.del ? button('↺ Restore to the list','swapRestore','primary',false,`data-id="${esc(i.id)}"`)
      : `${button(L.fav ? '★ Favorite' : '☆ Add to favorites','swapFav',`ghost small-btn si-fav${L.fav ? ' on' : ''}`,false,`data-id="${esc(i.id)}"`)}${button('✎ Rename','swapRen','ghost small-btn',false,`data-id="${esc(i.id)}"`)}${button(t('insName'),'inspectOpen','ghost small-btn',false,`data-ins="${esc(i.id)}"`)}${swap.multi ? '' : button('Pick this save →','swapInfoPick','primary',blocked() || swap.pick === i.id,`data-id="${esc(i.id)}"`)}`;
    return `<div class="si-scrim${fresh}" data-action="swapInfoClose"></div><section class="si-card${fresh}${L.fav ? ' fav' : ''}" role="dialog" aria-modal="true" aria-labelledby="si-title"><button type="button" class="wn-x" data-action="swapInfoClose" aria-label="Close">${icon('x')}</button><div class="si-glow" aria-hidden="true"></div><div class="si-head">${ring}<div class="si-titles"><div class="si-eyebrow">${icon(folder ? 'folder' : 'user')}<span>${esc(folder ? 'Folder ' + who.slice(8) : 'PS5 user ' + who)}</span></div><h2 id="si-title">${L.fav ? '<span class="swap-star" aria-label="Favorite">★</span> ' : ''}${esc(title)}</h2>${L.name ? `<p class="si-game">In the game: “${esc(game)}”</p>` : ''}<p class="si-meta">${esc(slotLabel(i.file))} · saved in game ${esc(when)}${i.region ? ` · <span class="region-badge">${esc(i.region)}</span>` : ''}${L.del ? ' · <b class="si-gone">In Deleted</b>' : ''}</p></div></div>${sum}<div class="actions si-actions">${acts}</div></section>`;
  }
  // Save Swap (2026-12-03): the cars in the picked save, with their pictures, before it goes in (POST /api/swap_cars, read only)
  const swapCars = new Map();
  async function loadSwapCars(id) {
    if (!id || swapCars.has(id) && !swapCars.get(id).error) return;
    swapCars.set(id, {loading:true}); render();
    try { const d = MOCK ? window.SaveDemo.swapCars(id) : await request('swap_cars',{id}); swapCars.set(id, {cars:Array.isArray(d?.cars) ? d.cars : null, summary:(d && typeof d.summary === 'object') ? d.summary : null}); }
    catch (e) { swapCars.set(id, {error:e?.detail || e?.code || String(e)}); }
    render();
  }
  // 2026-12-05, the owner: no car pictures here; what the chosen save holds, as numbers, in clear groups
  function swapCarsView(id) {
    const x = swapCars.get(id);
    if (!x) return '';
    if (x.loading) return `<div class="swap-sum">${skeleton(1)}</div>`;
    if (x.error) return `<p class="inline-error small">${esc(x.error)}</p>`;
    const m = x.summary;
    if (!m) return `<p class="muted small swap-sum">What this save holds could not be read. The swap itself still works.</p>`;
    const n = v => v == null ? '—' : money(v);
    const stat = (label, v, max, cls = '') => v == null ? '' : `<div class="ss-stat${max != null && v >= max ? ' full' : ''}${cls ? ' ' + cls : ''}"><b>${n(v)}</b>${max != null ? `<small>/ ${n(max)}</small>` : ''}<span>${esc(label)}</span></div>`;
    const vm = (label, o) => o ? stat(label, o.v, o.max) : '';
    const box = (ic, title, body, cls = '') => body ? `<section class="ss-box ${cls}"><h4>${typeof ic === 'number' ? face(ic) : icon(ic)}<span>${esc(title)}</span></h4><div class="ss-grid">${body}</div></section>` : '';
    const g = m.garage || {}, mo = m.money || {}, pr = m.progress || {};
    const ch = (k, c) => !c ? '' : box(k, WHO[k], vm('weapons', c.weapons) + vm('variants in save', c.variants) + vm('clothing items', c.clothes) + vm('saved outfits', c.outfits) + (c.skills ? stat('skills full', c.skills.full, c.skills.of) : ''), k ? 'jason' : 'lucia');
    return `<div class="swap-sum"><h3 class="ss-title">${icon('save')}<span>What this save holds</span></h3><div class="ss-boxes">`
      + box('money', 'Money', stat('bank', mo.bank, null, 'cash') + stat('cash', mo.cash, null, 'cash') + stat('savings', mo.savings, null, 'cash'), 'money')
      + box('car', 'Cars & garages', stat('cars', g.cars, g.limit) + stat('garages', g.garages) + stat('garage spots used', g.spots != null ? g.spots - (g.free || 0) : null, g.spots), 'garage')
      + ch(0, (m.chars || [])[0]) + ch(1, (m.chars || [])[1])
      + box('map', 'Progress', vm('map revealed', pr.map) + vm('collectibles', pr.collectibles) + vm('records & awards', pr.records), 'progress')
      // 0.8.5e: the game keeps only the first 40 cars of the list (the owner's PS5, 2026-12-09); the cars past it, by name
      + `</div>${g.cut > 0 ? `<p class="cat-warn small ss-cut">${icon('alert')}<span><b>${n(g.cars)} cars: the game keeps only the first ${n(g.limit)}.</b> Not in the game: <b>${esc((g.cutNames || []).join(', '))}</b>. After the swap, open Edit save, then Vehicles, and press Remove on ${n(g.cut)} other car${g.cut === 1 ? '' : 's'}.</span></p>` : ''}</div>`;
  }
  const swapCarsAll = new Set();
  function swapCard(slot) {
    // Save Swap: the whole game of another save (any PS5 user, from a download on this PC) goes into this user's save, which
    // keeps its own account ID, title and region. Edits and packages then build on it; Restore puts the old save back.
    // 2026-12-04, the owner: simpler. One button opens it (no fold to find), the sources are tabs (each PS5 user or folder,
    // plus All saves), a folder is added with Browse only, and the From → Into line says exactly what is swapped.
    const sw = aux.swap || {}, allItems = sw.data?.items || [], who = state.user?.name || 'this user', target = slot.subtitle || slotLabel(slot.file);
    const mineSet = swapMineSet(allItems), items = allItems.filter(i=>swapShown(i, mineSet) || i.id === swap.pick);
    const hiddenU = [...new Set(allItems.filter(i=>swapIsPs5(i.user) && !mineSet.has(i.user || 'Unknown user') && !swapLab(i.id).del).map(i=>i.user || 'Unknown user'))].sort((a,b)=>a.localeCompare(b));
    // 2026-12-05 (0.5.0), the owner: ★ favorites first and in their own tab, his own names, ⓘ what is inside, Delete (the
    // Deleted tab puts a save back; nothing is deleted from the PC)
    const lab = swapLabOf, live = items.filter(i=>!lab(i).del), binned = items.filter(i=>lab(i).del), favs = allItems.filter(i=>swapFavOf(i) && !lab(i).del);   // 0.7.7 (owner): a starred save always shows, also from an account not marked mine
    const tab = swap.tab === 'fav' && favs.length ? 'fav' : swap.tab === 'del' && binned.length ? 'del' : '';
    const name = i => i.user || 'Unknown user', users = [...new Set(live.map(name))];
    const all = !tab && swap.user === '*', user = tab ? '' : all ? '*' : users.includes(swap.user) ? swap.user : users[0] || '';
    const day = s => new Date(s * 1000).toLocaleString([], {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});   // this PC's clock: a download's day (sessDay)
    const mine = (tab === 'fav' ? favs : tab === 'del' ? binned : live.filter(i=>all || name(i) === user)).sort(swapOrder);   // ★ first, then as the game's Load menu
    // 0.5.6, the owner: "straight to the point, what my current download have it will show ... why u go to previous old
    // ones and show them, its a mess". A PS5 user's list shows only its newest download (and ★ saves, and the picked
    // one); older downloads wait behind "Show older downloads", where a save copied in again and again counts once.
    const isSession = w => /^\d{8}-\d{6}$/.test(w || '');
    const latest = !tab && !all && user && !/^Folder: /.test(user) ? mine.map(i=>i.where).filter(isSession).sort().at(-1) || '' : '';
    const once = swapOnce;
    const newest = latest ? mine.filter(i=>i.where === latest || swapFavOf(i) || i.id === swap.pick) : mine;
    const olderN = latest ? once(mine).filter(i=>!newest.includes(i)).length : 0;
    const view = latest && !swap.older ? newest : latest ? once(mine) : mine;
    const sessDay = w => { const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)/.exec(w || ''); return m ? day(new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000) : ''; };
    const best = view.filter(i=>i.progress != null).sort((a,b)=>b.progress - a.progress)[0];
    const chosen = live.find(i=>i.id === swap.pick), done = slot.swappedFrom;
    const isDone = done && chosen && done.user === chosen.user && done.subtitle === chosen.subtitle && done.file === chosen.file;
    const isFolder = u => /^Folder: /.test(u);
    // 2026-12-05, the owner: only the source in use shows; every other user and folder waits behind "Show all"
    const shown = users.filter(u=>u === user);   // the others are in the drop-down (2026-12-05 owner: "drop down ... or back out like hide")
    // 0.5.6, the owner: "a loooot ... remove them completely, only the things we upload recently or we put as favorite can
    // stay". Clean up moves every save that is not ★ and not from the last 7 days to Deleted (no file leaves the PC).
    const stale = swapStale(live), cleanBtn = !tab && stale.length ? `<button type="button" class="swx-tool swap-clean${swap.clean ? ' sure' : ''}" data-action="swapClean" title="${esc('Moves them to Deleted. Nothing is deleted from your PC, and Deleted puts them back.')}">${icon('trash')}<span>${swap.clean ? `Sure? Move ${stale.length} older ${stale.length === 1 ? 'save' : 'saves'} to Deleted` : 'Clean up'}</span>${swap.clean ? '' : `<small>keep only ★ and the last ${SWAP_KEEP_DAYS} days (${stale.length} older)</small>`}</button>` : '';
    const favChip = favs.length ? `<button type="button" class="swx-tool swap-chip-fav ${tab === 'fav' ? 'on' : ''}" data-action="swapTab" data-tab="fav" aria-pressed="${tab === 'fav'}"><span class="swap-star" aria-hidden="true">★</span><span>Favorites</span> <small>${favs.length}</small></button>` : '';
    const delChip = binned.length ? `<button type="button" class="swx-tool swap-chip-del ${tab === 'del' ? 'on' : ''}" data-action="swapTab" data-tab="del" aria-pressed="${tab === 'del'}">${icon('trash')}<span>Deleted</span> <small>${binned.length}</small></button>` : '';
    const curName = u => isFolder(u) ? u.replace(/^Folder: /, '') : u, curKind = u => isFolder(u) ? 'Folder' : /^(Friend|Community): /.test(u) ? u.split(':')[0] : 'My PS5 account';
    const chips = (tab ? `<span class="swx-cur-none">${tab === 'fav' ? '★ Favorites, from every source' : 'Deleted saves'}</span>` : all ? `<span class="swx-cur-none">${icon('save')}All ${live.length} saves</span>` : '') + shown.map(u=>`<button type="button" class="swap-chip swx-cur ${u === user ? 'on' : ''}" data-action="swapUser" data-user="${esc(u)}" aria-pressed="${u === user}"><span class="swx-cur-ic${isFolder(u) ? ' fold' : ''}">${icon(isFolder(u) ? 'folder' : 'user')}</span><span class="swx-cur-text"><em>${esc(curKind(u))}</em><span>${esc(curName(u).replace(/^(Friend|Community): /, ''))}</span></span> <small>${live.filter(i=>name(i) === u).length}</small></button>`).join('')
      + (users.length > 1 || (tab && users.length) || hiddenU.length ? `<button type="button" class="swap-more swap-dropbtn${swap.showAll ? ' open' : ''}" data-action="swapShowAll" aria-expanded="${!!swap.showAll}" aria-controls="swap-drop">${icon('grid')}<span>${swap.showAll ? 'Close' : `Change source (${users.length})`}</span><span class="sd-caret" aria-hidden="true">▾</span></button>` : '');
    const toolsRow = favChip + delChip + cleanBtn;
    // the drop-down: a search box, PS5 users and folders in two groups, each with its count and newest save; a pick closes it
    const sdNewest = u => Math.max(0, ...live.filter(i=>name(i) === u).map(saveT));   // its newest save in the game's Load menu
    const sdRow = u => { const n = live.filter(i=>name(i) === u).length, w = sdNewest(u);
      return `<button type="button" class="swap-chip sd-row${u === user && !all && !tab ? ' on' : ''}" data-action="swapUser" data-user="${esc(u)}" data-q="${esc(u.toLowerCase())}" aria-pressed="${u === user && !all && !tab}"${swap.q && !u.toLowerCase().includes(swap.q) ? ' hidden' : ''}><span class="sd-ic${isFolder(u) ? ' fold' : ''}">${icon(isFolder(u) ? 'folder' : 'user')}</span><span class="sd-name">${esc(isFolder(u) ? u.replace(/^Folder: /, '') : u)}</span><small>${n} ${n === 1 ? 'save' : 'saves'}${w ? ' · ' + esc(gameTime(w)) : ''}</small></button>`; };
    const psU = users.filter(u=>!isFolder(u)).sort((a,b)=>sdNewest(b) - sdNewest(a)), fdU = users.filter(isFolder).sort((a,b)=>sdNewest(b) - sdNewest(a));
    const sdGroup = (title, list) => list.length ? `<div class="sd-group"><h5>${esc(title)} <small>${list.length}</small></h5><div class="sd-list">${list.map(sdRow).join('')}</div></div>` : '';
    const mineRow = (u, on) => `<div class="sd-mine-row${on ? ' on' : ''}"><span class="sd-ic">${icon('user')}</span><span class="sd-name">${esc(u)}</span><small>${allItems.filter(i=>(i.user || 'Unknown user') === u).length} saves</small><button type="button" class="btn small-btn ${on ? 'ghost' : 'primary'}" data-action="swapMine" data-user="${esc(u)}">${on ? 'Not mine' : 'This is mine'}</button></div>`;
    const mineU = [...mineSet].filter(u=>allItems.some(i=>(i.user || 'Unknown user') === u));
    const hiddenBox = hiddenU.length || swap.showHidden ? `<div class="sd-hidden${swap.showHidden ? ' open' : ''}"><button type="button" class="sd-hidden-btn" data-action="swapHidden" aria-expanded="${!!swap.showHidden}">${icon('lock')}<span><b>${hiddenU.length} other PS5 ${hiddenU.length === 1 ? 'user is' : 'users are'} hidden</b><small>Only your own PS5 accounts and your folders show here. Open to mark which accounts are yours.</small></span><span class="sd-caret" aria-hidden="true">▾</span></button>${swap.showHidden ? `<div class="sd-mine">${mineU.map(u=>mineRow(u, true)).join('')}${hiddenU.map(u=>mineRow(u, false)).join('')}</div>` : ''}</div>` : '';
    const dropPanel = `<div class="swap-drop" id="swap-drop"><div class="sd-head"><input class="text-input sd-search" id="swap-q" type="search" placeholder="Find a user or folder" aria-label="Find a user or folder" autocomplete="off" spellcheck="false" value="${esc(swap.q || '')}">${users.length > 1 ? `<button type="button" class="swap-tab-all ${all ? 'on' : ''}" data-action="swapUser" data-user="*" aria-pressed="${all}">${icon('save')}<span>All saves</span> <small>${live.length}</small></button>` : ''}<button type="button" class="sd-close" data-action="swapShowAll" aria-label="Hide users and folders">${icon('x')}</button></div>${sdGroup('My PS5 accounts', psU)}${sdGroup('Folders', fdU)}${hiddenBox}</div>`;
    const srcLabel = all ? 'all saves on this PC' : isFolder(user) ? `the folder “${user.replace(/^Folder: /, '')}”` : `PS5 user ${user}`;
    const fresh = !all && isFolder(user) && user === swap.want;
    const delAllBtn = !all && user && mine.length && (!olderN || swap.older) ? button(swap.delAll === user ? `Sure? Delete all ${mine.length}` : `Delete all ${mine.length}`,'swapDelAll',`ghost small-btn swap-delall${swap.delAll === user ? ' sure' : ''}`,false,`data-user="${esc(user)}" title="${esc('Take every save of ' + user.replace(/^Folder: /, 'the folder ') + ' off this list (Deleted puts them back)')}"`) : '';
    const tabGuide = tab === 'fav' ? `<div class="swap-guide fav"><span class="swap-star" aria-hidden="true">★</span><span><b>Your ${mine.length} favorite ${mine.length === 1 ? 'save' : 'saves'}</b>, from every PS5 user and folder. ${swap.multi ? `Tick up to ${SWAP_MANY_MAX} below.` : 'Pick ONE below to copy it.'}</span></div>`
      : tab === 'del' ? `<div class="swap-guide del">${icon('trash')}<span><b>${mine.length} deleted ${mine.length === 1 ? 'save' : 'saves'}.</b> They are off the list, not off your PC. Restore puts one back.</span>${button('Restore all','swapRestoreAll','ghost small-btn')}</div>` : '';
    const guide = tab ? tabGuide : items.length && user ? `<div class="swap-guide${fresh ? ' fresh' : ''}">${icon(fresh ? 'sparkle' : isFolder(user) ? 'folder' : 'user')}<span>${fresh ? `<b>These are the saves we just opened from ${esc(srcLabel)}.</b> ${swap.multi ? `Tick up to ${SWAP_MANY_MAX} of them below.` : 'Pick ONE of them below: it is the save that gets copied.'}` : `${latest && !swap.older ? `<b>Your newest download from ${esc(srcLabel)}</b> (${esc(sessDay(latest))}): ${view.length} ${view.length === 1 ? 'save' : 'saves'}.` : `<b>Showing ${view.length} ${view.length === 1 ? 'save' : 'saves'} from ${esc(srcLabel)}${latest ? ', every download' : ''}.</b>`} ${swap.multi ? `Tick up to ${SWAP_MANY_MAX} below, then choose where each one goes.` : 'Pick ONE below to copy it.'}`}</span>${delAllBtn}</div>` : '';
    const tool = (action, i, ic, label, cls = '') => `<button type="button" class="swap-tool ${cls}" data-action="${action}" data-id="${esc(i.id)}" title="${esc(label)}" aria-label="${esc(label)}">${ic}</button>`;
    const tools = i => { const L = lab(i); return `<div class="swap-tools" role="group" aria-label="${esc('Save tools: ' + (L.name || i.subtitle || slotLabel(i.file)))}">${tool('swapInfo', i, icon('info'), 'What is inside', 'info')}${tab === 'del' ? tool('swapRestore', i, icon('undo'), 'Restore to the list', 'restore') : tool('swapFav', i, L.fav ? '★' : '☆', L.fav ? 'Remove from favorites' : 'Add to favorites', L.fav ? 'fav on' : 'fav') + tool('swapRen', i, icon('edit'), 'Rename (in this tool only)', 'ren') + tool('swapDel', i, icon('trash'), 'Delete from this list', 'del')}</div>`; };
    const renRow = i => `<div class="swap-src renaming" data-src="${esc(i.id)}"><div class="swap-ren-row"><input class="text-input swap-ren-input" id="swap-ren" data-id="${esc(i.id)}" maxlength="40" placeholder="${esc(i.subtitle || slotLabel(i.file))}" value="${esc(lab(i).name || '')}" autocomplete="off" spellcheck="false" aria-label="${esc('A name for ' + (i.subtitle || slotLabel(i.file)))}">${button('Save name','swapRenDone','primary small-btn',false,`data-id="${esc(i.id)}"`)}${button('Cancel','swapRenCancel','ghost small-btn')}</div><small class="muted">Only in this tool: the game keeps “${esc(i.subtitle || slotLabel(i.file))}”. Empty takes the name off.</small></div>`;
    const card = (i,k) => swap.ren === i.id ? renRow(i) : `<div class="swap-src${lab(i).fav ? ' fav' : ''}${tab === 'del' ? ' gone' : ''}" data-src="${esc(i.id)}"${lab(i).fav ? ' data-fav="1"' : ''}>${tab === 'del' ? pickGone(i) : pick(i,k)}${tools(i)}</div>`;
    const pickGone = i => `<div class="car-pick swap-pick swap-gone"><span class="gun-text"><span class="gun-name">${esc(lab(i).name || i.subtitle || slotLabel(i.file))}</span><small>${esc(name(i).replace(/^Folder: /, 'Folder '))} · ${esc(slotLabel(i.file))} · saved in game ${esc(gameTime(saveT(i)))}</small></span>${i.progress != null ? `<span class="tag">${pctText(i.progress)}</span>` : ''}</div>`;
    const pick = (i,k) => `<label class="car-pick swap-pick ${(swap.multi ? swap.many.has(i.id) : swap.pick === i.id) ? 'on' : ''}${swap.newFrom && (i.user || 'Unknown user') === swap.newFrom ? ' swap-new' : ''}">${swap.newFrom && (i.user || 'Unknown user') === swap.newFrom ? '<span class="swap-new-tag">Just added</span>' : ''}${swap.multi ? `<input type="checkbox" data-swapm="${esc(i.id)}" aria-label="${esc('Copy from ' + name(i) + ': ' + (lab(i).name || i.subtitle || slotLabel(i.file)))}" ${swap.many.has(i.id) ? 'checked' : ''} ${blocked() || (!swap.many.has(i.id) && swap.many.size >= SWAP_MANY_MAX) ? 'disabled' : ''}>` : `<input type="radio" name="swap-src" data-swap="${esc(i.id)}" aria-label="${esc('Copy from ' + name(i) + ': ' + (lab(i).name || i.subtitle || slotLabel(i.file)))}" ${swap.pick === i.id ? 'checked' : ''} ${blocked() ? 'disabled' : ''}>`}<span class="gun-text"><span class="gun-name">${lab(i).fav ? '<span class="swap-star" aria-label="Favorite">★</span>' : ''}${esc(lab(i).name || i.subtitle || slotLabel(i.file))}</span>${lab(i).name ? `<small class="swap-src-game">In the game: “${esc(i.subtitle || slotLabel(i.file))}”</small>` : ''}<small>${all || tab ? `${esc(name(i))} · ` : ''}${esc(slotLabel(i.file))} · saved in game ${esc(gameTime(saveT(i)))}${i === best && mine.length > 1 ? ' · most complete' : ''}</small></span>${i.region ? `<span class="region-badge" title="${esc(i.title || '')}">${esc(i.region)}</span>` : ''}${i.progress != null ? `<span class="tag ${i.progress >= 99.5 ? 'ok' : ''}">${pctText(i.progress)}</span>` : ''}</label>`;
    // 2026-12-05 (owner): "add folder is very not seen ... a nice folder look, yellow and glowing", first in the row
    const addFolderBtn = PHONE ? browseButtons() : `<button type="button" class="swap-folder" data-action="swapBrowse" aria-label="Add a folder: browse your PC or a USB stick for saves" ${blocked() ? 'disabled' : ''}><span class="sf-ico" aria-hidden="true"><svg viewBox="0 0 48 40"><defs><linearGradient id="sfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset="1" stop-color="#ffb21e"/></linearGradient></defs><path d="M3 8a4 4 0 0 1 4-4h11l5 5h18a4 4 0 0 1 4 4v3H3z" fill="#e9a20f"/><path d="M2 15a3 3 0 0 1 3-3h38a3 3 0 0 1 3 3l-2 19a4 4 0 0 1-4 3.6H8a4 4 0 0 1-4-3.6z" fill="url(#sfg)"/><path d="M24 18v12M18 24h12" stroke="#7a4a00" stroke-width="3" stroke-linecap="round"/></svg></span><span class="sf-text"><b>Add a folder</b><small>Browse your PC or a USB stick for saves</small></span></button>`;
    const list = sw.loading ? skeleton(2) : sw.error ? `<p class="inline-error">${esc(sw.error)}</p>` : !sw.data ? ''
      : `<div class="swap-step"><span class="swap-num">1</span><b>Copy from</b><small>The % is the game’s own completion.</small></div>`
        + `<div class="swx"><div class="swx-row"><div class="swx-src"><span class="swx-lab">Showing saves from</span><div class="swap-tabs" role="group" aria-label="Where the save comes from">${chips}</div></div>${PHONE ? '' : `<div class="swx-add">${addFolderBtn}</div>`}</div>`
        + `${toolsRow ? `<div class="swx-tools" role="group" aria-label="Favorites, Deleted and Clean up">${toolsRow}</div>` : ''}${PHONE ? addFolderBtn : ''}${swap.showAll && (users.length || hiddenU.length) ? dropPanel : ''}${guide}</div>`
        + (!items.length ? (hiddenU.length ? '<p class="muted small">No saves from your own PS5 accounts or folders yet. Press “Add a folder”, or open “Change source” to mark which PS5 accounts are yours.</p>' : '<p class="muted small">No saves on this PC yet. Download the PS5 user whose save you want to copy, or press “Add a folder…”.</p>') : !mine.length && !tab ? '<p class="muted small">Every save is in Deleted. Open “Deleted” to bring one back.</p>' : `<div class="car-grid swap-grid">${view.map(card).join('')}</div>${olderN ? `<div class="swap-older-row">${button(swap.older ? 'Show only the newest download' : `Show older downloads (${olderN})`,'swapOlder','ghost small-btn swap-older')}</div>` : ''}${chosen ? swapCarsView(chosen.id) : ''}`)
        + `<div class="swap-step"><span class="swap-num">2</span><b>Into</b><span>${esc(who)}’s “${esc(target)}” · ${esc(slotLabel(slot.file))}${slot.region ? ` · <span class="region-badge">${esc(slot.region)}</span>` : ''}</span><small>To use another of ${esc(who)}’s saves, choose it at the top. You can swap into several saves: each one goes up in the same upload.</small></div>`;
    // 2026-12-04, the owner: the two saves are linked by a moving beam, so it is clear what goes where, and one sentence
    // says it straight: which save is copied, into which one, and what that replaces.
    const srcName = chosen ? name(chosen) : '', srcFolder = chosen && isFolder(srcName);
    const end = (cls, label, ic, title, sub, empty, art = '') => `<div class="swap-end ${cls}${empty ? ' empty' : ''}${art ? ' has-art' : ''}"><span class="swap-end-ico">${art || icon(ic)}</span><span class="swap-end-text"><small>${esc(label)}</small><b>${esc(title)}</b><span>${sub}</span></span></div>`;
    const fromEnd = chosen ? end('from', srcFolder ? 'From this folder' : 'From this PS5 user', srcFolder ? 'folder' : 'user', chosen.subtitle || slotLabel(chosen.file), `${esc(srcName.replace(/^Folder: /, ''))} · ${esc(slotLabel(chosen.file))}${chosen.progress != null ? ` · <b class="swap-pct">${pctText(chosen.progress)}</b>` : ''}`, false)
      : end('from', 'From', 'save', 'Pick a save above', 'A user’s save or one from a folder', true);
    const intoEnd = end('into', 'Into this PS5 user', 'user', target, `<b class="swap-ps5user">${icon('user')}${esc(who)}</b> · ${esc(slotLabel(slot.file))}${slot.region ? ` · ${esc(slot.region)}` : ''}`, false, ps5Art('idle', 'swap-ps5'));   // 2026-12-05, the owner: say PS5 user, show our PS5
    const beam = `<div class="swap-beam${chosen ? ' live' : ''}" aria-hidden="true"><span class="beam-line"></span><span class="beam-dot"></span><span class="beam-dot d2"></span><span class="beam-dot d3"></span><span class="beam-head">${icon('chevron')}</span><span class="beam-tag">${chosen ? (isDone ? 'Swapped' : 'Will be copied into') : 'Waiting for a save'}</span></div>`;
    const say = chosen ? (isDone ? `<p class="swap-say done">${icon('check')}<span>Done: <b>${esc(who)}</b>’s “${esc(target)}” now holds the game from <b>“${esc(chosen.subtitle || slotLabel(chosen.file))}”</b>.</span></p>`
      : `<p class="swap-say">${icon('alert')}<span><b>“${esc(chosen.subtitle || slotLabel(chosen.file))}”</b> from <b>${esc(srcName.replace(/^Folder: /, srcFolder ? 'folder ' : ''))}</b> will replace <b>${esc(who)}</b>’s <b>“${esc(target)}”</b>. Its story, money, cars and everything else are copied over; ${esc(who)}’s PS5 account stays the owner${chosen.title && slot.title && chosen.title !== slot.title ? ` and the region is converted ${esc(chosen.region || chosen.title)} → ${esc(slot.region || slot.title)}` : ''}. Restore on the Upload page puts the old save back.</span></p>`) : '';
    const linkBox = sw.data && items.length ? `<div class="swap-link${chosen ? ' on' : ''}">${fromEnd}${beam}${intoEnd}</div>${say}` : '';
    const go = chosen && !isDone && sw.data ? `<div class="actions swap-go">${button('Swap into ' + who + ' →','swap','primary swap-btn',blocked())}</div>` : '';
    const note = done ? `<div class="swap-done">${icon('check')}<span><b>${esc(who)}</b>’s “${esc(target)}” now holds <b>${esc(done.user || 'another')}</b>’s “${esc(done.subtitle || slotLabel(done.file))}”${done.progress != null ? ` (${pctText(done.progress)})` : ''}. Make your edits below and press ${esc(t('generate'))}, or go straight to Upload.</span></div>` : '';
    const opened = !!(sw.data || sw.loading || sw.error);
    const hero = `<div class="swap-hero">${icon('refresh')}<div class="swap-hero-text"><h2>Save Swap <span class="tag">Optional</span></h2><p>Put another save’s whole game (story, money, cars) into <b>${esc(who)}</b>’s “${esc(target)}”. ${esc(who)}’s PS5 account stays the owner; Restore on the Upload page puts the old save back. Only copy saves from your own accounts.</p></div><div class="swap-hero-btns">${opened ? `${button('Refresh','swapLoad','ghost small-btn',blocked() || !!sw.loading)}${button('Close','swapClose','ghost small-btn')}` : button('Choose a save to swap in','swapLoad','primary',blocked() || !!sw.loading)}</div></div>`;
    // 2026-12-04, the owner: "highlight 2 or 3 saves and swap them" - Pick several: tick up to SWAP_MANY_MAX saves, choose
    // which of this user's saves each one goes into, one button swaps them all (POST /api/swap_many), one Upload sends them
    const modeBtn = sw.data && items.length ? `<div class="swap-mode">${button(swap.multi ? 'Pick one save' : `Pick several saves (up to ${SWAP_MANY_MAX})`,'swapMulti','ghost small-btn',blocked())}</div>` : '';
    const body = swap.multi && sw.data ? `${list.replace(/<div class="swap-step"><span class="swap-num">2<\/span>[\s\S]*$/, '')}${manyView(items, who)}` : `${list}${linkBox}${go}`;
    return `<section class="group swap-card${opened ? ' open' : ''}" id="swap-box">${restoreLine('swap', !!done)}${hero}${opened ? `<div class="swap-body">${modeBtn}${body}</div>` : ''}${note}</section>`;
  }
  const SWAP_MANY_MAX = 3;
  const swapTargets = () => (state.slots || []).filter(s=>!s.locked);
  function swapManyAdd(id) {             // a ticked save goes into the save on the page first, then the next one not taken
    const used = new Set(swap.many.values()), t = swapTargets();
    const into = [selected, ...t.map(s=>s.file)].find(f=>f && t.some(s=>s.file === f) && !used.has(f));
    if (into) swap.many.set(id, into);
  }
  function manyView(items, who) {
    // 2026-12-04, the owner: "know exactly which save swaps with which", with the same moving beam as one swap: each pick
    // is its own From -> beam -> Into card (numbered), and the Into save can be changed right under it
    const end = (cls, label, ic, title, sub) => `<div class="swap-end ${cls}"><span class="swap-end-ico">${icon(ic)}</span><span class="swap-end-text"><small>${esc(label)}</small><b>${esc(title)}</b><span>${sub}</span></span></div>`;
    const beam = n => `<div class="swap-beam live" aria-hidden="true"><span class="beam-line"></span><span class="beam-dot"></span><span class="beam-dot d2"></span><span class="beam-dot d3"></span><span class="beam-head">${icon('chevron')}</span><span class="beam-tag">Swap ${n}: copied into</span></div>`;
    const rows = [...swap.many].map(([id, into], n)=>{ const i = items.find(x=>x.id === id), t = swapTargets().find(s=>s.file === into); if (!i) return '';
      const src = (i.user || 'Unknown user').replace(/^Folder: /, 'folder '), folder = /^Folder: /.test(i.user || '');
      const opts = swapTargets().map(s=>`<option value="${esc(s.file)}" ${s.file === into ? 'selected' : ''}>${esc((saveLabel(s.file).name || s.subtitle || slotLabel(s.file)) + ' · ' + slotLabel(s.file))}</option>`).join('');
      const from = end('from', folder ? 'From this folder' : 'From this PS5 user', folder ? 'folder' : 'user', i.subtitle || slotLabel(i.file), `${esc(src)} · ${esc(slotLabel(i.file))}${i.progress != null ? ` · <b class="swap-pct">${pctText(i.progress)}</b>` : ''}`);
      const to = end('into', 'Into this PS5 user', 'user', t ? (saveLabel(t.file).name || t.subtitle || slotLabel(t.file)) : 'Choose a save', `<b class="swap-ps5user">${icon('user')}${esc(who)}</b>${t ? ` · ${esc(slotLabel(t.file))}${t.region ? ` · ${esc(t.region)}` : ''}` : ''}`);
      return `<li class="swap-many-row"><div class="swap-many-top"><span class="swap-num">${n + 1}</span><b>“${esc(i.subtitle || slotLabel(i.file))}” replaces ${esc(who)}’s “${esc(t ? (saveLabel(t.file).name || t.subtitle || slotLabel(t.file)) : '?')}”</b></div><div class="swap-link on">${from}${beam(n + 1)}${to}</div><label class="swap-many-into"><small>Change where swap ${n + 1} goes</small><select data-swapinto="${esc(id)}" ${blocked() ? 'disabled' : ''}>${opts}</select></label></li>`; }).join('');
    const into = [...swap.many.values()], clash = into.length !== new Set(into).size;
    const head = `<div class="swap-step"><span class="swap-num">2</span><b>Into</b><span>Choose which of ${esc(who)}’s saves each one replaces</span><small>Each of ${esc(who)}’s saves can take one. Restore on the Upload page puts them all back.</small></div>`;
    const go = swap.many.size ? `<div class="actions swap-go">${button(`Swap ${swap.many.size} ${swap.many.size === 1 ? 'save' : 'saves'} into ${who} →`,'swapMany','primary swap-btn',blocked() || clash)}</div>` : '';
    return `${head}${swap.many.size ? `<ul class="swap-many">${rows}</ul>` : `<p class="muted small">Tick the saves above.</p>`}${clash ? `<p class="inline-error">Two saves go into the same save of ${esc(who)}. Choose another one for one of them.</p>` : ''}${go}`;
  }
  // -------------------------------------------------------------------------------------------------------------------------
  // 0.4.0 catalog (notes\contract-0.4.0.md): vehicles for the phone list beside the Garage copies, weapons with pictures,
  // parts and finishes, clothes by name, saved outfits, and the Tattoos tab (0.3.x 'Outfits': they add slotid_tattoo items).
  // The lists come from POST /api/catalog (and /api/wardrobe_list) and are read on a tab click, when the Unlocks chapter
  // scrolls into view, or by "Show the vehicles" / "Try again"; never from render(). The engine sends the rows of the new
  // kinds (phonecars, gunkits, presets, outfitwear, garments) only for kinds released to this PS5 user (engine\tested.json,
  // or the owner's Test mode), so a kind that is not released shows nothing here. picBox is the one place that draws a
  // picture, and it always draws the picture's credit label (a button: the engine opens the source page in the browser).
  // Ideas from Neon Tide 0.5.18 (GPL-3.0-or-later), neon-save-editor/src (no code copied): ui.rs CATALOG_GROUPS, fn catalog
  // and fn weapon_picture (group chips, search over name, maker and class, trial badges, the picture's source label),
  // save.rs VEHICLE_LIMIT and owns_model (40 at most, one of each model), wardrobe_ui.rs '+ Outfit'.
  const tv = (key, vars = {}) => String(t(key) ?? key).replace(/\{(\w+)\}/g,(m,k)=>Object.hasOwn(vars,k) ? String(vars[k]) : m);
  const th = (key, vars = {}) => esc(String(t(key) ?? key)).replace(/\{(\w+)\}/g,(m,k)=>Object.hasOwn(vars,k) ? String(vars[k]) : m);
  const word = (table, key) => copy()[table]?.[key] || copy()[table]?.other || String(key || '');
  const pol = () => libMode() && state.libedit.policy && typeof state.libedit.policy === 'object' ? state.libedit.policy   // library: no Test mode
    : state?.policy && typeof state.policy === 'object' ? state.policy : null;
  const catOk = () => state?.catalog?.ok === true;
  const trialsOpen = () => pol()?.trials === true;
  const testOn = () => pol()?.testMode?.on === true;
  const catVersion = () => { const v = String(state?.catalog?.version || ''); return /^[0-9a-f]{8}$/.test(v) ? v : ''; };
  const rowOf = (kind, n = 0) => (currentSlot()?.items || []).find(i=>i.kind === kind && i.inv === n) || null;
  // 2026-12-10 / 12-11 Characters (Trial): a character who has another look in this save (the row's now) or gets one, or the
  // own one back, in this edit (a card picked). The engine refuses saved outfits and every "Wear it now" for that character
  // (money.patch: playas_look_on, playas_with_outfits), so the page never has them in the basket: syncPicks takes them out,
  // their picks are not offered (outfits.js lookOff, canWearPiece), Max everything and the Clothing card end in syncPicks too, and
  // the category says what it took out. Those picks are kept (lookKept) and come back when the card is taken off again in
  // the same edit (lookBack). The game's outfit list, the Outfit editor and clothes for the wardrobe stay
  const lookFor = n => { const now = rowOf('characters', n)?.now; return (now != null && now !== 'own') || rowOf('playas', n)?.value === 1 || !!CH?.pick(n); };
  const lookPicks = n => basket.presets[n].size + basket.pieces[n].size + basket.drops[n].size + (basket.wear[n] != null ? 1 : 0) + (basket.wearMain[n] ? 1 : 0);
  const lookKept = [null, null];   // per character: the picks the card took out when it was picked (null: none)
  const lookKeep = n => { lookKept[n] = lookPicks(n) ? {presets:[...basket.presets[n]], wear:basket.wear[n], made:basket.made[n], wearMain:basket.wearMain[n], pieces:[...basket.pieces[n]], drops:[...basket.drops[n]]} : null; };
  function lookBack(n) {           // the card taken off again: the kept picks, and with "All clothing" on the outfits as that card fills them
    const k = lookKept[n]; lookKept[n] = null;
    if (k) {
      const rows = wardUi.data[wardKey(n)] || [];
      for (const i of k.presets) basket.presets[n].add(i); basket.wear[n] = k.wear; basket.made[n] = k.made; basket.wearMain[n] = k.wearMain; for (const d of k.drops) basket.drops[n].add(d);
      // a worn piece only while she owns it or it is still picked to add: its box, or its whole row, can be unticked while the card is on
      for (const [slot, i] of k.pieces) { const x = rows.find(y=>y.i === i); if (x && x.slot === slot && (x.owned || wardUi.sel[n].has(i))) basket.pieces[n].set(slot, i); }
    }
    if (pack.on.has('wardrobe')) fillOutfits(n);
  }
  const lookOffText = n => CH ? CH.offText(n) : copy().errors.save_playas_look_on;
  // 2026-12-12 (audit): a character who keeps another character's look when the save loads (it is in the save and the way
  // back is not picked, or a look is picked in this edit). New outfits still go into the wardrobe, but that look stays on.
  // "Wear it now" stays off for that character; it is shown off, with why (wearOffWhy: key, the button's own name)
  const lookStays = n => { const p = CH?.pick(n); return p ? p !== 'own' : lookFor(n); };
  const lookStaysText = n => lookStays(n) ? tv('lookStays',{who:WHO[n]}) : '';
  const wearOffWhy = (n, key) => rowOf('presets', n) && lookFor(n) ? tv('wearOffLook',{button:t(key), who:WHO[n]}) : '';
  // Search: the letters and digits of every script count; accents are dropped (NFD, then U+0300-036F), the rest is put
  // together again (NFC: Japanese voiced marks stay), and every other run becomes one space. Words are ANDed. A query with
  // no letter or digit left matches nothing. Keys hold the English and the current language's class words.
  const normText = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g,'').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu,' ').trim();
  const matches = (key, q) => { const words = normText(q).split(' ').filter(Boolean); return words.length ? words.every(w=>key.includes(w)) : !String(q ?? '').trim(); };
  const keyCache = new WeakMap();
  function searchKey(item, parts) { const c = keyCache.get(item); if (c && c.lang === lang) return c.key; const key = ' ' + normText(parts().filter(Boolean).join(' ')) + ' '; keyCache.set(item,{lang,key}); return key; }
  const bothWords = (table, key) => [window.UI_COPY.en[table]?.[key], copy()[table]?.[key]];
  // The lists read for this save, by save, policy and kind (the engine's answer as it is).
  const cat = {data:{},loading:{},error:{}};
  const catKey = (kind, inv) => [draftVersion, catVersion(), JSON.stringify(pol()), kind, kind === 'vehicles' ? 0 : inv].join('|');
  const catGet = (kind, inv = 0) => cat.data[catKey(kind, inv)] || null;
  // 0.8.9: the engine sends every list of car parts once (neon_vehicles.pack_studio); each car gets its full studio back here,
  // so the rest of the page reads studio.mods as before. An answer without the shared lists (the demo) stays as it is.
  // review 2: the id a saved basket's old id is now (alias: merged in 0.8.9), with or without Car Studio choices after a '|'
  const vehId = (old, cat) => { const b = String(old).split('|')[0]; return cat?.alias?.[b] || b; };
  function unpackCatalog(d) {
    const T = d?.studio; if (!T || !Array.isArray(T.sets) || !Array.isArray(d.items)) return d;
    for (const c of d.items) {
      const s = c.studio; if (!s) continue;
      try {      // review 2: an unknown set, slot or option index: that car has no Car Studio (studio null), the list still opens
        const set = T.sets[s.set], {set:_, now, ...own} = s, {mods, ...lists} = set;
        c.studio = {...own, ...lists, mods:Object.fromEntries(mods.map(([slot, list, ok, pics, spots])=>{
          const [name, label, group] = T.slots[slot], opts = T.opts[list], at = i => { if (!Array.isArray(opts[i])) throw new RangeError('option'); return opts[i]; };
          if (!Array.isArray(opts)) throw new RangeError('options');
          return [name, {label, group, now:now[name] ?? null, opts, ok:ok.map(i=>at(i)[0]), pics:pics.map(i=>at(i)[1]), spots}];
        }))};
      } catch { c.studio = null; }
    }
    delete d.studio;
    return d;
  }
  async function loadCatalog(kind, inv = 0, force = false) {
    if (!catOk() || !currentSlot() || exited) return;
    if (kind === 'outfits' && !rowOf('presets', inv)) return;          // not released: the engine answers 409 not_released
    const key = catKey(kind, inv);
    if (cat.loading[key]) return cat.loading[key];   // 2026-12-11: being read already: who asks waits for it too (a pasted car said "no phone car list" meanwhile)
    if (!force && (cat.data[key] || cat.error[key])) return;
    let done; cat.loading[key] = new Promise(r=>{ done = r; }); delete cat.error[key]; render();
    try {
      const data = MOCK ? window.SaveDemo.catalog(kind, inv, scenario, state.policy) : await request('catalog',{slot:selected,kind,inv:kind === 'vehicles' ? 0 : inv});
      if (!data || typeof data !== 'object' || data.kind !== kind) throw {code:'catalog_missing'};   // ok false is an answer too: its why is shown
      cat.data[key] = kind === 'vehicles' ? unpackCatalog(data) : data;
    } catch (error) { cat.error[key] = String(error?.code || 'request_failed'); }
    delete cat.loading[key]; done();
    render();
  }
  function loadOpenTab() {               // the tab that is open, when the Unlocks chapter comes into view
    if (unlockTab === 'vehicles') void loadCatalog('vehicles');
    else if (unlockTab === 'weapons') void loadCatalog('weapons', armory.who);
    else if (unlockTab === 'presets') void loadCatalog('outfits', presetUi.who);
    else if (unlockTab === 'wardrobe' && wardItem(wardUi.who)) void loadWardrobe(wardUi.who);
  }
  // A list still being read, or one that could not be read (Try again reads it once more).
  function listGate(kind, inv, body, show = '') {
    const key = catKey(kind, inv);
    if (cat.loading[key]) return `<p class="muted small cat-state" role="status">${esc(t('catLoading'))}</p>`;
    if (cat.error[key]) return `<p class="inline-error cat-state" role="alert">${esc(copy().errors[cat.error[key]] || t('catFailed'))} ${button(t('catRetry'),'catRetry','row-btn',false,`data-kind="${kind}" data-inv="${inv}"`)}</p>`;
    if (!catGet(kind, inv)) return show ? `<div class="unlock-more">${button(show,'catShow','row-btn primary',false,`data-kind="${kind}" data-inv="${inv}"`)}</div>` : '';
    return body(catGet(kind, inv));
  }
  // The baskets of the new kinds (the 0.3.x kinds keep theirs in draft): phone list ids, weapon kit picks per character
  // ({add, finish, parts, wear}; a plain Add of a weapon with a 'gun' row stays today's 'gun' tick), saved outfits, the
  // outfit to wear, and "wear the main outfit again". Clothing keeps wardUi.sel (wardrobe_list indexes) as before.
  // 2026-12-04 trial (engine neon_properties): the garages picked to give (8-hex ids); the row's draft is owned + picks
  const propPick = new Set();
  const propRow = () => (currentSlot()?.items || []).find(i=>i.kind === 'properties') || null;
  function propSync() { const r = propRow(); if (!r) return; draft[itemKey(r)] = money(r.value + propPick.size); if (propPick.size) pack.on.add('properties'); else pack.on.delete('properties'); }
  // 2026-12-04 trial (engine neon_upgrades): picks per parked car {record key: Set of 'turbo' | 'transmission' | 'nitrous'}
  const upPick = new Map();
  const UP_ORDER = ['turbo','transmission','nitrous'], UP_NAME = {turbo:'Turbo', transmission:'Transmission', nitrous:'Nitrous'};   // both lists are drawn by ui/garage-page.js (ups, props); the names: Review
  const upRow = () => (currentSlot()?.items || []).find(i=>i.kind === 'upgrades') || null;
  const upCount = () => [...upPick.values()].reduce((n, x)=>n + x.size, 0);
  const upGoing = () => new Set(myCars().filter(c=>c.k && (repl.has(c.g) || gpGone.has(c.g) || scGone.has(c.g))).map(c=>c.k));   // cars that leave the save
  const upCars = () => { const out = upGoing(); return (upRow()?.cars || []).filter(c=>!out.has(c.key)); };
  function upTidy() { if (!upPick.size) return; const out = upGoing(), n = upPick.size; for (const k of out) upPick.delete(k); if (upPick.size !== n) upSync(); }
  function upSync() { const r = upRow(); if (!r) return; for (const [k, x] of [...upPick]) if (!x.size) upPick.delete(k); draft[itemKey(r)] = money(r.value + upCount()); if (upCount()) pack.on.add('upgrades'); else pack.on.delete('upgrades'); }
  // 2026-12-11 (review): an upgrade is a part of one Car Studio place (UP_SLOT), and a place holds one part: the engine
  // refuses a Prepare with both. A place with a pick in `studio`, whoever put it there, is taken: the card leaves that upgrade
  // out, and render() takes one out that was picked before (upClash).
  const UP_SLOT = {turbo:'Induction', transmission:'transmission', nitrous:'boost'};
  const upTaken = (k, u) => { const s = studio.get('own:' + k), p = s && window.CarEditor?.placeOf(UP_SLOT[u]); return !!s && !!(s.m?.[UP_SLOT[u]] || p && (s.f?.[p] || s.d?.[p])); }, upFree = c => c.canAdd.filter(u=>!upTaken(c.key, u));
  const upLeft = () => upCars().reduce((n, c)=>n + upFree(c).length, 0);
  function upFill(on) { upPick.clear(); if (on) for (const c of upCars()) if (upFree(c).length) upPick.set(c.key, new Set(upFree(c))); upSync(); }
  // why an upgrade cannot be picked: another part is in its place, or the Car Studio has a pick for it; only some cars offer the place there
  const upTip = (c, u) => upTaken(c.key, u) ? tv('upStudioTip',{part:UP_NAME[u]}) : c.blocked.includes(u) ? t('upOtherTip') + ((vehCat()?.items || []).some(x=>ownCopy(x, c.key) && x.studio?.mods?.[UP_SLOT[u]]?.opts?.length) ? ' ' + t('upOtherStudio') : '') : '';
  function upClash() {
    const out = new Set(); for (const [k, x] of upPick) for (const u of [...x]) if (upTaken(k, u)) { x.delete(u); out.add(u); }
    if (out.size) { upSync(); for (const u of out) toast(tv('upStudioTip',{part:UP_NAME[u]}),'error'); }
  }
  const basket = {veh:new Set(),guns:[new Map(),new Map()],presets:[new Set(),new Set()],wear:[null,null],made:['',''],wearMain:[false,false],pieces:[new Map(),new Map()],drops:[new Set(),new Set()],named:[new Set(),new Set()],nclear:[new Set(),new Set()],swap:[new Map(),new Map()],out:[new Map(),new Map()],cut:[new Map(),new Map()],worn:[new Map(),new Map()],oedit:[new Map(),new Map()],pocket:[new Set(),new Set()],tatAdd:[new Set(),new Set()],tatOff:[new Set(),new Set()],trophies:new Set()};   // drops: 2026-12-05 outfit replace, safe slots ('%08x') unticked; named / nclear: 0.6.5 the game's outfit list (outfits added, slots emptied); out / cut: ozSnap; worn: studioWear
  function resetBasket() {
    propPick.clear(); upPick.clear(); lookKept[0] = lookKept[1] = null;   // kept picks were made under the save and the rules before
    basket.veh.clear(); repl.clear(); rpUi.open = false; gmoves.clear(); gpGone.clear(); scGone.clear(); gpNew.clear(); gpDrag = ''; window.GaragePage?.reset(); if (typeof gpAdd === 'object') gpAdd.open = false;
    if (window.CarEditor?.isOpen()) window.CarEditor.close();
    studio.clear(); for (const k of Object.keys(ceRaw)) delete ceRaw[k]; studioUi.id = ''; studioUi.own = ''; studioUi.raw = null; vfUi.open = null; vfUi.sure = '';   // 2026-12-10: a Car Studio build belongs to this save: an owned car's tune and a new car's build (plate too)
    for (const n of [0, 1]) { basket.guns[n].clear(); basket.presets[n].clear(); basket.wear[n] = null; basket.made[n] = ''; basket.wearMain[n] = false; basket.pieces[n].clear(); basket.drops[n].clear(); basket.named[n].clear(); basket.nclear[n].clear(); basket.swap[n].clear(); basket.out[n].clear(); basket.cut[n].clear(); basket.worn[n].clear(); basket.oedit[n].clear(); basket.pocket[n].clear(); basket.tatAdd[n].clear(); basket.tatOff[n].clear(); wardUi.sel[n].clear(); wardUi.custom[n].clear(); }
    aux.oedit = null; aux.pocket = null; aux.tattoos = null; tatUi.q = ''; basket.trophies.clear(); aux.trophies = null;
    wardUi.code = {key:'',hex:'',n:0,res:null,loading:false,err:'',slot:''}; wardUi.f = ''; wardUi.pop = null;
    gunUi.kit = null;
    CX?.clear(); CH?.clear();   // 2026-12-10 Completion, 2026-12-11 Characters: their picks go with the others
    window.OutfitStudio?.forget?.();   // Create's Undo steps too: they would bring back what was taken away here (third review, N3)
    picksGoneSet();   // wave 3a: picks emptied while the engine holds this save prepared
  }
  // 2026-12-11 wave 3a (lead's brief, finding page-engine F1): the picks go on every draftVersion change (another save and
  // back, an engine restart, a page reload), but the engine may still hold the save prepared, and every Prepare starts from
  // the downloaded save (after a Save Swap: from the save swapped in, so the swap itself is never lost and is no reason to
  // warn). So when the picks are emptied while the selected save is prepared, the page remembers that save
  // and that Prepare, and says so (edit page, Review, the studio's save box) while the same Prepare is still there. A new
  // successful Prepare or Restore original (acceptState), another save, PS5 user or console end it. A warning only.
  let picksGone = null;   // {host, user, file, at: editedAt or null, changes: JSON}
  function picksGoneSet() {
    const s = libMode() ? null : currentSlot();
    picksGone = s?.modified ? {host:state?.console?.host, user:state?.user?.id, file:s.file, at:s.editedAt ?? null, changes:JSON.stringify(s.changes || [])} : null;
  }
  function picksWarnOn() {
    const g = picksGone, s = g && !libMode() && selected === g.file && state?.console?.host === g.host && state?.user?.id === g.user ? currentSlot() : null;
    const now = JSON.stringify(s?.changes || []);   // an engine restart empties the list of the same Prepare
    return !!s?.modified && (s.editedAt ?? null) === g.at && (now === g.changes || now === '[]') && (pwAll().length ? pwLost().length > 0 : !s.swappedFrom);
  }
  // the prepared changes the page knows, and those the next Prepare would replace: all but a Save Swap
  const pwAll = () => { const cur = currentSlot()?.changes; return cur?.length ? cur : JSON.parse(picksGone?.changes || '[]'); };
  const pwLost = () => pwAll().filter(c=>c?.kind !== 'swap');
  const PW_KIND = {outfit_editor:'kindPresets', pocket:'pwPocket'};   // change kinds kindLabel does not name
  function picksWarnText() {   // [head, body]; the page's own change names when there are 1 to 3 of them
    const names = [...new Set(pwLost().map(c=>PW_KIND[c?.kind] ? t(PW_KIND[c.kind]) : kindLabel(c?.kind)))];
    return [names.length && names.length <= 3 ? tv('pwHeadList',{list:names.join(', ')}) : t('pwHead'), upOld() ? t('pwBodyUp') : tv('pwBody',{button:t('generate')})];   // pwBodyUp: 2026-12-12, they are on the PS5 now
  }
  const picksWarn = () => { if (!picksWarnOn()) return ''; const [a, b] = picksWarnText(); return `<div class="banner warn picks-warn" id="picks-warn" role="alert">${icon('alert')}<span><strong>${esc(a)}</strong> ${esc(b)}</span></div>`; };
  const picksWarnLine = () => picksWarnOn() ? `<p class="picks-warn-line" id="picks-warn-review" role="note">${icon('alert')}<span>${esc(picksWarnText().join(' '))}</span></p>` : '';
  // The engine rows follow the baskets: newValue = value + picks (outfitwear 1 -> 0), so Review and Prepare see them.
  function syncPicks() {
    const set = (row, v) => { if (row) draft[itemKey(row)] = money(v); };
    replTidy();
    set(rowOf('phonecars', 0), (rowOf('phonecars', 0)?.value || 0) + basket.veh.size - replOut('phone').length);
    gpTidy(); scTidy(); upTidy(); set(rowOf('garagemove', 0), gmoves.size || gpGone.size || scGone.size ? 1 : 0);
    for (const n of [0, 1]) {
      set(rowOf('characters', n), CH?.pick(n) ? 1 : 0);
      if (lookFor(n)) { basket.presets[n].clear(); basket.wear[n] = null; basket.made[n] = ''; basket.wearMain[n] = false; basket.pieces[n].clear(); basket.drops[n].clear(); }   // 2026-12-10: never with another character's look
      const okDrop = new Set(dropsOf(n, catGet('outfits', n)).map(p=>p.slot));   // a worn one unticked: only while another is worn
      for (const k of [...basket.drops[n]]) if (!okDrop.has(k)) basket.drops[n].delete(k);
      const gk = rowOf('gunkits', n), pr = rowOf('presets', n), ow = rowOf('outfitwear', n), ga = rowOf('garments', n);
      if (gk) set(gk, gk.value + basket.guns[n].size);
      if (pr) set(pr, pr.value + basket.presets[n].size + piecesExtra(n) - basket.drops[n].size);
      if (ow) set(ow, basket.wearMain[n] ? 0 : ow.value);
      if (ga) set(ga, ga.value + wardExtras(n).length + wardUi.custom[n].size);
      if (selected === LIB) basket.oedit[n].clear();   // 2026-12-11 (review): Prepare never sends the Outfit editor's outfits for a library save, so none may wait there
      const nr = rowOf('named', n);                 // 0.6.5 the game's outfit list: + outfits added - slots emptied
      if (nr) set(nr, nr.value + basket.named[n].size - basket.nclear[n].size);
      wardSync(n);
    }
  }
  const CLASS_ICON = {motorcycle:'bike',bicycle:'bicycle',plane:'plane',helicopter:'heli',boat:'boat',police:'siren',emergency:'siren',military:'tank',work:'truck'};
  // The ONLY place that writes an <image> of a vehicle or weapon, and it always writes its credit label beside it: the
  // data's label as it is, in every language ("via GTA Wiki", "via XenoKing", "(c) GTABase.com"). The picture is the
  // item's own file stem (item.pic, as the engine sends it); no credit, no picture: the item gets its drawn class icon and
  // "No picture yet". The label is a button outside the tile's label (a button may not sit inside a label).
  function picBox(kind, item, forId = '', badges = '', big = false, stage = null) {
    const v = kind === 't' ? 't1' : kind === 'k' || kind === 'd' ? 'c1' : catVersion(), stem = String(item?.pic || '');   // 2026-12-13 tattoos (pic/t): their own version   // Community photos do not come from the catalog
    // a Car Studio car picture carries its own fingerprint (item.pv), so a changed picture is never shown from the cache
    const pv = /^[0-9a-f]{12}$/.test(item?.pv || '') ? `&p=${item.pv}` : '';
    // 2026-12-10: a garment's picture from savegarage.dev (item.sg = 'lucia/1a2b3c4d'), through the engine's pic/sg route, when this
    // build shows them (state.sgPics) and the site has one; else our own picture, else the category's icon
    const sg = kind === 'g' && item?.credit && sgPic(item.sg);
    const href = sg ? `pic/sg/${item.sg}.webp` : stem && item.credit && v && /^[a-z0-9_]{1,48}$/.test(stem) && !(kind === 'g' && picGone('g/' + stem)) ? `pic/${kind === 'v' && item.pk === 's' ? 's' : kind}/${stem}.webp?v=${v}${pv}` : '';   // 0.8.4: a standout's own photo (pic/s)
    const glyph = kind === 'v' || kind === 'c' || kind === 'm' || (kind === 'share' && item?.cls) ? ICONS[CLASS_ICON[item?.cls] || 'car'] : kind === 'g' ? ICONS[item?.icon] || ICONS.shirt : kind === 'share' ? ICONS.shirt : kind === 'k' || kind === 'd' ? ICONS.save : kind === 't' ? ICONS.user : ICONS.weapon;
    // 2026-12-06: a big outfit picture (the Outfits page's character stage) shows the whole figure, 360x689 as photographed
    const tall = kind === 'o' && big && !stage;
    const pho = kind === 'share' && (big || !!item?.card);   // 2026-12-11: a community car's photo, 4:3 (they come in any shape)
    const sqg = kind === 't' || (kind === 'g' && !stage && (big || !!item?.square));   // 2026-12-13: a tattoo's picture, whole, in a square   // 2026-12-10 Outfit studio and the Clothing cards: a clothes picture whole, in a square
    const fit = pho ? (big ? 'xMidYMid meet' : 'xMidYMid slice') : sqg ? 'xMidYMid meet' : kind === 'v' || kind === 'g' || kind === 'k' || kind === 'd' || tall ? 'xMidYMid slice' : kind === 'o' ? 'xMidYMin slice' : 'xMidYMid meet';   // cars and clothes fill the 16:9 box; weapons show whole; an outfit from the head down
    // Car Studio stage: a square picture, its body tinted by a preview colour (multiply keeps tyres, glass and shading),
    // zoomed with a CSS transform around a point (the front wheel)
    const sq = !!stage, W = sq ? 400 : tall ? 360 : 160, H = sq ? 400 : tall ? 689 : kind === 'o' ? 200 : sqg ? 160 : pho ? 120 : 90, tint = sq && /^#[0-9a-f]{6}$/i.test(stage.tint || '') ? stage.tint : '';
    const defs = tint ? `<defs><filter id="st-tint" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" type="saturate" values="0" result="g"/><feFlood flood-color="${tint}"/><feBlend in2="g" mode="multiply"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>` : '';
    // the stage shows the picture's middle 400x320 (5:4; the cars leave empty space above and below), so the zoom point
    // (a percent of the whole picture) is moved into that frame
    const zy = sq ? Math.min(100, Math.max(0, ((Number(stage.y) || 50) * 4 - 40) / 3.2)) : 0;
    // zoom: scale by zs and move the point to the middle of the frame, never past the picture's edges
    const zs = sq ? Math.max(1, Number(stage.s) || 1) : 1, mv = (p) => Math.min(0, Math.max(100 - 100 * zs, 50 - p * zs)).toFixed(1);
    const zoom = sq ? ` class="st-zoom" style="--zt:translate(${mv(Number(stage.x) || 50)}%,${mv(zy)}%) scale(${zs})"` : '';
    // wheels (picture units, 400 = the whole picture): kept out of the colour, and the picked rim drawn on the front one
    const wl = sq && Array.isArray(stage.wheels) ? stage.wheels.filter(w=>w.every(Number.isFinite)) : [];
    // the body-paint layer (measured on six.mics.dev's viewer: only the painted body), so the colour never touches
    // tyres, rims, glass or lights; without one, the wheels are masked out with ellipses
    const bodyStem = sq && /^[a-z0-9_]{1,48}$/.test(stage.body || '') && v ? stage.body : '';
    const bodyV = /^[0-9a-f]{12}$/.test(stage?.bodyV || '') ? `&p=${stage.bodyV}` : '';
    const mask = tint && !bodyStem && wl.length ? `<mask id="st-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="400"><rect width="400" height="400" fill="#fff"/>${wl.map(([x,y,rx,ry])=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#000"/>`).join('')}</mask>` : '';
    const rimStem = sq && /^rim_[a-z0-9_]{1,48}$/.test(stage.rim || '') && v ? stage.rim : '';
    // the rim thumbnails are 320x320 with the rim (its face to the right, as on the car) in about x 14-306, y 54-265
    // measured rim boxes ([l, t, r, b] in picture units): the rim art, mirrored (its face looks left on the car, the
    // thumbnail's right), its face (x 75-306, y 20-299 of 320) fitted to the box and clipped to the rim's ellipse
    const rimImg = `<image href="pic/r/${rimStem}.webp?v=${v}" width="320" height="320"`;   // the one rim <image>, used below
    const rb = sq && Array.isArray(stage.rimBoxes) ? stage.rimBoxes.filter(b=>Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1]) : [];
    const fitRim = (b, i) => { const sx = (b[2] - b[0]) / 231, sy = (b[3] - b[1]) / 279, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rx = (b[2] - b[0]) * .51, ry = (b[3] - b[1]) * .51;
      return `<g class="st-rim-on"><clipPath id="st-rc${i}"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}"/></clipPath><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="#0b0b0f"/><g clip-path="url(#st-rc${i})">${rimImg} transform="matrix(${(-sx).toFixed(4)} 0 0 ${sy.toFixed(4)} ${(b[0] + 306 * sx).toFixed(1)} ${(b[1] - 20 * sy).toFixed(1)})"/></g></g>`; };
    // only on a measured wheel: a guessed spot put rims beside the car (2026-12-03 audit, the Dominator), so a car without
    // a measured rim box shows the picked rim by name only (the tag), as bikes do, until its map shot is taken
    const rimArt = rimStem && rb.length ? rb.map(fitRim).join('') : '';
    const img = href ? `<image${sq ? ' id="st-img"' : ''} ${sg && !sgNow(item.sg) ? `data-sg="${esc(item.sg)}"` : `href="${esc(href)}"`} width="${W}" height="${H}" preserveAspectRatio="${sq ? 'xMidYMid meet' : fit}"${tint && !mask && !bodyStem ? ' filter="url(#st-tint)"' : ''}/>` : '';
    const soft = href && pho && big ? `<image class="pic-soft" href="${esc(href)}" width="160" height="120" preserveAspectRatio="xMidYMid slice"/>` : '';
    const tinted = href && tint && bodyStem ? `<image class="st-body" href="pic/c/${bodyStem}_body.webp?v=${v}${bodyV}" width="400" height="400" filter="url(#st-tint)"/>`
      : href && tint && mask ? `<use href="#st-img" filter="url(#st-tint)" mask="url(#st-mask)"/>` : '';
    // 0.5.1 (owner: "remove the small icon shirts in the middle"): the drawn icon only when there is no picture; clothes and
    // Car Studio pictures are cut-outs, so an icon under them showed through
    const ph = href ? '' : `<g class="ph" transform="${sq ? 'translate(152 152) scale(4)' : sqg ? 'translate(50 50) scale(2.5)' : pho ? 'translate(56 36) scale(2)' : 'translate(56 21) scale(2)'}">${glyph}</g>`;
    const svg = `<svg viewBox="${sq ? '0 40 400 320' : `0 0 ${W} ${H}`}" aria-hidden="true" focusable="false"${zoom}>${defs.replace('</defs>', mask + '</defs>')}${ph}${soft}${img}${tinted}${rimArt}</svg>`;
    const marks = badges ? `<span class="pic-badges">${badges}</span>` : '';
    const hit = forId ? `<label class="pic-hit" for="${esc(forId)}">${svg}${marks}</label>` : `<div class="pic-hit">${svg}${marks}</div>`;
    // 2026-12-03, the owner: no source label on the pictures; every source is named in About & credits instead
    const credit = href ? '' : `<span class="pic-none">${esc(t('picNone'))}</span>`;
    return `<div class="pic-box${big ? ' big' : ''}${sq ? ' stage' : ''}">${hit}${credit}</div>`;
  }
  // The pictures from savegarage.dev load when their card is seen, as in Save Garage itself: picBox writes data-sg, sgWatch
  // gives it the href once it is near the window. One the site does not have is remembered and drawn another way.
  // A picture that failed (his, or one of our own clothes pictures: 'g/<stem>') is drawn another way and asked again after a
  // minute, then 2, 4 ... 32 minutes, so one bad moment does not lose it until the page is loaded again.
  const sgMiss = new Map(), sgSeen = new Set(), SG_AGAIN = 60000;
  const picGone = x => (sgMiss.get(x)?.until || 0) > Date.now();
  const sgFits = x => !!state?.sgPics && typeof x === 'string' && /^(lucia|jason)\/[0-9a-f]{8}$/.test(x);
  const sgPic = x => sgFits(x) && !picGone(x);
  function sgAgain() {   // every second (tick): when a wait is over, the pages with clothes pictures are drawn again
    const now = Date.now(); let due = false;
    for (const m of sgMiss.values()) if (!m.asked && m.until <= now) m.asked = due = true;
    if (due && root.querySelector('.cl, .oz')) render();
  }
  const sgNow = x => sgSeen.has(x) || typeof IntersectionObserver !== 'function';
  let sgEye = null, sgDraw = false;
  function sgWatch() {
    if (!state?.sgPics || typeof IntersectionObserver !== 'function') return;
    sgEye = sgEye || new IntersectionObserver(list=>{ for (const e of list) { if (!e.isIntersecting) continue;
      sgEye.unobserve(e.target); const x = e.target.getAttribute('data-sg'); if (!x) continue;
      sgSeen.add(x); e.target.removeAttribute('data-sg'); e.target.setAttribute('href', `pic/sg/${x}.webp`); } }, {rootMargin:'250px'});
    sgEye.disconnect();
    root.querySelectorAll('image[data-sg]').forEach(el=>sgEye.observe(el));
  }
  root.addEventListener('error', event=>{   // no picture there, or no internet: our own picture or the icon, without a broken box
    const href = event.target?.getAttribute?.('href') || '', m = /^pic\/sg\/((?:lucia|jason)\/[0-9a-f]{8})\.webp$/.exec(href) || /^pic\/(g\/[a-z0-9_]{1,48})\.webp(?:\?|$)/.exec(href);
    if (!m || picGone(m[1])) return;
    const n = (sgMiss.get(m[1])?.n || 0) + 1;
    sgMiss.set(m[1], {n, until:Date.now() + SG_AGAIN * 2 ** Math.min(n - 1, 5), asked:false});
    if (!sgDraw) { sgDraw = true; (window.requestAnimationFrame || (f=>Promise.resolve().then(f)))(()=>{ sgDraw = false; render(); }); }
  }, true);
  // A credit click asks the engine to open the picture's page (its own data; never a URL from the page). A second click on
  // the same picture within 1.5 s does nothing (Date.now(), no timer). The demo only says what would open.
  let lastCredit = {id:'',at:0};
  async function openCredit(kind, id, label) {
    const k = kind + ':' + id, now = Date.now();
    if (!/^[vwcrmgt]$/.test(kind) || !/^[a-z0-9_]{1,48}$/.test(id) || (lastCredit.id === k && now - lastCredit.at < 1500)) return;
    lastCredit = {id:k,at:now};
    if (MOCK) { toast(tv('picCreditDemo',{credit:label})); return; }
    try { await request('open_credit',{kind,id}); toast(t('picCreditOpened')); }
    catch (error) { toast(copy().errors[error.code] || t('picCreditFailed'),'error'); }
  }
  const TRIAL_TITLE = {aircraft:'trialAircraft',police:'trialPolice',shared:'trialShared',untried:'trialUntried',kit:'trialKit',part:'trialPart',finish:'trialFinish',outfit:'trialOutfit',garment:'trialGarment'};
  const trialTag = (why, locked = false) => `<span class="tag trial" title="${esc(locked ? t('trialLocked') : t(TRIAL_TITLE[why] || 'trialUntried'))}">${esc(t('trialTag'))}</span>`;
  const trialNote = n => `<p class="cat-trial">${icon('alert')}<span>${esc(tv('trialPicked',{n}))}</span></p>`;
  const lockedMain = (name, sub) => `<div class="pic-main locked" title="${esc(t('trialLocked'))}">${icon('lock')}<span class="pic-text"><span class="pic-name">${esc(name)}</span><small>${esc(sub)}</small></span></div>`;
  const whoSeg = (action, cur, list, count) => `<div class="segmented" role="group" aria-label="${esc(t('whoLabel'))}">${list.map(n=>`<button type="button" class="seg ${cur === n ? 'on' : ''}" data-action="${action}" data-who="${n}" aria-pressed="${cur === n}">${face(n)}${esc(WHO[n])} <small>${count(n)}</small></button>`).join('')}</div>`;

  // ---- Vehicles: Phone list (new) and Garage copies (0.3.x Cars) -----------------------------------------------------------
  function carItems() { return (currentSlot()?.items || []).filter(i=>i.kind === 'car'); }
  const vehCat = () => catGet('vehicles');
  const garageInfo = c => (vehCat()?.garage || []).find(g=>g.i === c.idx) || null;   // Neon Tide's name and photo by the Garage copies index
  const carName = c => garageInfo(c)?.name || c.name;
  const garageTicked = idx => carItems().some(c=>c.idx === idx && !c.value && draft[itemKey(c)] === '1');
  function phoneByGarage() {             // Garage copies index -> a phone list car of the same model picked in this basket
    const m = new Map();
    for (const it of vehCat()?.items || []) if (it.garage !== null && it.garage !== undefined && basket.veh.has(it.id)) m.set(it.garage, it);
    return m;
  }
  const GARAGE_GROUPS = [['Cars','gcCars'],['Emergency & military','gcEmergency'],['Helicopters','gcHeli'],['Unnamed','gcUnnamed']];
  const gcGroup = c => t((GARAGE_GROUPS.find(g=>g[0] === (c.cls || 'Cars')) || GARAGE_GROUPS[0])[1]);
  function carsShown(cars = carItems()) {
    const q = carUi.q.trim();
    return cars.filter(c=>(carUi.cls === 'All' || (c.cls || 'Cars') === carUi.cls) && (!q || matches(searchKey(c,()=>[carName(c),c.name,c.model,gcGroup(c)]), q)));
  }
  // 2026-12-03: cars an editor put in the hidden pool list (a save with no personal car): Scooter Bros does not show them
  function phoneFix() { return (currentSlot()?.items || []).find(i=>i.kind === 'phonefix' && !i.value) || null; }
  function phoneFixNote() {
    const fix = phoneFix();
    if (!fix) return '';
    const on = draft[itemKey(fix)] === '1', n = Number(fix.cars) || 0;
    return `<div class="note car-fix">${icon('alert')}<span><b>${money(n)} ${n === 1 ? 'car' : 'cars'} you added ${n === 1 ? 'is' : 'are'} not in the Scooter Bros app.</b> This save had no personal car, so ${n === 1 ? 'it' : 'they'} went to a hidden list. Move moves ${n === 1 ? 'it' : 'them'} into Lucia’s own car list (the one Scooter Bros shows). <span class="trial">${esc(t('trialTag'))}</span></span>${button(on ? 'Will move ✓' : 'Move to Scooter Bros', 'phoneRepair', 'row-btn', blocked(), `aria-pressed="${on}"`)}</div>`;
  }
  function carFix() { return (currentSlot()?.items || []).find(i=>i.kind === 'carfix' && !i.value) || null; }
  function carFixNote() {
    // Cars added by an older editor version kept the finished save's garage and spot, so Scooter Bros could not deliver them.
    const fix = carFix();
    if (!fix) return '';
    const on = draft[itemKey(fix)] === '1', n = Number(fix.cars) || 0;
    return `<div class="note car-fix">${icon('alert')}<span>${esc(tv('gcFix',{n}))}</span>${button(on ? t('gcWillRepair') : t('gcRepair'), 'carsRepair', 'row-btn', blocked(), `aria-pressed="${on}"`)}</div>`;
  }
  function carsCard(slot, inTab = false) {
    // Each ticked car is copied, with its mods, into a free spot of Lucia's garages; never more than the free spots. The
    // engine leaves out the Garage copies of the 8 aircraft and the Blade 500 boat (owner's choice 9).
    const cars = slot.items.filter(i=>i.kind === 'car');
    if (!cars.length) return carFixNote();
    const free = (Number(slot.garageFree) || 0) + replOut('garage').length + gpGone.size, ticked = cars.filter(c=>!c.value && draft[itemKey(c)] === '1').length, left = free - ticked;
    const pics = !!vehCat(), phoneBy = phoneByGarage();
    const pick = c => { const key = itemKey(c), on = !c.value && draft[key] === '1', owned = !!c.value, other = !owned && !on && phoneBy.has(c.idx);
      const dis = owned || blocked() || other || (!on && left <= 0), name = carName(c), label = tv(owned ? 'gcHave' : 'gcAdd',{name});
      const tag = owned ? `<span class="tag ok">${esc(t('gcInGarage'))}</span>` : other ? `<span class="tag">${esc(tv('vehOtherWay',{way:t('vehPhone')}))}</span>` : '';
      const box = id => `<input type="checkbox" ${id ? `id="${id}" ` : ''}data-car="${esc(key)}" aria-label="${esc(label)}" ${owned || on ? 'checked' : ''} ${dis ? 'disabled' : ''}>`;
      if (!pics) return `<label class="car-pick ${on ? 'on' : ''} ${owned ? 'owned' : ''}">${box('')}<span class="car-name">${esc(name)}</span>${tag}</label>`;
      const id = 'gc-' + c.idx, rp = replFor('garage', key);
      const rb = rp ? `${rpStrip(rp)}<button type="button" class="rp-btn on" data-action="rpUndo" data-g="${esc(rp)}">${icon('swap')}<span>Undo replace</span></button>`
        : !owned && !on && !other && left <= 0 && replOn() && replSpots().length ? `<button type="button" class="rp-btn" data-action="rpOpen" data-way="garage" data-key="${esc(key)}">${icon('swap')}<span>Replace a car</span></button>` : '';
      return `<div class="pic-tile${on ? ' on' : ''}${owned ? ' owned' : ''}${dis && !owned && !on && !rb ? ' off' : ''}"${other ? ` title="${esc(tv('vehOtherWay',{way:t('vehPhone')}))}"` : ''}>${picBox('v', garageInfo(c) || {}, id, tag + (rp ? `<span class="tag trial">${esc(t('trialTag'))}</span>` : ''))}<label class="pic-main">${box(id)}<span class="pic-text"><span class="pic-name">${esc(name)}</span><small>${esc(gcGroup(c))}</small></span></label>${rb}</div>`; };
    const note = free ? tv('gcFree',{n:left,free}) : t('gcNoFree');
    const groups = ['All', ...GARAGE_GROUPS.map(g=>g[0]).filter(g=>cars.some(c=>(c.cls || 'Cars') === g))];
    if (!groups.includes(carUi.cls)) carUi.cls = 'All';
    const shown = carsShown(cars);
    const chips = groups.map(g=>`<button type="button" class="car-chip ${carUi.cls === g ? 'on' : ''}" data-action="carsGroup" data-cls="${esc(g)}" aria-pressed="${carUi.cls === g}">${esc(g === 'All' ? t('catAll') : t(GARAGE_GROUPS.find(x=>x[0] === g)[1]))} <small>${g === 'All' ? cars.length : cars.filter(c=>(c.cls || 'Cars') === g).length}</small></button>`).join('');
    const find = `<div class="car-tools"><div class="car-chips" role="group" aria-label="${esc(t('gcGroupLabel'))}">${chips}</div><input class="text-input car-search" id="car-search" type="search" placeholder="${esc(t('gcSearch'))}" autocomplete="off" spellcheck="false" value="${esc(carUi.q)}" aria-label="${esc(t('gcSearch'))}"></div>`;
    const tools = `${button(shown.length === cars.length ? t('gcSelectAll') : t('gcSelectShown'),'carsAll','row-btn',blocked() || left <= 0 || !shown.some(c=>!c.value && draft[itemKey(c)] !== '1'))}${button(t('catClear'),'carsNone','row-btn',blocked() || !ticked)}`;
    const head = inTab ? `<div class="unlock-row"><h3 class="unlock-sub">${icon('car')}${esc(t('vehGarage'))} <small>${cars.length}</small></h3><span class="group-tools">${tools}</span></div>`
      : `<div class="group-head">${icon('car')}<h2>${esc(t('vehGarage'))}</h2><span class="count">${cars.length}</span><span class="group-tools">${tools}</span></div>`;
    return `<section class="group cars-card">${head}<p class="muted small car-note">${esc(t('vehGarageIntro'))} ${esc(note)} ${esc(t('gcAir'))}</p>${carFixNote()}${find}<div class="${pics ? 'pic-grid' : 'car-grid'}">${shown.length ? shown.map(pick).join('') : `<p class="muted small">${esc(t('catNone'))}</p>`}</div></section>`;
  }
  // The phone list's room, from the engine's phone object as it is (neon_vehicles.phone_state under the policy): the room
  // the engine gives (0 with a why; already cut by the Items ceiling), less the Garage copies ticked in this basket (the
  // engine adds those first: each adds a row, and a car when it has a record), never more than the list or the Items leave.
  function garageUse() { const cars = carItems().filter(c=>!c.value && draft[itemKey(c)] === '1'); return {rows:cars.length,cars:cars.filter(c=>c.rec !== false).length}; }
  function phoneNow() {
    const P = vehCat()?.phone || {}, pp = pol()?.phone || {}, n = basket.veh.size, g = garageUse();
    const rule = P.rule === 'cars' ? 'cars' : 'rows';
    const limit = Number.isFinite(P.limit) ? P.limit : Number.isFinite(pp.maxCars) ? pp.maxCars : 40;
    const maxRows = pp.maxRows === null ? null : Number.isFinite(pp.maxRows) ? pp.maxRows : rule === 'rows' ? limit : null;
    const rows = Number(P.rows) || 0, cars = Number(P.cars) || 0, gUse = rule === 'cars' ? g.cars : g.rows;
    // Replace and (0.8.5) Remove: each car out frees its place
    const sw = replOut('phone').length, gone = gpGone.size + scGone.size, used = (rule === 'cars' ? cars : rows) + gUse - sw - gone;
    const ceiling = Number.isFinite(P.itemsMax) && Number.isFinite(P.itemsNow);
    const most = Number.isFinite(P.itemsMax) ? P.itemsMax : P.itemsTested, known = Number.isFinite(most) && Number.isFinite(P.itemsNow);
    const itemsRoom = ceiling ? Math.max(0, P.itemsMax - P.itemsNow) : Infinity, listRoom = Math.max(0, limit - used);
    const stop = P.why && P.why !== 'items' && !(P.why === 'full' && (sw || gone)) ? P.why : P.why === 'items' || itemsRoom <= 0 ? 'items' : null;
    // 0.8.5e: on a list still over the limit once the removed cars are out, each Swap's new car takes its old car's place
    // (the engine's place_swapped): the swapped cars' places are the only room there
    const inPlace = rule === 'rows' && rows + gUse - gone > limit;
    const room = stop ? 0 : inPlace ? Math.max(0, Math.min(sw, itemsRoom)) : Math.max(0, Math.min(Number.isFinite(P.room) ? P.room - gUse + sw + gone : listRoom, listRoom, itemsRoom)), left = room - n;
    const byItems = !stop && itemsRoom < listRoom && room === itemsRoom;
    let why = stop;
    if (!why && left < 0) why = 'picks';
    else if (!why && left === 0) why = byItems ? 'itemsFull' : room < listRoom ? 'more' : 'full';
    if (why === 'full' && used + n > limit) why = 'over';
    return {n, room, left, why, rule, limit, maxRows, used, after:used + n, carsAfter:cars + g.cars + n - sw - gone, rowsAfter:rows + g.rows + n - sw - gone, swaps:sw, gone, garage:g.rows, inPlace,
      pending:Number(P.pending) || 0, known, most, itemsNow:P.itemsNow, itemsMax:P.itemsMax, byItems, pool:!!P.placementTrial};
  }
  // every why the engine sends has its own words; one it may send later still says that nothing can be added
  const WHY_TEXT = {layout:'vehNoLayout',no_street:'vehNoStreet',items:'vehNoItems',pool_untested:'vehNoPool',itemsFull:'vehItemsFull',full:'vehFull',over:'vehOver',more:'vehNoMore',picks:'vehTooMany'};
  function phoneText(st) {
    if (st.why === 'catalog') return copy().errors.catalog_missing;
    if (st.why) return tv(WHY_TEXT[st.why] || 'vehNoAdd',{n:money(st.why === 'picks' ? -st.left : st.after),max:money(st.limit),items:money(st.most),why:st.why});
    return tv('vehRoom',{n:money(st.left)});
  }
  // 2026-12-10: how far a car is proven: item.proof ('ok' | 'trial' | 'crash'). Missing, null or a word this page does not know: not proven
  const carProof = c => ['ok','crash'].includes(c?.proof) ? c.proof : 'trial';
  // one rule for the badge, the count, Hide trials and the trial picks; review 2: a trial flag keeps its Trial label too
  const isTrial = c => (carProof(c) !== 'ok' || !!c.trial) && !c.owned;
  // review 2: another version of this model is picked too (two cars of one model in one Prepare: a Trial)
  const twinPick = c => !!c && basket.veh.has(c.id) && [...basket.veh].some(x=>x !== c.id && ((vehCat()?.items || []).find(y=>y.id === x)?.fam || x) === (c.fam || c.id));
  const isCrash = c => carProof(c) === 'crash' && !c.owned;  // a car that can crash the game: a warning, never added by one tap
  const proofTag = c => isCrash(c) ? `<span class="tag warn vf-crash">${icon('alert')}${esc(t('vfCrash'))}</span>` : isTrial(c) ? trialTag(c.trial) : '';
  // review 4: a new car's Car Studio pick is a Trial when the Studio marks one of its parts Trial (not in the engine's ok
  // list, okMarks) or it has a typed plate (a new car's plate is always a Trial there)
  const studioTrial = c => { const s = studio.get(c.id), i = c.studio || {}, no = (ok, h) => !(Array.isArray(ok) && ok.includes(h));
    return !!s && (!!s.p || !!s.b || !!s.f || !!s.d || !!s.t || (!!s.r && no(i.rimsOk, s.r)) || (!!s.l && no(i.paintsOk, s.l)) || Object.entries(s.m || {}).some(([slot, h])=>no(i.mods?.[slot]?.ok, h))); };
  // review 3: a second car of one model in the same Prepare is a Trial in Review, the counts and the bar too
  // 2026-12-11: a shared build (Share codes: the parts of someone's code, studio's 'x') is a trial on any car, tested or not
  const carTrial = c => isTrial(c) || twinPick(c) || studioTrial(c) || !!vehCat()?.phone?.placementTrial || !!studio.get(c.id)?.x;
  const clsWord = k => word('vehClass', k);
  // a car's search words: name, maker, id, class (English and the page's language), group; helicopters by that word too.
  // 0.8.5: Add car searches the same way the old whole list did
  const vehKey = c => searchKey(c,()=>[c.name,c.game,c.maker,c.id,c.clsData,c.group,c.ver,c.search,...bothWords('vehClass',c.cls),...(c.air || c.sub === 'air' ? bothWords('vehClass',c.air || 'helicopter') : [])]);
  // 2026-12-10 (a user could not find the P-996 Lazer): an aircraft is under its own class and under planes / helicopters
  const inCls = (c, k) => c.cls === k || (!!c.air && c.air === k);
  function carsShownPhone() {
    const q = vehUi.q.trim();
    return (vehCat()?.items || []).filter(c=>(vehUi.cls === 'all' || inCls(c, vehUi.cls)) && (vehUi.cls !== 'unique' || !vehUi.sub || c.unique?.type === vehUi.sub) && (vehUi.cls !== 'police' || !vehUi.sub || c.sub === vehUi.sub) && (!vehUi.hideTrials || !isTrial(c)) && (!q || matches(vehKey(c), q)));
  }
  // chips: built from the classes the data holds, empty ones hidden, separators between road cars, bikes, aircraft and the rest
  const CLASS_GROUPS = [['super','sports','sportsclassic','muscle','coupe','sedan','compact','suv','offroad','pickup','van'],['motorcycle','bicycle'],['plane','helicopter'],['boat'],['police','emergency','military','work'],['other']];
  // 0.6.5 Police sub-groups (neon_vehicles.POLICE_SUBS; the owner: "police with their own category"; Fire & EMS have their own chip)
  const POLICE_SUB = {patrol:'Police patrol',super:'Police supercars',slicktop:'Slicktops & unmarked',heavy:'Trucks & armoured',air:'Helicopter'};
  function vehChips() {
    const n = {}, items = vehCat()?.items || [];
    for (const c of items) for (const k of new Set([c.cls, c.air || c.cls])) n[k] = (n[k] || 0) + 1;
    const chip = (key, label, count) => `<button type="button" class="car-chip ${vehUi.cls === key ? 'on' : ''}" data-action="vehClass" data-cls="${esc(key)}" aria-pressed="${vehUi.cls === key}">${esc(label)} <small>${count}</small></button>`;
    const known = new Set(CLASS_GROUPS.flat()), groups = [...CLASS_GROUPS.map(g=>g.filter(k=>n[k])), Object.keys(n).filter(k=>!known.has(k))].filter(g=>g.length);
    let sub = '';
    if (vehUi.cls === 'unique') {          // the unique cars by type: Super, Muscle, Off-road, bikes ... (their model's class)
      const u = {}; for (const c of items) if (c.unique) u[c.unique.type] = (u[c.unique.type] || 0) + 1;
      const order = CLASS_GROUPS.flat().filter(k=>u[k]).concat(Object.keys(u).filter(k=>!CLASS_GROUPS.flat().includes(k)));
      sub = `<div class="sub-chips" role="group" aria-label="Unique cars by type"><span class="sub-label">${icon('sparkle')}Type</span>${order.map(k=>`<button type="button" class="car-chip sub ${vehUi.sub === k ? 'on' : ''}" data-action="vehSub" data-sub="${esc(k)}" aria-pressed="${vehUi.sub === k}">${esc(clsWord(k))} <small>${u[k]}</small></button>`).join('')}</div>`;
    } else if (vehUi.cls === 'police') {        // 0.6.5: patrol cars, supercars, slicktops, trucks, the helicopter
      const u = {}; for (const c of items) if (c.cls === 'police' && c.sub) u[c.sub] = (u[c.sub] || 0) + 1;
      sub = `<div class="sub-chips" role="group" aria-label="Police vehicles by kind"><span class="sub-label">${icon('siren')}Kind</span>${Object.keys(POLICE_SUB).filter(k=>u[k]).map(k=>`<button type="button" class="car-chip sub ${vehUi.sub === k ? 'on' : ''}" data-action="vehSub" data-sub="${esc(k)}" aria-pressed="${vehUi.sub === k}">${esc(POLICE_SUB[k])} <small>${u[k]}</small></button>`).join('')}</div>`;
    }
    return chip('all', t('catAll'), items.length) + groups.map((g,i)=>(i ? '<span class="cat-sep" aria-hidden="true"></span>' : '') + g.map(k=>chip(k, clsWord(k), n[k])).join('')).join('') + sub;
  }
  const PAGE = 48;
  // ---------------- Car Studio (owner's ask 2026-12-02) ----------------
  // Customize on a phone-list car opens the studio: rims (569, by family, pictures via six.mics.dev, Mic Scripts), the
  // car's paint jobs, and its plate. The engine checks every choice (neon_vehicles.pick_entry): only rims it knows, only
  // that car's paint jobs, plates of capitals, digits and spaces (up to 8) the save does not use yet.
  const studio = new Map();             // car id -> {r: rim hash hex, l: paint job hex ('00000000': none), p: plate}
  let studioUi = {id:'',tab:'rims',fam:'all',q:'',page:1,enter:0,col:'',modSlot:'',own:'',raw:null};   // raw: what is typed in the plate box
  // Replace (2026-12-03, the owner: "if garage is full or scooter app is full ... replace car with the car we choose from
  // save"): a car of the save (its row guid) -> what takes its place: a phone-list pick {way:'phone', id} or a Garage copy
  // {way:'garage', key}. The new car is in the basket as any pick; the engine takes the old car out (money.patch 'swap').
  const repl = new Map();
  // 2026-12-04 Garage planner: a garage car (row guid) -> the spot it moves to {to: garage row guid, k}; money.patch 'garagemove'
  const gmoves = new Map(), gpGone = new Set(), gpNew = new Map();
  // 0.8.5: cars Remove (My Scooter Bros App Cars) takes out of the save that are not parked in a garage (a garage car goes
  // to gpGone, so the Garage planner sees its spot free); both are sent as the garagemove change's swap list
  const scGone = new Set();   // moves; cars removed; Garage copies -> chosen spot
  let gpDrag = '', gpLand = new Set();
  let rpUi = {open:false,way:'phone',out:'',inId:'',inKey:'',q:'',page:1,enter:0};
  // 2026-12-08 My Scooter Bros App Cars (owner: "shows all our cars inside the scooter ... swap ... + ADD CAR ... search")
  let scUi = {pick:false, cls:'all', q:'', lq:'', enter:0};
  // Car Studio for a car already owned (owner 2026-12-03): studioUi.own is its record key; its changes live in the same
  // map under 'own:<key>' and go to the engine as tunes ('<key>|r=..|l=..|m=..|p=..', neon_vehicles.tune_entry)
  const stId = () => studioUi.own ? 'own:' + studioUi.own : studioUi.id;
  const ownCopy = (c, k) => (c?.own || []).find(x=>x.k === k) || null;
  // plates as the game lays them out (docs/API.md, 0.8.9 cars; neon_vehicles.plate_bytes): 8 places, A-Z, 0-9 and space.
  // 8 characters stay as typed; a shorter one in two pieces has the first at place 1 and the second up to place 8, so the
  // state emblem covers places 4 and 5 ("NZT EST" is "NZT  EST", the shape of most of the game's plates). 2026-12-14 (the
  // owner's "MAGIC" did not show): the game drops a plate that ends in a blank, so one piece goes around the emblem too
  // ("MAGIC" is "MA   GIC"), and one of 7 ends at place 8.
  // The same rule as neon_vehicles.plate_bytes (review 3).
  // plateLay: the 8 places, or '' when the text is no plate ("BOB RU" is the game's own placeholder)
  const plateLay = raw => { const v = String(raw || '').length === 8 && !plateLost(raw) ? String(raw) : String(raw || '').trim(); if (!/^[A-Z0-9 ]{1,8}$/.test(v) || !v.trim() || plateKey(v) === 'BOB RU') return '';
    if (v.length === 8) return v;
    const h = v.split(/ +/); if (h.length > 2) return '';
    if (h.length === 1) { if (v.length < 2 || v.length === 7) return v.padStart(8, ' '); const k = v.length > 3 ? v.length - 3 : 1; h[0] = v.slice(0, k); h[1] = v.slice(k); }
    return h[0] + h[1].padStart(8 - h[0].length, ' '); };
  // plateLost: 8 places with one piece and a blank at the end ("MAGIC   ", as 0.8.9 to 1.0.8 wrote it): the game does not show
  // it. Typed or kept, such a one is laid out again; a game plate in two pieces ("J26 4B7 ") stays as it is
  const plateLost = v => /^ *[A-Z0-9]+ +$/.test(String(v || '')) && String(v).length === 8;
  const plateSend = v => v.length === 8 && !plateLost(v) ? v : v.trim();      // what goes to the engine: the spaces of a full plate count
  const plateShow = v => { const p = plateLay(v); return p && p.slice(3, 5) === '  ' ? `${esc(p.slice(0, 3).trim())}<i class="pl-emb" aria-hidden="true"></i>${esc(p.slice(5).trim())}` : esc(String(v || '').trim()); };
  // 2026-12-10: one plate in one way of writing, to compare two of them: 'FX7  50U' (the save's 8 places) and 'FX7 50U' (typed)
  const plateKey = v => String(v || '').trim().replace(/ +/g,' ');
  const plateTyped = v => plateKey(plateLay(v));
  // the plate on a car of the save now (o: its ownCopy): the 8 places, and how it looks in the game
  const plateNow = o => (o && myCars().find(x=>x.k === o.k)?.plate8) || o?.plate || '';
  const plateNowShow = o => { const p = plateNow(o); return plateLost(p) ? esc(p.trim()) : plateShow(p.length === 8 ? p : p.trim()); };
  // a plate from the save that can be typed again and stays the same; else ''
  const plateKeep = v => plateLay(v) && (plateLost(v) || plateTyped(v) === plateKey(v)) ? plateSend(String(v)) : '';
  // which car has plate p already: '' or its name. key: the car that gets it ('own:<record>' or a new car's id). As the
  // save will be after this Prepare: a car that leaves (swapped out, removed) gives its plate free, a car that gets another
  // plate counts with that one, so two cars can trade plates
  function plateUsedBy(p, key) {
    const k = plateTyped(p); if (!k) return '';
    const own = key.startsWith('own:') ? key.slice(4) : '';
    const c = myCars().find(x=>!repl.has(x.g) && !scIsGone(x.g) && !(own && x.k === own) && !(x.k && plateTyped(studio.get('own:' + x.k)?.p)) && plateKey(x.plate) === k);
    if (c) return scName(c);
    for (const [id, v] of studio) if (id !== key && plateTyped(v.p) === k && plateLive(id)) { const n = plateCar(id); if (n) return n; }
    return '';
  }
  const plateLive = id => id.startsWith('own:') ? myCars().some(x=>x.k === id.slice(4) && !repl.has(x.g) && !scIsGone(x.g)) : basket.veh.has(id);
  const plateCar = id => id.startsWith('own:') ? scName(myCars().find(x=>x.k === id.slice(4))) : verName(vehById(id));
  // before Prepare: the first typed plate another car already has ({key, car, plate, other}), or null
  function plateClash() {
    if (!vehCat()) return null;
    for (const [id, v] of studio) if (v.p && plateLive(id)) { const other = plateUsedBy(v.p, id); if (other) return {key:id, car:plateCar(id), plate:plateTyped(v.p), other}; }
    return null;
  }
  // can this car's plate be typed? {ok, why}: for a car the user owns its own plateWhy decides (null: yes; a Trial may go
  // past some of them: plateTrial); studio.plate is only about a new car
  function plateState(c) {
    const o = studioUi.own ? ownCopy(c, studioUi.own) : null, p = c?.studio?.plate;
    if (o) return o.plateWhy && !o.plateTrial ? {ok:false, why:o.plateWhy} : {ok:true, why:''};
    return p && p.ok === false ? {ok:false, why:String(p.why || '')} : {ok:true, why:''};
  }
  const plateWhyText = why => { const W = t('stPlateWhy'); return Object.hasOwn(W, why) ? W[why] : W.other; };
  // the one line under the plate box: {cls, text}
  function plateSay(c, raw) {
    const o = studioUi.own ? ownCopy(c, studioUi.own) : null, v = String(raw || '').trim(), now = plateKey(o?.plate);
    if (!v && o && plateLost(plateNow(o))) return {cls:'bad', text:tv('stPlateLost',{plate:now})};
    if (!v) return {cls:'', text:o ? tv('stPlateKeep',{plate:now || '—'}) : t('stPlateRandom')};
    if (!plateLay(raw)) return {cls:'bad', text:t('stPlateBad')};
    const other = plateUsedBy(raw, stId());
    // review 3: the emblem line when the laid-out 8 places have a character at place 4 or 5, typed in full or not
    return other ? {cls:'bad', text:tv('stPlateUsed',{car:other,plate:plateTyped(raw)})} : {cls:'ok', text:t('stPlateOk') + (plateLay(raw).slice(3, 5).trim() ? ' ' + t('stPlateEmblem') : '')};
  }
  // a car coming in for another one: the plate of the car going out, when it can be typed again and this car takes a plate.
  // Review 3: its 8 places as the save holds them (plate8: " XC 223 ", "J26 4B7 "), so Keep gives the same 8 bytes back
  // none for a car with a shared build: that build is sent alone, without a plate, so "Keep plate" is not offered (0.9.3)
  const plateOfOld = (out, inCar) => out && inCar?.studio && inCar.studio.plate?.ok !== false && !studio.get(inCar.id)?.x ? plateKeep(out.plate8 || out.plate) : '';
  // 0.8.5: why a typed plate is a Trial (a new car; an owned car plate_trial lets through)
  const PLATE_TRIAL = {
    new:'Before 0.8.3 the game put its own plate on new cars the first time they came out. If it does that again, set the plate here once the car came out.',
    not_parked:'This car is not parked in one of your garages. Its plate can change, but that is not tested on a PS5 yet.',
    street_record:'The game keeps this car as a street car and may put its own plate back.',
    no_plate:'The game has not given this car a plate yet and may put its own on it.'};
  // review 3: plate_unproven (a new car, and an owned one: plateWhy) in the 10 languages
  const plateTrialText = why => why === 'plate_unproven' ? t('stPlateTrialUnproven') : PLATE_TRIAL[why] || '';
  let stKeyWas = '';   // which Car Studio car and tab the last redraw showed (its scroll is kept only for the same one)
  // Colour preview: shown on the picture only. The game's body colours are parts with no known ids yet, so they are not saved.
  const STUDIO_COLS = [['Gloss Black','#2a2a2e'],['Gloss White','#ffffff'],['Silver','#c9ccd2'],['Gloss Red','#d4202c'],['Candy Apple','#9e0f22'],
    ['Gloss Orange','#ff7a1a'],['Gloss Yellow','#ffd21a'],['Gloss Lime','#9be22d'],['Gloss Green','#1f9d4a'],['Gloss Blue','#1f5fd6'],
    ['Anodized Purple','#7a3bd1'],['Gloss Pink','#ff5fb0'],['24K Gold','#e0b546'],['Matte Olive','#6b7048']];
  // Where a tuning slot's part sits on a car seen from the front left, as a share of the car's outline box (cars.json "b"):
  // the nose is low on the left, the back high on the right. Parts have no pictures, so the page zooms there and names it.
  const MOD_SPOT = [[/spoiler|drag chute|wheelie/i,[.86,.14]],[/diffuser|exhaust|bumper_r/i,[.93,.45]],[/roof|scoop/i,[.6,.1]],
    [/snorkel/i,[.36,.4]],[/hood|induction|intake|front lights/i,[.32,.42]],[/skirt|sidesteps/i,[.6,.8]],
    [/splitter|bumper_f|canards|grill|bull bar|tow hook/i,[.18,.86]],[/seat|interior|steering|plaques/i,[.5,.3]]];
  const PLATE_SPOT = [.15,.78];
  function studioStage(c, s) {
    const car = c.studio?.car;
    if (!car || !Array.isArray(car.w)) return picBox('v', c, '', '', true);
    const box = Array.isArray(car.b) && car.b.length === 4 ? car.b.map(Number) : [10,20,90,80];
    const at = f => [box[0] + f[0] * (box[2] - box[0]), box[1] + f[1] * (box[3] - box[1])];
    const rimsTab = studioUi.tab === 'rims' && !!c.studio?.rim;
    const slot = studioUi.modSlot && c.studio?.mods?.[studioUi.modSlot] && slotTab(studioUi.modSlot, c.studio.mods[studioUi.modSlot]) === studioUi.tab ? studioUi.modSlot : '';
    const spot = slot ? (MOD_SPOT.find(([re])=>re.test(slot)) || [])[1] : null;
    const plateTab = studioUi.tab === 'plate';
    const [zx, zy, zs] = rimsTab && Array.isArray(car.rf) ? [car.w[0], car.w[1], 2.2] : spot ? [...at(spot), 1.9] : plateTab ? [...at(PLATE_SPOT), 2.2] : [50, 50, 1];
    const tint = studioUi.col || (c.unique?.colour && /^#[0-9a-f]{6}$/i.test(c.unique.colour) ? c.unique.colour : '');
    const D = (Number(car.d) || 12) * 4, w1 = [car.w[0] * 4, car.w[1] * 4], w2 = Array.isArray(car.w2) ? [car.w2[0] * 4, car.w2[1] * 4] : null;
    const wheels = [[...w1, D * .4, D * .52], ...(w2 ? [[...w2, D * .3, D * .5]] : [])];   // the tyres only (no ring of body)
    const rim = s.r && (studioData?.rims || []).find(r=>r.h === s.r);
    const pic = picBox('c', {pic:car.pic, pv:car.pv, credit:studioData?.label || 'via six.mics.dev (Mic Scripts)', cls:c.cls}, '', '', true,
      // bikes: their wheels face another way on the picture, so the picked rim is not drawn on them (named in the tag only)
      {tint, x:zx, y:zy, s:zs, wheels, rim:/^(motorcycle|bicycle)$/.test(c.cls || '') ? '' : rim?.m || '', body:car.body ? car.pic : '', bodyV:car.bv,
       rimBoxes:[car.rf, car.rr].filter(Array.isArray).map(b=>b.map(n=>Number(n) * 4))});
    let bubble = rim && rimsTab ? `<div class="st-bubble st-tag"><small>Rims</small><b>${esc(rim.n || rim.l)}</b>${rim.n ? `<small class="muted">${esc(rim.l)}</small>` : ''}</div>` : '';
    let partPic = '';
    if (slot) {
      const d = c.studio.mods[slot], h = s.m?.[slot] || '', o = h && (d.opts || []).find(x=>x[0] === h);
      const name = o ? partName(slot, o) : t('stNow');
      if (o && (d.pics || []).includes(o[1])) {
        // the part's picture (the viewer's camera aimed at this slot), zoomed onto the part: its own spot, else where
        // the slot's other parts sit (tools\studio\mod_spots.py), else the whole picture
        const sp = d.spots || {}, box = [sp[o[1]], ...Object.values(sp)].find(b=>Array.isArray(b) && b.length === 4 && b.every(Number.isFinite));
        const [px, py, ps] = box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, Math.min(2.6, Math.max(1.4, 40 / Math.max(box[2] - box[0], box[3] - box[1], 1)))] : [50, 50, 1];
        partPic = picBox('m', {pic:o[1], credit:studioData?.label || 'via six.mics.dev (Mic Scripts)', cls:c.cls}, '', '', true, {tint:'', x:px, y:py, s:ps});
        bubble = `<div class="st-bubble st-tag"><small>${esc(slotName(slot, d))}</small><b>${esc(name)}</b></div>`;
      } else bubble = `<div class="st-bubble st-tag"><small>${esc(slotName(slot, d))}</small><b>${esc(name)}</b><small class="muted">Not drawn on the picture: the game puts it here.</small></div>`;
    }
    if (plateTab) { const o = studioUi.own ? ownCopy(c, studioUi.own) : null;
      bubble = `<div class="st-bubble st-tag"><small>${esc(t('stPlate'))}</small><b class="st-tag-plate">${o ? (s.p ? plateShow(s.p) : plateNowShow(o) || '—') : s.p ? plateShow(s.p) : esc(t('stRandom'))}</b></div>`; }
    if (c.air) return `<div class="st-stage${zs > 1 && !partPic ? ' zoomed' : ''}${partPic ? ' part' : ''}">${partPic || pic}${bubble}</div><div class="st-cols"><small class="st-cols-note">${icon('plane')}<span>${esc(t('stAirColour'))}</span></small></div>`;   // 1.1.0: no colours to try on an aircraft, it keeps its own
    const sw = STUDIO_COLS.map(([n,h])=>`<button type="button" class="st-col ${studioUi.col === h ? 'on' : ''}" data-action="studioCol" data-col="${h}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${studioUi.col === h}" style="--c:${h}"></button>`).join('');
    const cols = `<div class="st-cols"><div class="st-cols-row"><button type="button" class="st-col none ${!studioUi.col ? 'on' : ''}" data-action="studioCol" data-col="" title="${esc(t('stNow'))}" aria-label="${esc(t('stNow'))}" aria-pressed="${!studioUi.col}"></button>${sw}</div><small class="st-cols-note">${icon('info')}<span>${esc(t('stPreview'))}</span></small></div>`;
    return `<div class="st-stage${zs > 1 && !partPic ? ' zoomed' : ''}${partPic ? ' part' : ''}">${partPic || pic}${bubble}</div>${cols}`;
  }
  let studioData = null, studioBusy = false;
  const STUDIO_PAGE = 48;
  // a shared build (a share code's look 'x', Share codes): a pick of your own in Car Studio replaces it (the engine takes a
  // look alone, never with other options); Remove (scRemove) and a reset of the changes drop it with the car
  // 1.1.0: its Bulletproof Off goes with it on a new car: that Off took the shared build's armor away, and the engine takes
  // Off only for a shared build or a car of your own
  const ownPick = s => { if (s.x && s.b === '0' && !studioUi.own) delete s.b; delete s.x; return s; };
  // a car that leaves the phone list takes its shared build with it (0.9.3): a build left behind came back with the car at a
  // later Swap, and the plate kept there was lost. A build of your own (Car Studio) stays for the next tick.
  const ceDrop = (s, slot) => { const p = window.CarEditor?.placeOf(slot); for (const k of ['f', 'd']) if (p && s[k]?.[p]) { s[k] = {...s[k]}; delete s[k][p]; if (!Object.keys(s[k]).length) delete s[k]; } return s; };
  const dropShared = id => { if (studio.get(id)?.x) studio.delete(id); };
  function studioPick(id, as = id) {
    const s = studio.get(id), o = [];
    const b = /^[012]$/.test(s?.b || '') ? '|b=' + s.b : '';        // 1.1.0: Bulletproof, beside a saved look too
    if (s?.x) return `${as}|x=${s.x}${b}`;        // 2026-12-07: a saved look is the whole parts list, alone
    if (s?.r) o.push('r=' + s.r);
    if (s?.l) o.push('l=' + s.l);
    if (s?.m && Object.keys(s.m).length) o.push('m=' + Object.values(s.m).join(','));
    if (s?.p) o.push('p=' + s.p);
    // 1.2.0 Car Editor (Trial): parts of any car on, parts off, the paint finish (engine/car_editor.py)
    for (const k of ['f', 'd']) if (s?.[k] && Object.keys(s[k]).length) o.push(`${k}=${Object.values(s[k]).join(',')}`);
    if (s?.t) o.push('t=' + s.t);
    return (o.length ? [as, ...o].join('|') : as) + b;
  }
  // the tunes of the cars already owned in this save (only keys the catalog still lists as tunable copies)
  function tunePicks() {
    const keys = new Set((vehCat()?.items || []).flatMap(c=>(c.own || []).map(x=>x.k)));
    return [...studio.keys()].filter(k=>k.startsWith('own:') && keys.has(k.slice(4))).map(k=>studioPick(k, k.slice(4))).filter(x=>x.includes('|'));
  }
  // the car on the Studio: for an owned copy, the model's entry with that copy's own rim, paint job and parts as "now"
  const studioCar = () => {
    const c = (vehCat()?.items || []).find(x=>x.id === studioUi.id) || null, o = studioUi.own && ownCopy(c, studioUi.own);
    if (!c || !o || !c.studio) return c;
    const mods = Object.fromEntries(Object.entries(c.studio.mods || {}).map(([slot, d])=>[slot, {...d, now:o.mods?.[slot] || null}]));
    return {...c, studio:{...c.studio, rim:o.rim || null, paintNow:o.paint || null, mods}};    // review 3: no wheel, no Wheels tab (Replace it)
  };
  async function studioLoad() {
    if (studioData?.ok || studioBusy) return;
    studioBusy = true; render();
    try { studioData = MOCK ? window.SaveDemo.studio() : await request('studio'); }
    catch (error) { studioData = {ok:false,error:error.detail || error.code || String(error)}; }
    studioBusy = false; render();
  }
  function studioOpen(id, own = '', tab = '') { studioUi = {id,tab:'rims',fam:'all',q:'',page:1,enter:Date.now(),col:'',modSlot:'',own,raw:null}; const c = studioCar(), tabs = c ? stTabs(c) : []; if (c && (tab || !c.studio?.rim)) studioUi.tab = tabs.includes(tab) ? tab : tabs[0]; render(); void studioLoad(); }
  function studioSet(k, v) {
    const id = stId(); if (!studioUi.id) return;      // a pick only changes the plan on screen; sending stays blocked
    const s = {...(studio.get(id) || {})};
    if (k === 'l') ceDrop(s, 'livery');
    if (k !== 'b') ownPick(s);                        // 1.1.0: Bulletproof goes with a shared build, it does not replace it
    if (v) s[k] = v; else delete s[k];
    if (Object.keys(s).length) studio.set(id, s); else studio.delete(id);
    render();
  }
  function studioTick(c) {                 // Done: the car goes on the list as the checkbox would put it there
    if (!c || blocked() || basket.veh.has(c.id)) return;
    if (phoneOpen() && rpCanIn(c) && !isCrash(c) && phoneNow().left > 0) { basket.veh.add(c.id); syncPicks(); }
  }
  function studioSummary(c, key = c.id) {
    const s = studio.get(key) || {}, rim = s.r && (studioData?.rims || []).find(r=>r.h === s.r);
    const bits = [];
    if (s.x) bits.push(`Shared build (${Math.floor(String(s.x).length / 8)} parts)`);
    if (s.r) bits.push(`Rims: ${rim ? rim.n ? `${rim.n} (${rim.l})` : rim.l : s.r}`);      // 2026-12-11: the game's own name first (rim.n), ours behind it
    if (s.l) bits.push(paintName(c, s.l));
    for (const [slot, h] of Object.entries(s.m || {})) { const o = (c.studio?.mods?.[slot]?.opts || []).find(x=>x[0] === h); bits.push(`${slotName(slot, c.studio?.mods?.[slot])}: ${o ? partName(slot, o) : h}`); }
    if ((s.f || s.d || s.t) && window.CarEditor) bits.push(...window.CarEditor.summary(carEditorHost(), s));
    if (s.p) bits.push(`${t('stPlate')} ${plateTyped(s.p) || s.p}`);
    if (s.b) bits.push(s.b === '0' ? `${t('stArmour')}: ${t('stArmOff')}` : t(s.b === '2' ? 'stArmMax' : 'stArmOn'));
    return bits;
  }
  // 2026-12-10: the Car Studio's groups. A mod slot's group comes from the engine (studio.mods[slot].group); without one
  // it is read from the slot's name, and an unknown slot is a body part
  const ST_TABS = [['body','stBody'],['interior','stInterior'],['paint','stPaint'],['rims','stWheels'],['perf','stPerf'],['plate','stPlate'],['ride','stRide'],['armour','stArmour']];
  function slotTab(slot, d) {
    const g = String(d?.group || '').toLowerCase(), n = String(slot).toLowerCase();
    if (g) return /interior/.test(g) ? 'interior' : /stance|ride|height|suspen/.test(g) ? 'ride' : /plate/.test(g) ? 'plate' : /wheel|rim|tyre|tire/.test(g) ? 'rims' : /perf|engine/.test(g) ? 'perf' : /paint|finish|colou?r/.test(g) ? 'paint' : 'body';
    return /suspension|ride.?height/.test(n) ? 'ride' : /^(license |licence |number )?plate/.test(n) ? 'plate' : /^(wheels?|rims?|tyres?|tires?)([ _]|$)/.test(n) ? 'rims'
      : /^(engine|brakes?|transmission|turbo|boost|nitrous)([ _]|$)/.test(n) ? 'perf' : /^(respray|paint|livery)/.test(n) ? 'paint' : 'body';
  }
  const tabSlots = (c, tab) => Object.entries(c?.studio?.mods || {}).filter(([slot, d])=>slotTab(slot, d) === tab && (d?.opts || []).length);
  // 1.1.0 Bulletproof (Trial; from Save Garage 1.61.0 by NotHGM): what the open car has now ({level 0 | 1 | 2, glass, tyres, weak}),
  // or null when it cannot have it (no road car, or armour the editor cannot read)
  // (as engine/car_armour.py read: a shared build in the Studio is what the car has, so Off can take its armour away too)
  const ARM_WORDS = {glass:['b8f23806'],tyres:['814a5969','701436fd'],body:['f9951ee2','06f8b9a9'],low:['cdfb47ab','db37e224']};
  const armourOf = x => { const all = Object.values(ARM_WORDS).flat(), ws = (String(x).match(/[0-9a-f]{8}/g) || []).filter(h=>all.includes(h)), w = new Set(ws);
    const n = k => ARM_WORDS[k].filter(h=>w.has(h)).length, body = w.has(ARM_WORDS.body[0]), max = n('glass') > 0 && n('tyres') === 2 && n('body') === 2;
    return {glass:n('glass') > 0,tyres:n('tyres') > 0,body,weak:!body && n('low') + n('body') > 0,level:max ? 2 : n('glass') && n('tyres') && body ? 1 : 0,ok:ws.length === w.size && n('low') < 2 && (max || n('tyres') < 2)}; };
  const armourNow = c => { const x = studio.get(stId())?.x, a = x ? armourOf(x) : (studioUi.own && ownCopy(c, studioUi.own)?.armour) || c?.studio?.armour; return c?.studio?.armour?.can && a?.ok ? a : null; };
  // the groups this car has something in (the plate always: it can be typed, or says why not)
  function stTabs(c) {
    const i = c?.studio || {};
    return ST_TABS.map(x=>x[0]).filter(k=>k === 'plate' || (k === 'rims' && !!i.rim) || (k === 'paint' && (i.paints || []).length > 0) || (k === 'armour' && !!armourNow(c)) || tabSlots(c, k).length > 0);
  }
  // 2026-12-11: the slots that came with Save Garage 1.57.0's parts have their names in the 10 languages (stSlots); the others the engine's label
  const slotName = (slot, d) => { const own = copy().stSlots; return own && Object.hasOwn(own, slot) ? own[slot] : typeof d?.label === 'string' && d.label ? d.label : modWord(slot); };
  // a part's name: a suspension part by what it does and its step; the maker's file word "histr" / "offr" says nothing to a user
  function partName(slot, o) {
    const m = /(?:^|[_ ])(lower|rais)(?:ed|e)?[_ ]0*(\d+)/i.exec(`${o[1] || ''}`) || /^(lower|rais)\w*\D*(\d+)/i.exec(`${o[2] || ''}`);
    if (m) return tv(m[1].toLowerCase() === 'lower' ? 'stLowered' : 'stRaised',{n:Number(m[2])});
    return String(o[2] || modLabel(slot, o[1])).replace(/ (histr|offr)\b/gi,'').replace(/\b0+(\d)/g,'$1');
  }
  // which options of a list are proven (hex list from the engine): {none: not one of them, say it once; trial(h): this one}
  const okMarks = (ok, all) => { const s = new Set(Array.isArray(ok) ? ok : []), none = all.length > 0 && !all.some(h=>s.has(h)); return {none, trial:h=>!none && !s.has(h)}; };
  const paintName = (c, h) => h === '00000000' ? t('stNoPaintJob') : (typeof c.studio?.paintNames?.[h] === 'string' && c.studio.paintNames[h]) || tv('stPaintJob',{n:(c.studio?.paints || []).indexOf(h) + 1});
  // every part of one slot: "As it is now" first (it takes a pick back; the part on the car is not listed a second time),
  // then the others. A part the engine lists in mods[slot].ok is proven; every other one says Trial.
  const TONES = {'sky blue':'#7cc4ec',silver:'#c4c9d3',gray:'#7d838d',blue:'#2f5fb3',orange:'#ee7a22',yellow:'#f0c02e',brown:'#6f4528',caramel:'#b8773a',beige:'#d9c7a2',green:'#3b8a4b',red:'#c22a2f',pink:'#ee7fb0',purple:'#7a4bb8',white:'#eef0f4',black:'#1b1c22',gold:'#cfa13a'};
  function slotBlock(c, s, slot, d, flat = false) {     // flat: beside the 3D stage, which shows the part itself: no pictures, no second title
    const own = studioUi.own ? ownCopy(c, studioUi.own) : null, now = own ? own.mods?.[slot] || null : d.now;      // an owned car's own part, not the model's
    const cur = s.m?.[slot] || '', pics = new Set(d.pics || []), nowOpt = now ? d.opts.find(x=>x[0] === now) : null, list = d.opts.filter(x=>x[0] !== now);
    const {none, trial} = okMarks(d.ok, list.map(x=>x[0]));
    const names = list.map(o=>partName(slot, o)), chip = `<em class="trial-chip">${esc(t('trialTag'))}</em>`;
    const opt = (h, label, sub, pic, trial) => { const on = cur === h, b = `<button type="button" class="st-mod${on ? ' on' : ''}" data-action="studioMod" data-slot="${esc(slot)}" data-h="${esc(h)}" aria-pressed="${on}"><b>${esc(label)}${trial ? ' ' + chip : ''}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
      return !flat && pic && pics.has(pic) ? `<div class="st-mod-tile${on ? ' on' : ''}" data-action="studioMod" data-slot="${esc(slot)}" data-h="${esc(h)}">${picBox('m', {pic, credit:studioData?.label || 'via six.mics.dev (Mic Scripts)', cls:c.cls}, '', '')}${b}</div>` : b; };
    const note = slot === 'tyres_sidewall_sticker' ? `<p class="muted small st-note">${esc(t('stLetterNote'))}</p>` : '';
    return `<section class="st-slot" data-slot-name="${esc(slot)}">${flat ? '' : `<h3>${esc(slotName(slot, d))}${none ? ' ' + chip : ''}</h3>`}${note}<div class="st-mods" role="group" aria-label="${esc(slotName(slot, d))}">${opt('', t('stNow'), nowOpt ? partName(slot, nowOpt) : now || own ? '' : t('stNothing'), nowOpt?.[1] || '', false)}${list.map((o, k)=>opt(o[0], names.indexOf(names[k]) !== names.lastIndexOf(names[k]) ? String(o[2] || modLabel(slot, o[1])) : names[k], '', o[1], trial(o[0]))).join('')}</div></section>`;
  }
  const modWord = slot => String(slot).replace(/_/g,' ').replace(/\b\w/g,x=>x.toUpperCase());
  function modLabel(slot, name) { const n = String(name).match(/(\d+)$/); return n ? `${modWord(slot)} ${Number(n[1])}` : modWord(name);
  }
  // 2026-12-13 Car Studio 3D (Trial; the owner: "do this!"): ui/car3d.js draws the car with the Studio's picks. This is what it asks
  // of the page: the car, the parts on it, the picks, the open group and place, and the names of parts. null: no car is open
  function car3dHost() {
    const c = studioCar();
    if (!studioUi.id || !c) return null;
    const at = h => { for (const [slot, d] of Object.entries(c.studio?.mods || {})) { const o = (d.opts || []).find(x=>x[0] === h); if (o) return [slotName(slot, d), partName(slot, o)]; }
      const r = (studioData?.rims || []).find(x=>x.h === h); return r ? [t('stWheels'), r.n || r.l] : (c.studio?.paints || []).includes(h) ? [t('stPaintJobs'), paintName(c, h)] : ['', '']; };
    const mine = studioUi.own ? ownCopy(c, studioUi.own) : null, now = {m:{}, l:(mine ? mine.paint : c.studio?.paintNow) || ''};
    for (const [slot, d] of Object.entries(c.studio?.mods || {})) { const h = mine ? mine.mods?.[slot] : d.now; if (h) now.m[slot] = h; }
    // the finishes and the ride height the car gets, by their English names in our lists (car3d.js finishOf, rideOf)
    const s3 = studio.get(stId()) || {}, all = new Set(String(s3.x || '').match(/[0-9a-f]{8}/g) || []), finish = [];
    let ride = '';
    for (const [slot, d] of Object.entries(c.studio?.mods || {})) if (/^(respray_|suspension$)/.test(slot)) {
      const h = s3.m?.[slot] || (s3.x ? ((d.opts || []).find(x=>all.has(x[0])) || [])[0] : now.m[slot]), o = h && (d.opts || []).find(x=>x[0] === h), name = o ? String(o[2] || '') : '';
      if (slot === 'suspension') ride = name; else if (name) finish.push({place:slot, part:h, name, picked:!!(s3.x || s3.m?.[slot])});
    }
    return {id:c.id, cls:c.cls, own:studioUi.own || '', now, finish, ride, words:(mine?.w || '').match(/[0-9a-f]{8}/g) || [], pick:studio.get(stId()) || {}, colour:c.air ? '' : studioUi.col, fixed:c.air ? t('stAirColour') : '',
      rims:studioData?.ok ? new Set(studioData.rims.map(r=>r.h)) : null, tab:studioUi.tab, slot:studioUi.open || '', owner:pol()?.owner === true, lang, esc, render,
      names:h=>at(h).filter(Boolean).join(': '), place:k=>slotName(k, c.studio?.mods?.[k]), setColour:v=>{ studioUi.col = v; }};
  }
  // 2026-12-14 Car Editor (Trial, ui/careditor.js): what its page asks of the editor. It shares the Car Studio's picks (studio), so
  // Review, Prepare and a saved change work as they do there
  const ceRaw = {}, ceParts = new WeakMap();      // a plate typed but not finished; the parts of a car's lists by their word
  function carEditorHost() {
    const as = (id, own, fn) => { const was = studioUi; studioUi = {...was, id, own:own || ''}; try { return fn(studioCar()); } finally { studioUi = was; } };
    const partAt = (item, w) => { let m = ceParts.get(item); if (!m) { m = new Map(); for (const [slot, d] of Object.entries(item?.studio?.mods || {})) for (const o of d.opts || []) m.set(o[0], [slot, o]); if (item) ceParts.set(item, m); } return m.get(w); };
    const key = (id, own) => own ? 'own:' + own : id, gate = {id:'', owner:pol()?.owner === true, lang, esc, render};
    return {studio, lang, esc, norm:normText, trial:t('trialTag'), render, toast, sync:()=>{ if (vehCat()) syncPicks(); }, cls:clsWord,
      request:(a, b)=>MOCK ? Promise.resolve(window.SaveDemo.carEditor?.(a, b)) : request(a, b),
      ready:()=>!!vehCat() && !blocked(), items:()=>vehCat()?.items || [],
      mine:()=>myCars().filter(c=>c.k && !repl.has(c.g) && !scGone.has(c.g) && !gpGone.has(c.g)).map(c=>({k:c.k, name:scName(c), plate:c.plate || '', where:placeWord(c), item:(vehCat()?.items || []).find(x=>x.id === c.id && ownCopy(x, c.k))})).filter(c=>c.item?.studio),
      pic:(item, big)=>picBox('v', item, '', '', !!big), rimPic:r=>picBox('r', {pic:r.m, credit:studioData?.label}, ''), rims:()=>studioData?.ok ? studioData.rims : [],
      loadRims:async()=>{ await studioLoad(); }, slotName, paintName,
      partOf:(item, w, raw)=>{ const x = partAt(item, w); return x ? raw ? String(x[1][2] || '') : partName(x[0], x[1]) : ''; },
      armour:(id, own)=>as(id, own, armourNow), airColour:t('stAirColour'),
      in3d:()=>!!window.Car3D?.on(gate), can3d:()=>!!window.Car3D?.has3d(), on3d:()=>{ window.Car3D.action('car3dOn', null, null); }, off3d:()=>window.Stage3D?.setEnabled?.(false),
      add:id=>{ if (basket.veh.has(id)) return true; const c = (vehCat()?.items || []).find(x=>x.id === id); studioTick(c); return basket.veh.has(id); },
      plateSay:(id, own, v)=>as(id, own, c=>plateSay(c, v)),
      plateSend:(id, own, v)=>as(id, own, c=>{ const o = ownCopy(c, own), now = (o?.plate || '').trim(), ok = !!plateLay(v); if (v.trim() && !ok) ceRaw[key(id, own)] = v; else delete ceRaw[key(id, own)];
        return ok && (plateTyped(v) !== plateKey(now) || plateLost(plateNow(o))) ? plateSend(v) : ''; }),
      plateBad:()=>{ const k = Object.keys(ceRaw)[0]; return k ? {k, text:t('stPlateBad')} : null; }, listed:id=>basket.veh.has(id), plateClear:k=>{ if (k) delete ceRaw[k]; else for (const x of Object.keys(ceRaw)) delete ceRaw[x]; },
      plateHtml:(id, own)=>as(id, own, c=>{ const o = ownCopy(c, own), can = plateState(c), why = o ? o.plateWhy : 'new', raw = ceRaw[key(id, own)] ?? studio.get(key(id, own))?.p ?? '';
        if (!can.ok) return `<h3>${esc(t('stPlate'))}</h3><p class="ce-none"><b>${esc(t('stPlateNo'))}</b> ${esc(plateWhyText(can.why))}</p>`;
        const say = plateSay(c, raw), g = !o ? replFor('phone', c.id) : '', old = g ? plateOfOld(mineOf(g), c) : '', kept = !!old && plateTyped(raw) === plateTyped(old);
        return `<h3>${esc(t('stPlate'))}</h3><div class="st-plate ce-plate" aria-hidden="true"><small>LEONIDA</small><b id="ce-plate-show">${String(raw).trim() ? plateShow(raw) : plateNowShow(o) || '—'}</b><small>sunshine state</small></div><input class="text-input mono" id="ce-plate" maxlength="8" placeholder="ABC 123" value="${esc(raw)}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="${esc(t('stPlate'))}" aria-describedby="ce-plate-say"><p class="ce-hint ${say.cls}" id="ce-plate-say" role="status">${esc(say.text)}</p><p class="ce-hint">${esc(t('stPlateHint'))}</p>${old ? `<button type="button" class="ce-btn" data-ce="keep" data-w="${esc(old)}" aria-pressed="${kept}"><span>${esc(t('stKeepPlate'))} ${esc(plateKey(old))}</span></button>` : ''}${!o || why ? `<p class="ce-hint">${esc(plateTrialText(o ? why : c.studio?.plate?.why === 'plate_unproven' ? 'plate_unproven' : 'new'))}</p>` : ''}`; }),
      plateLook:(id, own, v)=>as(id, own, c=>String(v).trim() ? plateShow(v) : plateNowShow(ownCopy(c, own)) || '—')};
  }
  // beside the 3D stage every place of the car is a closed row (the owner: "always keep the drop down closed! for all!"): its name
  // and the part it gets; a click opens its parts and turns the car there
  function slotRow(c, s, slot, d) {
    const open = studioUi.open === slot, h = s.m?.[slot] || '', own = studioUi.own ? ownCopy(c, studioUi.own) : null, now = own ? own.mods?.[slot] || null : d.now, o = (d.opts || []).find(x=>x[0] === (h || now));
    const none = okMarks(d.ok, (d.opts || []).map(x=>x[0]).filter(x=>x !== now)).none;
    return `<section class="st-row${open ? ' open' : ''}${h ? ' set' : ''}"><button type="button" class="st-row-btn" id="st-row-${esc(slot.replace(/[^\w-]/g,'_'))}" data-action="studioSlot" data-slot="${esc(slot)}" aria-expanded="${open}"><b>${esc(slotName(slot, d))}${none ? ` <em class="trial-chip">${esc(t('trialTag'))}</em>` : ''}</b><small>${esc(o ? partName(slot, o) : t('stNow'))}</small><i aria-hidden="true"></i></button>${open ? slotBlock(c, s, slot, d, true) : ''}</section>`;
  }
  function studioView() {
    const c = studioCar();
    if (!studioUi.id || !c) return '';
    const in3d = car3dHost(), three = !!window.Car3D?.on(in3d);
    const s = studio.get(stId()) || {}, info = c.studio || {}, d = studioData || {}, fresh = Date.now() - (studioUi.enter || 0) < 400 ? ' enter' : '';
    const groups = stTabs(c); if (!groups.includes(studioUi.tab)) studioUi.tab = groups[0];
    const set = k => (k === 'rims' && s.r) || (k === 'paint' && s.l) || (k === 'plate' && s.p) || (k === 'armour' && s.b) || tabSlots(c, k).some(([slot])=>s.m?.[slot]);
    const tabs = ST_TABS.filter(([k])=>groups.includes(k)).map(([k,l])=>`<button type="button" class="st-tab ${studioUi.tab === k ? 'on' : ''}" data-action="studioTab" data-tab="${k}" aria-pressed="${studioUi.tab === k}">${esc(t(l))}${set(k) ? '<i class="st-dot"></i>' : ''}</button>`).join('');
    const parts = tabSlots(c, studioUi.tab).map(([slot, x])=>(three ? slotRow : slotBlock)(c, s, slot, x)).join(''), chip = `<em class="trial-chip">${esc(t('trialTag'))}</em>`;
    let body = '';
    if (studioUi.tab === 'rims') {
      if (!info.rim) body = parts;
      else if (!d.ok) body = studioBusy || !studioData ? skeleton(4) : `<div class="banner" role="alert"><span>${esc(d.error || 'The rims could not be read.')}</span></div>`;
      else {
        const fams = ['all', ...d.families.filter(f=>d.rims.some(r=>r.f === f))];
        const q = normText(studioUi.q);
        const list = d.rims.filter(r=>(studioUi.fam === 'all' || r.f === studioUi.fam) && (!q || normText(`${r.n || ''} ${r.l} ${r.f} ${r.m}`).includes(q)));
        // 2026-12-11: a tile shows the game's own name (r.n) and ours small under it; a rim without one, ours and its family
        const page = list.slice(0, studioUi.page * STUDIO_PAGE).map(r=>r.n ? {...r, l:r.n, f:r.l} : r), mark = okMarks(info.rimsOk, d.rims.map(r=>r.h));
        const chips = fams.map(f=>`<button type="button" class="st-chip ${studioUi.fam === f ? 'on' : ''}" data-action="studioFam" data-fam="${esc(f)}">${esc(f === 'all' ? 'All' : f)} <small>${f === 'all' ? d.rims.length : d.rims.filter(r=>r.f === f).length}</small></button>`).join('');
        const stock = `<button type="button" class="st-rim stock ${!s.r ? 'on' : ''}" data-action="studioRim" data-h=""><span class="st-stock">${icon('refresh')}</span><b>${esc(t('stNow'))}</b></button>`;
        const tiles = page.map(r=>`<div class="st-rim ${s.r === r.h ? 'on' : ''}" data-action="studioRim" data-h="${esc(r.h)}">${picBox('r',{pic:r.m,credit:d.label},'')}<button type="button" class="st-pick" data-action="studioRim" data-h="${esc(r.h)}" aria-pressed="${s.r === r.h}"><b>${esc(r.l)}${mark.trial(r.h) ? ' ' + chip : ''}</b><small>${esc(r.f)}</small></button></div>`).join('');
        const more = list.length > page.length ? moreBtn(tv('catMore',{n:list.length - page.length}),'studioMore') : '';
        body = `<div class="st-tools"><input class="text-input" id="studio-q" placeholder="Search rims: name or family" value="${esc(studioUi.q)}" autocomplete="off" spellcheck="false">${mark.none ? chip : ''}</div><div class="st-chips">${chips}</div><div class="st-grid">${stock}${tiles}</div>${more}${parts}`;
      }
    } else if (studioUi.tab === 'paint') {
      const ps = info.paints || [], own = studioUi.own ? ownCopy(c, studioUi.own) : null, now = own ? own.paint || null : info.paintNow, left = ps.filter(h=>h !== now), mark = okMarks(info.paintsOk, now ? ['00000000', ...left] : left);
      const card = (h, label, sub, cls = '', n = 0, trial = false) => `<button type="button" class="st-paint ${cls} ${(s.l || '') === h ? 'on' : ''}" data-action="studioPaint" data-h="${esc(h)}" aria-pressed="${(s.l || '') === h}">${swatch(label, n, cls)}<b>${esc(label)}${trial ? ' ' + chip : ''}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
      // 2026-12-13: a paint job with a colour in its name ("Retro Sky Blue", 470 of the 639 named ones) shows that colour, not a rainbow
      const swatch = (label, n, cls) => { const w = cls ? null : String(label).toLowerCase().match(/\b(sky blue|silver|gr[ae]y|blue|orange|yellow|brown|caramel|beige|green|red|pink|purple|white|black|gold)\b/); return w ? `<span class="st-swatch tone${/stripe/i.test(label) ? ' stripes' : ''}" style="--t:${TONES[w[1].replace('grey','gray')]}"></span>` : `<span class="st-swatch" style="--n:${n * 47}"></span>`; };
      // the paint job on the car now is "As it is now", not a second card
      body = `${ps.length ? `<section class="st-slot"><h3>${esc(t('stPaintJobs'))}${mark.none ? ' ' + chip : ''}</h3><div class="st-grid paints">${card('',t('stNow'),ps.includes(now) ? paintName(c, now) : now ? '' : t('stNoPaintJob'),'stock',ps.indexOf(now) + 2)}${now ? card('00000000',t('stNoPaintJob'),'','none',0,mark.trial('00000000')) : ''}${left.map(h=>card(h,paintName(c, h),'','',ps.indexOf(h) + 2,mark.trial(h))).join('')}</div></section>` : ''}${parts}<p class="st-note st-preview">${icon('info')}<span>${esc(t('stPreview'))}</span></p>`;
    } else if (studioUi.tab === 'armour') {
      // 1.1.0: Off (the factory's own), Bulletproof (three parts) or Max (all five); the level the car has now is "no change"
      const a = armourNow(c), on = s.b || String(a.level), has = a.level ? [] : [a.glass && 'stArmGlass', a.tyres && 'stArmTyres', a.weak && 'stArmWeak'].filter(Boolean).map(k=>t(k));
      const card = (v, name, text) => `<button type="button" class="st-arm${on === v ? ' on' : ''}" id="st-arm-${v}" data-action="studioArmour" data-v="${v}" aria-pressed="${on === v}"><span class="st-arm-ic l${v}" aria-hidden="true">${icon('shield')}</span><b>${esc(t(name))}${v === '0' ? '' : ' ' + chip}</b><small>${esc(t(text))}</small>${v === String(a.level) && studioUi.own ? `<i class="st-arm-now">${esc(t('stArmNow'))}</i>` : ''}</button>`;
      body = `<p class="muted small st-note">${esc(t('stArmIntro'))}</p><div class="st-arms" role="group" aria-label="${esc(t('stArmour'))}">${card('0','stArmOff','stArmOffD')}${card('1','stArmOn','stArmOnD')}${card('2','stArmMax','stArmMaxD')}</div>${has.length ? `<p class="small st-note st-arm-has">${icon('info')}<span>${esc(tv('stArmHas',{list:has.join(', ')}))}</span></p>` : ''}<p class="muted small st-note">${esc(t('stArmNote'))}</p><p class="muted small st-note st-arm-by">${esc(t('stArmBy'))}</p>`;
    } else if (studioUi.tab === 'plate') {
      // 0.6.5: a plate only on an owned car parked in one of the player's garages (plateWhy null). 0.8.5 (owner: "i cant modify
      // plates! i cant type inside"): typed on a new car and on an owned car whose why plate_trial lets a Trial go past too.
      // 2026-12-10: where the engine says a typed plate would not stay (studio.plate.ok false), no box, one sentence why
      const o = studioUi.own ? ownCopy(c, studioUi.own) : null, why = o ? o.plateWhy : 'new', can = plateState(c);
      const raw = studioUi.raw ?? s.p ?? '';
      if (!can.ok) body = `<div class="st-plate-how"><b>${esc(t('stPlateNo'))}</b><p class="muted small">${esc(plateWhyText(can.why))}</p></div>`;
      else {
        const say = plateSay(c, raw), g = !o ? replFor('phone', c.id) : '', old = g ? plateOfOld(mineOf(g), c) : '', kept = !!old && plateTyped(raw) === plateTyped(old);
        body = `${!o || why ? `<p class="st-plate-trial">${icon('flask')}<span><b>${esc(t('trialTag'))}.</b> ${esc(plateTrialText(o ? why : c.studio?.plate?.why === 'plate_unproven' ? 'plate_unproven' : 'new'))}</span></p>` : ''}${old ? `<button type="button" class="rp-keep${kept ? ' on' : ''}" id="st-keep" data-action="studioKeep" data-p="${esc(old)}" aria-pressed="${kept}"><i class="rp-keep-box" aria-hidden="true">${kept ? icon('check') : ''}</i><span>${esc(t('stKeepPlate'))}</span><span class="rp-plate">${esc(plateKey(old))}</span></button>` : ''}<p class="muted small st-note" id="st-plate-hint">${esc(t('stPlateHint'))}</p><div class="st-plate-wrap"><div class="st-plate" aria-hidden="true"><small>LEONIDA</small><b id="st-plate-show">${String(raw).trim() ? plateShow(raw) : plateNowShow(o)}</b><small>sunshine state</small></div><input class="text-input mono st-plate-in" id="studio-plate" maxlength="8" placeholder="ABC 123" value="${esc(raw)}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="${esc(t('stPlate'))}" aria-describedby="st-plate-hint st-plate-msg" aria-invalid="${say.cls === 'bad'}"><p class="small st-plate-msg ${say.cls}" id="st-plate-msg" role="status">${esc(say.text)}</p></div>`;
      }
      body += parts;
    } else body = parts ? (studioUi.tab === 'interior' ? `<p class="muted small st-note">${esc(t('stInteriorNote'))}</p>` : '') + parts : `<p class="muted st-empty">${esc(t('stNoParts'))}</p>`;
    const sum = studioSummary(c, stId());
    const inList = basket.veh.has(c.id) || !!studioUi.own;      // an owned car: Done keeps its changes (no new car)
    // owned: which of your cars of this model (by plate) the changes go to
    const copies = studioUi.own ? (c.own || []) : [];
    const mine = copies.length ? `<div class="st-own"><b>Your car</b>${copies.length > 1 ? `<div class="st-chips">${copies.map(x=>`<button type="button" class="car-chip ${x.k === studioUi.own ? 'on' : ''}${studio.has('own:' + x.k) ? ' changed' : ''}" data-action="studioOwn" data-k="${esc(x.k)}" aria-pressed="${x.k === studioUi.own}">${esc(x.plate || 'no plate')}</button>`).join('')}</div>` : `<p class="muted small">Plate ${esc(ownCopy(c, studioUi.own)?.plate || '—')}</p>`}<p class="muted small">Changes this car in your save. A trial until you test it on your PS5.</p></div>` : '';
    const car = `<div class="st-eyebrow">${icon('sparkle')} Car Studio</div><h2>${esc(c.game || c.name)}</h2><p class="muted small">${esc([clsWord(c.cls), scVer(c), c.maker].filter(Boolean).join(' · '))}</p>${mine}`, main = `<div class="st-main"><header class="st-head"><div class="st-tabs" role="tablist">${tabs}</div>${button('','studioClose','st-x ghost',false,'aria-label="Close"').replace('</button>',`${icon('x')}</button>`)}</header><div class="st-body">${body}</div></div>`,
      foot = `${c.unique ? `<div class="st-unique">${c.unique.colour ? `<span class="st-sw" style="background:${esc(c.unique.colour)}" title="Main colour ${esc(c.unique.colour)}"></span>` : ''}<div><b>One-of-a-kind car</b>${c.unique.about ? `<p>${esc(c.unique.about)}</p>` : '<p class="muted">A unique version from the game, with its own preset.</p>'}</div></div>` : ''}<div class="st-build"><b>Your build</b>${sum.length ? `<ul>${sum.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted small">Stock: nothing changed yet.</p>'}${s.x ? '<p class="muted small st-shared">From a share code. A pick of your own here replaces it.</p>' : ''}</div>${window.ShareParts?.studio?.(partsHost()) || ''}<div class="st-actions">${button('Reset','studioReset','ghost',!sum.length || blocked())}${button('🎲 Surprise me','studioRandom','ghost st-rand',blocked() || !(info.rim && studioData?.ok) && !(info.paints || []).length)}${button(inList ? 'Done' : 'Add to my list','studioDone','primary',blocked())}</div>${three && mine ? '' : `<p class="muted small st-trial">${icon('flask')} A trial until you test it on your PS5.</p>`}`;
    return `<div class="st-scrim${fresh}" data-action="studioClose"></div><section class="studio${fresh}${three ? ' s3' : ''}" role="dialog" aria-modal="true" aria-label="Car Studio: ${esc(c.game || c.name)}">${three ? `<div class="st-3d">${window.Car3D.html(in3d)}<div class="st-car">${car}</div></div>${main}<aside class="st-side">${foot}</aside>`
      : `<aside class="st-side">${car}${studioStage(c, s)}${window.Car3D?.html(in3d) || ''}${foot}</aside>${main}`}</section>`;
  }
  // ---- Saved car looks (2026-12-07, Trial; owner: "take its colour, its skin, exactly the same, and spawn it on any other
  // save; add it to our list with the same photo; a duplicate: ask to replace it"). A look is a car's whole parts list.
  function carTile(c, st) {
    const on = basket.veh.has(c.id), owned = !!c.owned, locked = !owned && !on && !!c.locked;
    const other = !owned && !on && c.garage !== null && c.garage !== undefined && garageTicked(c.garage);
    const full = !on && !owned && !locked && !other && st.left <= 0, dis = owned || other || full || blocked();
    const tip = owned ? tv('vehHave',{name:c.name}) : locked ? t('trialLocked') : other ? tv('vehOtherWay',{way:t('vehGarage')}) : full ? phoneText(st) : '';
    // 0.6.5: a game police configuration says which, and whether a PS5 has shown it (Save Garage's own test, garage route)
    const pv = c.police, pvTag = pv?.ps5 === 'savegarage' ? `<span class="tag ok" title="Save Garage added this one on a PS5 (5 Dec 2026): delivered and working. Not yet tested by phone here.">PS5-tested upstream</span>` : '';
    // 0.7.7 (owner: "shows owned but where?! i see the normal one not the police one"): the save has this model only as
    // another version (the normal car); this one is not owned and can be added as a second car of the model (a trial)
    const baseTag = !owned && c.ownedBase ? `<span class="tag base-own" title="You have the normal car, not this version. Pick it to add this version as a second car (Trial).">You own the normal one</span>` : '';
    const twinTag = !owned && twinPick(c) ? `<span class="tag base-own" title="${esc(t('vfSecondCarTitle'))}">${esc(t('vfSecondCar'))}</span>` : '';
    const badges = (owned ? `<span class="tag ok">${esc(t('catOwned'))}</span>` : '') + baseTag + twinTag + (isTrial(c) || twinPick(c) ? trialTag(c.trial, locked) : '') + pvTag + (other ? `<span class="tag">${esc(tv('vehOtherWay',{way:t('vehGarage')}))}</span>` : '');
    const sub = [c.sub ? POLICE_SUB[c.sub] : clsWord(c.cls), c.maker, pv && !/config \d/.test(c.name) ? `config ${pv.config}` : ''].filter(Boolean).join(' · '), id = 'nv-' + c.id;
    const main = locked ? lockedMain(c.name, sub) : `<label class="pic-main"><input type="checkbox" id="${esc(id)}" data-nv="${esc(c.id)}" aria-label="${esc(tv(owned ? 'vehHave' : 'vehAdd',{name:c.name}))}" ${owned || on ? 'checked' : ''} ${dis ? 'disabled' : ''}><span class="pic-text"><span class="pic-name">${esc(c.name)}</span><small>${esc(sub)}</small></span></label>`;
    const tuned = (c.own || []).some(x=>studio.has('own:' + x.k));
    const cust = !owned && !locked && c.studio ? `<button type="button" class="studio-btn${studio.has(c.id) ? ' on' : ''}" data-action="studioOpen" data-id="${esc(c.id)}" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${studio.has(c.id) ? 'Customized · edit' : 'Customize'}</span></button>`
      : owned && c.studio && (c.own || []).length ? `<button type="button" class="studio-btn${tuned ? ' on' : ''}" data-action="studioOpen" data-id="${esc(c.id)}" data-own="${esc(((c.own || []).find(x=>studio.has('own:' + x.k)) || c.own[0]).k)}" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${tuned ? 'Changed · edit' : 'Customize yours'}</span></button>` : '';
    const rp = replFor('phone', c.id);
    const rb = rp ? `${rpStrip(rp)}<button type="button" class="rp-btn on" data-action="rpUndo" data-g="${esc(rp)}">${icon('swap')}<span>Undo replace</span></button>`
      : full && replOn() && myCars().some(x=>x.swap) ? `<button type="button" class="rp-btn" data-action="rpOpen" data-way="phone" data-id="${esc(c.id)}">${icon('swap')}<span>Replace a car</span></button>` : '';
    return `<div class="pic-tile${on ? ' on' : ''}${owned ? ' owned' : ''}${(dis || locked) && !owned && !on && !rb ? ' off' : ''}${studio.has(c.id) || tuned ? ' custom' : ''}"${tip ? ` title="${esc(tip)}"` : ''}>${picBox('v', c, locked ? '' : id, badges)}${main}${cust}${rb}</div>`;
  }
  function vehGrid() {
    const shown = carsShownPhone(), page = shown.slice(0, vehUi.page * PAGE), st = phoneNow();
    const more = shown.length > page.length ? moreBtn(tv('catMore',{n:shown.length - page.length}),'vehMore') : '';
    return `<div class="pic-grid" id="veh-grid">${page.length ? page.map(c=>carTile(c, st)).join('') : `<p class="muted small">${esc(t('catNone'))}</p>`}</div>${more}`;
  }
  const vehMatches = () => th('catMatches',{n:`<b>${money(carsShownPhone().length)}</b>`,total:money((vehCat()?.items || []).length)});
  function vehBar() {
    const st = phoneNow(), full = st.left <= 0;
    const trials = [...basket.veh].filter(id=>{ const c = (vehCat()?.items || []).find(x=>x.id === id); return c && carTrial(c); }).length;
    const meter = (n, max, label) => `<div class="cat-meter"><span class="cat-num"><b>${money(n)}</b><small> / ${money(max)}</small></span><i class="meter${n >= max ? ' full' : ''}" aria-hidden="true" style="--v:${Math.min(1, max > 0 ? n / max : 1).toFixed(3)}"></i><small>${esc(label)}</small></div>`;
    const meters = `<div class="cat-meters">${meter(st.carsAfter, st.limit, t('vehMeterCars'))}${st.maxRows !== null ? meter(st.rowsAfter, st.maxRows, t('vehMeterRows')) : ''}</div>`;
    const sub = [tv('vehListedNow',{n:money(st.used - st.garage)}), st.n ? tv('tabPicked',{n:st.n}) : ''].filter(Boolean).join(' · ');
    const garage = st.garage ? `<p class="cat-sub cat-garage">${esc(tv('vehGarageTicked',{n:st.garage}))}</p>` : '';
    const rows = st.rule === 'rows' && st.pending > 0 ? `<p class="cat-sub cat-rows">${esc(tv('vehRowsNote',{n:money(st.pending),max:money(st.limit)}))}</p>` : '';
    const add = itemsAdd(0), items = st.known ? `<p class="cat-sub cat-items">${esc(tv('itemsLine',{who:WHO[0],now:money(st.itemsNow),add:money(add),max:money(st.most)}))}</p>` : '';
    const warn = st.known && add && st.itemsNow + add > st.most ? `<p class="cat-warn">${icon('alert')}<span>${esc(tv('itemsOver',{max:money(st.most)}))}</span></p>` : '';
    const pool = st.pool && !st.why ? `<p class="cat-trial cat-pool">${icon('alert')}<span>${esc(t('vehPoolTrial'))}</span></p>` : '';
    return `<div class="cat-bar${full ? ' full' : ''}" id="veh-bar">${meters}<div class="cat-text"><p class="cat-room" role="status">${esc(phoneText(st))}</p><p class="cat-sub">${esc(sub)}</p>${garage}${rows}${items}${warn}${pool}${trials ? trialNote(trials) : ''}</div><div class="cat-actions">${myCars().length ? button('See your cars','seeMine','row-btn see-mine',false,'title="The cars this save has now, with Replace"') : ''}${button(t('catClear'),'vehClear','row-btn',!st.n || blocked())}</div></div>`;   // 0.5.1 (owner: "how i know what my phone scooter app have cars?")
  }
  function phonePane() {
    return listGate('vehicles', 0, C => {
      if (C.phone?.why === 'catalog' || !(C.items || []).length) return `<p class="inline-error cat-state">${esc(C.phone?.released === false ? t('vehNotReleased') : copy().errors.catalog_missing)}</p>`;
      const trials = C.items.filter(isTrial).length;
      const hide = `<button type="button" class="car-chip trial-chip ${vehUi.hideTrials ? 'on' : ''}" data-action="hideTrials" aria-pressed="${vehUi.hideTrials}">${icon('eyeoff')}${esc(t('trialHide'))} <small>${trials}</small></button>`;
      return `${phoneFixNote()}<p class="muted small car-note">${esc(t('vehIntro'))}</p>${vehBar()}<div class="cat-tools"><div class="cat-chips" id="veh-chips" role="group" aria-label="${esc(t('vehClassLabel'))}">${vehChips()}</div></div><div class="cat-tools"><input class="text-input cat-search" id="veh-search" type="search" placeholder="${esc(t('vehSearch'))}" aria-label="${esc(t('vehSearch'))}" autocomplete="off" spellcheck="false" value="${esc(vehUi.q)}">${hide}<span class="cat-matches" id="veh-matches">${vehMatches()}</span></div><div id="veh-grid-box">${vehGrid()}</div><p class="muted small cat-foot">${esc(t('vehBoats'))}</p>`;
    }, t('catShow'));
  }
  function paintVehicles() {             // typing repaints the grid, the chips and the count only: the search box keeps its focus
    const box = document.getElementById('veh-grid-box'), chips = document.getElementById('veh-chips'), m = document.getElementById('veh-matches');
    if (!box || !chips || !m) return render();
    box.innerHTML = vehGrid(); chips.innerHTML = vehChips(); m.innerHTML = vehMatches();
  }
  const phoneOpen = () => !!rowOf('phonecars', 0) && catOk();
  // 2026-12-11 the tabs of Vehicles (the owner: "we need community made cars ... we build the tab for now for it", and "i love his
  // garage look ... but in our theme"), one thing on each: the Garage page (ui/garage-page.js, when the save has garages the
  // planner can use), the Scooter Bros app, Upgrades, More garages, Community cars (ui/community.js; its cars go into the same
  // phone list, so the tabs are there only when the save has the list). Every tab but the last is in the page, the open one shows
  const garageTab = () => !!window.GaragePage && !!rowOf('garagemove', 0) && (!vehCat() || gpBase().length > 0);
  const vehSides = () => [garageTab() && 'garage', 'app', upRow() && 'ups', propRow() && 'props', window.CommunityCars && 'comm'].filter(Boolean);
  const vehSide = () => { const l = vehSides(); return l.includes(vehUi.side) ? vehUi.side : l[0]; };
  const gxWord = (k, v) => window.GaragePage ? window.GaragePage.tx({lang}, k, v) : k;
  function vehTabs() {
    const at = vehSide(), P = phoneNow(), props = propRow(), n = {garage:vehCat() ? gpLayout().size : 0, app:vehCat() ? `${P.after}/${P.limit}` : 0, ups:Math.max(0, upLeft() - upCount()), props:props ? (props.garages || []).filter(g=>!g.owned && !g.wait).length : 0, comm:window.CommunityCars?.count() || 0};
    const tab = (side, ic, word) => `<button type="button" role="tab" class="cc-tab${at === side ? ' on' : ''}" id="veh-side-${side}" data-action="vehSide" data-side="${side}" aria-selected="${at === side}" aria-controls="veh-pane-${side}">${icon(ic)}<span>${esc(word)}</span>${n[side] ? `<small>${esc(String(n[side]))}</small>` : ''}</button>`;
    const T = {garage:['folder', gxWord('tabGarage')], app:['phone', gxWord('tabApp')], ups:['bolt', gxWord('tabUps')], props:['key', gxWord('tabProps')], comm:['sparkle', t('ccName')]};
    return `<div class="cc-tabs gx-tabs" role="tablist" aria-label="${esc(t('tabVehicles'))}">${vehSides().map(x=>tab(x, ...T[x])).join('')}</div>`;
  }
  function vehiclesTab(slot) {
    if (!phoneOpen()) return myCarsTab(slot);
    const at = vehSide(), l = vehSides(), here = edCat === 'vehicles' || (unlockTab === 'vehicles' && !CATS.some(c=>c.id === edCat));
    const pane = (id, html) => `<div class="veh-pane" id="veh-pane-${id}" role="tabpanel" aria-labelledby="veh-side-${id}" ${at === id ? '' : 'hidden'}>${html}</div>`;
    const feat = id => { const f = catFeats({feats:[id]})[0]; return f ? `<div class="ecat-feats veh-feat">${featureCard(f)}</div>` : ''; };
    return vehTabs() + (l.includes('garage') ? pane('garage', `<div class="veh-way" id="veh-plan">${listGate('vehicles', 0, ()=>gpBase().length ? window.GaragePage.pane(garageHost()) : '', t('catShow'))}</div>${feat('tracker')}`) : '')
      + pane('app', myCarsTab(slot) + (l.includes('garage') ? '' : feat('tracker'))) + (l.includes('ups') ? pane('ups', window.GaragePage ? window.GaragePage.ups(garageHost()) : '') : '') + (l.includes('props') ? pane('props', window.GaragePage ? window.GaragePage.props(garageHost()) : '') : '')
      + (l.includes('comm') ? pane('comm', at === 'comm' && here ? window.CommunityCars.page(outfitsHost()) : '') : '');
  }
  function myCarsTab(slot) {
    const garage = carsCard(slot, true), phone = phoneOpen();
    if (!phone) return garage;
    // 0.8.5 (owner: "when you open, you see the Scooter Bros app with the cars in the save, then the garages ... don't show
    // all the cars"; 2026-12-09: "Yes, remove them": no All cars / Garage copies / By place tabs). One view: your app
    // cars (Add car and Swap open the whole list, by class, with search), then your garages (a free spot takes a Garage copy)
    const body = C => {
      if (C.phone?.why === 'catalog' || !(C.items || []).length) return `<p class="inline-error cat-state">${esc(C.phone?.released === false ? t('vehNotReleased') : copy().errors.catalog_missing)}</p>`;
      const st = phoneNow();
      const pool = st.pool && !st.why ? `<p class="cat-trial cat-pool">${icon('alert')}<span>${esc(t('vehPoolTrial'))}</span></p>` : '';
      return `${phoneFixNote()}${pool}${scooterPane()}`;
    };
    return `<div class="veh-way" id="veh-scooter">${listGate('vehicles', 0, body, t('catShow'))}</div>`;
  }



  // ---- One card per car (2026-12-10, the owner: "we have duplicated cars in our tool, same pictures ... we don't need
  // duplicated things"): 392 entries are 199 cars; the unique and police versions of a model share its photo. The Add and
  // Swap lists show one card per model (item.fam); a car with versions opens, and each version says what it is, its
  // colour, whose photo it shows, and has its own button. One of them can be open at a time.
  // 2026-12-11 (the owner: "a small drop down from the place i click the arrow should show small versions of the cars under it
  // ... very simple!"): the card stays in its place, a small panel with small cards opens under it (looks: ui/cars.css).
  let vfUi = {open:null, sure:''};      // open: the car that is open ('' none, null: a search may open one); sure: a car that can crash the game, asked about
  const famId = id => String(id || '').replace(/(_u_|_so_).*$|_pv\d+$|_police$/,'');
  const famOf = c => typeof c?.fam === 'string' && c.fam ? c.fam : famId(c?.id);
  const idMaps = new WeakMap();
  function vehById(id) { const list = vehCat()?.items; if (!list) return null; let m = idMaps.get(list); if (!m) { m = new Map(list.map(x=>[x.id, x])); idMaps.set(list, m); } return m.get(id) || null; }
  // 0.8.9 engine (neon_vehicles._add_phone_cars, drop_duplicates): versions of one model go in side by side; only the very
  // same version twice is refused. With trials closed it still takes one car of a model: famShut is then the version that
  // is picked or owned already, else null
  function famShut(c) {
    if (trialsOpen()) return null;
    return (vehCat()?.items || []).find(x=>x.id !== c.id && (x.owned || basket.veh.has(x.id)) && famOf(x) === famOf(c)) || null;
  }
  const carTitle = c => !c ? 'Car' : c.unique || (!c.ver && c.id !== famOf(c)) ? c.name : c.game || c.name;   // a version with a name of its own keeps it
  const verName = c => !c ? 'Car' : c.ver && c.id !== famOf(c) ? `${c.game || c.name} (${c.ver})` : carTitle(c);
  function verWhat(c, f) {               // what is special about a version, in one line
    if (c === f.base) return t('vfNormal');
    if (c.unique) return c.unique.about || t('vfUnique');
    if (c.police && c.police.kind && c.police.kind !== 'police') return t('vfService');
    if (c.police) return t(c.police.slicktop || !(c.police.roofBar || []).length ? 'vfPoliceNoBar' : 'vfPoliceBar');
    return t(c.cls === 'police' ? 'vfPolice' : 'vfUnique');
  }
  function verPhoto(c, f) {              // whose photo it shows, when it is not its own: 'vfPhotoNormal' | 'vfPhotoPolice' | ''
    if (!c.pic || !c.credit || c.pk === 's' || c === f.base || c.id === f.id + '_police') return '';
    return c.pic === f.base?.pic || c.pic === f.id ? 'vfPhotoNormal' : /_police$/.test(c.pic) ? 'vfPhotoPolice' : f.all.some(x=>x !== c && x.pic === c.pic) ? 'vfPhotoNormal' : '';
  }
  // the cars the list offers for this search and class: [{id, all, vis, hit, base, home, lead, partial}], one per model
  function carFams(query, cls = 'all') {
    const q = String(query || '').trim(), m = new Map();
    for (const c of vehCat()?.items || []) { const k = famOf(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
    const out = [];
    for (const [id, all] of m) {
      const vis = all.filter(c=>c.owned || basket.veh.has(c.id) || !(c.locked || (isTrial(c) && !trialsOpen())));
      if (!vis.some(c=>rpCanIn(c)) && !(vis.length > 1 && vis.some(c=>basket.veh.has(c.id)))) continue;
      const hit = q ? vis.filter(c=>matches(vehKey(c), q)) : vis;
      if (!hit.length) continue;
      const base = all.find(c=>c.id === id) || null, home = (base || all[0]).cls, partial = !!q && hit.length < vis.length;
      const first = c => (partial && hit.includes(c) ? 0 : 4) + (cls !== 'all' && inCls(c, cls) ? 0 : 2) + (c === base ? 0 : 1);
      vis.sort((a, b)=>first(a) - first(b) || (a.cls === 'police') - (b.cls === 'police') || a.name.localeCompare(b.name));
      const lead = partial ? hit.find(c=>cls === 'all' || inCls(c, cls)) || hit[0] : cls !== 'all' ? vis.find(c=>inCls(c, cls)) || vis[0] : base || vis[0];
      out.push({id, all, vis, hit, base, home, lead, partial, classes:new Set([home, ...hit.flatMap(c=>c.air ? [c.cls, c.air] : [c.cls])])});
    }
    const key = f => famTitle(f).replace(/^['0-9 ]+/,'');
    return out.sort((a, b)=>key(a).localeCompare(key(b)));
  }
  const famOne = f => f.vis.length === 1 && !isCrash(f.vis[0]);      // one version and safe: one tap, as before
  const famTitle = f => famOne(f) ? carTitle(f.vis[0]) : (f.base || f.vis[0]).game || (f.base || f.vis[0]).name;
  const famSum = list => `<p class="vf-sum" role="status">${esc(tv('vfSum',{n:money(list.length),v:money(list.reduce((n, f)=>n + f.vis.length, 0))}))}</p>`;
  function famOpenId(list) {             // the open car: the one pressed, else the first one a search finds inside a car
    if (vfUi.open !== null) return vfUi.open;
    const inside = list.filter(f=>f.partial && !famOne(f));
    return inside.length && inside.length <= 3 ? inside[0].id : '';
  }
  function famCounts(list) { const n = {}; for (const f of list) for (const k of f.classes) n[k] = (n[k] || 0) + 1; return n; }
  // one version: a small picture card, and its one button lies over the whole of it; mode 'add' | 'swap'. What does not fit on
  // the small card (the whole description, the colour's number) is in its tooltip
  function verRow(c, f, mode, shut) {
    const name = c === f.base ? c.game || c.name : c.ver ? c.ver[0].toUpperCase() + c.ver.slice(1) : c.name, full = verName(c), picked = basket.veh.has(c.id), here = !picked && c.owned, can = rpCanIn(c), crash = isCrash(c), ask = crash && can && !picked && vfUi.sure === c.id;
    const act = mode === 'add' ? 'scAdd' : 'rpIn', word = t(mode === 'add' ? 'vfAdd' : 'vfSwap'), say = tv(mode === 'add' ? 'vfAddName' : 'vfSwapName',{name:full});
    const other = !here && !picked && c.garage !== null && c.garage !== undefined && garageTicked(c.garage), back = picked && mode === 'add' && !replFor('phone', c.id), free = !picked && !here && !other && can && !ask;
    const photo = verPhoto(c, f), colour = /^#[0-9a-f]{6}$/i.test(c.unique?.colour || '') ? c.unique.colour : '', tint = colour ? tv('vfColour',{c:colour}) : '', what = verWhat(c, f);
    const marks = (back ? `<span class="tag ok">${icon('check')}${esc(t('vfPicked'))}</span>` : '') + proofTag(c) + (!isTrial(c) && !crash && twinPick(c) ? trialTag(c.trial) : '');
    // the foot: the button, or why there is none (in the save, picked for a swap, picked as a Garage copy)
    const said = (text, ok = true) => `<span class="vf-say${ok ? ' ok' : ''}">${ok ? icon('check') : ''}${esc(text)}</span>`;
    const foot = back ? `<button type="button" class="vf-go back" id="vf-x-${esc(c.id)}" data-action="scRemove" data-id="${esc(c.id)}" aria-label="${esc(tv('vfRemoveName',{name:full}))}">${esc(t('vfRemove'))}</button>`
      : picked ? said(t('vfPicked')) : here ? said(t('vfOwned')) : other ? said(tv('vehOtherWay',{way:t('vehGarage')}), false) : !free ? ''
      : `<button type="button" class="vf-go" id="vf-a-${esc(c.id)}" data-action="${crash ? 'vfSure' : act}" data-id="${esc(c.id)}" aria-label="${esc(say)}" ${shut ? 'disabled' : ''}>${esc(word)}${crash ? ' …' : ''}</button>`;
    const warn = ask ? `<div class="vf-ask" role="alert">${icon('alert')}<p><b>${esc(t('vfCrash'))}.</b> ${esc(t('vfCrashWhy'))}</p><button type="button" class="btn ghost small-btn" id="vf-no" data-action="vfSure" data-id="">${esc(t('vfCancel'))}</button><button type="button" class="btn danger small-btn" data-action="${act}" data-id="${esc(c.id)}" data-sure="1" ${shut ? 'disabled' : ''}>${esc(t('vfCrashAdd'))}</button></div>` : '';
    return `<li class="vf-row${picked ? ' on' : ''}${here ? ' own' : ''}${f.partial && f.hit.includes(c) ? ' hit' : ''}${crash ? ' crash' : ''}${ask ? ' ask' : ''}${free && !shut ? ' go' : ''}" title="${esc([full, what, tint].filter(Boolean).join(' · '))}"><span class="vf-pic">${picBox('v', c, '', marks)}${photo ? `<small class="vf-cap">${esc(t(photo))}</small>` : ''}</span><span class="vf-text${colour ? ' vf-hue' : ''}"><b>${esc(name)}</b>${colour ? `<span class="vf-col"><i style="background:${esc(colour)}" aria-hidden="true"></i><span class="screen-reader">${esc(tint)}</span></span>` : ''}<small>${esc(what)}</small></span><span class="vf-act">${foot}</span>${warn}</li>`;
  }
  // a car's card; mode 'add' (Add a car) | 'swap' (the new car of a Swap). shut: nothing can go in now. A car with versions sits
  // in a wrapper, open or closed, so opening it moves no card; famDrawn keeps what it was drawn from (vfShow)
  const famDrawn = new Map();
  function famCard(f, mode, shut, openId) {
    const c = famOne(f) ? f.vis[0] : f.lead, add = mode === 'add', sub = famOne(f) ? [scVer(c), c.unique || !add ? clsWord(c.cls) : '', c.maker || (add ? clsWord(c.cls) : '')] : [(f.base || c).maker, clsWord(f.home)];
    const line = f.partial && !famOne(f) ? tv('vfFound',{list:f.hit.slice(0, 2).map(x=>x === f.base ? t('vfNormal') : x.ver || x.name).join(', ') + (f.hit.length > 2 ? ' …' : '')}) : [...new Set(sub.filter(Boolean))].join(' · ');
    // a car none of whose versions is proven says so on its card, open or closed
    const fresh = f.vis.filter(x=>!x.owned), worst = fresh.length && fresh.every(isTrial) ? proofTag(fresh.find(x=>!isCrash(x)) || fresh[0]) : '';
    const n = f.vis.length, marks = famOne(f) ? proofTag(c) : (n > 1 ? `<span class="tag vf-n">${esc(tv('vfVersions',{n}))}</span>` : '') + worst + (f.vis.some(x=>basket.veh.has(x.id)) ? `<span class="tag ok">${esc(t('vfPicked'))}</span>` : '');
    const open = !famOne(f) && openId === f.id, title = famTitle(f);
    const attrs = famOne(f) ? `data-action="${add ? 'scAdd' : 'rpIn'}" data-id="${esc(c.id)}" ${add && shut ? 'disabled' : ''}` : `id="vf-b-${esc(f.id)}" data-action="vfOpen" data-fam="${esc(f.id)}" aria-expanded="${open}" ${open ? `aria-controls="vf-p-${esc(f.id)}"` : ''}`;
    const sign = `<span class="sc-plus${famOne(f) ? '' : ' vf-more'}" aria-hidden="true">${icon(famOne(f) ? 'plus' : 'chevron')}</span>`;      // on the name's line: the line under it has the whole width
    const card = add ? `<button type="button" class="sc-opt${famOne(f) ? '' : ' vf-card'}" ${attrs}>${picBox('v', c, '', marks)}<span class="sc-opt-t"><b>${esc(title)}</b><small>${esc(line)}</small>${sign}</span></button>`
      : `<button type="button" class="pic-tile rp-pick${(famOne(f) ? c.id === rpUi.inId : f.vis.some(x=>x.id === rpUi.inId)) ? ' on' : ''}${famOne(f) ? '' : ' vf-card'}" ${attrs}>${picBox('v', c, '', marks)}<span class="pic-main"><span class="pic-text"><span class="pic-name">${esc(title)}</span><small>${esc(line)}</small></span>${famOne(f) ? '' : sign}</span></button>`;
    if (famOne(f)) return card;
    famDrawn.set(f.id, {f, mode, shut});
    if (!open) return `<div class="vf-wrap" id="vf-w-${esc(f.id)}">${card}</div>`;
    const wait = f.vis.find(x=>!x.owned && !basket.veh.has(x.id)), had = wait ? famShut(wait) : null;      // only with trials closed
    const cols = n === 1 ? (f.vis[0].id === vfUi.sure ? 2 : 1) : n === 2 || n === 4 ? 2 : 3;   // small cards side by side (the question of a single car needs two)
    return `<div class="vf-wrap vf-open" id="vf-w-${esc(f.id)}">${card}<div class="vf-panel" id="vf-p-${esc(f.id)}" data-cols="${cols}" role="group" aria-label="${esc(n > 1 ? `${title}: ${tv('vfVersions',{n})}` : title)}">${had ? `<p class="vf-one">${icon('info')}<span>${esc(tv('vfOne',{name:verName(had)}))}</span></p>` : ''}<ul class="vf-list">${f.vis.map(x=>verRow(x, f, mode, shut)).join('')}</ul></div></div>`;
  }
  // opens a car's panel (id '' closes; sure: the car that is asked about) and draws only the card that opens and the one that
  // closes again: the whole page takes about 90 ms. Without <template> (the self-test's page) all of it, as before
  function vfShow(id, sure = '') {
    const was = [...root.querySelectorAll('.vf-open')].map(x=>x.id.slice(5));
    vfUi = {open:id, sure};
    if (!MORPH || (id && !document.getElementById('vf-w-' + id))) return render();
    for (const k of new Set([...was, id])) { const el = document.getElementById('vf-w-' + k), d = famDrawn.get(k); if (!el || !d) continue;
      const tpl = document.createElement('template'); tpl.innerHTML = maskHtml(famCard(d.f, d.mode, d.shut, id));
      morphAttrs(el, tpl.content.firstChild); morphKids(el, tpl.content.firstChild); }
    vfPlace(true);
  }
  // keeps the open panel between the list's left and right edge and puts its pointer under the arrow. see: the list scrolls just
  // enough to show the panel, the panel to the question. No open panel, or a page without layout: nothing to do
  function vfPlace(see = false) {
    const w = root.querySelector('.vf-open'), p = w?.querySelector('.vf-panel'), box = w?.closest('.rp-list'), arrow = w?.querySelector('.vf-more');
    if (!p?.offsetWidth || !box?.clientWidth || !arrow) return;
    const c = w.getBoundingClientRect(), b = box.getBoundingClientRect(), a = arrow.getBoundingClientRect(), pw = p.offsetWidth;
    const x = Math.max(b.left + 6, Math.min(c.left + c.width / 2 - pw / 2, b.left + box.clientWidth - pw - 6)) - c.left;
    p.style.setProperty('--vf-x', `${Math.round(x)}px`);
    p.style.setProperty('--vf-tip', `${Math.round(Math.max(24, Math.min(a.left + a.width / 2 - c.left - x, pw - 24)))}px`);
    if (!see) return;
    const ask = p.querySelector('.vf-row.ask'), list = p.querySelector('.vf-list'), still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (ask) list.scrollTop = ask.offsetTop - 4;
    const over = Math.min(c.bottom + p.offsetHeight + 22 - b.bottom, c.bottom - b.top - 58);   // never past the car's own name
    if (over > 0) box.scrollBy({top:over, behavior:still ? 'auto' : 'smooth'});
  }
  // a click beside the open panel closes it; a car's card and the panel have their own clicks
  function vfAway(at) { if ((scUi.pick || rpUi.open) && root.querySelector('.vf-open') && !at?.closest?.('.vf-wrap')) vfShow(''); }
  function vfAction(action, el) {
    if (action === 'vfOpen') { const id = el.dataset.fam || ''; vfShow((el.getAttribute ? el.getAttribute('aria-expanded') === 'true' : vfUi.open === id) ? '' : id); return true; }
    if (action === 'vfSure') { const c = vehById(el.dataset.id || ''), was = vfUi.sure; vfShow(c ? famOf(c) : vfUi.open, c ? c.id : ''); document.getElementById(c ? 'vf-no' : 'vf-a-' + was)?.focus?.({preventScroll:true}); return true; }
    return false;
  }
  // a car that can crash the game goes in only from its own question ("Add anyway"); any other click asks
  const crashAsk = (c, el) => { if (!isCrash(c) || el.dataset.sure === '1') return false; vfShow(famOf(c), c.id); return true; };

  // ---- the three car windows (Add a car, Swap, Put a car here), 2026-12-11. The owner: "search by car has to always be there
  // even if im scrolling down!": the search on top and the car types on the left stay, only the cards scroll (ui/cars.css)
  const carType = (action, now, k, label, n, ic) => `<button type="button" class="car-chip bx-cat${now === k ? ' on' : ''}" data-action="${action}" data-k="${esc(k)}" aria-pressed="${now === k}">${icon(ic)}<span>${esc(label)}</span><small>${n}</small></button>`;
  const carTypes = (action, now, all, counts) => carType(action, now, 'all', t('catAll'), all, 'grid') + Object.keys(counts).sort((a, b)=>clsWord(a).localeCompare(clsWord(b))).map(k=>carType(action, now, k, clsWord(k), counts[k], CLASS_ICON[k] || 'car')).join('');
  const carFind = (id, q, hint, extra = '') => `<label class="bx-search">${icon('search')}<input class="text-input" id="${id}" type="search" ${extra} placeholder="${esc(hint)}" value="${esc(q)}" autocomplete="off" spellcheck="false" aria-label="${esc(hint)}"></label>`;
  const carCols = (bar, parts, typesId, listId) => `<div class="rp-cols${parts.types ? '' : ' one'}"><div class="rp-bar">${bar}</div>${parts.types ? `<div class="rp-types" id="${typesId}" role="group" aria-label="${esc(t('vehClassLabel'))}">${parts.types}</div>` : ''}<div class="rp-list" id="${listId}">${parts.list}</div></div>`;
  const carTop = () => { const l = root.querySelector('.rp-list'); if (l) l.scrollTop = 0; };      // another type or search starts at the top
  // typing draws the types and the cards again and nothing else, so the search box is never drawn while someone types (Asian keyboards)
  function carPaint(parts) {
    const ty = root.querySelector('.rp-types'), li = root.querySelector('.rp-list');
    if (!li || !ty !== !parts.types) return render();
    for (const [el, html] of [[ty, parts.types], [li, parts.list]]) { if (!el) continue; if (!MORPH) { el.innerHTML = html; continue; }
      const tpl = document.createElement('template'); tpl.innerHTML = maskHtml(html); morphKids(el, tpl.content); }
    carTop(); vfPlace();
  }
  // Garage copies to pick from (a Swap in a garage, Put a car here): their groups are the types
  function gcParts(q, cls, typeAct, pickAct, now, max, empty) {
    const busy = phoneByGarage(), grp = c => c.cls || 'Cars', word = normText(q), all = carItems().filter(c=>!c.value && draft[itemKey(c)] !== '1' && !busy.has(c.idx) && (!word || normText(`${carName(c)} ${c.name} ${c.model || ''}`).includes(word)));
    const groups = GARAGE_GROUPS.filter(g=>all.some(c=>grp(c) === g[0])), k0 = groups.some(g=>g[0] === cls) ? cls : 'all', cars = k0 === 'all' ? all : all.filter(c=>grp(c) === k0);
    const types = carType(typeAct, k0, 'all', t('catAll'), all.length, 'grid') + groups.map(g=>carType(typeAct, k0, g[0], t(g[1]), all.filter(c=>grp(c) === g[0]).length, {'Emergency & military':'siren',Helicopters:'heli'}[g[0]] || 'car')).join('');
    return {types, left:cars.length - max, list:cars.length ? `<div class="pic-grid rp-grid">${cars.slice(0, max).map(c=>`<button type="button" class="pic-tile rp-pick${itemKey(c) === now ? ' on' : ''}" data-action="${pickAct}" data-key="${esc(itemKey(c))}">${picBox('v', garageInfo(c) || {}, '', '')}<span class="pic-main"><span class="pic-text"><span class="pic-name">${esc(carName(c))}</span><small>${esc(gcGroup(c))}</small></span></span></button>`).join('')}</div>` : `<p class="muted small">${esc(word ? t('catNone') : empty)}</p>`};
  }

  // ---- My Scooter Bros App Cars (2026-12-08, owner): every car on the Scooter Bros app list (the game's 40-car list), each with
  // Swap (the Replace above, the car going out preset), new picks with Remove, + Add car (a picker by class, with search).
  // 2026-12-08 (engine test_scooter.py): a new phone car is put beside a car out on the street. With room the new cars go in
  // first; on a list with no room the old ones go out first, so one street car must stay.
  // 0.8.5 (the owner's PS5, 2026-12-09): the game keeps only the first 40 rows of this list, every row counting (a car
  // without a build too); rows past the 40th are not in the game. Remove brings them back. 0.8.5e (the owner: "im
  // switching cars also nothing is working!"): on a list still over 40 a Swap's new car takes its old car's place (the
  // engine's place_swapped), so Swap works on the first 40; a car past the 40th has Remove only; Add stays shut.
  const scOver = () => (Number(vehCat()?.phone?.rows) || 0) - gpGone.size - scGone.size > phoneNow().limit;
  const scIsGone = g => gpGone.has(g) || scGone.has(g);
  // 0.8.5e: the list as the game gets it, in row order: removed cars out, a swapped car's place kept for its new car
  const scSlots = () => myCars().filter(c=>!scIsGone(c.g)).sort((a, b)=>(Number(a.row) || 0) - (Number(b.row) || 0));
  const scAddsN = () => { const ins = new Set([...repl.values()].filter(x=>x.way === 'phone').map(x=>x.id)); return [...basket.veh].filter(id=>!ins.has(id)).length; };
  const scCut = () => { const s = scSlots(), lim = phoneNow().limit; return new Set(s.length + scAddsN() > lim ? s.slice(lim).map(c=>c.g) : []); };
  // the name the game shows: the car's own app name (the app's Rename), else its model's game name (0.8.5)
  const scName = c => c?.app || c?.game || c?.name || 'Car';
  const scVer = c => { const v = String(c?.ver || '').split(',')[0].trim(); return v && !normText(c?.game || '').includes(normText(v)) ? v[0].toUpperCase() + v.slice(1) : ''; };
  function scTidy() {                    // a removed car that left the list, or that is swapped or moved now, is not removed
    if (!vehCat()) return;
    const have = new Set(myCars().map(c=>c.g));
    for (const g of [...scGone]) if (!have.has(g) || repl.has(g) || gmoves.has(g) || gpGone.has(g)) scGone.delete(g);
  }
  const scIsStreet = c => c.street ?? (c.where === 'personal' || c.where === 'pool');
  const scOutFirst = extra => { const P = vehCat()?.phone || {}; return !(Number.isFinite(P.room) && P.room >= basket.veh.size + garageUse().rows + extra); };
  const scStreetLeft = () => myCars().filter(c=>scIsStreet(c) && !repl.has(c.g) && !scIsGone(c.g)).length;
  const scStreetOk = c => !scIsStreet(c) || !scOutFirst(1) || scStreetLeft() > 1;
  // 0.8.3 (car audit): the car Jason or Lucia drives is named by the game's vehicle tracking; a Swap keeps at least one
  // car of each tracking list (the engine refuses vehicle_active otherwise)
  const scDriveOk = c => (c.drive || []).every(t => myCars().filter(x=>x.g !== c.g && (x.drive || []).includes(t) && (repl.has(x.g) || scIsGone(x.g))).length + 1 < Number((c.driveN || {})[t] || 0));
  // Remove keeps one car out on the street (a new phone car is put beside one) and one car of each drive list
  const scRemoveOk = c => (!scIsStreet(c) || scStreetLeft() > 1) && scDriveOk(c);
  const scRmOn = () => replOn() && !!rowOf('garagemove', 0);   // the engine's row that carries the cars taken out
  function scooterPane() {
    const P = phoneNow(), all = myCars(), lq = normText(scUi.lq);
    const ins = new Set([...repl.values()].filter(x=>x.way === 'phone').map(x=>x.id));
    const adds = [...basket.veh].filter(id=>!ins.has(id)).map(id=>(vehCat()?.items || []).find(x=>x.id === id)).filter(Boolean);
    const count = P.after, full = P.left <= 0, over = scOver();
    // 0.8.5: the rows the game keeps are the first P.limit of the list once the removed cars are out; 0.8.5e: while it is
    // over the limit a swapped car's new car stands in its place (the engine puts it there), so the places stay
    const slots = scSlots(), total = slots.length + adds.length, inPlace = total > P.limit;
    const cutG = new Set(inPlace ? slots.slice(P.limit).map(c=>c.g) : []), posOf = new Map(slots.map((c, k)=>[c.g, k + 1]));
    // the plate a car gets, and a warning when another car has it already
    const plateChip = (c, key = c?.id || '') => { const p = plateTyped(studio.get(key)?.p), other = p && plateUsedBy(p, key); return p ? ` <span class="rp-plate">${esc(p)}</span>${other ? `<em class="sc-tag sc-cut">${icon('alert')}${esc(tv('stPlateUsed',{car:other,plate:p}))}</em>` : ''}` : ''; };
    const car = (c, i) => { const rp = repl.get(c.g), gone = scIsGone(c.g), cut = cutG.has(c.g), inCar = rp ? (vehCat()?.items || []).find(x=>x.id === rp.id) : null, it = minePic(c);
      const own = (vehCat()?.items || []).find(x=>x.id === c.id), canMod = !rp && c.k && own?.studio && (own.own || []).some(x=>x.k === c.k), modded = c.k && studio.has('own:' + c.k);
      const mod = canMod ? `<button type="button" class="sc-btn sc-mod${modded ? ' on' : ''}" data-action="studioOpen" data-id="${esc(own.id)}" data-own="${esc(c.k)}" title="${esc(t('stModTitle'))}" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${modded ? 'Modified' : 'Modify'}</span></button>` : rp && inCar?.studio ? `<button type="button" class="sc-btn sc-mod${studio.has(inCar.id) ? ' on' : ''}" data-action="studioOpen" data-id="${esc(inCar.id)}" title="${esc(t('stModTitle'))}" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${studio.has(inCar.id) ? 'Modified' : 'Modify'}</span></button>` : '';
      const rm = !rp && scRmOn() && c.swap ? (scRemoveOk(c) ? `<button type="button" class="sc-btn sc-rm${over ? ' wide' : ''}" data-action="scGo" data-g="${esc(c.g)}" title="Take ${esc(scName(c))} out of your save" ${blocked() ? 'disabled' : ''}>${icon('x')}<span>Remove</span></button>` : '') : '';
      const acts = gone ? `<button type="button" class="sc-btn on" data-action="scKeep" data-g="${esc(c.g)}" title="Keep ${esc(scName(c))}">${icon('undo')}<span>Undo</span></button>` : mod + (rp ? `<button type="button" class="sc-btn on" data-action="rpUndo" data-g="${esc(c.g)}" title="Undo the swap">${icon('undo')}<span>Undo</span></button>`
        : shareBtn('sc-btn sc-share', c.k) + (replOn() && c.swap && !cut ? (scStreetOk(c) && scDriveOk(c) ? `<button type="button" class="sc-btn" data-action="rpOpen" data-way="phone" data-g="${esc(c.g)}" title="Swap ${esc(scName(c))} for another car${inPlace ? `: the new car takes place #${posOf.get(c.g)}` : ''}">${icon('swap')}<span>Swap</span></button>`
          : !scDriveOk(c) ? `<span class="sc-keep" title="Jason or Lucia drives this car in the game. One car they drive has to stay. Drive another car in the game first, or undo another swap.">${icon('lock')}<span>You drive it</span></span>`
          : `<span class="sc-keep" title="Your app is full, so the old cars go out first. A new car is parked next to a car that is out on the street, so one street car stays.">${icon('lock')}<span>Keeps a place</span></span>`) : '')) + rm;
      const pic = rp ? `<span class="sc-pair"><span class="sc-pic sc-was" title="Goes out: ${esc(c.name)}">${picBox('v', it, '', '')}<em>Out</em></span><span class="sc-arrow" aria-hidden="true">${icon('swap')}</span><span class="sc-pic sc-new" title="Comes in: ${esc(inCar?.name || 'new car')}">${picBox('v', inCar || {cls:'car'}, '', '')}<em>In</em></span></span>`
        : `<span class="sc-pic">${picBox('v', it, '', '')}</span>`;
      const tags = (cut ? `<em class="sc-tag sc-cut" title="The game keeps only the first ${P.limit} cars of this list. This is number ${posOf.get(c.g)}, so it is not in your game. Remove other cars to bring it back.">${icon('alert')}Not in game · #${posOf.get(c.g)}</em>` : '')
        + (c.pending && !gone && !rp ? `<em class="sc-tag sc-nobuild" title="No build is saved for this car. Save Garage found such cars come out without wheels. Remove it to free a place.">No build</em>` : '')
        + (rp && inPlace ? `<em class="sc-tag sc-place" title="The game keeps only the first ${P.limit} cars of this list: the new car takes this car’s place, number ${posOf.get(c.g)}, so it is in your game.">${icon('check')}Keeps place #${posOf.get(c.g)}</em>` : '');
      return `<li class="sc-car${rp ? ' out' : ''}${gone ? ' gone' : ''}${cut ? ' cut' : ''}" style="--i:${i % 20}">${pic}<span class="sc-text"><b>${esc(scName(c))}</b>${tags}<small>${esc([c.app ? (c.game || c.name) : '', clsWord(it.cls || 'other'), scVer(c), placeWord(c)].filter(Boolean).join(' · '))}${c.plate ? ` · <span class="rp-plate">${esc(String(c.plate).trim())}</span>` : ''}</small>${!rp && modded && studio.get('own:' + c.k)?.p ? `<small class="sc-to">${icon('sparkle')} <span>${esc(t('stPlate'))}</span>${plateChip(null, 'own:' + c.k)}</small>` : ''}${rp ? `<small class="sc-to">${icon('swap')} <span>Swaps to <b>${esc(inCar ? carTitle(inCar) : 'new car')}</b></span>${plateChip(inCar)} <em class="trial-chip">${esc(t('trialTag'))}</em></small>` : ''}${gone ? `<small class="sc-to sc-leaves">${icon('x')} <span>Leaves your save</span> <em class="trial-chip">${esc(t('trialTag'))}</em></small>` : ''}</span><span class="sc-acts">${acts}</span></li>`; };
    const add = (c, i) => `<li class="sc-car new" style="--i:${i % 20}"><span class="sc-pic">${picBox('v', c, '', '')}</span><span class="sc-text"><b>${esc(carTitle(c))}</b>${proofTag(c)}${!isTrial(c) && !isCrash(c) && twinPick(c) ? trialTag(c.trial) : ''}<small>${esc([clsWord(c.cls), scVer(c), c.maker].filter(Boolean).join(' · '))}</small><small class="sc-to">${icon('plus')} New in your app${plateChip(c)}</small></span><span class="sc-acts">${c.studio ? `<button type="button" class="sc-btn sc-mod${studio.has(c.id) ? ' on' : ''}" data-action="studioOpen" data-id="${esc(c.id)}" title="${esc(t('stModTitle'))}" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${studio.has(c.id) ? 'Modified' : 'Modify'}</span></button>` : ''}<button type="button" class="sc-btn" data-action="scRemove" data-id="${esc(c.id)}" title="Take ${esc(carTitle(c))} out of this change">${icon('x')}<span>Remove</span></button></span></li>`;
    const shown = all.filter(c=>!lq || normText(`${scName(c)} ${c.game || ''} ${c.name} ${c.plate || ''} ${placeWord(c)}`).includes(lq));
    const pct = Math.min(100, Math.round(100 * count / Math.max(1, P.limit)));
    const head = `<header class="sc-head"><span class="sc-logo" aria-hidden="true">${icon('car')}</span><div class="sc-title"><small>Scooter Bros app</small><h3>My Scooter Bros App Cars</h3></div><span class="sc-count${full ? ' full' : ''}" title="Cars in the app / the most it holds"><b>${count}</b>/${P.limit}</span></header><div class="sc-meter" aria-hidden="true"><i style="width:${pct}%"></i></div>`;
    const cutNames = slots.filter(c=>cutG.has(c.g)).map(scName), noBuild = slots.filter(c=>c.pending && !repl.has(c.g) && !cutG.has(c.g)).map(scName);
    const addBtn = over ? `<div class="sc-full sc-over">${icon('alert')}<span><b>${total} cars: the game keeps only the first ${P.limit}.</b> ${cutNames.length ? `Not in your game now: <b>${esc(cutNames.join(', '))}</b>. Press <b>Remove</b> on ${cutNames.length} other car${cutNames.length === 1 ? '' : 's'} to bring ${cutNames.length === 1 ? 'it' : 'them'} back.${noBuild.length ? ` Best to remove first: ${esc(noBuild.join(', '))} (no build).` : ''} ` : ''}<b>Swap</b> works on cars #1 to #${P.limit}: the new car takes the old car’s place.</span></div>`
      : full ? `<div class="sc-full">${icon('lock')}<span><b>Your app is full (${count}/${P.limit}).</b> Press <b>Swap</b> on a car to bring another one in.</span></div>`
      : `<button type="button" class="sc-add" data-action="scOpen" ${blocked() ? 'disabled' : ''}>${icon('plus')}<span>Add car</span><small>${P.left} free</small></button>`;
    return `<section class="sc-phone"><div class="sc-notch" aria-hidden="true"></div>${head}${addBtn}<div class="sc-search">${icon('search')}<input class="text-input" id="sc-lq" type="search" placeholder="Search your cars" value="${esc(scUi.lq)}" autocomplete="off" spellcheck="false" aria-label="Search your cars"></div>${adds.length ? `<h4 class="sc-h">Coming in <small>${adds.length}</small></h4><ul class="sc-list">${adds.map(add).join('')}</ul>` : ''}<h4 class="sc-h">In your app <small>${slots.length}</small></h4><ul class="sc-list">${shown.map(car).join('') || `<li class="muted small sc-none">No car matches.</li>`}</ul><p class="muted small sc-foot">Swap, Add and Remove go in with your other changes when you press Prepare changes.</p></section>`;
  }
  // the types and the list of Add car (0.8.5: typing repaints only these, so the search box keeps its focus)
  function scPickParts() {
    const P = phoneNow(), q = scUi.q.trim(); famDrawn.clear();
    const all = carFams(q), counts = famCounts(all);      // one card per car: the types count cars
    const order = Object.keys(counts).sort((a,b)=>clsWord(a).localeCompare(clsWord(b)));
    const cls = scUi.cls !== 'all' && counts[scUi.cls] ? scUi.cls : 'all', list = cls === 'all' ? all : carFams(q, cls).filter(f=>f.classes.has(cls));
    const shut = P.left <= 0 || blocked(), openId = famOpenId(list);
    const groups = (cls === 'all' ? order : [cls]).map(k=>{ const g = cls === 'all' ? list.filter(f=>f.home === k) : list; if (!g.length) return '';
      return `<h3 class="unlock-sub sc-gh">${icon(CLASS_ICON[k] || 'car')}${esc(clsWord(k))} <small>${g.length}</small></h3><div class="sc-grid vf-grid">${g.map(f=>famCard(f, 'add', shut, openId)).join('')}</div>`; }).join('');
    return {types:carTypes('scCls', cls, all.length, counts), list:groups ? famSum(list) + groups : `<p class="muted small">${esc(t('catNone'))}</p>`};
  }
  function scPickView() {
    if (!scUi.pick) return '';
    const P = phoneNow(), fresh = Date.now() - scUi.enter < 400 ? ' enter' : '';
    if (!vehCat()) return `<div class="st-scrim${fresh}" data-action="scClose"></div><section class="studio rp sc-pick${fresh}" role="dialog" aria-modal="true" aria-label="Add a car">${skeleton(3)}</section>`;
    return `<div class="st-scrim${fresh}" data-action="scClose"></div><section class="studio rp sc-pick${fresh}" role="dialog" aria-modal="true" aria-label="Add a car to your Scooter app"><div class="rp-main"><header class="st-head rp-head"><div><div class="st-eyebrow">${icon('car')} My Scooter Bros App Cars</div><h2>Add a car <small class="muted">${P.left} free of ${P.limit}</small></h2></div>${button('','scClose','st-x ghost',false,'aria-label="Close"').replace('</button>',`${icon('x')}</button>`)}</header>${carCols(carFind('sc-q', scUi.q, 'Search by name, maker or class', 'autofocus'), scPickParts(), 'sc-chips', 'sc-pick-list')}<div class="sc-pick-foot">${P.left <= 0 ? `<span class="muted small">Your app is full. Close this and press Swap on a car.</span>` : `<span class="muted small">Tap a car to add it. ${P.left} free.</span>`}${button('Done','scClose','primary small-btn')}</div></div></section>`;
  }
  function scAction(action, el) {
    if (vfAction(action, el)) return true;
    if (action === 'scOpen') { vfUi = {open:null, sure:''}; scUi = {...scUi, pick:true, q:'', cls:'all', enter:Date.now()}; render(); void loadCatalog('vehicles'); return true; }
    if (action === 'scClose') { scUi.pick = false; render(); return true; }
    if (action === 'scCls') { vfUi = {open:null, sure:''}; scUi.cls = el.dataset.k || 'all'; render(); carTop(); return true; }
    if (action === 'scGo') { const g = el.dataset.g || '', c = mineOf(g);         // 0.8.5 Remove (Trial): out of the save
      if (c?.swap && scRmOn() && !repl.has(g) && !blocked() && scRemoveOk(c)) { gmoves.delete(g); (gpHome(g) ? gpGone : scGone).add(g); syncPicks(); toast(gxWord('tGone', {car:scName(c)})); }
      render(); return true; }
    if (action === 'scKeep') { gpHomeward(el.dataset.g || ''); syncPicks(); render(); return true; }
    if (action === 'scRemove') { basket.veh.delete(el.dataset.id || ''); studio.delete(el.dataset.id || ''); syncPicks(); render(); return true; }
    if (action === 'scAdd') { const c = (vehCat()?.items || []).find(x=>x.id === el.dataset.id);
      if (c && rpCanIn(c) && crashAsk(c, el)) return true;
      if (c && repl.size && scOutFirst(1) && scStreetLeft() < 1) toast(gxWord('tStreet'));
      else if (c && rpCanIn(c) && phoneOpen() && phoneNow().left > 0 && !blocked() && !scOver()) { basket.veh.add(c.id); vfUi.sure = ''; syncPicks(); toast(gxWord('tAdded', {car:verName(c)})); }
      render(); if (c && basket.veh.has(c.id)) document.getElementById('vf-x-' + c.id)?.focus?.({preventScroll:true}); return true; }
    return false;
  }

  // ---- Your cars and Replace (2026-12-03) ----------------------------------------------------------------------------------
  // Every car on the player's list (neon_vehicles.my_cars): its picture, plate and place; Customize (the Car Studio on that
  // very car) and Replace (it goes out, a car picked here comes in). Replace is a trial, only where the engine says so.
  const myCars = () => vehCat()?.mine || [];
  const replOn = () => vehCat()?.replace === true && !blocked();
  const replOut = way => [...repl].filter(([,x])=>x.way === way).map(([g])=>g);
  const replFor = (way, v) => { const e = [...repl].find(([,x])=>x.way === way && (x.id === v || x.key === v)); return e ? e[0] : ''; };
  const mineOf = g => myCars().find(c=>c.g === g) || null;
  const mineName = g => mineOf(g)?.name || 'a car';
  const replSpots = () => myCars().filter(c=>c.swap && c.spot && !repl.has(c.g));
  function garageSwap(i) {               // a Garage copy: the car it replaces (and that car's spot), or the spot picked in the planner
    if (i.kind !== 'car' || !(i.newValue > i.value)) return {};
    const g = replFor('garage', itemKey(i)), h = g && vehCat() ? gpHome(g) : null, s = gpNew.get(itemKey(i));
    return g ? {swap:[g], ...(h ? {spot:{to:h.to, k:h.k}} : {})} : s ? {spot:{to:s.to, k:s.k}} : {};
  }
  // a replace whose new car left the basket, or whose old car is no longer in the save, goes
  function replTidy() {
    if (!vehCat()) return;
    for (const [g, x] of [...repl]) if (!mineOf(g) || (x.way === 'phone' ? !basket.veh.has(x.id) : draft[x.key] !== '1')) repl.delete(g);
  }
  const PLACES = [['garage','In a garage'],['street','Out on the street'],['exclusive','Kept for you'],['impound','Impound'],['other','Somewhere else']];
  const placeOf = c => c.where === 'personal' || c.where === 'pool' ? 'street' : PLACES.some(p=>p[0] === c.where) ? c.where : 'other';
  const placeWord = c => (placeOf(c) === 'garage' && c.propName) || (PLACES.find(p=>p[0] === placeOf(c)) || PLACES[4])[1];   // 2026-12-04: a garage car says which garage
  // garage cars grouped by the garage (property) they stand in, by name; one block per garage
  const minePic = c => { const it = (vehCat()?.items || []).find(x=>x.id === c.id); return it ? {...it} : {cls:'other'}; };
  // 2026-12-04, the owner: a replace shows both cars with their pictures (the one going out and the one coming in), not only a name
  function rpStrip(g) {
    const x = repl.get(g), c = mineOf(g);
    if (!x || !c) return '';
    const phone = x.way === 'phone', inCar = phone ? (vehCat()?.items || []).find(v=>v.id === x.id) : carItems().find(v=>itemKey(v) === x.key);
    const inPic = inCar ? (phone ? inCar : garageInfo(inCar) || {}) : null, inName = inCar ? (phone ? inCar.name : carName(inCar)) : 'New car';
    const side = (cls, label, pic, name) => `<span class="rp-mini ${cls}"><small>${esc(label)}</small>${picBox('v', pic || {cls:'car'}, '', '')}<b title="${esc(name)}">${esc(name)}</b></span>`;
    return `<div class="rp-strip">${side('out', window.GaragePage ? gxWord('swapOut') : 'Goes out', minePic(c), c.name)}<span class="rp-strip-arrow">${icon('swap')}</span>${side('in', window.GaragePage ? gxWord('swapIn') : 'Comes in', inPic, inName)}</div>`;
  }
  // ---- Garage planner (2026-12-04, the owner liked idea 3; "make it wow"): only the garages this save has, side by side,
  // with spots and car pictures. Drag a car to a free spot (move) or onto another car (swap); tap a car for Move / Replace /
  // Remove; tap a free spot to put a new car (a Garage copy) exactly there. Engine: neon_vehicles.move_garage_cars (moves),
  // swap_out (removed cars, the Replace policy), _add_cars want (new car's spot). All trials until tested on a PS5.
  const gpBase = () => vehCat()?.garages || [];
  const gpHome = g => { for (const G of gpBase()) for (const [k, c] of Object.entries(G.cars || {})) if (c === g) return {to:G.g, k:Number(k)}; return null; };
  const gpCopy = key => carItems().find(x=>itemKey(x) === key) || null;
  function gpLayout() {                  // garage guid -> its spots: car guid, 'new:<item key>' or '' after the plan
    const L = new Map(gpBase().map(G=>[G.g, Array.from({length:G.spots}, (_, k)=>(G.cars || {})[k] || '')]));
    for (const sp of L.values()) for (let k = 0; k < sp.length; k++) if (gmoves.has(sp[k]) || gpGone.has(sp[k])) sp[k] = '';
    for (const [g, m] of gmoves) { const sp = L.get(m.to); if (sp && m.k < sp.length) sp[m.k] = g; }
    for (const [key, m] of gpNew) { const sp = L.get(m.to); if (sp && m.k < sp.length && !sp[m.k]) sp[m.k] = 'new:' + key; }
    return L;
  }
  function gpTidy() {                    // what no longer fits goes: a new car unticked, a car that left the save
    if (!vehCat()) return;
    for (const g of [...gpGone]) if (!gpHome(g) || repl.has(g) || gmoves.has(g)) gpGone.delete(g);
    for (const [key, m] of [...gpNew]) if (draft[key] !== '1' || !gpCopy(key)) gpNew.delete(key);
    if (gmoves.size) {
      const L = gpLayout(), placed = [...L.values()].flat().filter(Boolean);
      if ([...gmoves.keys()].some(g=>!gpHome(g) || repl.has(g) || !L.has(gmoves.get(g).to)) || new Set(placed).size !== placed.length) gmoves.clear();
    }
    const L = gpLayout();
    for (const [key, m] of [...gpNew]) if ((L.get(m.to) || [])[m.k] !== 'new:' + key) gpNew.delete(key);
  }
  function gpPlace(g, to, k) {           // car g to spot (to, k); a car standing there takes g's old spot (a swap)
    const L = gpLayout(), from = [...L].map(([G, sp])=>[G, sp.indexOf(g)]).find(x=>x[1] >= 0), sp = L.get(to);
    if (!from || !sp || !(k >= 0 && k < sp.length) || blocked() || repl.has(g)) return false;
    const other = sp[k];
    if (other === g || (other && (repl.has(other) || other.startsWith('new:')))) { toast(gxWord('tTaken')); return false; }
    const put = (car, G, kk) => { const h = gpHome(car); if (h && h.to === G && h.k === kk) gmoves.delete(car); else gmoves.set(car, {to:G, k:kk}); };
    put(g, to, k);
    if (other) put(other, from[0], from[1]);
    gpLand = new Set([g, other].filter(Boolean));
    syncPicks();
    return true;
  }
  // "Put it back" and "Keep it": a car gets the spot the save has it in. A car that was moved there goes to its own spot too,
  // a new car to the next free one (out again when none is left): no two cars are ever planned for one spot
  function gpHomeward(g) {
    const h = gpHome(g); gmoves.delete(g); gpGone.delete(g); scGone.delete(g);
    if (!h) return;
    const here = m => m.to === h.to && m.k === h.k;
    for (const [x, m] of [...gmoves]) if (here(m)) gpHomeward(x);
    for (const [key, m] of [...gpNew]) if (here(m)) {
      gpNew.delete(key);
      const free = [...gpLayout()].flatMap(([to, sp])=>sp.map((c, k)=>({to, k, c}))).filter(x=>!x.c), spot = free.find(x=>x.to === h.to) || free[0];
      if (spot) gpNew.set(key, {to:spot.to, k:spot.k});
      else { draft[key] = '0'; const c = gpCopy(key); if (window.GaragePage) toast(window.GaragePage.tx({lang}, 'keepDrop', {car:c ? carName(c) : ''})); }   // review: never without a word
    }
  }
  function gpNames() {                   // garage guid -> its name ("· 2" when a property has more than one garage)
    const base = gpBase(), count = {}, seen = {}, out = new Map();
    base.forEach(G=>{ count[G.name] = (count[G.name] || 0) + 1; });
    base.forEach(G=>{ seen[G.name] = (seen[G.name] || 0) + 1; out.set(G.g, count[G.name] > 1 ? `${G.name} · ${seen[G.name]}` : G.name); });
    return out;
  }
  // FLIP: every car picture glides from where it stood to its new spot after a render (Web Animations; none in the selftest)
  function gpRender() {
    const before = new Map();
    root.querySelectorAll?.('.gx-bay[data-tok]')?.forEach?.(el=>{ const r = el.getBoundingClientRect?.(); if (r) before.set(el.dataset.tok, r); });
    render(); gpLand = new Set();
    if (!before.size || matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    root.querySelectorAll?.('.gx-bay[data-tok]')?.forEach?.(el=>{ const a = before.get(el.dataset.tok), b = el.getBoundingClientRect?.();
      if (!a || !b || typeof el.animate !== 'function') return;
      const dx = a.left - b.left, dy = a.top - b.top;
      // 2026-12-12 a frame with its lamp buttons over it (.gx-car) and its Remove tracker button under it (.gx-twin, both
      // ui/garage-page.js): they fly together
      if (Math.abs(dx) + Math.abs(dy) > 2) (el.closest?.('.gx-twin') || el.closest?.('.gx-car') || el).animate([{transform:`translate(${dx}px,${dy}px) scale(1.06)`, zIndex:5, boxShadow:'0 24px 50px -12px rgba(43,228,240,.6)'}, {transform:'none', zIndex:5}], {duration:560, easing:'cubic-bezier(.2,.9,.25,1.15)'}); });
  }
  // what may be done to a car, and why not (the rules of the Swap window and of Remove: scStreetOk, scDriveOk, scRemoveOk)
  function carRules(c) {
    const on = replOn(), free = !!c.swap && !repl.has(c.g), own = c.k && vehById(c.id);
    const here = on && free && !gmoves.has(c.g), street = scStreetOk(c), drive = scDriveOk(c), out = scRmOn() && free && scRemoveOk(c);
    return {studio:!!own && !!own.studio && (own.own || []).some(x=>x.k === c.k) && !repl.has(c.g), move:!!gpHome(c.g) && !repl.has(c.g) && !blocked(),
      app:here && street && drive && !scCut().has(c.g), here:here && drive && !!c.spot && carItems().some(x=>!x.value && draft[itemKey(x)] !== '1'), remove:out,
      why:!on || out ? '' : !c.swap ? 'locked' : !drive ? 'drive' : !street || (scIsStreet(c) && scStreetLeft() <= 1) ? 'street' : ''};
  }
  // what ui/garage-page.js needs from here: the planner's state, the names, the pictures and the rules
  function garageHost() {
    return Object.assign(outfitsHost(), {ver:catVersion(), base:gpBase, layout:gpLayout, names:gpNames, mine:myCars, mineOf, vehById, famOf, copyOf:gpCopy, copyPic:c=>garageInfo(c) ? {...garageInfo(c), cls:garageInfo(c).cls || 'car'} : null, carName, scName,
      placeOf, moved:g=>gmoves.has(g), swapOf:g=>repl.get(g) || null, swapStrip:rpStrip, gone:()=>[...gpGone, ...scGone], tuned:c=>!!c?.k && studio.has('own:' + c.k), newPlate:c=>c?.k ? studio.get('own:' + c.k)?.p || '' : '',
      upRow:()=>{ const r = upRow(); return r ? {...r, cars:upCars()} : null; }, upPick, upFree, upTip, canShare:k=>!!shareBtn('', k), propRow, propPick, rules:carRules, place:(g, to, k)=>{ if (gpPlace(g, to, k)) gpRender(); }, landed:tok=>gpLand.has(tok), moreBtn,
      changes:()=>gmoves.size + gpGone.size + scGone.size + gpNew.size + repl.size + upCount() + tunePicks().length,
      undoable:()=>gmoves.size + gpGone.size + scGone.size + gpNew.size + repl.size + upCount(), undo:garageUndo,
      // 2026-12-12 the switch "Remove car trackers" (FEATURES 'tracker'), read as its row under the garages reads it: on, can still
      // do something, how many cars it takes the tracker out of and their names. The button under such a car (ui/garage-page.js
      // trkBtn) turns it on and off the row's own way (toggleFeature), so the two always agree
      tracker:()=>{ const f = FEATURES.find(x=>x.id === 'tracker'), r = rowOf('tracker'); return f && r && !featureLocked(f) ? {on:pack.on.has('tracker'), open:featureOpen(f), n:Number(r.fixable) || 0, names:Array.isArray(r.carNames) ? r.carNames.map(String) : []} : null; }});
  }
  // Undo all of the Garage page (it asks first, ui/garage-page.js): moves, removed and new cars, swaps and upgrade picks. The
  // Car Studio builds of the save's own cars stay: they are made in Car Studio, not on this page (review, 2026-12-11)
  function garageUndo() {
    for (const key of gpNew.keys()) draft[key] = '0';
    for (const x of repl.values()) { if (x.way === 'phone') { basket.veh.delete(x.id); studio.delete(x.id); } else draft[x.key] = '0'; }
    gmoves.clear(); gpGone.clear(); scGone.clear(); gpNew.clear(); repl.clear(); upPick.clear(); upSync(); syncPicks(); gpRender();
  }
  // after Remove in a car's card the card is gone: the keyboard goes to that car's "Keep it" (the page does not move)
  function gxKeepFocus(g) { [...root.querySelectorAll?.('[data-action="scKeep"]') || []].find(b=>b.dataset?.g === g && b.closest?.('.gx'))?.focus?.({preventScroll:true}); }
  // "Put a car here": the Garage copies that can come in, with pictures, for one free spot
  let gpAdd = {open:false,to:'',k:0,q:'',cls:'all',enter:0};
  const gpAddParts = () => gcParts(gpAdd.q, gpAdd.cls, 'gpCls', 'gpAddPick', '', 96, gxWord('putNone'));
  function gpAddView() {
    if (!gpAdd.open) return '';
    const fresh = Date.now() - gpAdd.enter < 400 ? ' enter' : '', names = gpNames();
    return `<div class="st-scrim${fresh}" data-action="gpAddClose"></div><section class="studio rp${fresh}" role="dialog" aria-modal="true" aria-label="${esc(gxWord('putTitle'))}"><div class="rp-main"><header class="st-head rp-head"><div><div class="st-eyebrow">${icon('plus')} ${esc(gxWord('putTitle'))}</div><h2>${esc(names.get(gpAdd.to) || gxWord('title'))} · ${esc(gxWord('spot', {n:gpAdd.k + 1}))}</h2></div>${button('','gpAddClose','st-x ghost',false,`aria-label="${esc(gxWord('xClose'))}"`).replace('</button>',`${icon('x')}</button>`)}</header>${carCols(carFind('gp-q', gpAdd.q, gxWord('putSearch')), gpAddParts(), 'gp-types', 'gp-list')}<footer class="rp-foot"><p class="muted small">${icon('flask')} ${esc(gxWord('putNote'))}</p></footer></div></section>`;
  }
  function gpReview() {                  // Review: one line per change of the planner
    const names = gpNames(), out = [];
    for (const [g, m] of gmoves) { const c = mineOf(g), h = gpHome(g); out.push(esc(gxWord('revMove', {car:scName(c), from:h ? names.get(h.to) || '' : '', to:names.get(m.to) || '', n:m.k + 1}))); }
    for (const g of [...gpGone, ...scGone]) out.push(esc(gxWord('revGone', {car:scName(mineOf(g))})));
    for (const [key, m] of gpNew) { const c = gpCopy(key); out.push(esc(gxWord('revNew', {car:c ? carName(c) : gxWord('revNewCar'), to:names.get(m.to) || '', n:m.k + 1}))); }
    return out.join('<br>');
  }
  function rpOpen(d) {
    rpUi = {open:true,way:d.way === 'garage' ? 'garage' : 'phone',out:d.g || '',inId:d.id || '',inKey:d.key || '',q:'',page:1,enter:Date.now(),keep:false}; vfUi = {open:null, sure:''};
    render(); if (rpUi.way === 'phone') void loadCatalog('vehicles');
  }
  // what a phone replace can bring in: not owned, open, not in the basket, not its Garage copy ticked
  const rpCanIn = c => !c.owned && !c.locked && !(isTrial(c) && !trialsOpen()) && !basket.veh.has(c.id) && !famShut(c) && !(c.garage !== null && c.garage !== undefined && garageTicked(c.garage));
  // a car can go out: cleanly one car, not already going; for a Garage copy only one whose garage spot frees; on a full
  // phone list not the only car out on the street (the new one is put beside it)
  function rpCanOut(c) {
    if (!c.swap || repl.has(c.g) || gmoves.has(c.g) || gpGone.has(c.g)) return false;
    if (rpUi.way === 'garage') return !!c.spot;
    return !(c.last && phoneNow().left <= 0) && scStreetOk(c) && scDriveOk(c) && !scCut().has(c.g);   // 0.8.5e: not one past the 40th
  }
  // the types and the cards of the Swap window: your cars by place (the car going out), else the new cars; typing draws only these
  function rpParts() {
    const garage = rpUi.way === 'garage', q = normText(rpUi.q), none = `<p class="muted small">${esc(t('catNone'))}</p>`; famDrawn.clear();
    if (rpUi.step === 'out') {
      const cars = myCars().filter(c=>!q || normText(`${c.name} ${c.plate || ''} ${placeWord(c)}`).includes(q));
      return {types:'', list:PLACES.map(([k, label])=>{ const g = cars.filter(c=>placeOf(c) === k); return g.length ? `<h3 class="unlock-sub mine-h">${esc(label)} <small>${g.length}</small></h3><div class="pic-grid rp-grid">${g.map(c=>{ const ok = rpCanOut(c), why = !c.swap ? 'This car can\'t be taken out safely' : repl.has(c.g) ? 'Already being replaced' : garage && !c.spot ? 'Its spot is not one a new garage car can use' : c.last ? 'The only car out on the street: the new one goes beside it' : !scStreetOk(c) ? 'The last car out on the street that is not going: a new car is parked beside it' : !scDriveOk(c) ? 'The last car Jason or Lucia drives: drive another car in the game first' : !garage && scCut().has(c.g) ? 'Past number 40: the game does not keep this car, so a new car would not show here either. Remove it instead' : '';
        return `<button type="button" class="pic-tile rp-pick${c.g === rpUi.out ? ' on' : ''}${ok ? '' : ' off'}" data-action="rpOut" data-g="${esc(c.g)}" ${ok ? '' : `disabled title="${esc(why)}"`}>${picBox('v', minePic(c), '', '')}<span class="pic-main"><span class="pic-text"><span class="pic-name">${esc(c.name)}</span><small>${c.plate ? `<span class="rp-plate">${esc(c.plate)}</span>` : ''}${esc(ok ? placeWord(c) : why)}</small></span></span></button>`; }).join('')}</div>` : ''; }).join('') || none};
    }
    if (rpUi.step !== 'in') return {types:'', list:''};
    const max = rpUi.page * 48, more = left => left > 0 ? moreBtn(tv('catMore',{n:left}),'rpMore') : '';
    if (garage) { const p = gcParts(rpUi.q, rpUi.cls, 'rpCls', 'rpIn', rpUi.inKey, max, t('catNone')); return {types:p.types, list:p.list + more(p.left)}; }
    if (!vehCat()) return {types:'', list:skeleton(4)};
    // 2026-12-10: one card per car, as in Add a car (the same words find them: one key cache)
    // 0.8.5 (owner: "a category of cars will come ... you can search for the car you want"): the types beside the list
    const all = carFams(rpUi.q), counts = famCounts(all), k0 = rpUi.cls && counts[rpUi.cls] ? rpUi.cls : 'all';
    const cars = k0 === 'all' ? all : carFams(rpUi.q, k0).filter(f=>f.classes.has(k0)), openId = famOpenId(cars);
    return {types:carTypes('rpCls', k0, all.length, counts), list:cars.length ? `${famSum(cars)}<div class="pic-grid rp-grid vf-grid">${cars.slice(0, max).map(f=>famCard(f, 'swap', blocked(), openId)).join('')}</div>${more(cars.length - max)}` : none};
  }
  function rpView() {
    if (!rpUi.open) return '';
    const fresh = Date.now() - rpUi.enter < 400 ? ' enter' : '', garage = rpUi.way === 'garage';
    const out = mineOf(rpUi.out), inCar = garage ? carItems().find(x=>itemKey(x) === rpUi.inKey) : (vehCat()?.items || []).find(x=>x.id === rpUi.inId);
    const inPic = inCar ? (garage ? garageInfo(inCar) || {} : inCar) : null, inName = inCar ? (garage ? carName(inCar) : verName(inCar)) : '';
    const side = (label, pic, name, sub, step) => `<button type="button" class="rp-side${pic ? ' set' : ''}${rpUi.step === step ? ' now' : ''}" data-action="rpStep" data-step="${step}"><small>${esc(label)}</small>${picBox('v', pic || {cls:'car'}, '', '')}<b>${esc(name || (step === 'out' ? 'Pick your car' : 'Pick the new car'))}</b><span class="muted small">${esc(sub || '')}</span></button>`;
    const step = rpUi.step || (!out ? 'out' : !inCar ? 'in' : '');
    rpUi.step = step;
    const pair = `<div class="rp-pair">${side('Goes out of your save', out ? minePic(out) : null, out?.name, out ? [out.plate, placeWord(out)].filter(Boolean).join(' · ') : '', 'out')}<span class="rp-arrow">${icon('swap')}</span>${side(garage ? 'Comes into that garage spot' : 'Comes in (Scooter Bros app)', inPic, inName, inCar ? (garage ? gcGroup(inCar) : [clsWord(inCar.cls), inCar.maker].filter(Boolean).join(' · ')) : '', 'in')}</div>`;
    // a list already over its limit (a save from another tool): one out, one in still does not fit. 0.8.5e: it does while
    // the list stays over the limit, as the new car takes the old car's place there (P.inPlace)
    const P = phoneNow(), over = !garage && !P.inPlace && P.used - 1 + P.n + 1 > P.limit;
    const ready = !!out && !!inCar && rpCanOut(out) && !over;
    const head = step ? carFind('rp-q', rpUi.q, step === 'out' ? 'Search your cars: name, plate or place' : 'Search the new car by name or maker') : `<p class="muted rp-ready">${icon('check')} Ready. The swap goes in with your other changes when you press Prepare.</p>`;
    // 2026-12-10: the old car's plate can go to the new one, when the game takes it as typed
    const old = step || garage ? '' : plateOfOld(out, inCar), keep = old ? `<button type="button" class="rp-keep${rpUi.keep ? ' on' : ''}" id="rp-keep" data-action="rpKeep" aria-pressed="${!!rpUi.keep}"><i class="rp-keep-box" aria-hidden="true">${rpUi.keep ? icon('check') : ''}</i><span>${esc(t('stKeepPlate'))}</span><span class="rp-plate">${esc(plateKey(old))}</span><em class="trial-chip">${esc(t('trialTag'))}</em></button>` : '';
    const crash = !garage && inCar && isCrash(inCar) ? `<p class="cat-warn small">${icon('alert')}<span>${esc(t('vfCrash'))}. ${esc(t('vfCrashWhy'))}</span></p>` : '';
    return `<div class="st-scrim${fresh}" data-action="rpClose"></div><section class="studio rp${step ? '' : ' rp-go'}${fresh}" role="dialog" aria-modal="true" aria-label="Replace a car"><div class="rp-main"><header class="st-head rp-head"><div><div class="st-eyebrow">${icon('swap')} Replace a car</div><h2>${esc(garage ? 'Garage full: swap one of your cars' : 'Swap one of your cars')}</h2></div>${button('','rpClose','st-x ghost',false,'aria-label="Close"').replace('</button>',`${icon('x')}</button>`)}</header>${pair}${carCols(head + keep, rpParts(), 'rp-types', 'rp-list-' + step)}<footer class="rp-foot">${crash}${over ? `<p class="cat-warn small">${icon('alert')}<span>This list holds ${money(P.used)} of ${money(P.limit)}: one swap still leaves no room. Take ${money(P.used - P.limit + 1)} cars out first.</span></p>` : ''}<p class="muted small">${icon('flask')} Your car leaves the save completely (with its parts). A trial until you test it on your PS5: keep a backup of this save.</p><div class="st-actions">${button('Cancel','rpClose','ghost')}${!garage && inCar?.studio ? button('Modify first','rpMod','ghost',!ready) : ''}${button(garage ? 'Replace' : 'Swap now','rpDone','primary',!ready)}</div></footer></div></section>`;
  }

  // ---- Weapons: the 0.3.x armory, then (with the catalog) pictures, kinds, parts and finishes --------------------------------
  function gunItems(who) { return (currentSlot()?.items || []).filter(i=>i.kind === 'gun' && (who === undefined || i.inv === who)); }
  function armoryCard() {
    // Every weapon a game-written save on this PC holds, per character: a ticked one is copied with its attachments.
    const all = gunItems();
    if (!all.length) return '';
    const whoList = [0, 1].filter(n=>all.some(i=>i.inv === n));
    if (!whoList.includes(armory.who)) armory.who = whoList[0];
    const mine = gunItems(armory.who), classes = GUN_CLASSES.filter(c=>mine.some(i=>i.cls === c));
    if (armory.cls !== 'All' && !classes.includes(armory.cls)) armory.cls = 'All';
    const gq = (armory.q || '').trim().toLowerCase();
    const shown = mine.filter(i=>(armory.cls === 'All' || i.cls === armory.cls) && (!gq || i.name.toLowerCase().includes(gq) || i.cls.toLowerCase().includes(gq)));
    const ticked = i => !i.value && draft[itemKey(i)] === '1', count = list => list.filter(ticked).length, open = list => list.some(i=>!i.value && !ticked(i));
    const tabs = whoList.map(n=>{ const g = gunItems(n);
      return `<button type="button" class="seg ${armory.who === n ? 'on' : ''}" data-action="armoryWho" data-who="${n}" aria-pressed="${armory.who === n}">${face(n)}${esc(WHO[n] || 'Character ' + (n + 1))} <small>${g.filter(i=>i.value).length + count(g)}/${g.length}</small></button>`; }).join('');
    const chips = ['All', ...classes].map(c=>{ const g = c === 'All' ? mine : mine.filter(i=>i.cls === c);
      return `<button type="button" class="class-chip ${armory.cls === c ? 'on' : ''}" data-action="armoryClass" data-cls="${esc(c)}" aria-pressed="${armory.cls === c}">${esc(c)} <small>${g.length}</small></button>`; }).join('');
    const tile = i => { const key = itemKey(i), on = ticked(i), owned = !!i.value;
      return `<label class="gun-pick ${on ? 'on' : ''} ${owned ? 'owned' : ''}"><input type="checkbox" data-gun="${esc(key)}" aria-label="${esc((owned ? 'Already owned: ' : 'Add: ') + i.name)}" ${owned || on ? 'checked' : ''} ${owned || blocked() ? 'disabled' : ''}><span class="gun-text"><span class="gun-name">${esc(i.name)}</span><small>${esc(i.cls)}${i.parts ? ` · ${i.parts} ${i.parts === 1 ? 'part' : 'parts'}` : ''}</small></span>${owned ? '<span class="tag ok">Owned</span>' : ''}</label>`; };
    const who = WHO[armory.who] || 'this character', addShown = armory.cls === 'All' ? `Select all for ${who}` : `Select all ${armory.cls.toLowerCase()}`;
    const tools = `${button(addShown,'gunsAdd','row-btn',blocked() || !open(shown),'data-scope="shown"')}${button('Select all (both)','gunsAdd','row-btn',blocked() || !open(all),'data-scope="both"')}${button('Clear','gunsClear','row-btn',blocked() || !count(all))}`;
    return `<section class="group armory"><div class="group-head">${icon('weapon')}<h2>Armory</h2><span class="count">${count(all)} to add</span><span class="group-tools">${tools}</span></div><p class="muted small car-note">Select the weapons to add. Each one comes with its attachments, copied from a save the game wrote. Weapons a character already has stay as they are. Test on your own save first.</p><div class="unlock-search"><input class="text-input" id="gun-search" type="search" placeholder="Search a weapon by name or class" autocomplete="off" spellcheck="false" value="${esc(armory.q || '')}" aria-label="Search a weapon"></div><div class="armory-bar"><div class="seg-group" role="group" aria-label="Character">${tabs}</div><div class="class-chips" role="group" aria-label="Weapon class">${chips}</div></div><div class="gun-grid">${shown.map(tile).join('')}</div></section>`;
  }
  const weaponsCat = n => catGet('weapons', n);
  const gunOf = (n, id) => (weaponsCat(n)?.items || []).find(g=>g.id === id) || null;
  const gunRowOf = g => g?.gun ? gunItems().find(i=>itemKey(i) === g.gun) || null : null;
  const gunTicked = g => { const r = gunRowOf(g); return !!r && !r.value && draft[itemKey(r)] === '1'; };
  const kitRow = n => rowOf('gunkits', n);
  const canKit = (n, g) => !!kitRow(n) && weaponsCat(n)?.kits === true && !g.owned && g.addable === true && !g.locked && !!g.kit;   // built from its stock kit
  const gunAdded = (n, g) => gunTicked(g) || !!basket.guns[n].get(g.id)?.add;
  const gunAddable = (n, g) => !g.owned && (!!gunRowOf(g) || canKit(n, g));
  const partsSet = p => Object.values(p?.parts || {}).filter(Boolean).length;
  const finishOf = (g, id) => (g?.finishes || []).find(f=>f.id === id) || null;
  // a weapon pick is a trial when building it is (its stock kit), the finish picked is, or a part not seen is picked
  const gunTrial = (g, p) => !!p && ((p.add && !!g.kitTrial) || !!finishOf(g, p.finish)?.trial || (p.finishes || []).some(id=>!!finishOf(g, id)?.trial) || (g.parts || []).some(s=>(s.options || []).some(o=>o.trial && p.parts[s.slot] === o.id)));
  // "Unlock all variants" (owner's ask 2026-12-04, a trial): every weapon variant (finish) of the catalog the character
  // lacks, on the weapons that can take one (a weapon the character has, or one built from its stock kit) -> [[g, ids]].
  function variantsOpen(n) {
    const c = weaponsCat(n);
    if (!c || c.kits !== true || !kitRow(n)) return [];
    return (c.items || []).map(g=>[g, (g.finishes || []).filter(f=>!f.owned && !(f.trial && !trialsOpen())).map(f=>f.id)])
      .filter(([g, f])=>f.length && (g.owned ? g.kitOk !== false : canKit(n, g)));
  }
  // 2026-12-05, the owner: always show what the picked character already owns (weapons and variants), in green
  // 2026-12-04 trial (engine neon_variants): owned variants the game hides; fixed by the 'variants' feature
  const hiddenVariants = () => { const r = (currentSlot()?.items || []).find(i=>i.kind === 'variants'); return r && !r.value ? (r.hidden || 0) : 0; };
  function ownStats(n) {
    const items = weaponsCat(n)?.items || [];
    if (!items.length) return '';
    const fs = items.flatMap(g=>(g.finishes || []).filter(f=>!(f.trial && !trialsOpen())));
    const w = items.filter(g=>g.owned).length, v = fs.filter(f=>f.owned).length;
    const card = (ic, a, b, label) => `<div class="gh-stat${a >= b ? ' full' : ''}"><span class="gh-ic">${icon(a >= b ? 'check' : ic)}</span><span class="gh-lab">${esc(label)}</span><span class="gh-num"><b>${money(a)}</b><small>/ ${money(b)}</small></span><span class="gh-bar" aria-hidden="true"><i style="width:${b ? Math.round(Math.min(1, a / b) * 100) : 0}%"></i></span></div>`;
    return `<div class="gh-stats">${card('weapon', w, items.length, t('gunStatW'))}${fs.length ? card('sparkle', v, fs.length, t('gunStatV')) : ''}</div>`;
  }
  function gunPick(n, id) { const m = basket.guns[n]; if (!m.has(id)) m.set(id,{add:false,finish:'',parts:{},wear:false}); return m.get(id); }
  // A plain Add of a weapon with a 'gun' row stays today's copy path (its 'gun' tick); parts or a finish build it from its
  // stock kit instead (the engine then skips the 'gun' tick anyway). A pick with nothing left in it goes.
  function gunSettle(n, g) {
    const p = basket.guns[n].get(g.id), r = gunRowOf(g);
    if (!p) return;
    if (p.add && !p.finish && !p.finishes?.length && !partsSet(p) && r) { basket.guns[n].delete(g.id); draft[itemKey(r)] = '1'; return; }
    if (p.add && r) draft[itemKey(r)] = money(r.value);
    if (!p.add && !p.finish && !p.finishes?.length && !partsSet(p)) basket.guns[n].delete(g.id);
  }
  const KIND_ORDER = ['pistol','revolver','smg','assault','tactical','sporting','shotgun','sniper','mg','launcher','thrown','melee','tool','sports','other'];
  const GUN_FIRE = ['pistol','revolver','smg','assault','tactical','sporting','shotgun','sniper','mg'], GUN_HEAVY = ['launcher','thrown'];   // the filter's groups; the rest is melee & gear
  const kindWord = k => word('gunKind', k);
  // the weapon's kind key (pistol ... other): the contract's 'kind', or the writer's 'cls' when 'kind' is its display text
  const gunKind = g => [g?.kind, g?.cls].find(x=>x && Object.hasOwn(window.UI_COPY.en.gunKind, x)) || 'other';
  function gunsShownCat(n) {
    const q = (armory.q || '').trim();
    return (weaponsCat(n)?.items || []).filter(g=>(gunUi.kind === 'all' || gunKind(g) === gunUi.kind) && (!q || matches(searchKey(g,()=>[g.name,g.variant,g.id,g.kindData,...bothWords('gunKind',gunKind(g))]), q)));
  }
  function gunChips(n) {
    const c = {}, items = weaponsCat(n)?.items || [];
    for (const g of items) c[gunKind(g)] = (c[gunKind(g)] || 0) + 1;
    const chip = (key, label, count) => `<button type="button" class="class-chip ${gunUi.kind === key ? 'on' : ''}" data-action="gunKind" data-kind="${esc(key)}" aria-pressed="${gunUi.kind === key}">${esc(label)} <small>${count}</small></button>`;
    const left = [...KIND_ORDER, ...Object.keys(c).filter(k=>!KIND_ORDER.includes(k))].filter(k=>c[k]);
    const groups = [['gunGrpFire', k=>GUN_FIRE.includes(k)], ['gunGrpHeavy', k=>GUN_HEAVY.includes(k)], ['gunGrpGear', k=>!GUN_FIRE.includes(k) && !GUN_HEAVY.includes(k)]]
      .map(([key, has])=>[t(key), left.filter(has)]).filter(g=>g[1].length);
    return `<div class="gf-all">${chip('all', t('catAll'), items.length)}</div>` + groups.map(([name, ks])=>`<div class="gf-row" role="group" aria-label="${esc(name)}"><span class="gf-name" aria-hidden="true">${esc(name)}</span><div class="gf-chips">${ks.map(k=>chip(k, kindWord(k), c[k])).join('')}</div></div>`).join('');
  }
  function kitTag(g, p) {
    if (!p) return '';
    const f = finishOf(g, p.finish)?.name || (p.finishes?.length ? tv('gunVariantsTag',{n:p.finishes.length}) : ''), n = partsSet(p);
    const text = [f, n ? tv('gunKitSet',{n}) : ''].filter(Boolean).join(' · ');
    return text ? `<span class="tag">${esc(text)}</span>` : '';
  }
  const kitChoices = (n, g) => !!kitRow(n) && weaponsCat(n)?.kits === true && (g.owned ? ((g.finishes || []).length > 0 || g.kitOk === false) : canKit(n, g) && (g.parts || []).length + (g.finishes || []).length > 0);
  function gunTile(n, g) {
    const owned = !!g.owned, p = basket.guns[n].get(g.id), add = gunAdded(n, g), row = gunRowOf(g);
    const on = add || !!p?.finish || partsSet(p) > 0, can = gunAddable(n, g), locked = !owned && !row && !!g.locked, off = !owned && !can;
    const badges = (owned ? `<span class="tag ok">${esc(t('catOwned'))}</span>` : '') + (!owned && g.kitTrial && !row ? trialTag('kit', locked) : '') + (off && !locked ? `<span class="tag" title="${esc(t('gunNoAddTitle'))}">${esc(t('gunNoAdd'))}</span>` : '');
    const sub = [kindWord(gunKind(g)), g.variant].filter(Boolean).join(' · '), id = 'gw-' + g.id;
    const kitBtn = kitChoices(n, g) ? button(t('gunKit'),'gunKit','row-btn' + (gunUi.kit === g.id ? ' primary' : ''),blocked(),`data-id="${esc(g.id)}" aria-expanded="${gunUi.kit === g.id}"`) : '';
    const tag = kitTag(g, p), foot = kitBtn || tag ? `<div class="pic-foot">${kitBtn}${tag}</div>` : '';
    const main = locked ? lockedMain(g.name, sub) : `<label class="pic-main"><input type="checkbox" id="${esc(id)}" data-gw="${esc(g.id)}" aria-label="${esc(tv(owned ? 'gunHave' : 'gunAdd',{name:g.name}))}" ${owned || add ? 'checked' : ''} ${owned || off || blocked() ? 'disabled' : ''}><span class="pic-text"><span class="pic-name">${esc(g.name)}</span><small>${esc(sub)}</small></span></label>`;
    return `<div class="pic-tile gun-tile${on ? ' on' : ''}${owned ? ' owned' : ''}${off ? ' off' : ''}"${off && !locked ? ` title="${esc(t('gunNoAddTitle'))}"` : ''}>${picBox('w', g, locked ? '' : id, badges)}${main}${foot}</div>`;
  }
  function gunGrid(n) {
    const shown = gunsShownCat(n), extra = extraGunRows(n);
    const rows = extra.map(i=>{ const key = itemKey(i), on = !i.value && draft[key] === '1', owned = !!i.value;
      return `<label class="gun-pick ${on ? 'on' : ''} ${owned ? 'owned' : ''}"><input type="checkbox" data-gun="${esc(key)}" aria-label="${esc(tv(owned ? 'gunHave' : 'gunAdd',{name:i.name}))}" ${owned || on ? 'checked' : ''} ${owned || blocked() ? 'disabled' : ''}><span class="gun-text"><span class="gun-name">${esc(i.name)}</span><small>${esc(i.cls || '')}</small></span>${owned ? `<span class="tag ok">${esc(t('catOwned'))}</span>` : ''}</label>`; }).join('');
    return `<div class="pic-grid" id="gun-grid">${shown.length ? shown.map(g=>gunTile(n, g)).join('') : `<p class="muted small">${esc(t('catNone'))}</p>`}</div>${rows && gunUi.kind === 'all' && !(armory.q || '').trim() ? `<div class="gun-grid gun-more">${rows}</div>` : ''}`;
  }
  // 'gun' rows no catalog weapon names (none expected): still listed, so nothing of today's armory is lost
  function extraGunRows(n) { const used = new Set((weaponsCat(n)?.items || []).map(g=>g.gun).filter(Boolean)); return gunItems(n).filter(i=>!used.has(itemKey(i))); }
  // Parts & finish for one weapon, at the top of the pane: the big picture with its credit, the finish (stock or a named
  // kit; paid-edition ones are never listed; one the character has can only be put to use), "Use this finish", and one list
  // per part slot (a part replaces the stock part of its slot) for a weapon the character does not have yet.
  function kitPanel(n, g) {
    const owned = !!g.owned, p = basket.guns[n].get(g.id) || {add:false,finish:'',parts:{},wear:false};
    const sub = [kindWord(gunKind(g)), g.variant].filter(Boolean).join(' · '), title = tv('gunKitTitle',{name:g.name});
    const head = `<div class="kit-pic">${picBox('w', g, '', '', true)}<p class="muted small">${esc(sub)}</p></div>`;
    const h = `<h3 class="unlock-sub">${icon('weapon')}${esc(title)}</h3>`, done = button(t('gunKitDone'),'kitDone','primary small-btn');
    if (owned && g.kitOk === false) return `<section class="kit-panel" id="kit-panel" aria-label="${esc(title)}">${head}<div class="kit-body">${h}<p class="inline-error kit-layout">${esc(t('gunKitLayout'))}</p><div class="kit-actions">${done}</div></div></section>`;
    const fin = [{id:'',name:t('gunFinishStock'),trial:false}, ...(g.finishes || [])].map(f=>{ const on = (p.finish || '') === f.id, lock = !!f.worn || (!!f.trial && !trialsOpen()) || blocked();
      const tags = f.worn ? `<span class="tag ok">${esc(t('gunWorn'))}</span>` : f.owned ? `<span class="tag ok">${esc(t('catOwned'))}</span>` : f.trial ? trialTag('finish', !trialsOpen()) : '';
      return `<label class="kit-opt${on ? ' on' : ''}${lock ? ' off' : ''}"><input type="radio" name="kit-finish" data-finish="${esc(f.id)}" aria-label="${esc(t('gunFinish') + ': ' + f.name)}" ${on ? 'checked' : ''} ${lock && !on ? 'disabled' : ''}><span>${esc(f.name)}</span>${tags}</label>`; }).join('');
    const picked = finishOf(g, p.finish);
    const wear = picked ? `<label class="kit-wear"><input type="checkbox" id="kit-wear" data-wear-gun="${esc(g.id)}" aria-label="${esc(t('gunWear') + ': ' + picked.name)}" ${p.wear ? 'checked' : ''} ${picked.owned || blocked() ? 'disabled' : ''}><span>${esc(t('gunWear'))}</span></label>` : '';
    const parts = owned ? `<p class="muted small">${esc(tv('gunPartsOwnedLater',{who:WHO[n]}))}</p>`
      : (g.parts || []).length ? `<div class="kit-parts">${g.parts.map(s=>{ const cur = p.parts[s.slot] || '', opt = (s.options || []).find(o=>o.id === cur);
        return `<label class="kit-part"><span>${esc(s.name || s.slot)}${opt && opt.trial ? trialTag('part') : ''}</span><select class="kit-select${cur ? ' changed' : ''}" id="kp-${esc(s.slot)}" data-part="${esc(s.slot)}" ${blocked() ? 'disabled' : ''}><option value="" ${cur ? '' : 'selected'}>${esc(s.stock ? t('gunPartStock') : t('gunPartNone'))}</option>${(s.options || []).map(o=>`<option value="${esc(o.id)}" ${cur === o.id ? 'selected' : ''} ${o.trial && !trialsOpen() && cur !== o.id ? 'disabled' : ''}>${esc(o.name || o.id)}${o.trial ? ' · ' + esc(t('trialTag')) : ''}</option>`).join('')}</select></label>`; }).join('')}</div>`
      : `<p class="muted small">${esc(t('gunKitNone'))}</p>`;
    const why = !owned && g.kitTrial ? `<p class="cat-trial">${icon('alert')}<span>${esc(t('trialKit'))}</span></p>` : '';
    return `<section class="kit-panel" id="kit-panel" aria-label="${esc(title)}">${head}<div class="kit-body">${h}<p class="muted small">${esc(tv(owned ? 'gunKitForOwned' : 'gunKitFor',{who:WHO[n]}))}</p>${why}<fieldset class="kit-finish"><legend>${esc(t('gunFinish'))}</legend>${fin}</fieldset>${wear}<div><div class="kit-legend">${esc(t('gunParts'))}</div>${parts}</div><div class="kit-actions">${button(t('gunKitReset'),'kitReset','ghost small-btn',blocked() || (!p.finish && !partsSet(p)))}${done}</div></div></section>`;
  }
  function gunBar(n) {
    const m = basket.guns[n], vals = [...m.values()], rows = gunItems(n).filter(i=>!i.value && draft[itemKey(i)] === '1').length;
    const adds = vals.filter(p=>p.add).length + rows, fins = vals.filter(p=>!p.add).length, kits = vals.filter(p=>p.add && (p.finish || partsSet(p))).length;
    const trials = [...m].filter(([id,p])=>gunTrial(gunOf(n, id) || {}, p)).length;
    const head = adds ? tv('gunPicked',{n:adds,who:WHO[n]}) : fins ? '' : tv('gunNoneYet',{who:WHO[n]});
    const varN = vals.reduce((s, p)=>s + (p.finishes?.length || 0), 0), varOpen = variantsOpen(n).reduce((s, [, f])=>s + f.length, 0);
    const sub = [kits ? tv('gunWithKit',{n:kits}) : '', fins ? tv('gunFinishesPicked',{n:fins,who:WHO[n]}) : '', varN ? tv('gunVariantsPicked',{n:varN,who:WHO[n]}) : ''].filter(Boolean).join(' · ');
    const why = weaponsCat(n)?.why ? `<p class="cat-warn">${icon('alert')}<span>${esc(weaponsCat(n).why === 'layout' ? t('gunNoLayout') : copy().errors.catalog_missing)}</span></p>` : '';
    const hid = hiddenVariants(), canVar = weaponsCat(n)?.kits === true && !!kitRow(n), some = !!m.size || gunItems().some(i=>!i.value && draft[itemKey(i)] === '1');
    // the variants: a button while some are missing, else a plain line (nothing to press)
    const vars = varOpen ? `<button type="button" class="btn gh-btn gh-go variants-btn" data-action="gunsVariants" ${blocked() ? 'disabled' : ''}>${icon('sparkle')}<span>${esc(tv('gunVariantsAll',{who:WHO[n],n:varOpen}))}</span></button>`
      : `<p class="gh-note${canVar ? '' : ' wait'}">${icon(canVar ? 'check' : 'alert')}<span><b>${esc(t(canVar ? 'gunVarDone' : 'gunVarWait'))}</b>${canVar && hid ? `<small>${esc(tv('gunVarHidden',{n:hid}))}</small>` : ''}</span></p>`;
    return `<div class="gun-hero" id="gun-bar" data-who="${n}"><div class="gh-top"><div class="gh-who">${face(n)}<span><h3 class="gh-name">${esc(WHO[n])}</h3><small>${esc(t('gunHeroSub'))}</small></span></div>${ownStats(n)}<div class="gh-pick${adds ? ' on' : ''}"><b>${adds}</b><small>${esc(t('gunBarLabel'))}</small></div></div>`
      + `<div class="gh-foot"><div class="gh-text">${vars}${head ? `<p class="cat-room" role="status">${esc(head)}</p>` : ''}${sub ? `<p class="cat-sub">${esc(sub)}</p>` : ''}${why}${trials ? trialNote(trials) : ''}</div>`
      + `<div class="gh-actions">${button(tv('gunSelectAll',{who:WHO[n]}),'gunsAdd','gh-btn gh-main',blocked(),'data-scope="cat"')}${button(t('gunSelectBoth'),'gunsAdd','gh-btn',blocked(),'data-scope="both"')}${button(t('catClear'),'gunsClear','gh-btn gh-clear',blocked() || !some)}</div></div></div>`;
  }
  function weaponsTab() {
    const all = gunItems();
    if (!catOk()) return armoryCard();
    const whoList = [0, 1].filter(n=>all.some(i=>i.inv === n) || kitRow(n));
    if (!whoList.length) return '';
    if (!whoList.includes(armory.who)) armory.who = whoList[0];
    const n = armory.who;
    if (!weaponsCat(n)) return `${armoryCard()}${listGate('weapons', n, () => '', t('catShowWeapons'))}`;
    const g = gunUi.kit && gunOf(n, gunUi.kit);
    if (!g) gunUi.kit = null;
    const seg = whoSeg('armoryWho', n, whoList, w=>{ const c = weaponsCat(w); return c ? `${(c.items || []).filter(x=>x.owned).length + gunItems(w).filter(i=>!i.value && draft[itemKey(i)] === '1').length + [...basket.guns[w].values()].filter(p=>p.add).length}/${(c.items || []).length}` : gunItems(w).length; });
    return `<section class="group armory armory-cat"><p class="muted small car-note">${esc(t('gunIntro'))}</p><div class="unlock-row">${seg}</div>${gunBar(n)}${g ? kitPanel(n, g) : ''}<div class="gun-filter"><div class="gf-search">${icon('search')}<input class="text-input" id="gun-search" type="search" placeholder="${esc(t('gunSearch'))}" aria-label="${esc(t('gunSearch'))}" autocomplete="off" spellcheck="false" value="${esc(armory.q || '')}"></div><div class="gf-groups" id="gun-chips" role="group" aria-label="${esc(t('gunKindLabel'))}">${gunChips(n)}</div></div><div id="gun-grid-box">${gunGrid(n)}</div>${pocketBox(n)}</section>`;
  }
  // ---- 2026-12-08 Pocket items (Trial; a user: "add adrenaline shots and zombix ... modify its count"): Save Garage's
  // consumables feature (engine/sgx/consumables.py, by NotHGM). Tick an item to fill it to the most the game itself
  // carries (Adrenaline 3, Zombix 5 ...); never lowered. Prepare changes sends basket.pocket as /api/patch's 'pocket'.
  const PK_WHO = ['lucia', 'jason'];
  const pkCount = () => basket.pocket[0].size + basket.pocket[1].size;
  function pkBody() {
    const out = {};
    [0, 1].forEach(n=>{ if (basket.pocket[n].size) out[PK_WHO[n]] = [...basket.pocket[n]]; });
    return Object.keys(out).length ? out : null;
  }
  async function loadPocket() {
    if (aux.pocket?.loading || (aux.pocket?.for === selected && (aux.pocket.data || aux.pocket.error))) return;
    aux.pocket = {loading:true, error:'', data:null, for:selected};
    await null;
    try { aux.pocket = {loading:false, error:'', for:selected, data:MOCK ? window.SaveDemo.pocket() : await request('pocket',{slot:selected})}; }
    catch (error) { aux.pocket = {loading:false, for:selected, data:null, error:error.detail || error.code || String(error)}; }
    render();
  }
  function pocketBox(n) {
    if (selected === LIB) return '';
    const a = aux.pocket;
    if (!a || a.for !== selected || a.loading) { if (!a?.loading) void loadPocket(); return ''; }
    const c = (a.data?.characters || [])[n], head = `<div class="pk-head">${icon('star')}<h3>Pocket items</h3><em class="trial-chip">${esc(t('trialTag'))}</em><small class="muted">Fills to the most ${esc(WHO[n])} can carry in the game. From Save Garage by NotHGM.</small></div>`;
    if (a.error || !c || c.problem) return `<section class="pk" id="pocket">${head}<p class="muted small">${esc(a.error || 'The pocket items of this save cannot be read.')}</p></section>`;
    const sel = basket.pocket[n], list = pocketOf(c), can = list.filter(x=>x.state === 'add' || x.state === 'raise');
    const row = x => { const on = sel.has(x.id), off = !['add','raise'].includes(x.state) || blocked();
      return `<label class="pk-row${on ? ' on' : ''}${off ? ' off' : ''}"><input type="checkbox" data-pocket="${esc(x.id)}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''} aria-label="${esc(`Fill ${x.label} for ${WHO[n]}`)}"><span class="pk-name">${esc(x.label)}</span><span class="pk-num">${off ? `<b>${x.value}</b> <small>${x.state === 'over' ? 'more than the most' : 'full'}</small>` : `${x.value} → <b>${x.max}</b>`}</span></label>`; };
    const all = can.length ? button(can.every(x=>sel.has(x.id)) ? 'Untick all' : `Fill all (${can.length})`, 'pocketAll', 'ghost small-btn', blocked()) : '';
    return `<section class="pk" id="pocket">${head}<div class="pk-grid">${list.map(row).join('')}</div><div class="pk-foot">${all}<small class="muted">Trial: not tested on your PS5 yet.</small></div></section>`;
  }
  // 2026-12-11: Save Garage 1.57.0 lists five more pocket items it marks experimental (Trauma Kit, First Aid Kit, Energy Bar,
  // Veterinary Pills, Pet Snacks), shown only behind its Experimental switch and never in its Fill all. This page has no such
  // switch: they are not drawn and never picked (the engine leaves them out of /api/pocket and refuses them in a Prepare)
  function pocketOf(c) { return (c?.consumables || []).filter(x=>!x.experimental); }
  function paintGuns() {
    const box = document.getElementById('gun-grid-box'), chips = document.getElementById('gun-chips');
    if (!box || !chips) return render();
    box.innerHTML = gunGrid(armory.who); chips.innerHTML = gunChips(armory.who);
  }
  // Items a character gains from the new kinds (the rule 'new' counts these, never the 0.3.x ones): a phone car is one row;
  // a new clothing piece one row; a weapon built from its stock kit is its weapon row, its kit, the parts of its kit (a picked
  // part replaces the stock one of its slot) and a finish kit; a finish for a weapon the character has is one kit row.
  function itemsAdd(n) {
    let add = (n === 0 ? basket.veh.size : 0) + wardExtras(n).length;
    for (const [id, p] of basket.guns[n]) { const g = gunOf(n, id); if (!g) continue;
      add += p.add ? 2 + (g.parts || []).filter(s=>s.stock || p.parts[s.slot]).length + (p.finish ? 1 : 0) : p.finish && !finishOf(g, p.finish)?.owned ? 1 : 0; }
    return add;
  }

  // ---- Clothing: wardrobe_list, by name when the engine has the names -----------------------------------------------------
  function wardItem(n) { return (currentSlot()?.items || []).find(i=>i.kind === 'wardrobe' && i.inv === n); }
  // The 27 Neon Tide garments the 0.3.x list lacks start at 'first' (the garments row's; the wardrobe row's max otherwise).
  const wardFirst = n => Number.isInteger(rowOf('garments', n)?.first) ? rowOf('garments', n).first : (wardItem(n)?.max ?? Infinity);
  // 2026-12-10 (owner's yes): the engine marks the Mud Club stall pieces 'locked' until Thrillbillies is done; such a
  // piece is never picked (and never sent, even if a pick got into the basket some other way)
  const wardLockSets = new WeakMap();
  function wardLocked(n) { const list = wardUi.data[wardKey(n)]; if (!list) return null; let s = wardLockSets.get(list); if (!s) { s = new Set(list.filter(x=>x.locked && !x.owned).map(x=>x.i)); wardLockSets.set(list, s); } return s; }
  const wardBase = n => { const lk = wardLocked(n); return [...wardUi.sel[n]].filter(i=>i < wardFirst(n) && !lk?.has(i)).sort((a,b)=>a - b); };
  const wardExtras = n => { const lk = wardLocked(n); return [...wardUi.sel[n]].filter(i=>i >= wardFirst(n) && !lk?.has(i)).sort((a,b)=>a - b); };
  function wardSync(n) {                 // the wardrobe row's draft follows the picked pieces (value + picked), so Review counts them
    const it = wardItem(n); if (!it) return;
    const size = wardBase(n).length;
    if (size) draft[itemKey(it)] = money(Math.min(it.max, it.value + size));
    else if (parseAmount(draft[itemKey(it)] ?? '') === it.value + 0 || draft[itemKey(it)] === undefined || wardUi.synced[n]) draft[itemKey(it)] = money(it.value);
    wardUi.synced[n] = size > 0;
  }
  function wardKey(n) { return `${selected}:${n}:${catVersion()}`; }
  const WARD_CAT = {'Tops':'tops','Outer layer':'outerwear','Base layer':'underwear','Bottoms':'bottoms','Shoes':'shoes','Hats & headwear':'headwear','Eyewear':'glasses','Accessories':'jewellery'};
  async function loadWardrobe(n, force) {
    const key = wardKey(n);
    if (wardUi.runs[key]) return wardUi.runs[key];   // 2026-12-11 (review): being read already: who asks waits for it too (Max everything gave Lucia no clothes)
    if (!force && wardUi.data[key]) return;
    let done; const run = wardUi.runs[key] = new Promise(r=>{ done = r; }), mine = () => wardUi.runs[key] === run;   // another save meanwhile: the answer is not for this one
    wardUi.loading = key; wardUi.error = ''; render();
    try {
      const list = MOCK ? window.SaveDemo.wardrobe(n, state) : (await request('wardrobe_list',{slot:selected,inv:n})).items;
      if (!mine()) return done();
      wardUi.data[key] = list;
      for (const x of wardUi.data[key] || []) if (x.locked && !x.owned) wardUi.sel[n].delete(x.i);   // a locked stall piece: never picked
      if (!(wardUi.data[key] || []).some(x=>x.group || x.name)) for (const x of wardUi.data[key] || []) x.group = WARD_CAT[x.cat] || 'other';   // 2026-12-11: an engine without names: the same page, the pieces by their category
    } catch (error) { if (!mine()) return done(); wardUi.error = copy().errors[error.code] || error.detail || error.code || t('wardFailed'); }
    delete wardUi.runs[key]; if (wardUi.loading === key) wardUi.loading = '';
    done(); render();
  }
  // A piece can be picked when the character lacks it; a garment the 0.3.x list lacks only when the garments kind is
  // released (its row exists), and a trial one only while trials are open.
  // 2026-12-11: wardRules is the rule for a whole list (the save's rows are looked up once, not for every piece)
  function wardRules(n) {
    const first = wardFirst(n), ga = !!rowOf('garments', n), trials = trialsOpen(), open = x => !x.owned && !x.dropped && !x.locked && (x.i < first || (ga && (!x.trial || trials)));
    return {open, bulk:x=>open(x) && !x.story && !x.watch};
  }
  const pieceOpen = (n, x) => wardRules(n).open(x);
  // 0.6.5 (Save Garage 1.51.0 facts): "all" buttons leave out story clothes (owning one before the story gives it can stop a
  // mission: Save Doctor's "story clothes owned too early") and hideout luxury watches; each can still be ticked by hand
  const bulkOpen = (n, x) => wardRules(n).bulk(x);
  const wornOwn = n => { for (const x of basket.worn[n].values()) x.tick = false; };   // a whole group (or all clothing) added by the user: the next "Wear it now" in Create takes no piece out of it
  // 2026-12-05 Trial (owner): "Wear it now" on a single piece: one per body slot; a piece not owned is added too. Needs the
  // saved-outfits row, and either the worn slot changed in place or one free slot (left after the outfits picked).
  function canWearPiece(n, x) {
    if (lookFor(n)) return false;   // 2026-12-10: no "Wear it now" for a character with another look (Characters)
    const pr = rowOf('presets', n);
    if (!pr || !/^[0-9a-f]{8}$/.test(x.slot || '') || !/^[0-9a-f]{8}$/.test(x.item || '') || x.worn) return false;
    if (!x.owned && !wardUi.sel[n].has(x.i) && !pieceOpen(n, x)) return false;
    if (!basket.pieces[n].has(x.slot) && basket.pieces[n].size >= 20) return false;
    return !!pr.activeSafe || basket.pieces[n].size > 0 || Math.max(0, (pr.max || 0) - (pr.value || 0)) - basket.presets[n].size >= 1;
  }
  // One row per (group, name): "Sneakers · 188 pieces · 12 owned"; pieces without a name: one row per group, by their code.
  function wardRows(n, list) {
    const cache = wardUi.rows;
    if (cache.list === list && cache.lang === lang) return cache.rows;
    const by = new Map();
    // a garment (family) stays in one piece: its colours without a name go to the row most of its named ones are in
    const homes = new Map();
    for (const x of list) if (x.fam && x.name) { const h = homes.get(x.fam) || new Map(), k = groupKey(x.group) + '\u0000' + x.name; h.set(k, (h.get(k) || 0) + 1); homes.set(x.fam, h); }
    for (const [f, h] of homes) homes.set(f, [...h].sort((a, b)=>b[1] - a[1])[0][0]);
    for (const x of list) { const key = (!x.name && homes.get(x.fam)) || groupKey(x.group) + '\u0000' + (x.name || ''); if (!by.has(key)) { const [group, name] = key.split('\u0000'); by.set(key,{group,name:name || null,pieces:[]}); } by.get(key).pieces.push(x); }
    const order = Object.keys(window.UI_COPY.en.wardGroup);
    for (const x of by.values()) x.fams = wardFams(x);
    const at = [...WARD_CLOTHES, ...order.filter(k=>!WARD_CLOTHES.includes(k))];   // as the category column
    const size = x => Math.min(4, x.fams.length);   // the big kinds first, then the small ones, so they sit side by side
    const rows = [...by.values()].sort((a,b)=>at.indexOf(a.group) - at.indexOf(b.group) || (a.name === null) - (b.name === null) || size(b) - size(a) || String(a.name || '').localeCompare(String(b.name || ''),'en'));
    const words = new Map();   // what the search reads of each piece
    rows.forEach((r,i)=>{ r.id = i; r.key = ' ' + normText([r.name || t('wardUnnamed'), ...bothWords('wardGroup',r.group), ...new Set(r.pieces.map(x=>x.cut).filter(Boolean)), ...r.pieces.map(x=>x.game).filter(Boolean)].join(' ')) + ' ';
      r.head = ' ' + normText([r.name || t('wardUnnamed'), ...bothWords('wardGroup',r.group)].join(' ')) + ' ';
      r.fams.forEach((f, k)=>{ f.id = `${i}-${k}`; f.text = r.head + normText([f.name, ...f.pieces.flatMap(x=>[x.game, x.colourName, x.cut])].filter(Boolean).join(' ')) + ' ';
        for (const x of f.pieces) words.set(x, r.head + normText([f.name, x.game, x.colourName, x.cut].filter(Boolean).join(' ')) + ' '); }); });
    wardUi.rows = {list,lang,rows,words};
    return rows;
  }
  // 2026-12-10: the garments of a row: one card each, all its colours on it (the engine's families, from Save Garage's data);
  // without a family (an older engine, the demo): the pieces of one style
  const famKey = x => x.fam || (x.name && x.style != null ? `${x.name}#${x.style}` : `i${x.i}`);
  function wardFams(r) {
    const by = new Map();
    for (const x of r.pieces) { const k = famKey(x); if (!by.has(k)) by.set(k,{key:k,pieces:[]}); by.get(k).pieces.push(x); }
    return [...by.values()].map(f=>{ const a = f.pieces[0], named = f.pieces.find(x=>x.famName);
      f.name = named ? named.famName : f.pieces.length === 1 && a.game ? String(a.game) : r.name ? `${r.name}${a.style != null ? ' ' + a.style : ''}` : pieceText(a);
      return f; });
  }
  const colourText = x => x.colourName ? String(x.colourName) : x.colour != null ? tv('wdColour',{n:x.colour}) : pieceText(x);
  const WARD_ICON = {headwear:'cap',glasses:'glasses',headphones:'headphones',onepiece:'onepiece',tops:'shirt',outerwear:'jacket',bottoms:'trousers',socks:'sock',shoes:'shoe',underwear:'briefs',jewellery:'gem',gloves:'glove',armour:'shield',other:'hanger'};
  const WARD_CLOTHES = ['tops','outerwear','bottoms','onepiece','underwear','socks','shoes'];
  const OWN_CLOTH = 'via six.mics.dev (Mic Scripts)', WHO_ID = ['lucia','jason'];
  const pieceArt = (n, x, forId = '') => picBox('g', {pic:x.pic || '', credit:OWN_CLOTH, sg:x.item ? `${WHO_ID[n]}/${x.item}` : '', icon:WARD_ICON[groupKey(x.group)], square:true}, forId);
  // the two pages that use Save Garage's layout say so, with the link (terms: NOTICE-SaveGarage; always in English)
  const rowName = r => r.name || t('wardUnnamed');
  // the clothing group key (headwear ... armour, other): the contract's key, or garments.json's group name ('One-pieces')
  const groupKey = g => { const k = String(g || 'other').toLowerCase().replace(/[^a-z]/g,''); const key = k === 'onepieces' ? 'onepiece' : k; return Object.hasOwn(window.UI_COPY.en.wardGroup, key) ? key : 'other'; };
  // 2026-12-05: the game's own name of the piece (engine/garment_names.json, from Save Garage; display only) when the engine has it
  const pieceText = x => x.game ? String(x.game) : x.name ? tv('wardPiece',{s:x.style ?? '—',c:x.colour ?? '—'}) : x.code ? tv('wardPieceCode',{code:String(x.code)}) : String(x.label || x.i);
  // what is special about a piece the character lacks, in words: its box says it, its dot shows it
  const pieceWhy = x => [x.locked && !x.owned ? t('wardStallLocked') : '', !x.owned && x.story ? t('clStory') : '', !x.owned && x.watch ? t('clWatch') : '', x.dropped ? t('clGone') : '', !x.owned && x.trial ? t('trialTag') : ''].filter(Boolean);
  // and why, in a full sentence (the colours panel says it for the colour shown)
  const pieceSay = x => x.locked && !x.owned ? `${t('wardStallLocked')}. ${t('wardStallWhy')}` : x.dropped ? t('clGoneWhy') : x.owned ? '' : x.story ? t('clStoryWhy') : x.watch ? t('clWatchWhy') : x.trial ? t('trialGarment') : '';
  // a piece's box, the same everywhere: owned = ticked and fixed, a locked stall piece or one that cannot be added = fixed.
  // id: 'wp' on a card, 'wq' in the colours panel (both can show the same piece)
  function pieceBox(n, name, x, id = 'wp', extra = '') {
    const on = wardUi.sel[n].has(x.i), can = pieceOpen(n, x), stall = !!x.locked && !x.owned;
    const piece = x.fam ? colourText(x) : pieceText(x), why = pieceWhy(x).join(', ');
    return `<input type="checkbox" id="${id}-${n}-${x.i}" data-ward="${n}:${x.i}" ${extra} aria-label="${esc(tv(x.owned ? 'wardHave' : 'wardAdd',{name,piece}))}${why ? esc(` (${why})`) : ''}" ${x.owned || (on && !stall) ? 'checked' : ''} ${x.owned || stall || (!can && !on) || blocked() ? 'disabled' : ''}>`;
  }
  function pieceWear(n, name, x) {
    const worn = basket.pieces[n].get(x.slot) === x.i;
    return canWearPiece(n, x) || worn ? `<label class="piece-wear${worn ? ' on' : ''}"><input type="checkbox" id="pw-${n}-${x.i}" data-wearpiece="${n}:${x.i}" aria-label="${esc(t('outfitWearNow') + ': ' + name + ' ' + pieceText(x))}" ${worn ? 'checked' : ''} ${blocked() ? 'disabled' : ''}><span>${esc(t('outfitWearNow'))}</span></label>` : '';
  }

  // ---- The Clothes page (2026-12-11, the owner: "super organized, not everything on top of each other", "make me click in
  // the box ... the button goes inside and out", "owned is hiding the texts"). clothesPage is the whole page (looks:
  // ui/browse.css and ui/clothes.css): a bar that stays in view (who, the search, three filters), the
  // groups on the left, small cards in even rows on the right. The whole card is one button: a garment of one colour goes
  // in and out with a click; one of several colours, or one that needs a word (owned, story, locked), opens a small panel.
  // The garments, their colour dots and the groups: from Save Garage by NotHGM, GPL-3.0, modified.
  Object.assign(wardUi, {f:'', pop:null, info:false});   // f: the filter ('lack', 'own', 'sel'); pop: the garment whose colours are open {n, key, right, hit}
  const CARD_PAGE = 56, CARD_DOTS = 5;   // full rows of 7 and of 8; more colours than 5: four dots and "+12"
  const rgbOf = x => /^#[0-9a-f]{6}$/.test(x.rgb || '') ? x.rgb : '';
  const wideFam = f => f.pieces.length > 8;   // many colours: the panel has two columns
  // a piece fits the search by its own words: the kind, its garment's name, its own colour and cut (never by another colour's)
  const wardFits = (r, x, q) => matches(r.head, q) || matches(wardUi.rows.words?.get(x) || '', q);
  // What the group, the search and the filter show, and every count of the page. A search that fits the kind itself
  // ("sneakers") keeps all of its garments, else only the ones that fit.
  function wardView(n, list) {
    const q = wardUi.q.trim(), hex = wardCode(q), flt = wardUi.f, sel = wardUi.sel[n], rows = wardRows(n, list), groups = new Set(rows.map(r=>r.group));
    if (wardUi.group !== 'all' && !groups.has(wardUi.group)) wardUi.group = 'all';
    const V = {n, q, hex, R:wardRules(n), groups, shown:[], count:{all:0}, picked:{}, lack:0, own:0, total:0};
    for (const r of rows) {
      const here = wardUi.group === 'all' || wardUi.group === r.group, whole = !hex && (!q || matches(r.head, q));
      for (const f of r.fams) {
        let own = 0, on = 0;
        for (const x of f.pieces) { if (x.owned) own++; if (sel.has(x.i)) on++; }
        if (on) V.picked[r.group] = (V.picked[r.group] || 0) + on;
        if (here) { V.own += own; V.total += f.pieces.length; }
        if (!whole && !(hex ? f.pieces.some(x=>x.item === hex) : matches(f.text, q))) continue;
        const lack = own < f.pieces.length;
        if (lack) V.lack++;
        if (flt === 'lack' ? !lack : flt === 'own' ? !own : flt === 'sel' && !on && !(wardUi.pop?.key === f.key && wardUi.pop.n === n)) continue;
        V.count.all++; V.count[r.group] = (V.count[r.group] || 0) + 1;
        if (here) V.shown.push({r, f, own, on});
      }
    }
    if (flt === 'lack') {   // the ones that can be added first, then by hand only, then the ones that cannot
      const far = f => f.pieces.some(V.R.bulk) ? 0 : f.pieces.some(V.R.open) ? 1 : 2;
      V.shown = V.shown.map(g=>[far(g.f), g]).sort((a, b)=>a[0] - b[0]).map(x=>x[1]);
    }
    return V;
  }
  // "Add all": what the page shows and "Add all" may add (bulk), not picked yet; with a search only the pieces that fit it
  // themselves, not every colour of their garment
  const wardBulk = V => V.hex || ['own','sel'].includes(wardUi.f) ? [] : V.shown.flatMap(({r, f})=>f.pieces.filter(x=>V.R.bulk(x) && !wardUi.sel[V.n].has(x.i) && (!V.q || wardFits(r, x, V.q))));
  const wardOut = V => V.hex || (['own','sel'].includes(wardUi.f) && !V.q) ? [] : V.shown.flatMap(({r, f})=>f.pieces.filter(x=>wardUi.sel[V.n].has(x.i) && (!V.q || wardFits(r, x, V.q))));   // all of them in already: the same button takes them out again
  const clothesFam = (n, key) => { for (const r of wardRows(n, wardUi.data[wardKey(n)] || [])) { const f = r.fams.find(x=>x.key === key); if (f) return f; } return null; };
  // one piece in or out of the picks: the same for a card, a dot and a line of the colours panel
  function wardTick(n, i, on) {
    const x = (wardUi.data[wardKey(n)] || []).find(y=>y.i === i);
    if (x) wardUi.cur.set(`${n}:${famKey(x)}`, i);
    if (!on) { wardUi.sel[n].delete(i); if (x && basket.pieces[n].get(x.slot) === i) basket.pieces[n].delete(x.slot); }
    else if (x && pieceOpen(n, x)) wardUi.sel[n].add(i);
    syncPicks();
  }
  const wardTakeOut = (n, list) => { for (const x of list) { wardUi.sel[n].delete(x.i); if (basket.pieces[n].get(x.slot) === x.i && !x.owned) basket.pieces[n].delete(x.slot); } };   // a piece that is not added is not worn either
  // The colour a card shows: the code typed, the one looked at or picked last, the colour searched for, one that can be added
  function wardCur(V, r, f) {
    const P = f.pieces, {n, q, hex, R} = V, sel = wardUi.sel[n];
    return (hex && P.find(x=>x.item === hex)) || P.find(x=>x.i === wardUi.cur.get(`${n}:${f.key}`)) || P.filter(x=>sel.has(x.i)).pop()
      || (q && (P.find(x=>R.bulk(x) && wardFits(r, x, q)) || (!matches(r.head, q) && P.find(x=>wardFits(r, x, q))))) || P.find(x=>R.bulk(x) && !x.trial) || P.find(R.bulk) || (wardUi.f === 'lack' && P.find(x=>!x.owned)) || P.find(x=>x.worn) || P[0];
  }
  const clothesName = s => esc(s).replace(/(^|\s)([^\s&;-]{1,3}-[^\s&;-]{2,7})(?=\s|$)/g, '$1<span class="cl-nb">$2</span>');   // "T-Shirt" stays on one line
  // A card: one picture size, two lines for the name, one small line, one row of dots, so every row is even. "Owned" is a
  // small green tick on the picture, never over the words. A dot is the piece's own checkbox (pieceOpen says what it may);
  // the card itself adds only what "Add all" would add too (bulk): a story piece or a watch goes in by its own dot or line.
  function clothesCard(V, {r, f, own, on}) {
    const {n, R} = V, P = f.pieces, sel = wardUi.sel[n], one = P.length === 1, cur = wardCur(V, r, f), open = wardUi.pop?.key === f.key && wardUi.pop.n === n;
    const see = x => ` data-action="wardSee" data-piece="${x.i}" data-fam="${esc(f.key)}"`;
    const dot = x => { const is = sel.has(x.i), off = !x.owned && !is && !R.open(x), rgb = rgbOf(x), why = pieceWhy(x);
      return `<label class="cl-dot${x.owned ? ' own' : ''}${is ? ' on' : ''}${off ? ' off' : ''}${x === cur && !one ? ' cur' : ''}${rgb ? '' : ' plain'}${why.length ? ' special' : ''}"${rgb ? ` style="--sw:${rgb}"` : ''} title="${esc([colourText(x), x.owned ? t('wdHas') : is ? t('wdPicked') : '', ...why].filter(Boolean).join(' · '))}"${x.owned || off ? see(x) : ''}${one ? ' aria-hidden="true"' : ''}>${pieceBox(n, f.name, x, 'wp', one ? 'tabindex="-1"' : '')}<i aria-hidden="true"></i></label>`; };
    const dots = P.length > CARD_DOTS ? [...P].sort((a, b)=>(a.owned ? 1 : 0) - (b.owned ? 1 : 0)).slice(0, CARD_DOTS - 1) : P;
    const more = P.length > dots.length ? `<button type="button" class="cl-more" data-action="wardColours" data-fam="${esc(f.key)}" aria-label="${esc(tv('wdShowAll',{n:P.length}))}">+${P.length - dots.length}</button>` : '';
    const colour = colourText(cur), many = tv('wdColours',{n:P.length}), seen = wardUi.cur.has(`${n}:${f.key}`);
    // the tick and "Wear it now" are always in the card and the looks hide them: a pick then changes classes and words only,
    // and the browser has nothing to lay out again (a new element costs it 12 to 20 ms on this page)
    const wear = one && !open && (on || R.bulk(cur)) ? pieceWear(n, rowName(r), cur) : '';
    const note = one ? (cur.worn ? t('wardWorn') : colour === f.name ? word('wardGroup', r.group) : colour) : seen ? colour : on ? tv('clPickOf',{n:on,m:P.length}) : P.some(x=>x.worn) ? t('wardWorn') : own && own < P.length ? tv('clOwnOf',{n:own,m:P.length}) : many;
    const mark = `<span class="bx-mark${on ? '' : own === P.length ? ' ok' : ' no'}" aria-hidden="true">${icon('check')}</span>`;
    const tag = cur.owned ? '' : cur.locked || cur.dropped ? t('wdCannot') : cur.story ? t('clStory') : cur.watch ? t('clWatchTag') : cur.trial ? t('trialTag') : '';
    const direct = one && (on || R.bulk(cur)), id = `cb-${n}-${f.id}`;
    const hit = direct ? `<button type="button" class="bx-hit" id="${id}" data-action="wardPick" data-piece="${cur.i}" aria-pressed="${!!on}" aria-label="${esc(tv('wardAdd',{name:f.name,piece:colour}))}" title="${esc(f.name)}" ${blocked() ? 'disabled' : ''}></button>`
      : `<button type="button" class="bx-hit" id="${id}" data-action="wardColours" data-fam="${esc(f.key)}" aria-expanded="${open}" aria-label="${esc([f.name, one ? colour : many, own ? one ? t('wdHas') : tv('wdOwned',{n:own}) : ''].filter(Boolean).join(', '))}" title="${esc(f.name)}"></button>`;
    return `<div class="cl-cell${open ? ' cl-open' : ''}"><article class="bx-card cl-card${on ? ' on' : ''}${!own && !on && !P.some(R.open) ? ' off' : ''}"><div class="bx-pic">${pieceArt(n, cur)}${tag ? `<span class="bx-tag">${esc(tag)}</span>` : ''}${mark}</div><b class="bx-name">${clothesName(f.name)}</b>${wear}<span class="bx-note${sel.has(cur.i) && (one || seen) || on && !seen ? ' on' : ''}">${esc(note)}</span><div class="cl-dots"${one ? '' : ` role="group" aria-label="${esc(f.name)}"`}>${dots.map(dot).join('')}${more}</div>${hit}</article>${open ? clothesPanel(V, {r, f, own, on}, cur, see) : ''}</div>`;
  }
  // All colours of one garment, under its card and over the cards below: a line each, "Add all", what is special about the
  // colour shown and "Wear it now" for it
  function clothesPanel({n, R}, {r, f, own, on}, cur, see) {
    const P = f.pieces, sel = wardUi.sel[n], can = P.filter(R.bulk), left = can.filter(x=>!sel.has(x.i)).length;
    const line = x => { const is = sel.has(x.i), off = !x.owned && !is && !R.open(x), rgb = rgbOf(x), sub = [x.worn ? t('wardWorn') : '', x.cut, ...pieceWhy(x)].filter(Boolean).join(' · ');
      return `<label class="cl-line${x.owned ? ' own' : ''}${is ? ' on' : ''}${off ? ' off' : ''}${x === cur ? ' cur' : ''}" title="${esc([colourText(x), sub].filter(Boolean).join(' · '))}"${x.owned || off ? see(x) : ''}>${pieceBox(n, f.name, x, 'wq')}<i class="cl-sw${rgb ? '' : ' plain'}"${rgb ? ` style="--sw:${rgb}"` : ''} aria-hidden="true"></i><span class="cl-line-t"><b>${esc(colourText(x))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="cl-line-s" aria-hidden="true">${icon(x.owned || is ? 'check' : off ? 'lock' : 'plus')}</span></label>`; };
    const all = can.length > 1 || on > 1 ? `<button type="button" class="cl-btn${left ? '' : ' on'}" data-action="wardFamAll" data-fam="${esc(f.key)}" ${blocked() ? 'disabled' : ''}>${icon(left ? 'plus' : 'undo')}<span>${esc(left ? tv('wardTypeAdd',{n:left}) : t('clOut'))}</span></button>` : '';
    const say = pieceSay(cur), wear = pieceWear(n, rowName(r), cur);   // a colour not added yet is added and worn
    return `<div class="cl-pop${wideFam(f) ? ' wide' : ''}${wardUi.pop.right ? ' right' : ''}" role="group" tabindex="-1" aria-label="${esc(f.name)}"><div class="cl-pop-h"><span><b>${esc(f.name)}</b><small>${esc([P.length === 1 ? t('wdColour1') : tv('wdColours',{n:P.length}), own ? tv('wdOwned',{n:own}) : ''].filter(Boolean).join(' · '))}</small></span>${all}<button type="button" class="cl-x" data-action="wardColours" data-fam="${esc(f.key)}" aria-label="${esc(t('ostClose'))}">${icon('x')}</button></div><div class="cl-lines">${P.map(line).join('')}</div>${say || wear ? `<div class="cl-pop-f">${say ? `<p class="cl-why">${icon(!cur.owned && (cur.locked || cur.dropped) ? 'lock' : 'info')}<span>${esc(say)}</span></p>` : ''}${wear ? `<div class="cl-pop-w"><b>${esc(colourText(cur))}</b>${wear}</div>` : ''}</div>` : ''}</div>`;
  }
  // 2026-12-04 Trial (the owner's ask, as Neon Tide does it): a clothing code typed into the search (8 hex digits, 0x
  // optional) is looked up (POST /api/wardrobe_lookup); a code no list here has can be added by hand into a slot the
  // user picks (six.mics.dev's suggestion first when it knows the code). Always a trial.
  const wardCode = q => { const m = /^\s*(?:0x)?([0-9a-f]{8})\s*$/i.exec(q || ''); return m && !/^0{8}$/.test(m[1]) ? m[1].toLowerCase() : ''; };
  async function wardLookup(n, hex) {
    const key = `${selected}:${n}:${hex}`;
    if (wardUi.code.key === key) return;
    wardUi.code = {key, hex, n, res:null, loading:true, err:'', slot:''};
    paintClothes();
    try {
      const r = MOCK ? window.SaveDemo.lookup(n, hex) : (await request('wardrobe_lookup',{slot:selected,inv:n,q:hex})).result;
      if (wardUi.code.key !== key) return;
      wardUi.code.res = r || null; wardUi.code.slot = r?.suggest || '';
    } catch (error) { if (wardUi.code.key === key) wardUi.code.err = copy().errors[error.code] || error.code || 'failed'; }
    if (wardUi.code.key === key) { wardUi.code.loading = false; paintClothes(); }
  }
  function wardCodeCard(n) {
    const hex = wardCode(wardUi.q), c = wardUi.code, mine = wardUi.custom[n];
    const picked = mine.size ? `<div class="code-picked"><b>Added by code</b> ${[...mine].map(([h, v])=>`<span class="code-chip">${esc(v.name || 'Code ' + h.toUpperCase())} <small>${esc(v.label)}</small><button type="button" class="code-x" data-action="wardCodeDel" data-code="${esc(h)}" aria-label="${esc('Remove code ' + h)}" ${blocked() ? 'disabled' : ''}>×</button></span>`).join('')}</div>` : '';
    if (!hex) return picked;
    const say = (text, ic = 'info', extra = '') => picked + `<div class="code-card"><span class="code-i" aria-hidden="true">${icon(ic)}</span><p>${text}</p>${extra}</div>`;
    if (c.key !== `${selected}:${n}:${hex}`) { Promise.resolve().then(()=>wardLookup(n, hex)); return say(`Looking up code ${esc(hex.toUpperCase())}…`, 'search'); }
    if (c.loading) return say(`Looking up code ${esc(hex.toUpperCase())}…`, 'search');
    if (c.err) return picked + `<div class="code-card"><p class="inline-error">${esc(c.err)}</p></div>`;
    const r = c.res, H = hex.toUpperCase();
    if (!r) return say('Adding clothes by code is not switched on in this version.');
    // 2026-12-11: named as the list below names it ("Cross Trainers, White & Cream"); the lookup has the short name ("Sneakers")
    const x = r.state === 'catalog' && (wardUi.data[wardKey(n)] || []).find(y=>y.i === r.i);
    if (r.state === 'catalog') return say(`Code ${esc(H)} is <b>${esc(x?.famName ? `${x.famName}, ${colourText(x)}` : r.name || 'a piece')}</b>: it is in the list below.`, 'check');
    if (r.state === 'owned') return say(`${esc(WHO[n])} already has code ${esc(H)}.`, 'check');
    if (r.state === 'other') return say(`Code ${esc(H)} is one of ${esc(WHO[1 - n])}’s pieces. Switch to ${esc(WHO[1 - n])} to add it.`);
    if (r.state === 'dropped') return say(`The PS5 deletes code ${esc(H)} when the save loads, so it is not added. (List from Save Garage by NotHGM.)`, 'lock');
    if (r.state === 'layout') return say('This save’s clothing list is not laid out as expected, so nothing can be added by code.', 'lock');
    if (mine.has(hex)) return say(`Code ${esc(H)} is picked (see above).`, 'check');
    const opts = (r.slots || []).map(x=>`<option value="${esc(x.slot)}" ${c.slot === x.slot ? 'selected' : ''}>${esc(x.label)}${x.slot === r.suggest ? ' (suggested)' : ''}</option>`).join('');
    const known = r.state === 'known';
    const about = known ? `six.mics.dev knows this code · made for ${esc(r.made)}${r.made !== WHO[n] ? ` (not ${esc(WHO[n])}’s body: it may look wrong)` : ''}` : 'No list here knows this code. Pick where it goes; a wrong place may not show in the game.';
    const pic = known && r.pic ? `<span class="type-pic">${picBox('g', {pic:r.pic, credit:'via six.mics.dev (Mic Scripts)', square:true})}</span>` : `<span class="code-i" aria-hidden="true">${icon('hanger')}</span>`;
    return picked + `<div class="code-card on">${pic}<div class="code-main"><b>${esc(known && r.name ? r.name : 'Code ' + H)} <em class="trial-chip">Trial</em></b><small>${known && r.name ? `code ${esc(H)} · ` : ''}${about}</small>
      <div class="code-row"><select class="text-input code-slot" id="ward-code-slot" aria-label="Where it goes">${c.slot ? '' : '<option value="" selected>Pick where it goes…</option>'}${opts}</select>${button('Add code','wardCodeAdd','row-btn primary',blocked() || !c.slot)}</div></div></div>`;
  }
  // the bar that stays in view
  const clothesWho = () => [0, 1].filter(n=>wardItem(n));
  const clothesCount = n => wardUi.sel[n].size + wardUi.custom[n].size;   // picked, the ones by code too
  function clothesChips(n, V) {
    const chip = (id, label, num) => `<button type="button" class="bx-chip${wardUi.f === id ? ' on' : ''}" data-action="wardFilter" data-f="${id}" aria-pressed="${wardUi.f === id}" ${V ? '' : 'disabled'}>${esc(label)}${num === null ? '' : ` <small>${money(num)}</small>`}</button>`;
    return chip('lack', t('clLack'), V ? V.lack : null) + chip('own', t('wdHas'), null) + chip('sel', t('wdPicked'), clothesCount(n));
  }
  function clothesBar(n, V) {
    const whoList = clothesWho(), count = clothesCount, q = wardUi.q;
    const who = whoList.map(w=>`<button type="button" class="cl-w${w === n ? ' on' : ''}" data-action="wardWho" data-who="${w}" aria-pressed="${w === n}">${face(w)}${esc(WHO[w])} <small>${count(w) ? '+' + money(count(w)) : ''}</small></button>`).join('');
    // 2026-12-11 (the owner: "why unlock all cloth ... remove it"): no button adds every piece here. Max everything still does;
    // then, and only then, this one takes them all out again
    const all = pack.on.has('wardrobe') ? `<button type="button" class="cl-all on" data-action="toggleFeature" data-feature="wardrobe" aria-pressed="true" ${blocked() ? 'disabled' : ''}>${icon('undo')}<span>${esc(t('clUndoAll'))}</span></button>` : '';
    return `<div class="cl-who" role="group" aria-label="${esc(t('whoLabel'))}">${who}</div><div class="bx-search">${icon('search')}<input id="ward-search" type="search" placeholder="${esc(t('clSearch'))}" aria-label="${esc(t('clSearch'))}" autocomplete="off" spellcheck="false" value="${esc(q)}">${q ? `<button type="button" class="cl-x" data-action="wardQClear" aria-label="${esc(t('clQx'))}">${icon('x')}</button>` : ''}</div><div class="cl-chips" id="ward-tools">${clothesChips(n, V)}</div>${all}`;
  }
  // the groups: an icon, the name and how many cards each one shows now (the search and the filter count)
  function clothesGroups(V) {
    const order = Object.keys(window.UI_COPY.en.wardGroup), at = key => wardUi.group === key;
    const chip = (key, label, ic) => `<button type="button" class="bx-cat${at(key) ? ' on' : ''}${V.count[key] ? '' : ' none'}" data-action="wardGroup" data-group="${esc(key)}" aria-pressed="${at(key)}" title="${esc(label)}">${icon(ic)}<span>${esc(label)}</span><small>${V.picked[key] ? `<em>+${money(V.picked[key])}</em> ` : ''}${money(V.count[key] || 0)}</small></button>`;
    const part = keys => keys.filter(k=>V.groups.has(k)).map(k=>chip(k, word('wardGroup', k), WARD_ICON[k] || 'hanger')).join('');
    const rest = part(order.filter(k=>!WARD_CLOTHES.includes(k)));
    return chip('all', t('catAll'), 'grid') + part(WARD_CLOTHES) + (rest ? `<i class="cl-div" aria-hidden="true"></i>${rest}` : '');
  }
  // the line over the cards: what is shown, the trial note (here, so a first pick moves no card), "Add all", Clear
  function clothesHead(n, list, V) {
    const sel = wardUi.sel[n], part = V.q || wardUi.f || wardUi.group !== 'all', add = part ? wardBulk(V) : [], out = part && !add.length ? wardOut(V) : [], trials = list.filter(x=>x.trial && sel.has(x.i)).length, who = WHO[n];
    // the plain list has no "Add all" (the owner, see clothesBar): it comes with a group, a search or a filter
    const addBtn = add.length || out.length ? `<button type="button" class="cl-btn${add.length ? '' : ' on'}" data-action="wardGroupAdd" ${blocked() ? 'disabled' : ''}>${icon(add.length ? 'plus' : 'undo')}<span>${esc(!add.length ? t('clOut') : V.q ? t('wdAddFound') : wardUi.group === 'all' ? tv('clAddFor',{who}) : t('wdAddCat'))} <b>${money(add.length || out.length)}</b></span></button>` : '';
    const clear = sel.size || basket.pieces[n].size ? `<button type="button" class="cl-btn quiet" data-action="wardClear" ${blocked() ? 'disabled' : ''}>${icon('x')}<span>${esc(t('catClear'))} <b>${money(sel.size || basket.pieces[n].size)}</b></span></button>` : '';
    return `<div class="bx-head cl-head"><h3>${esc(wardUi.group === 'all' ? t('clAll') : word('wardGroup', wardUi.group))}</h3><small role="status">${esc(!V.shown.length ? '' : V.q || wardUi.f ? tv('clFound',{n:money(V.shown.length)}) : tv('clHas',{who,n:money(V.own),m:money(V.total)}))}</small>${trials ? trialNote(trials) : ''}<span class="cl-acts">${addBtn}${clear}</span></div>`;
  }
  function clothesMain(n, list, V) {
    const sel = wardUi.sel[n], who = WHO[n], page = V.shown.slice(0, CARD_PAGE * (2 * wardUi.page - 1)), rest = V.shown.length - page.length;
    const none = `<div class="bx-none">${icon(wardUi.f === 'sel' ? 'hanger' : 'search')}<b>${esc(wardUi.f === 'sel' && !sel.size ? t('clNoPick') : wardUi.f === 'lack' && !V.q ? tv('clNoLack',{who}) : t('catNone'))}</b>${button(t('clShowAll'),'wardReset','row-btn')}</div>`;
    const info = `<button type="button" class="cl-info" data-action="wardInfo" aria-expanded="${wardUi.info}" title="${esc(tv('clInfoLong',{who}))}">${icon('info')}<span>${esc(t('clInfo'))}</span></button>${wardUi.info ? `<p class="cl-info-t">${esc(tv('clInfoLong',{who}))}</p>` : ''}`;
    if (V.hex && !page.length) return wardCodeCard(n);   // a code that is in no list: its card is the whole answer
    return wardCodeCard(n) + clothesHead(n, list, V) + (page.length ? `<div class="bx-grid cl-grid">${page.map(g=>clothesCard(V, g)).join('')}</div>` : none) + (rest > 0 ? moreBtn(tv('catMore',{n:money(rest)}),'wardMore') : '') + (page.length ? info : '');
  }
  function clothesPage() {
    const whoList = clothesWho();
    if (!whoList.length) return `<div class="cl" id="cl-page"><div class="bx-none">${icon('hanger')}<b>${esc(t('wardNone'))}</b></div></div>`;
    if (!whoList.includes(wardUi.who)) wardUi.who = whoList[0];
    const n = wardUi.who, key = wardKey(n), list = wardUi.data[key], V = list ? wardView(n, list) : null;
    if (!list && wardUi.again && !wardUi.error) { wardUi.again = false; void Promise.resolve().then(()=>loadWardrobe(wardUi.who)); }   // another save came while this page was open: its clothes are read too
    const wait = wardUi.error ? `<div class="bx-none">${icon('alert')}<b>${esc(wardUi.error)}</b>${button(t('catRetry'),'wardRetry','row-btn')}</div>` : wardUi.loading === key ? `<div class="bx-grid cl-grid" aria-busy="true">${'<div class="cl-skel skeleton"></div>'.repeat(14)}</div>`
      : `<div class="bx-none">${icon('hanger')}<b>${esc(tv('wardMissing',{n:money(wardItem(n).max - wardItem(n).value),who:WHO[n]}))}</b>${button(tv('wardShow',{who:WHO[n]}),'wardRetry','row-btn primary')}</div>`;
    return `<div class="cl" id="cl-page"><div class="bx-top cl-top">${clothesBar(n, V)}</div><div class="bx"><div class="bx-side" id="ward-chips" role="group" aria-label="${esc(t('wardGroupLabel'))}">${V ? clothesGroups(V) : ''}</div><div class="bx-main" id="ward-box">${V ? clothesMain(n, list, V) : wait}</div></div></div>`;
  }
  // 2026-12-11 (the owner: "make it smooth"): a click on this page draws this page again and the counts a pick changes, not
  // the whole editor. top: another group, search or filter starts at the top of its list, right under the bar. typing: the
  // search box itself is never drawn again (Asian keyboards). A DOM without <template> (the selftest's) redraws everything.
  const htmlOf = html => { const tpl = document.createElement('template'); tpl.innerHTML = maskHtml(html); return tpl.content; };
  const morphIn = (el, html) => { if (el) morphKids(el, htmlOf(html)); };                                                              // what is in it
  const morphTo = (el, html) => { const to = htmlOf(html).firstElementChild; morphAttrs(el, to); morphKids(el, to); };   // the element itself too
  function paintClothes(top = false, typing = false) {
    const page = document.getElementById('cl-page'), n = wardUi.who, list = wardUi.data[wardKey(n)];
    if (!page || (!MORPH && !(typing && list))) return render();
    if (!MORPH) { const V = wardView(n, list), put = (id, html) => { const b = document.getElementById(id); if (b) b.innerHTML = html; }; put('ward-tools', clothesChips(n, V)); put('ward-chips', clothesGroups(V)); put('ward-box', clothesMain(n, list, V)); return; }
    const y = page.getBoundingClientRect().top;
    morphTo(page, clothesPage()); clothesPlace(page, y, top);
  }
  // after a redraw: the counts around the page, and the page stands where it stood (the "Picked" line above it comes and
  // goes). top: a list that was scrolled starts at its top again. Measured once, at the end: each time costs a layout
  function clothesPlace(page, y, top) {
    refreshBar(); sgWatch();                  // the line above the page with the picked counts is always there: nothing moves
    if (!top) return;
    const stick = parseFloat(getComputedStyle(page.querySelector('.cl-top') || page).top) || 0, by = page.getBoundingClientRect().top - Math.max(y, stick);
    if (Math.abs(by) >= 1) window.scrollBy({top:by, behavior:'instant'});
  }
  // a pick, or the colours of a garment: only its card, the groups, the line over the cards and the bar are drawn again
  function paintCard(el) {
    const n = wardUi.who, list = wardUi.data[wardKey(n)], page = document.getElementById('cl-page'), cell = el?.closest?.('.cl-cell');
    if (!MORPH || !page || !list || !cell || wardUi.f === 'sel') return paintClothes();
    const y = page.getBoundingClientRect().top, V = wardView(n, list), todo = [];
    for (const c of new Set([cell, ...page.querySelectorAll('.cl-open')])) { const id = c.querySelector('.bx-hit')?.id, g = V.shown.find(x=>`cb-${n}-${x.f.id}` === id); if (!g) return paintClothes(); todo.push([c, g]); }
    for (const [c, g] of todo) morphTo(c, clothesCard(V, g));
    morphTo(page.querySelector('.cl-head'), clothesHead(n, list, V)); morphIn(page.querySelector('.cl-top'), clothesBar(n, V)); morphIn(document.getElementById('ward-chips'), clothesGroups(V));
    clothesPlace(page, y, false);
  }
  // a pick: its card pops once (bxPop)
  function clothesPop(el) {
    const card = MORPH && el.closest('.bx-card'); if (!card) return;
    if (card.classList.contains('pop')) { card.classList.remove('pop'); void card.offsetWidth; }
    card.classList.add('pop'); card.addEventListener('animationend', ()=>card.classList.remove('pop'), {once:true});
  }
  // the colours of a garment open and close; near the right edge the panel hangs to the left. The page glides up just
  // enough to show it above the bar at the bottom, never so far that its own card goes under the bar on top
  function clothesColours(el) {
    const n = wardUi.who, key = el.dataset.fam, cell = el.closest('.cl-cell'), was = wardUi.pop?.key === key && wardUi.pop.n === n, hit = cell?.querySelector('.bx-hit')?.id || '', f = clothesFam(n, key);
    const a = MORPH && cell?.getBoundingClientRect(), b = MORPH && cell?.closest('.cl-grid')?.getBoundingClientRect();
    wardUi.pop = was || !f ? null : {n, key, hit, right:!!a && !!b && a.left + (wideFam(f) ? 480 : 290) > b.right};
    paintCard(cell);
    if (was) { document.getElementById(hit)?.focus?.({preventScroll:true}); return; }
    const pop = MORPH && root.querySelector('.cl-pop'); if (!pop) return;
    const bar = root.querySelector('.action-bar')?.getBoundingClientRect(), low = Math.min(window.innerHeight, bar && bar.top > 0 ? bar.top : Infinity) - 14;
    const at = pop.closest('.cl-cell').getBoundingClientRect().top, by = Math.min(at + pop.offsetTop + pop.offsetHeight + 6 - low, at - root.querySelector('.cl-top').getBoundingClientRect().bottom - 8);
    if (by > 0) window.scrollBy({top:by, behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth'});
  }
  function clothesShut() {   // Escape
    const id = wardUi.pop?.hit; wardUi.pop = null; paintClothes(); document.getElementById(id)?.focus?.({preventScroll:true});
  }

  // ---- Outfits: saved outfits the game itself wrote, into free saved-outfit slots (0.4.0) ---------------------------------
  const presetName = (L, p) => p.name || tv('outfitUnnamed',{n:(L.items || []).filter(x=>!x.name).indexOf(p) + 1});
  const presetOf = (n, i) => (catGet('outfits', n)?.items || []).find(p=>p.i === i) || null;
  // ---- 0.6.5 The game's outfit list (Trial): outfits the game lists in its wardrobe under their own names ------------------
  // Facts from Save Garage 1.51.0 (NotHGM, GPL-3.0); most were listed and worn on its owner's PS5 (2-4 Dec 2026). The game
  // lists 10 a character and never shows the 6th slot. Ticked outfits fill the free listed slots in order; a slot ticked
  // Remove is emptied, and a new outfit goes there first (a replace).
  const namedOf = (n, k) => (catGet('outfits', n)?.named?.items || []).find(x=>x.n === k) || null;
  const namedName = x => [x.name || 'Outfit', x.variant].filter(Boolean).join(' · ');
  // 2026-12-11: an outfit made in the Outfit editor (basket.oedit) also takes a place of the list. The engine writes the list
  // first and the editor's outfits after it, so a picked outfit never goes into a place the editor fills
  // the places the game lists, 1 to 10 in the save's order; the one it hides has no number
  const placeNo = (N, s) => (N?.slots || []).filter(x=>!x.hidden).findIndex(x=>x.slot === s?.slot) + 1;
  // 2026-12-11 (review): a place the editor leaves with no pieces but named "Outfit" (cbe62f7c), or with no name and a flag,
  // holds an outfit, as the engine counts it (app._oe_places, neon_outfits._vacant; the game lists such a record) and as the
  // Outfit editor's own busy() does; with no pieces and another name, or no name and no flag, it is free
  function oeHolds(x) { return x.kits.length > 0 || x.label === 'cbe62f7c' || (x.label === '00000000' && !!x.flag); }
  const namedMade = n => new Set([...basket.oedit[n]].filter(([, x])=>oeHolds(x)).map(([s])=>s));
  function namedFree(n, N) {   // the places a pick can go to: the ones ticked Remove first, then the empty ones, in the list's order; never one the editor changed
    const shown = (N.slots || []).filter(s=>!s.hidden && !basket.oedit[n].has(s.slot));
    return [shown.filter(s=>basket.nclear[n].has(s.slot)), shown.filter(s=>s.state !== 'outfit' && !basket.nclear[n].has(s.slot))];
  }
  function namedCap(n, N) {   // how many outfits may be added now (the engine's rule: replaces always, others while under 10)
    const made = namedMade(n), out = basket.nclear[n], [gone, free] = namedFree(n, N), coming = (N.slots || []).filter(s=>!s.hidden && (s.state !== 'outfit' || out.has(s.slot)) && made.has(s.slot)).length, rest = (N.inUse || 0) - out.size + coming;
    // 2026-12-11 (review): never more in the end than the list takes, the editor's outfits counted (a save that has 11 keeps them)
    return Math.max(0, Math.min(gone.length + Math.max(0, Math.min(free.length, (N.limit || 10) - rest - gone.length)), namedMost(N) - rest));
  }
  const namedMost = N => Math.max(N.limit || 10, N.inUse || 0);
  function namedAfter(n, N) {   // how many places hold an outfit after Prepare changes: the list's changes go in first, then the editor's
    const plan = namedPlan(n, N), out = basket.nclear[n], ed = basket.oedit[n];
    return (N.slots || []).filter(s=>ed.has(s.slot) ? oeHolds(ed.get(s.slot)) : plan.has(s.slot) || (s.state === 'outfit' && !out.has(s.slot))).length;
  }
  function namedPlan(n, N) {   // Map place -> the outfit that goes in there
    const [gone, free] = namedFree(n, N), places = [...gone, ...free];
    return new Map([...basket.named[n]].slice(0, places.length).map((k, i)=>[places[i].slot, k]));
  }
  function namedPlaces(n, N) {   // what Prepare sends: the replaces by place, as before; with an outfit of the editor in the list, all
    // 2026-12-11 (review): any place of the editor, not only its outfits in the list (a list outfit went into a leftover place Create emptied, and was lost)
    const all = namedMade(n).size > 0 || basket.oedit[n].size > 0 || oeEmptied(n).length > 0;
    return [...namedPlan(n, N)].filter(([s])=>all || basket.nclear[n].has(s)).map(([s, k])=>[k, s]);
  }
  const okStem = s => /^[a-z0-9_]{1,48}$/.test(s || '');

  // ---- 2026-12-11 Outfits and Community cars: ui/outfits.js, ui/community.js and the pop-out card (ui/popcard.js) draw them;
  // this is their window into the page. Every pick goes through the rules below (the ones of the old outfit page), nothing is
  // written before Prepare changes. A click draws only the part that changed (paintPart) and the bar at the bottom (refreshBar)
  const outfitWho = () => [0, 1].filter(n=>rowOf('presets', n));
  const hasOutfits = () => catOk() && outfitWho().length > 0 && !!window.OutfitsPage;
  // 2026-12-11 a ready outfit the engine marks blocked (named.items[].blocked {code, pieces, text}: Save Garage's check refuses
  // it on this save, it needs story clothes not owned yet, or it does not show in the game) is never added or worn
  const OZ_BLOCK = {sg_refused:'ozBlockSg', story_pieces:'ozBlockStory', not_shown:'ozBlockShown'};
  // 2026-12-12 (the owner): in plain words, by the engine's first reason (blocked.why), as ui/outfits.js blockText says it
  const OZ_WHY = {unowned_garment:'ozBlockOwn', unverified_garment:'ozBlockCant', garment_dropped:'ozBlockCant', hides_outfit:'ozBlockCant', not_shown:'ozBlockCant', not_compatible:'ozBlockNotHers', item_limit:'ozBlockItems'};
  const ozBlockWhy = (b, n) => { const w = b?.code === 'sg_refused' && Array.isArray(b.why) ? b.why.find(x=>Array.isArray(x) && typeof x[0] === 'string' && Array.isArray(x[1])) : null, k = w && OZ_WHY[w[0]];
    return k ? tv(k, {who:WHO[n]}) : w && !w[1].some(x=>/^[0-9a-f]{8}$/i.test(String(x))) ? t('ozBlockOther') : t(OZ_BLOCK[b?.code] || 'ozBlockOther'); };
  // a saved outfit p of the list L (catalog 'outfits') that is blocked itself, or whose twin in the game's list is
  // (named.items[].preset): its {code, ...}, else null. Never worn by hand (ozWear) nor picked by Max everything (fillOutfits)
  function presetBlock(L, p) {
    return p?.blocked || (L?.named?.items || []).find(y=>y.preset === p?.i && y.blocked)?.blocked || null;
  }
  // 2026-12-12 (Trial): the picks of the game's list that only "Add anyway" can have put in (blocked, with the engine's allow)
  const namedAllow = (n, picks) => picks.filter(k=>namedOf(n, k)?.blocked?.allow);
  // an outfit of the game's list in or out: 'full' when no place is left. 2026-12-12 (Trial): anyway, the user's "Add anyway"
  // (ui/outfits.js): a blocked outfit goes in only when the engine marks its block allow (costume pieces nobody can own); the
  // Prepare then names it in allow (namedAllow), and the engine checks that again on the save it writes
  function ozPick(n, k, on, anyway) {
    const N = catGet('outfits', n)?.named, x = namedOf(n, k), sel = basket.named[n];
    if (!on) { const at = basket.swap[n].get(k); sel.delete(k); basket.swap[n].delete(k); if (at && basket.nclear[n].has(at)) ozClear(n, at, false); return ''; }   // the outfit that made room for it stays after all
    if (blocked() || !x || !N || x.have || x.locked || (x.blocked && !(anyway && x.blocked.allow)) || (x.trial && !trialsOpen())) return 'no';
    if (sel.has(k)) return '';
    if (sel.size >= namedCap(n, N)) return 'full';
    sel.add(k); return '';
  }
  // a place of the list emptied, or kept after all: 'full' when the outfits picked meanwhile need it
  function ozClear(n, slot, on) {
    const N = catGet('outfits', n)?.named, s = (N?.slots || []).find(y=>y.slot === slot && y.clear), gone = basket.nclear[n];
    if (blocked() || !s) return '';
    if (on) { if (basket.oedit[n].has(slot)) return 'no'; gone.add(slot); basket.cut[n].delete(slot); return ''; }   // changed in the editor, or filled by a code: its own Undo
    if (!gone.has(slot)) return '';
    return ozBack(n, slot, {...ozSnap(n, slot), gone:false, cut:undefined}) ? 'full' : '';
  }
  // 2026-12-11 (review): all that stands for one place of the list, so Undo can give it back whole. ed: the editor's outfit in it;
  // gone: ticked Remove; cut: that tick was there before the outfit came in (true: the user's own, false: "Empty" in Create);
  // out: the hidden place that made room for it, back as soon as the outfit is out again; all: how many outfits the list held then;
  // by: the outfit of the list this place made room for ("Mall Rats instead of Police", basket.swap)
  function ozSnap(n, slot) {
    const N = catGet('outfits', n)?.named;
    return {ed:basket.oedit[n].get(slot) || null, gone:basket.nclear[n].has(slot), cut:basket.cut[n].get(slot), out:basket.out[n].get(slot) || '', all:N ? namedAfter(n, N) : 0,
      by:[...basket.swap[n]].find(y=>y[1] === slot)?.[0] ?? null};
  }
  function ozPut(n, slot, x) {
    const gone = basket.nclear[n], out = basket.out[n], cut = basket.cut[n], hid = out.get(slot);
    if (hid && hid !== x.out) { out.delete(slot); gone.delete(hid); }
    if (x.out && !gone.has(x.out)) { gone.add(x.out); out.set(slot, x.out); }
    if (x.ed) basket.oedit[n].set(slot, x.ed); else basket.oedit[n].delete(slot);
    if (x.gone) gone.add(slot); else { gone.delete(slot); for (const [s, y] of out) if (y === slot) out.delete(s); }
    if (x.cut === undefined) cut.delete(slot); else cut.set(slot, x.cut);
  }
  // a place as it was (x: ozSnap). Nothing changes when that can't be: 'pick' an outfit picked meanwhile would lose its place,
  // 'full' the list would hold more outfits than it takes
  function ozBack(n, slot, x) {
    // 2026-12-11 (third review, N2): a Remove tick that made room for an outfit of the list taken out since went with it: the place comes back as the save has it.
    // Fourth review: also when that outfit was added again since, into another place (only its swap into this place keeps the tick)
    if (x.gone && x.by !== null && x.by !== undefined && basket.swap[n].get(x.by) !== slot) x = {...x, gone:false, cut:undefined, by:null};
    const N = catGet('outfits', n)?.named, now = ozSnap(n, slot), out = basket.out[n], links = [...out]; ozPut(n, slot, x);
    const why = !N ? '' : basket.named[n].size > namedCap(n, N) ? 'pick' : namedAfter(n, N) > Math.max(namedMost(N), now.all, x.all || 0) ? 'full' : '';
    if (why) { ozPut(n, slot, now); out.clear(); for (const y of links) out.set(...y); }
    return why;
  }
  // "Empty" in Create: a place the list can clear is ticked Remove, so it is free for the list too. false: the list can't, the editor writes it empty
  function ozEmpty(n, slot) {
    const s = (catGet('outfits', n)?.named?.slots || []).find(y=>y.slot === slot && y.clear && y.state === 'outfit');
    if (!s) return false;
    ozPut(n, slot, {ed:null, gone:true, cut:basket.cut[n].get(slot) === true, out:''}); return true;
  }
  // an outfit of the list in the place of a saved one. Its Undo gives that one back (basket.swap)
  function ozSwap(n, k, slot, anyway) {
    if (!basket.nclear[n].has(slot) && ozClear(n, slot, true)) return 'no';
    const why = ozPick(n, k, true, anyway);
    if (why) { ozClear(n, slot, false); return why; }
    basket.swap[n].set(k, slot); return '';
  }
  // the Outfit editor or a pasted code is about to write into this place: '' when it may; 'full' when an outfit picked on the
  // Outfits page needs it (it would be lost). A place ticked Remove is not emptied then, it gets the new outfit
  function ozFill(n, slot) {
    const N = catGet('outfits', n)?.named, gone = basket.nclear[n], ed = basket.oedit[n], was = ed.get(slot), had = gone.has(slot);
    if (!N || was) { gone.delete(slot); return ''; }
    gone.delete(slot); ed.set(slot, {kits:[['', '']]});
    const ok = basket.named[n].size <= namedCap(n, N);
    ed.delete(slot); if (!ok && had) gone.add(slot);
    // the user's own Remove: Undo gives it back. Not the tick of "Mall Rats instead of Police" (basket.swap): that one goes with Mall Rats (third review, N2)
    if (ok && had && !basket.cut[n].has(slot) && ![...basket.swap[n].values()].includes(slot)) basket.cut[n].set(slot, true);
    return ok ? '' : 'full';
  }
  // "Wear now": one outfit per character is worn when the save loads. Not owned: it goes into a free saved-outfit slot first;
  // with none free, one this editor put there makes room (made: its name). Undo, or another outfit instead, gives that one back
  function wearOff(n) {
    const i = basket.wear[n]; basket.wear[n] = null;
    if (i !== null) basket.presets[n].delete(i);
    if (basket.made[n]) { basket.drops[n].delete(basket.made[n]); basket.made[n] = ''; }
  }
  function ozWear(n, i, on) {
    const x = presetOf(n, i), L = catGet('outfits', n), sel = basket.presets[n], gone = basket.drops[n];
    if (!on) { if (basket.wear[n] === i) wearOff(n); sel.delete(i); return {why:'', made:''}; }
    if (blocked() || !x || !L || x.locked || x.wearing || (x.trial && !trialsOpen()) || lookFor(n)) return {why:lookFor(n) ? lookOffText(n) : t('trialLocked'), made:''};
    const no = presetBlock(L, x);   // blocked, or its twin in the game's list is
    if (no) return {why:ozBlockWhy(no, n), made:''};
    if (basket.wear[n] !== i) wearOff(n);
    let made = '';
    if (x.have && x.slot) gone.delete(x.slot);   // ticked Remove and now worn: it stays
    else if (!x.have && !sel.has(i)) {
      const old = basket.pieces[n].size ? null : dropRoom(n, L);
      if (sel.size + piecesExtra(n) < presetCap(n, L)) sel.add(i);
      else if (old) { gone.add(old.slot); basket.made[n] = old.slot; sel.add(i); made = presetName(L, old); }
      else return {why:t('outfitRoomNone'), made:''};
    }
    basket.wear[n] = i; basket.wearMain[n] = false; basket.pieces[n].clear();
    return {why:'', made};
  }
  // an outfit this editor put into a saved-outfit slot: out of it, or kept after all. The reason when that is not possible
  function ozDrop(n, slot, on) {
    const L = catGet('outfits', n), x = dropsOf(n, L).find(p=>p.slot === slot), gone = basket.drops[n];
    if (blocked() || !x) return '';
    if (basket.pieces[n].size) return t('outfitNoMix');
    if (on) { gone.add(slot); if (basket.wear[n] === x.i) basket.wear[n] = null; return ''; }
    if (gone.has(slot) && basket.presets[n].size + piecesExtra(n) > presetCap(n, L) - 1) return t('outfitKeepNoRoom');
    gone.delete(slot); if (basket.made[n] === slot) basket.made[n] = ''; return '';
  }
  // "wear the main outfit again": an outfit or pieces picked to wear go out
  function ozMain(n, on) {
    if (blocked() || rowOf('outfitwear', n)?.value !== 1) return;
    basket.wearMain[n] = on; if (on) { wearOff(n); basket.pieces[n].clear(); }
  }
  const ozDemo = {share_picks:()=>window.SaveDemoShare.picks(), share_read:b=>window.SaveDemoShare.read(b.text), outfit_editor_check:b=>{ const [who, e] = Object.entries(b.edit || {})[0] || [], [slot, next] = Object.entries(e?.slots || {})[0] || []; return window.SaveDemoShare.check(OE_WHO.indexOf(who), slot, next); },
    share_outfit_code:b=>window.SaveDemoShare.outfitCode(b), share_car_code:b=>window.SaveDemoShare.carCode(b), share_look_code:b=>window.SaveDemoShare.lookCode(b), share_apply:b=>window.SaveDemoShare.apply(b)};
  // 2026-12-11 what the Money page (ui/money-page.js) gets of this page
  function moneyHost() {
    return {t, tv, esc, icon, money, who:WHO, face, trialTag, blocked, rows:currentSlot()?.items || [], draft, key:itemKey, parse:parseAmount, paint:paintPart, find:sel=>root.querySelector(sel),
      done:()=>{ const e = document.getElementById('amount-error'); if (e) e.textContent = barWrong() ? t('invalidAmount') : ''; refreshBar(); }};
  }
  // 2026-12-11 review: a wrong amount of the Money page is said under its own box; the bar at the bottom names only the others
  // the bar's error line, one rule for the whole page and its partial redraws: on the Money page each box has its own line,
  // so its rows are left out there; on any other category a wrong Money box still says why Prepare is off (re-check, 2026-12-11)
  function barWrong() { return getChanges().some(i=>i.newValue === null && !(edCat === 'money' && window.MoneyPage.mine(i))); }
  function anyWrong() { return getChanges().some(i=>i.newValue === null); }   // 2026-12-11 a box with wrong text: the bar's Undo all clears it too
  // Share codes: a code is made from the save, so a change picked here is not in it (review 2026-12-11): of an outfit place
  // (the Outfit editor, a Remove), or of what the character has on ('worn': pieces or an outfit to wear, the main outfit again,
  // another look picked in Characters). The Share codes tab and the Share of a place in Outfits, My wardrobe say so
  const outfitWaits = (n, slot) => slot === 'worn' ? !!(basket.pieces[n].size || basket.wear[n] != null || basket.wearMain[n] || CH?.pick(n)) : basket.oedit[n].has(slot) || basket.nclear[n].has(slot);
  function outfitsHost() {
    return {lang, t, tv, esc, icon, money, who:WHO, face, picBox, skeleton, moreBtn, blocked, render, toast, copy:shareCopy, waits:outfitWaits, clsWord, okStem, sgFits, normText, matches, trialTag, basket, presetName, photos:!!catVersion(), moves:MORPH,
      chars:outfitWho, who0:()=>presetUi.who, setWho:n=>{ presetUi.who = n; }, data:n=>catGet('outfits', n), listRow:n=>!!rowOf('named', n), lookOff:n=>lookFor(n) ? lookOffText(n) : '', save:()=>draftVersion, selected:()=>selected,
      gate:(n, body)=>listGate('outfits', n, body, t('outfitShow')), load:()=>loadCatalog('outfits', presetUi.who), paint:paintPart, find:sel=>root.querySelector(sel),
      cap:namedCap, plan:namedPlan, placeNo, drops:dropsOf, mainRow:n=>rowOf('outfitwear', n)?.value === 1, pick:ozPick, clear:ozClear, swap:ozSwap, fill:ozFill, snap:ozSnap, back:ozBack, wear:ozWear, drop:ozDrop, main:ozMain, done:()=>{ syncPicks(); refreshBar(); }, lib:selected === LIB ? t('ozLibNo') : '',   // lib: a library save takes nothing from Create or from an outfit code
      studio:n=>window.OutfitStudio?.embed?.(studioHost(), n) || '', canShow:()=>selected !== LIB && typeof window.OutfitStudio?.show === 'function', showIn:(n, look)=>window.OutfitStudio?.show?.(n, look),
      oe:{pieceName:(n, id)=>{ const c = (aux.oedit?.data?.characters || [])[n], x = c && oeInfo(c).get(id); return x ? oeName(x, id) : null; }, labelName:(n, hash)=>{ const c = (aux.oedit?.data?.characters || [])[n]; return c ? oeLabelName(c, hash) : ''; }, load:loadOedit, state:()=>aux.oedit, set:oeSet},
      garage:garageHost, ask:async (route, body)=>MOCK ? ozDemo[route](body) : request(route, body), codeError:code=>t('shcErr_' + code) || tv('shcErrOther',{code}),
      loadCars:()=>loadCatalog('vehicles'), addCar:shareAddCar, carIn:p=>{ const [id, x] = String(p).split('|x='); return basket.veh.has(id) && studio.get(id)?.x === x; }, carOut:p=>{ const id = String(p).split('|')[0]; dropShared(id); basket.veh.delete(id); },
      openOutfit:async (r, at, still)=>{ if (!hasOutfits()) return false; openCategory('outfits'); return window.OutfitsPage.openCode(outfitsHost(), r, at, still); },
      canMake:()=>hasOutfits() && !!window.OutfitStudio?.paste, openPiece:code=>{ if (selected !== LIB) window.OutfitStudio.paste(code); window.OutfitsPage.goMake(); openCategory('outfits'); },
      // 2026-12-12 (audit): how to wear a new outfit in the game; "Wear now" shown off with why, and that another look stays
      wearText, wearOff:n=>wearOffWhy(n, 'ozWear'), lookStays:lookStaysText, ownFirst:n=>CH?.ownFirst?.(n) || ''};
  }
  // from another page or card into a category (its first tab), with its list read
  function openCategory(id) {
    const c = CATS.find(x=>x.id === id); if (!c) return;
    edCat = c.id; if (c.tabs?.length && !c.tabs.includes(unlockTab)) unlockTab = c.tabs[0];
    render(); if (c.id === 'careditor') void loadCatalog('vehicles'); else if (unlockTab === 'wardrobe') void loadWardrobe(wardUi.who); else loadOpenTab();
  }
  // "take me to the outfits of this character" (or to one place of the wardrobe), for the Share and Play as pages
  function outfitsGo(n, slot = '') { if (!hasOutfits()) return false; const id = window.OutfitsPage.goTo(outfitsHost(), n, slot); openCategory('outfits'); if (id) window.OutfitsPage.show(outfitsHost(), id, null); return true; }

  // ---- 0.7.6 Outfit editor (Trial): Save Garage's Custom Outfit Editor (engine/sgx/outfiteditor.py, by NotHGM, GPL-3.0,
  // found through Sidesave by JTA2K). This is its basket: the outfit places that change (basket.oedit); Prepare changes sends
  // them as /api/patch's 'outfitEditor', in the same upload as everything else. The page is ui/outfit-studio.js (Create), a
  // pasted code on the Outfits page goes the same way (2026-12-11: the old list of pieces that stood here is gone).
  const OE_WHO = ['lucia', 'jason'], OE_GENERIC = 'cbe62f7c';
  const oeCount = () => basket.oedit[0].size + basket.oedit[1].size;
  // 2026-12-11 (third review, N1): a place emptied in Create ("Empty", the last piece off, or the hidden place making room: cut
  // false) that no outfit of the list goes into is sent the old way, as the Outfit editor's empty outfit. The editor checks its
  // outfits against the save before any of them is written, so an outfit copied out of that place ("Copy to", then "Empty":
  // moving it) still finds its proof there. The list's clear went in before the editor and took that proof away, and Prepare
  // was refused. The list's own clear stays for a place an outfit of the list goes into, and for the user's own Remove; both
  // ways leave the same record (an empty one), and the pages count it the same way
  function oeEmptied(n) {
    const N = selected === LIB ? null : catGet('outfits', n)?.named;
    if (!N) return [];
    const plan = namedPlan(n, N), cut = basket.cut[n];
    return [...basket.nclear[n]].filter(s=>cut.get(s) === false && !plan.has(s) && !basket.oedit[n].has(s));
  }
  function oeBody() {
    const out = {};
    [0, 1].forEach(n=>{ const e = oeEmptied(n); if (basket.oedit[n].size || e.length) out[OE_WHO[n]] = {slots:Object.fromEntries([...[...basket.oedit[n]].map(([s, x])=>[s, x.kits.length || x.label !== '00000000' ? {kits:x.kits, label:x.label, ...(x.flag ? {flag:x.flag} : {}), ...(x.allow ? {allowUnwritten:true} : {})} : null]), ...e.map(s=>[s, null])])}; });
    return Object.keys(out).length ? out : null;
  }
  async function loadOedit() {
    if (aux.oedit?.loading || (aux.oedit?.for === selected && (aux.oedit.data || aux.oedit.error))) return;
    aux.oedit = {loading:true, error:'', data:null, for:selected};
    await null;   // called while the page renders: the result renders after that render, not inside it
    try { aux.oedit = {loading:false, error:'', for:selected, data:MOCK ? window.SaveDemo.outfitEditor() : await request('outfit_editor',{slot:selected})}; }
    catch (error) { aux.oedit = {loading:false, for:selected, data:null, error:error.detail || error.code || String(error)}; }
    render();
  }
  function oeInfo(c) {
    const m = new Map();
    for (const k of [...(c.current?.kits || []), ...c.slots.flatMap(s=>s.kits), ...(c.pieces || [])]) if (!m.has(k.id) || (!m.get(k.id).label && k.label)) m.set(k.id, k);
    return m;
  }
  const oeName = (x, id) => x?.label || (x?.name ? String(x.name).replace(/^garment_s01_/, '').replace(/_/g, ' ') : `Piece ${id}`);
  function oeLabelName(c, h) { return h === '00000000' ? '' : (c.labels.find(l=>l.hash === h)?.name || (h === OE_GENERIC ? 'Outfit' : `Name ${h}`)); }
  function oeSet(n, s, next) {
    if (selected === LIB) return;
    const same = next.label === s.label && next.kits.length === s.kits.length && next.kits.every(([g, st], i)=>s.kits[i] && s.kits[i].id === g && s.kits[i].state === st);
    if (same) basket.oedit[n].delete(s.slot); else basket.oedit[n].set(s.slot, next);
    syncPicks();
  }

  // ---- 2026-12-10 Outfit studio (Trial): ui/outfit-studio.js and ui/outfit-stage.js draw it; this is their window into the
  // page (helpers, the Outfit editor's basket, the single-piece "Wear it now"). The studio writes nothing itself: the outfit
  // it edits stands in basket.oedit, the Outfit editor's own check looks at it, and Prepare changes sends it as 'outfitEditor'.
  function studioHost() {
    return {MOCK, selected:()=>selected, who:WHO, esc, icon, button, moreBtn, t, tv, picBox, face, skeleton, blocked, render, toast, syncPicks, oedit:basket.oedit,
      request, demo:n=>window.SaveDemoOutfitStudio(n), find:sel=>root.querySelector(sel), scrollTo:id=>document.getElementById(id)?.scrollIntoView?.({block:'start'}),
      // 2026-12-11 (the owner: "very butter smooth"): a click in the studio morphs only its own parts ([[selector, html], ...]),
      // not the whole page. rest(): the parts that follow once the first ones are on the screen (a frame later), so the click
      // answers at once. A part that is not on the page, or a DOM without <template>: the page draws as always
      redraw:(parts, rest)=>{
        const els = MORPH ? parts.map(([sel])=>root.querySelector(sel)) : [];
        if (!els.length || els.some(e=>!e)) { render(); return; }
        parts.forEach(([, html], i)=>{ const tpl = document.createElement('template'); tpl.innerHTML = maskHtml(html); const to = tpl.content.firstElementChild; morphAttrs(els[i], to); morphKids(els[i], to); });
        sgWatch(); window.OutfitStudio?.after?.(root, studioHost());
        if (rest) requestAnimationFrame(()=>requestAnimationFrame(()=>{ const more = root.querySelector('#ost-app') ? rest() : []; if (more.length) studioHost().redraw(more); }));   // the second frame comes after the first is painted
      },
      canWear:n=>!!rowOf('presets', n) && !lookFor(n), wearPieces:studioWear, owner:()=>pol()?.owner === true,   // owner: the 3D body is on from the start; no "Wear it now" with another look (Characters)
      picksWarn:()=>picksWarnOn() ? picksWarnText().join(' ') : '',   // wave 3a: the save box says it too
      // 2026-12-11 the Outfit editor: Save Garage's picture of a colour where this build shows them, the copy the other pages
      // use, Prepare's own rule, the Outfits page's Lucia/Jason switch and the free places its picked outfits go into; bar: the
      // bar at the bottom follows a change; fill: may this place be written (an outfit picked there can need it)
      sgPic, copy:shareCopy, canPatch, setWho:n=>{ presetUi.who = n; },
      // gone: ticked Remove; outs: how many are; snap, back, empty: a place as a whole; room: the hidden place went out for the outfit in slot
      fill:ozFill, snap:ozSnap, back:ozBack, empty:ozEmpty, gone:(n, slot)=>basket.nclear[n].has(slot), outs:()=>basket.nclear[0].size + basket.nclear[1].size, room:(n, slot, hid)=>{ if (basket.nclear[n].has(hid)) basket.out[n].set(slot, hid); },
      taken:n=>{ const N = catGet('outfits', n)?.named; return new Map(N ? [...namedPlan(n, N)].map(([s, k])=>[s, namedOf(n, k)?.name || '?']) : []); },
      bar:()=>{ refreshBar(); return false; },
      // 2026-12-12 (audit): how to wear the outfit in the game; "Wear it now" shown off with why, and that another look stays
      wearText, wearOff:n=>wearOffWhy(n, 'ostWear'), lookStays:lookStaysText, ownFirst:n=>CH?.ownFirst?.(n) || ''};
  }
  // "Wear it now" for the studio's pieces: the Clothing tab's own path (basket.pieces, canWearPiece), one piece per body slot
  async function studioWear(n, ids) {
    if (lookFor(n)) throw {detail:lookOffText(n)};   // 2026-12-10: no "Wear it now" for a character with another look (Characters)
    const v0 = draftVersion;
    await loadWardrobe(n);
    // 2026-12-11 review (page-logic-2): the wardrobe list came after the save changed (another save, PSN user or revision:
    // the basket was reset for it), so nothing of the old save's look goes into the new basket
    if (draftVersion !== v0) throw {detail:t('ostChanged')};
    if (blocked()) throw {detail:t('shcWait')};   // Prepare was pressed while the list loaded
    if (basket.drops[n].size) throw {detail:t('outfitNoMix')};
    const list = wardUi.data[wardKey(n)] || [], worn = basket.pieces[n], sel = wardUi.sel[n], last = basket.worn[n], before = [worn, sel, last].map(m=>[m, [...m]]);
    // 2026-12-11 (review): the pieces of the last "Wear it now" go out first, so two outfits never mix. Only its own: a body slot the
    // user changed since (the Clothes page) is his, and what he had set there before comes back. last: slot -> {i, was, tick: added by it}
    for (const [slot, x] of last) {
      if (worn.get(slot) !== x.i) continue;
      if (x.tick) sel.delete(x.i);
      const y = list.find(z=>z.i === x.was);
      if (y && (y.owned || sel.has(y.i))) worn.set(slot, y.i); else worn.delete(slot);
    }
    last.clear();
    let added = 0, story = 0, watch = 0;
    const on = [];   // 2026-12-11 review (save-safety-3): the ids that go on, so the studio can name the worn pieces that stay
    for (const id of ids) {
      const x = list.find(y=>y.item === id);
      if (!x) continue;
      // 2026-12-11 review (save-safety-1): a whole look never picks a story piece or a hideout watch (bulkOpen's 0.6.5 rule);
      // one the user ticked by hand in Clothing stays the user's own pick
      if (!x.owned && !wardUi.sel[n].has(x.i) && (x.story || x.watch)) { if (x.story) story++; else watch++; continue; }
      if (!canWearPiece(n, x)) continue;
      const tick = !x.owned && !sel.has(x.i), had = last.get(x.slot); if (tick) sel.add(x.i);
      last.set(x.slot, {i:x.i, was:had ? had.was : worn.get(x.slot), tick}); worn.set(x.slot, x.i); added++; on.push(id);
    }
    if (added) { basket.wear[n] = null; basket.wearMain[n] = false; }
    else for (const [m, old] of before) { m.clear(); for (const y of old) if (m === sel) m.add(y); else m.set(...y); }   // nothing of it can be worn: the last one stays on
    syncPicks(); return {added, story, watch, ids:on};
  }

  // ---- 2026-12-11 Share codes (Trial): ui/share.js draws it (Save Garage's SG1 and SG2 outfit codes, SGV1 and SGV2 car
  // codes), a category of its own; this is its window into the page. It writes nothing itself: a car goes into the phone list
  // basket the way a saved car look does (Car Studio's look 'x', then studioTick), so Prepare sends the phone change's pick
  // '<id>|x=<parts>'; an outfit goes into basket.oedit through the Outfit editor's own setter (oeSet) after its own check.
  function shareHost() {
    const vk = catKey('vehicles', 0), show = id => document.getElementById(id)?.scrollIntoView?.({block:'start', behavior:'auto'}), catOf = tab => CATS.find(c=>c.tabs?.includes(tab))?.id || edCat;
    return {MOCK, selected:()=>selected, who:WHO, esc, icon, button, t, tv, picBox, skeleton, blocked, render, toast, request, clsWord,
      find:sel=>root.querySelector(sel), copy:shareCopy, oedit:basket.oedit, oeState:()=>aux.oedit, oeLoad:loadOedit, slotName,
      freePlace:async n=>{ if (!hasOutfits()) return undefined; await loadCatalog('outfits', n); return window.OutfitsPage.freeSpot(outfitsHost(), n); },
      putOutfit:(n, s, next)=>{ if (hasOutfits()) return window.OutfitsPage.put(outfitsHost(), n, s, next); oeSet(n, s, next); return ''; },
      cars:myCars, loadCars:()=>loadCatalog('vehicles'), addCar:shareAddCar,
      carsState:()=>({data:vehCat(), loading:!!cat.loading[vk], error:cat.error[vk] || (!catOk() || !currentSlot() ? 'catalog_missing' : '')}),
      // the tab of its own: pictures and names as the other pages show them, the clipboard (read on a click only), the ways
      // to the tab, to the car list and to an outfit place in the Outfit editor
      rev:()=>draftVersion, lang:()=>lang, oeRetry:()=>{ aux.oedit = null; void loadOedit(); }, face, pieceName:k=>oeName(k, k.id), piecePic:(n, k)=>k.pic || sgPic(`${WHO_ID[n]}/${k.item}`) ? pieceArt(n, {pic:k.pic, item:k.item}) : '',
      carPic:(id, only)=>{ const x = (vehCat()?.items || []).find(x=>x.id === id); return only && !x?.pic ? '' : picBox('v', x || {cls:'other'}, '', ''); },   // only: nothing at all for a car with no picture
      carText:c=>({name:scName(c), sub:[c.app ? c.game || c.name : '', clsWord(minePic(c).cls || 'other'), placeOf(c) === 'garage' ? c.propName : ''].filter(Boolean).join(' · ')}),
      // a change picked here that the save does not have yet, so a code made now is without it: of a car (its record), of an
      // outfit place or of what the character has on (outfitWaits); picksGone: such changes are prepared, but which ones is forgotten
      carWaits:k=>studio.has('own:' + k) || !!upPick.get(k)?.size, picksGone:picksWarnOn, outfitWaits,
      readClip:async()=>navigator.clipboard.readText(),
      open:()=>{ edCat = 'share'; render(); show('ed-cats'); },
      goCars:()=>{ vehUi.side = 'mine'; edCat = catOf('vehicles'); unlockTab = 'vehicles'; render(); void loadCatalog('vehicles'); show('ecat-pane-' + edCat); },
      goOutfits:(n, slot)=>{ outfitsGo(n, slot); }, lib:selected === LIB ? t('ozLibNo') : '', openOutfit:r=>outfitsHost().openOutfit(r)};
  }
  // a small "Share" on an own car: its code made and copied, in a small window right there (2026-12-12: the tab does not open
  // any more; ui/share.js dialog). A saved outfit has its Share in My wardrobe
  const shareBtn = (cls, k) => window.ShareCodes && /^[0-9a-f]{8}$/.test(String(k || '')) ? `<button type="button" class="${cls}" data-action="shcShareCar" data-k="${k}" title="${esc(t('shcShareTitle'))}">${icon('share')}<span>${esc(t('shcShare'))}</span></button>` : '';
  // a shared car's pick '<id>|x=<parts>' into the phone list: '' when added, else why not (the checks carTile and studioTick
  // use). A list that takes no car for another reason than being full (no car out of a garage to put it beside, too many
  // items) says so in its own words, {text}: "full, remove a car" would be wrong there (a new save has no car at all)
  function shareAddCar(pick) {
    const m = /^([a-z0-9_]{1,64})\|x=((?:[0-9a-f]{8})+)$/.exec(String(pick || ''));
    if (!m) return 'bad';
    if (blocked()) return 'blocked';
    const c = (vehCat()?.items || []).find(x=>x.id === m[1]);
    if (!phoneOpen() || !vehCat()) return 'phone';
    if (!c) return 'notListed';
    if (basket.veh.has(c.id)) return studio.get(c.id)?.x === m[2] ? 'already' : 'picked';
    if (c.owned) return 'owned';
    if (c.locked || (isTrial(c) && !trialsOpen())) return 'locked';
    if (c.garage !== null && c.garage !== undefined && garageTicked(c.garage)) return 'garage';
    const st = phoneNow();
    if (st.left <= 0) return ['full','over','picks'].includes(st.why) ? 'full' : {text:phoneText(st)};
    if (studio.has(c.id) && !studio.get(c.id).x) return 'build';   // your own Car Studio build of this car stays
    const was = studio.get(c.id);
    studio.set(c.id, {x:m[2]}); studioTick(c);
    if (basket.veh.has(c.id)) return '';
    if (was) studio.set(c.id, was); else studio.delete(c.id);
    return 'phone';
  }
  // ---- 2026-12-11 Car parts codes (Trial): ui/share-parts.js. The parts of a code go into this car's own Car Studio
  // choices (studio: 'own:<record>' or '<id>'), beside the choices made there before. The Car Studio shows them and can
  // change them; Prepare sends them in the tune or the phone pick, as every choice made there.
  const partsHost = () => ({...shareHost(), setParts, openStudio:studioOpen, studioParts, closeStudio:()=>{ studioUi.id = ''; },
    studioNow:()=>{ const c = studioUi.id ? studioCar() : null; return c && {id:c.id, own:studioUi.own || '', at:studioUi.enter, pick:studioPick(stId(), studioUi.own || c.id)}; }});
  // own: the record of a car of the save, '' for a new car of model id. set: {r, l, m} as the engine's fit gives it. now: the
  // places where the code's part is on the car already (a choice waiting there is taken back). '' when done, 'same' when
  // nothing changed, else why not (the words: share-parts.js; {text}: the phone list's own words, when it takes no car for
  // another reason than being full)
  function setParts(own, id, set, now) {
    if (blocked()) return 'blocked';
    const c = vehById(id), key = own ? 'own:' + own : id, was = studio.get(key), on = !!own || basket.veh.has(id);
    if (!vehCat() || (!on && !phoneOpen())) return 'phone';
    if (!c?.studio) return 'notListed';
    if (own) { const row = myCars().find(x=>x.k === own); if (!row || !ownCopy(c, own)) return 'notListed'; if (repl.has(row.g) || scIsGone(row.g)) return 'leaves'; }
    if (was?.x) return 'shared';                  // a whole shared build goes to the engine alone
    if (!on) {
      if (c.owned) return 'owned';
      if (c.garage !== null && c.garage !== undefined && garageTicked(c.garage)) return 'garage';
      if (!rpCanIn(c) || isCrash(c)) return 'locked';
      const st = phoneNow();
      if (st.left <= 0) return ['full','over','picks'].includes(st.why) ? 'full' : {text:phoneText(st)};
    }
    const s = partsInto(c, was, set, now), before = studioPick(key);
    if (!s) return 'bad';
    if (Object.keys(s).length) studio.set(key, s); else studio.delete(key);
    if (on) { if (studioPick(key) === before) return 'same'; syncPicks(); return ''; }
    studioTick(c);
    if (basket.veh.has(id)) return '';
    if (was) studio.set(key, was); else studio.delete(key);
    return 'bad';
  }
  // the choices `was` of car c with the parts of a code in them (setParts' set and now); null: not parts of this car's lists
  function partsInto(c, was, set, now) {
    const s = {...was, m:{...was?.m}}, picks = Object.entries(set.m || {}), hex = x => /^[0-9a-f]{8}$/.test(String(x));
    if (![set.r, set.l].every(x=>!x || hex(x)) || !picks.every(([slot, x])=>hex(x) && Object.hasOwn(c.studio.mods || {}, slot))) return null;
    for (const slot of now) { if (slot === 'rims') delete s.r; else if (slot === 'livery') delete s.l; else delete s.m[slot]; }
    if (set.r) s.r = set.r;
    if (set.l) s.l = set.l;
    for (const [slot, x] of picks) { s.m[slot] = x; ceDrop(s, slot); }
    if (!Object.keys(s.m).length) delete s.m;
    return s;
  }
  // 2026-12-13: a code pasted in the Car Studio. Its parts become the choices of the car that is open there, as clicks on them
  // would (studioSet): a whole shared build goes, the car is not put on the list, sending stays as it was. false: nothing changed;
  // null: refused, the parts are not of this car's lists
  function studioParts(set, now) {
    const c = studioUi.id ? studioCar() : null, key = stId(), was = ownPick({...(studio.get(key) || {})});
    const s = c?.studio ? partsInto(c, was, set, now) : null, before = studioPick(key);
    if (!s) return null;
    if (Object.keys(s).length) studio.set(key, s); else studio.delete(key);
    return studioPick(key) !== before;
  }
  // the copy the other pages use (Inspect save's Copy as text): the clipboard, else a hidden text box
  async function shareCopy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      // the hidden box takes the keyboard for a moment: it goes back where it was (2026-12-12: else it was left on nothing, and
      // Escape no longer reached the window with a car's code)
      const back = document.activeElement, ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let done = false; try { done = document.execCommand('copy'); } finally { ta.remove(); back?.focus?.({preventScroll:true}); }
      if (!done) throw new Error('copy_failed');   // the caller then says it could not copy, never "copied"
    }
  }
  const shareZone = (where, on) => on && window.ShareCodes ? window.ShareCodes.zone(shareHost(), where) : '';

  // ---- Tattoos (the 0.3.x 'Outfits' tab): whole-outfit items at slotid_tattoo, named here as before -------------------------
  // The save keeps only a code for each: "Tattoo N" until named here; a name is kept on this PC (outfit_names.json).
  function outfitItems(n) { return (currentSlot()?.items || []).filter(i=>i.kind === 'outfit' && (n === undefined || i.inv === n)); }
  function outfitName(i) { const d = aux.tattoos?.data, o = Array.isArray(d?.offer) ? d.offer.find(x=>x.id === i.item) : null;   // 2026-12-14: its real name once the Tattoo editor has read the save
    return (state?.outfitNames || {})[i.item] || (o?.name ? ttLabel(o.name, o.style, o.id) : tv('tattooName',{n:Number(i.idx) + 1})); }
  async function saveOutfitName(item, name) {
    outfitUi.edit = '';
    if (MOCK) { state.outfitNames = {...(state.outfitNames || {}), [item]: name}; if (!name) delete state.outfitNames[item]; render(); return; }
    try { acceptState(await request('outfit_name',{item,name})); toast(name ? tv('tattooSaved',{name}) : t('tattooUnnamed')); }
    catch (error) { toast(error.detail || error.code || t('tattooNotSaved'),'error'); render(); }
  }
  // Trophy and challenge records ("platinum records"): copied set by set from the most complete saves the editor has.
  function recordItems() { return (currentSlot()?.items || []).filter(i=>i.kind === 'trophyset'); }
  function recordPicked(r) { return r.value < r.max && draft[itemKey(r)] === money(r.max); }
  // ---- 2026-12-10 Trophies by name (Trial; the owner: "what about trophies? we don't have them by name like that"):
  // engine/trophies.py through /api/trophies. One line per trophy: grade, name, what to do, progress, "Set to done" or Done.
  // "Set to done" asks first (a trophy cannot be taken back), one trophy at a time, and is never part of Max everything or
  // any "all" button. Prepare changes sends basket.trophies as /api/patch's 'trophies'. Layout from Save Garage by NotHGM,
  // GPL-3.0, modified.
  const trUi = {f:'all', spoil:false, open:false};
  const trCount = () => basket.trophies.size;
  const trBody = () => { trClash(); return trCount() ? [...basket.trophies] : null; };   // a map typed in its row: not with it
  const trAll = () => aux.trophies?.for === selected ? aux.trophies.data?.trophies || [] : [];
  // 2026-12-12 (the owner: "why they show not completed and i cant complete them?"): the save's own mark is not proof ("All
  // trophies & challenges" and Max everything copy all 54 marks, not the progress). Done is the engine's state, as in
  // trophies._finished: one the editor can set by its progress, the Platinum only with those 11 done too. Marked but not
  // done (trHalf) says so, and one the editor can set keeps its button; marked and unknown says only what the mark says.
  const trDone = x => x.state === 'done' && !x.blocked;
  const trHalf = x => x.given === true && !trDone(x) && x.state !== 'unknown';
  // The Goodtime State leaves one area covered, so it never goes with the whole map: the map turned on (its card, its row,
  // Max everything) takes the trophy out again and says why. render() checks it; the server would refuse the Prepare.
  const trMapOn = () => (currentSlot()?.items || []).some(i=>i.kind === 'fog' && parseAmount(draft[itemKey(i)]) > i.value);
  function trClash() {
    if (!basket.trophies.has('the_goodtime_state') || !trMapOn()) return;
    basket.trophies.delete('the_goodtime_state'); toast(t('trMapUnpick'),'error');
  }
  // the map card's note on a save that is open but for the area left for The Goodtime State (marked or not: trDone)
  const trMapNote = () => { const x = trAll().find(y=>y.id === 'the_goodtime_state'); return x?.state === 'ready' && x.place && !trDone(x) ? ' · ' + tv('trMapReady',{place:x.place}) : ''; };
  const trNum = (x, v) => x.unit === 'dollars' ? '$' + money(v) : x.unit === 'percent' ? pctText(v) : money(v);
  async function loadTrophies() {
    if (aux.trophies?.for === selected && (aux.trophies.loading || aux.trophies.data || aux.trophies.error)) return;
    const mine = aux.trophies = {loading:true, error:'', data:null, for:selected};
    await null;
    let got;
    try { got = {data:MOCK ? window.SaveDemo.trophies() : await request('trophies',{slot:mine.for}), error:''}; }
    catch (error) { got = {data:null, error:copy().errors[error.code] || error.detail || error.code || String(error)}; }
    if (aux.trophies !== mine) return;   // a newer read (another save, or this one read again) took its place: too late
    Object.assign(mine, got, {loading:false}); render();
  }
  function trPick(id) {
    const x = trAll().find(y=>y.id === id);
    if (!x || !x.settable || blocked()) return;
    if (basket.trophies.has(id)) basket.trophies.delete(id);
    else {
      if (['done','ready','unknown'].includes(x.state) || x.blocked) return;
      if (x.leaves && trMapOn()) { toast(copy().errors.trophy_map_open,'error'); return; }   // Reveal the map is on
      if (!window.confirm((trHalf(x) ? t('trAskGiven') + '\n\n' : '') + tv(x.leaves ? 'trAskMap' : 'trAsk',{name:x.name}))) return;   // marked: the PS5 may have it
      basket.trophies.add(id);
    }
    syncPicks(); render();
  }
  function trBar(x, on) {
    if (x.value === null || x.value === undefined || !x.of) return '';
    const v = on ? x.of - (x.leaves || 0) : Math.min(x.value, x.of), pct = Math.max(0, Math.min(100, 100 * v / x.of));
    return `<span class="tr-prog"><span class="tr-bar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></span><span class="tr-num">${on ? `${esc(trNum(x, x.value))} → ` : ''}<b>${esc(trNum(x, v))}</b> / ${esc(trNum(x, x.of))}</span></span>`;
  }
  function trLine(x) {
    const veil = x.hidden && !trUi.spoil, on = basket.trophies.has(x.id), done = trDone(x), half = trHalf(x), name = veil ? t('trHidden') : x.name;
    const grade = `<span class="tr-cup tr-${esc(x.grade)}" title="${esc(t('trG_' + x.grade))}"><span aria-hidden="true">${icon('star')}</span><span class="screen-reader">${esc(t('trG_' + x.grade))}</span></span>`;
    // the save's mark: marked but not done, a plain line that says so (trHalf); else what the mark says (done, or unknown)
    const have = half ? `<span class="tr-why tr-part">${icon('info')}${esc(t('trGivenPart'))}</span>` : x.given === true ? `<span class="tr-have">${icon('check')}${esc(t('trGiven'))}</span>` : '';
    const word = on ? t('trUndo') : t(x.leaves ? 'trSetMap' : 'trSet');
    const act = !x.settable ? ''
      : x.blocked ? '' : x.state === 'ready' ? `<span class="tr-done tr-ready">${icon('check')}${esc(t('trReady'))}</span>`
      : x.state === 'done' ? `<span class="tr-done">${icon('check')}${esc(t('trDone'))}</span>`
      : x.state === 'unknown' ? `<span class="tr-cant">${esc(t('trCant'))}</span>`
      : `<button type="button" class="tr-set${on ? ' on' : ''}" data-action="trSet" data-id="${esc(x.id)}" aria-pressed="${on}" aria-label="${esc(`${word}: ${x.name}`)}" ${blocked() ? 'disabled' : ''}>${on ? icon('undo') : icon('bolt')}<span>${esc(word)}</span></button>`;
    // The Goodtime State: what stays covered (an island group, or a region on land), said once, in place of its trSets line
    const cover = x.leaves ? tv(x.island === false ? 'trCoveredLand' : 'trCovered',{place:x.place,n:money(x.leaves)}) : '';
    const more = x.blocked ? `<span class="tr-why">${icon('lock')}${esc(t('trWhy_' + x.blocked))}</span>`
      : x.state === 'ready' ? (cover ? `<span class="tr-why">${icon('map')}${esc(cover)}</span>` : '')
      : x.settable && x.state !== 'done' ? `<span class="tr-more"><span>${esc(cover || t('trSets_' + x.id))}</span><span class="tr-proof tr-p-${esc(x.proof)}">${esc(t('trProof_' + x.proof) + (x.note ? ' ' + t('trNote_' + x.note) : '') + (half ? ' ' + t('trNote_given') : ''))}</span></span>`
      : !x.settable && !done ? `<span class="tr-why">${icon('lock')}${esc(t('trWhy_' + x.reason))}</span>` : '';
    return `<li class="tr-row${on ? ' on' : ''}${done ? ' done' : ''}${veil ? ' veil' : ''}${x.settable ? '' : ' game'}" data-trophy="${esc(x.id)}">${grade}<span class="tr-text"><span class="tr-name">${esc(name)}${x.settable && x.trial ? ` <em class="trial-chip">${esc(t('trialTag'))}</em>` : ''}</span><span class="tr-todo">${esc(veil ? t('trHiddenTodo') : x.todo)}</span>${veil ? '' : trBar(x, on)}${more}${have}</span>${act ? `<span class="tr-act">${act}</span>` : ''}</li>`;
  }
  function trophyList() {
    if (selected === LIB) return '';
    const a = aux.trophies, head = `<div class="tr-head"><span class="tr-cup tr-platinum" aria-hidden="true">${icon('star')}</span><div><h3>${esc(t('trTitle'))} <em class="trial-chip">${esc(t('trialTag'))}</em></h3><p>${esc(t('trIntro'))}</p></div></div>`;
    if (!a || a.for !== selected || a.loading) { if (edCat === 'trophies' && !a?.loading) void loadTrophies(); return `<section class="tr" id="trophy-list">${head}${skeleton(3)}</section>`; }
    if (a.error) return `<section class="tr" id="trophy-list">${head}<p class="tr-risk">${icon('alert')}<span>${esc(a.error)}</span></p>${button(t('retry'),'trRetry','small-btn')}</section>`;
    const all = trAll(), S = a.data.summary, fit = x => trUi.f === 'all' || (trUi.f === 'done') === trDone(x);
    const mine = all.filter(x=>x.settable), game = all.filter(x=>!x.settable), m = mine.filter(fit), g = game.filter(fit);
    const tile = (n, of, text, cls) => `<div class="tr-tile ${cls}"><b>${money(n)}<small> / ${money(of)}</small></b><span>${esc(text)}</span><span class="tr-bar" aria-hidden="true"><i style="width:${(100 * n / Math.max(1, of)).toFixed(1)}%"></i></span></div>`;
    const tiles = `<div class="tr-tiles">${tile(S.settableDone, S.settable, t('trSumMine'), 'mine')}${S.given === null ? '' : tile(S.given, S.total, t('trSumGiven'), 'given')}</div>`;
    const chip = id => `<button type="button" class="seg ${trUi.f === id ? 'on' : ''}" data-action="trFilter" data-f="${id}" aria-pressed="${trUi.f === id}">${esc(t('trF_' + id))} <small>${money(all.filter(x=>id === 'all' || (id === 'done') === trDone(x)).length)}</small></button>`;
    const tools = `<div class="tr-tools"><div class="segmented" role="group" aria-label="${esc(t('trTitle'))}">${['all','todo','done'].map(chip).join('')}</div><button type="button" class="tr-spoil${trUi.spoil ? ' on' : ''}" aria-pressed="${trUi.spoil}" data-action="trSpoil"><i aria-hidden="true"></i>${esc(t('trSpoil'))}</button></div>`;
    const none = `<p class="tr-none">${esc(t('trNone'))}</p>`;
    return `<section class="tr" id="trophy-list">${head}${tiles}<div class="tr-risk" role="note">${icon('alert')}<span><strong>${esc(t('trRiskT'))}</strong> ${esc(t('trRisk'))}</span></div>${tools}`
      + `<h4 class="tr-h">${esc(t('trMine'))}<small>${money(m.length)}</small></h4>${m.length ? `<ul class="tr-list">${m.map(trLine).join('')}</ul>` : none}`
      + `<button type="button" class="tr-fold" data-action="trFold" aria-expanded="${trUi.open}" aria-controls="tr-game"><span><b>${esc(t('trGame'))}</b><small>${esc(t('trGameD'))}</small></span><span class="tr-n">${money(g.length)}</span>${icon('chevron')}</button>`
      + (trUi.open ? `<div id="tr-game">${g.length ? `<ul class="tr-list">${g.map(trLine).join('')}</ul>` : none}</div>` : '') + `</section>`;
  }
  function trophiesTab() {
    const list = recordItems(); if (!list.length) return trophyList();
    const open = list.filter(r=>r.value < r.max && !recordPicked(r));
    const done = list.reduce((a,r)=>a + (recordPicked(r) ? r.max : (r.done ?? r.value)),0), total = list.reduce((a,r)=>a + (r.total || r.max),0);
    const row = r => { const on = recordPicked(r), full = r.value >= r.max, pct = Math.round(100 * (on ? r.max : (r.done ?? r.value)) / (r.total || r.max));
      return `<label class="record-pick ${on ? 'on' : ''} ${full ? 'owned' : ''}"><input type="checkbox" data-record="${esc(itemKey(r))}" aria-label="${esc((full ? 'Complete: ' : 'Complete this set: ') + r.name)}" ${full || on ? 'checked' : ''} ${full || blocked() ? 'disabled' : ''}><span class="record-text"><span class="gun-name">${esc(r.name)}</span><span class="record-bar"><i style="width:${pct}%"></i></span></span><span class="record-count">${r.done ?? r.value}${on ? ` → ${r.max}` : ''} / ${r.total || r.max}${(r.total || r.max) > r.max ? ' <small>(best available)</small>' : ''}</span></label>`; };
    return trophyList() + `<section class="group trophy-card"><div class="unlock-row"><h3 class="unlock-sub">${icon('star')}${esc(t('trRecords'))}</h3><span class="unlock-sum"><b>${done}</b> / ${total} records${list.some(recordPicked) ? ' after this' : ''}</span></div><div class="unlock-tools">${button(`Select all — Platinum (${open.length})`,'recordsAll','row-btn',blocked() || !open.length)}${button('Clear','recordsClear','row-btn',blocked() || !list.some(recordPicked))}</div><p class="muted small car-note">Copies each set from the most complete save the editor has (achievements, action awards, cheat unlocks and 8 challenge sets). Trophies are granted by the PS5, not the save: they may or may not pop. Load this save with Load Game, not Continue. Story, money and everything else stay as they are.</p><div class="record-list">${list.map(row).join('')}</div></section>`;
  }
  // ---- 2026-12-13 Tattoo editor (Trial; replaces the "Tattoo 1..17" list of 0.4.0): each character's tattoos by name,
  // taken off with ✕, and the ones that character's tattoo parlours sell, added by ticking. Save Garage's tattoos feature
  // (engine/sgx/tattoos.py, by NotHGM). Prepare changes sends basket.tatAdd / basket.tatOff as /api/patch's 'tattoos'.
  // By lm3dptfy (pull request 10). 2026-12-14: in the game a tattoo owned is a tattoo worn, but the old list wrote only the
  // owned half; those have a box of their own (ttIdle) with Put on, which adds the missing half.
  const TT_WHO = ['lucia', 'jason'], tatUi = {q:'', open:new Set()};   // whose list: outfitUi.who, the Tattoos switch since 0.4.0
  const ttCount = () => [0, 1].reduce((a,n)=>a + basket.tatAdd[n].size + basket.tatOff[n].size, 0);   // the tattoo set's rows count as changes of their own
  function ttBody() {
    const add = [], remove = [];
    [0, 1].forEach(n=>{ basket.tatAdd[n].forEach(item=>add.push({owner:TT_WHO[n],item})); basket.tatOff[n].forEach(item=>remove.push({owner:TT_WHO[n],item})); });
    return add.length || remove.length ? {...(add.length ? {add} : {}), ...(remove.length ? {remove} : {})} : null;
  }
  async function loadTattoos() {
    if (aux.tattoos?.loading || (aux.tattoos?.for === selected && (aux.tattoos.data || aux.tattoos.error))) return;
    if (MOCK) { aux.tattoos = {loading:false, error:'', for:selected, data:window.SaveDemo.tattoos()}; return; }
    aux.tattoos = {loading:true, error:'', data:null, for:selected};
    await null;
    try { aux.tattoos = {loading:false, error:'', for:selected, data:await request('tattoos',{slot:selected})}; }
    catch (error) { aux.tattoos = {loading:false, for:selected, data:null, error:error.detail || error.code || String(error)}; }
    render();
  }
  const ttLabel = (name, style, id) => `${name || tv('ttNoName',{id})}${style ? ` (${style})` : ''}`;
  function ttNames(data, n) {   // id -> label, for this character's offer and the tattoos it has that are not its to buy
    const c = data.characters[TT_WHO[n]], out = new Map();
    for (const o of data.offer) if (o.who === TT_WHO[n]) out.set(o.id, ttLabel(o.name, o.style, o.id));
    for (const [id, x] of Object.entries(c?.otherHave || {})) out.set(id, ttLabel(x.name, null, id));
    return out;
  }
  const ttEach = c => [...Object.entries(c?.have || {}), ...Object.entries(c?.otherHave || {})];
  const ttHas = c => ttEach(c).map(([id])=>id);                                   // owned, worn or both
  const ttWorn = c => ttEach(c).filter(([, x])=>x.worn).map(([id])=>id);
  const ttIdle = c => ttEach(c).filter(([, x])=>!x.worn).map(([id])=>id);         // owned, not worn
  const ttListOn = n => outfitItems(n).filter(i=>!i.value && draft[itemKey(i)] === '1');   // the tattoo set (FEATURES 'tattoos', Max everything) puts these on the same way
  const ttSel = n => new Set([...basket.tatAdd[n], ...ttListOn(n).map(i=>i.item)]);
  const ttAfter = n => ttWorn(aux.tattoos?.data?.characters?.[TT_WHO[n]]).filter(id=>!basket.tatOff[n].has(id)).length + ttSel(n).size;   // worn after this
  // HOW MANY AT ONCE (tattoos.py): said past the most tattoos, or kits, seen in a game save, unless this save holds more already
  function ttTooMany(n) {
    const d = aux.tattoos?.for === selected ? aux.tattoos.data : null, c = d?.characters?.[TT_WHO[n]]; if (!c || c.problem || !ttSel(n).size) return false;
    const has = ttWorn(c), kits = (c.lookKits || 0) + ttSel(n).size - has.filter(id=>basket.tatOff[n].has(id)).length;
    return ttAfter(n) > Math.max(d.seenMost || 17, has.length) || kits > Math.max(d.kitsMost || 60, c.lookKits || 0);
  }
  // 2026-12-14 the tattoo set never overloads a look (the engine's _list_tattoos_fit does the same): it stops at the most
  // tattoos, and kits, seen in a game save; one picked by name in the editor too is that pick, sent once. render() runs it.
  const ttCut = [false, false];
  function ttTrim() {
    const picks = [0, 1].map(ttListOn); if (!pack.on.has('tattoos')) ttCut[0] = ttCut[1] = false; if (picks[0].length + picks[1].length === 0) return;
    if (!selected || selected === LIB) return;                       // the engine fits it by itself there
    if (aux.tattoos?.for !== selected || !aux.tattoos.data) { void loadTattoos(); if (!aux.tattoos?.data) return; }
    const d = aux.tattoos.data; if (!d?.characters) return;
    for (const n of [0, 1]) { if (!picks[n].length) continue;
      const c = d.characters[TT_WHO[n]]; if (!c || c.problem) { for (const i of picks[n]) draft[itemKey(i)] = money(i.value); continue; }
      const worn = new Set(ttWorn(c)), mine = new Set([...basket.tatAdd[n]].filter(id=>!worn.has(id))), gone = [...worn].filter(id=>basket.tatOff[n].has(id)).length;
      let room = Math.min((d.seenMost || 17) - (worn.size - gone), (d.kitsMost || 60) - ((c.lookKits || 0) - gone)) - mine.size, cut = false;
      for (const i of picks[n]) { const twice = mine.has(i.item) || worn.has(i.item); if (!twice && room > 0) { room--; continue; } if (!twice) cut = true; draft[itemKey(i)] = money(i.value); }
      if (cut) ttCut[n] = true; }
  }
  function ttUnpick(n, id) {
    basket.tatAdd[n].delete(id);
    for (const i of ttListOn(n)) if (i.item === id) { draft[itemKey(i)] = money(i.value); pack.on.delete('tattoos'); }
  }
  // 2026-12-13: one drop-down per body part (Game8's placement, from the engine's tattoos.json; the game's files store none),
  // each card the tattoo's picture (via Game8.co) and name. Only an open drop-down draws its cards; a search opens those with a match.
  const TT_ZONES = ['head', 'torso', 'back', 'larm', 'rarm', 'lleg', 'rleg', 'legs', ''];
  // 2026-12-13 (the owner picked it from two layouts): a tattoo as the Characters page's card (styles.css .ch-card: a square
  // picture, the name, a line under it, the amber ring and tick when picked) with the Weapons page's tag (Owned / New / Taken
  // off) and a row button like its "Parts & finish" (Add / Remove / Undo). Game8's terms for its pictures: "via Game8.co" on
  // each picture (tt-credit; the owner's rule of no label on pictures is for the other sources) and a link to its tattoo page
  // where the pictures show (the editor's head). state: '' | 'add' (picked, or worn and new) | 'off' (worn, taken off)
  function ttBay(o, k, state, action, n, puton = false) {
    const full = ttLabel(o.name, o.style, o.id), worn = action === 'ttOff';
    const say = worn ? tv(state === 'off' ? 'ttKeep' : state === 'add' ? 'ttUnpick' : 'ttTakeOff',{name:full}) : tv(state === 'add' ? 'ttUnpick' : 'ttAddOne',{name:full});
    const word = worn ? (state === 'off' || state === 'add' ? t('ttBtnUndo') : t('ttBtnRemove')) : state === 'add' ? t('ttBtnUndo') : t('ttBtnAdd');
    const tag = state === 'add' ? `<span class="ch-tag tt-tag-new">${esc(t('ttNew'))}</span>` : state === 'off' ? `<span class="ch-tag tt-tag-off">${esc(t('ttGone'))}</span>` : puton ? `<span class="ch-tag tt-tag-idle">${esc(t('ttNotWorn'))}</span>` : worn ? `<span class="ch-tag">${esc(t('catOwned'))}</span>` : '';
    return `<div class="ch-card tt-ch${state ? ' on' : ''}${state === 'off' ? ' going' : ''}" style="--pc:${['#ff2e88','#2be4f0','#ffb547','#b46bff','#3df0b0','#ff5a4d'][k % 6]}">`
      + `<div class="ch-pic tt-ch-pic">${picBox('t', o)}${o.pic && o.credit ? `<span class="tt-credit">${esc(o.credit)}</span>` : ''}${tag}${state === 'add' ? `<span class="ch-tick">${icon('check')}</span>` : ''}</div>`
      + `<span class="ch-name">${esc(o.name || tv('ttNoName',{id:o.id}))}</span><span class="ch-mark">${esc([o.style, t('ttZ' + (TT_ZONES.includes(o.zone) ? o.zone : 'none'))].filter(Boolean).join(' · '))}</span>`
      + (puton ? `<button type="button" id="tt-o-${esc(o.id)}" class="row-btn tt-ch-btn tt-add" data-action="ttOn" data-id="${esc(o.id)}" aria-label="${esc(tv('ttPutOn',{name:full}))}" ${blocked() ? 'disabled' : ''}>${icon('plus')}${esc(t('ttBtnPut'))}</button>` : '')
      + `<button type="button" id="tt-${worn ? 'w' : 'a'}-${esc(o.id)}" class="row-btn tt-ch-btn${state ? '' : worn ? ' tt-rm' : ' tt-add'}" data-action="${action}" data-id="${esc(o.id)}" aria-pressed="${!!state}" aria-label="${esc(say)}" ${blocked() ? 'disabled' : ''}>${icon(state ? 'undo' : worn ? 'x' : 'plus')}${esc(word)}</button></div>`;
  }
  const ttGrid = html => `<div class="ch-grid tt-chs">${html}</div>`;
  function ttAddList(data, n) {
    const c = data.characters[TT_WHO[n]], has = new Set(ttHas(c)), q = tatUi.q.trim().toLowerCase(), sel = ttSel(n);
    const list = data.offer.filter(o=>o.who === TT_WHO[n] && !has.has(o.id) && (!q || ttLabel(o.name, o.style, o.id).toLowerCase().includes(q)));
    if (!list.length) return `<p class="muted small">${esc(t('ttNoMatch'))}</p>`;
    const card = (o, k) => ttBay(o, k, sel.has(o.id) ? 'add' : '', 'ttPick', n);
    return TT_ZONES.map(z=>{ const mine = list.filter(o=>(TT_ZONES.includes(o.zone) ? o.zone : '') === z); if (!mine.length) return '';
      const open = !!q || tatUi.open.has(z), picked = mine.filter(o=>sel.has(o.id)).length;
      return `<div class="tt-zone${open ? ' open' : ''}"><button type="button" class="tt-zone-h" data-action="ttZone" data-zone="${z}" aria-expanded="${open}"><span>${esc(t('ttZ' + (z || 'none')))}</span><small>${picked ? esc(tv('ttZonePicked',{n:picked})) + ' · ' : ''}${mine.length}</small>${icon('chevron')}</button>`
        + (open ? ttGrid(mine.map(card).join('')) : '') + `</div>`; }).join('');
  }
  const paintTattoos = () => { const box = document.getElementById('tt-add-box'), d = aux.tattoos?.data; if (box && d) box.innerHTML = ttAddList(d, outfitUi.who); else render(); };
  function outfitsTab() {
    if (!selected || selected === LIB || edCat !== 'tattoos') return '';   // read only when the Tattoos category is open, for a PS5 user's save
    const a = aux.tattoos, head = `<div class="pk-head">${icon('user')}<h3>${esc(t('ttTitle'))}</h3><em class="trial-chip">${esc(t('trialTag'))}</em><small class="muted">${esc(t('ttCredit'))} <button type="button" class="tt-src" data-action="openCredit" data-kind="t" data-id="game8">${esc(t('ttG8Link'))}${icon('share')}</button></small></div>`;
    if (!a || a.for !== selected || a.loading) { if (!a?.loading) void loadTattoos(); if (!aux.tattoos?.data) return `<section class="group tt" id="tattoos">${head}<p class="muted small">${esc(t('ttLoading'))}</p></section>`; }
    const d = aux.tattoos.data;
    if (aux.tattoos.error || !d?.characters || !Array.isArray(d.offer) || d.problem) return `<section class="group tt" id="tattoos">${head}<p class="muted small">${esc(aux.tattoos.error || t('ttCantRead'))}</p></section>`;
    const n = outfitUi.who, c = d.characters[TT_WHO[n]], names = ttNames(d, n), off = basket.tatOff[n], add = ttSel(n);
    const segs = [0, 1].map(w=>`<button type="button" class="seg ${w === n ? 'on' : ''}" data-action="outfitWho" data-who="${w}" aria-pressed="${w === n}">${face(w)}${esc(WHO[w])} <small>${ttAfter(w)}</small></button>`).join('');
    const top = `<div class="unlock-row"><div class="segmented" role="group" aria-label="${esc(t('whoLabel'))}">${segs}</div><span class="unlock-sum">${esc(tv('ttSum',{who:WHO[n],n:ttAfter(n)}))}</span></div>`;
    if (!c || c.problem) return `<section class="group tt" id="tattoos">${head}${top}<p class="muted small">${esc(t('ttCantRead'))}${c?.detail ? ` (${esc(c.detail)})` : ''}</p></section>`;
    // 2026-12-13: each tattoo worn as a card with its picture (via Game8.co, when tattoos.json has one) and Remove
    const byId = new Map(d.offer.map(o=>[o.id, o])), other = c.otherHave || {}, tatOf = id => byId.get(id) || {id, name:other[id]?.name || null, style:null, zone:null};
    const worn = (id, state, k) => ttBay(tatOf(id), k, state, 'ttOff', n).replace('class="ch-card', 'class="tt-chip ch-card');
    // 2026-12-14: owned, not worn (the old list wrote them so, or another look was put on): Put on adds the look, Remove takes it out of the save
    const idle = ttIdle(c).filter(id=>!add.has(id)), canOn = idle.filter(id=>c.have?.[id] && !off.has(id));
    const has = ttWorn(c), wearing = has.length || add.size ? ttGrid(has.map((id, k)=>worn(id, off.has(id) ? 'off' : '', k)).join('') + [...add].map((id, k)=>worn(id, 'add', has.length + k)).join(''))
      : `<p class="muted small">${esc(tv(idle.length ? 'ttNoneWorn' : 'ttNone',{who:WHO[n]}))}</p>`;
    const idleCard = (id, k) => ttBay(tatOf(id), k, off.has(id) ? 'off' : '', 'ttOff', n, !!c.have?.[id] && !off.has(id)).replace('class="ch-card', 'class="tt-idle ch-card');
    const idleBox = idle.length ? `<h4 class="tt-h">${esc(tv('ttIdle',{who:WHO[n]}))}</h4><p class="muted small car-note">${esc(t('ttIdleHow'))}</p><div class="unlock-tools">${button(tv('ttPutAll',{n:canOn.length}),'ttOnAll','row-btn',blocked() || !canOn.length)}</div>${ttGrid(idle.map(idleCard).join(''))}` : '';
    // 2026-12-14 a save already very full (the owner's Lucia: 7,168 things): said, not refused, as for the editor's other new things
    const rows = [...add].filter(id=>!c.have?.[id]?.owned).length, out = [...off].filter(id=>(c.have?.[id] || c.otherHave?.[id])?.owned).length;
    const holds = Number.isFinite(c.items) ? c.items + rows - out : 0, full = rows > 0 && holds > (d.itemsMost || Infinity);
    const note = text => `<div class="banner warn" role="note">${icon('alert')}<span>${esc(text)}</span></div>`;
    const look = CH?.pick(n) || rowOf('characters', n)?.now, otherLook = look != null && look !== 'own';   // 2026-12-14: the tattoos go on the look the character wears after this
    const warn = (ttTooMany(n) ? note(tv('ttMany',{most:d.seenMost || 17})) : '') + (ttCut[n] ? note(tv('ttSetMost',{who:WHO[n],most:d.seenMost || 17})) : '') + (otherLook ? note(tv('ttOtherLook',{who:WHO[n]})) : '') + (full ? note(tv('ttFull',{who:WHO[n],n:money(holds),most:money(d.itemsMost)})) : '');
    const tools = `<div class="unlock-tools">${button(t('catClear'),'ttClear','row-btn',blocked() || !(add.size + off.size))}</div>`;
    const search = `<div class="gf-search">${icon('search')}<input class="text-input" id="tt-search" type="search" placeholder="${esc(t('ttSearch'))}" aria-label="${esc(t('ttSearch'))}" autocomplete="off" spellcheck="false" value="${esc(tatUi.q)}"></div>`;
    return `<section class="group tt outfit-card" id="tattoos">${head}${top}${tools}<h4 class="tt-h">${esc(tv('ttWearing',{who:WHO[n]}))}</h4>${wearing}${warn}<p class="muted small car-note">${esc(t('ttHow'))}</p>${idleBox}`
      + `<h4 class="tt-h">${esc(tv('ttAdd',{who:WHO[n]}))}</h4>${search}<div id="tt-add-box">${ttAddList(d, n)}</div><div class="pk-foot"><small class="muted">${esc(t('ttTrial'))}</small></div></section>`;
  }
  // What this basket adds, per tab (the tab counts, and the panel's "Picked:" line).
  function pickedCounts() {
    const slot = currentSlot(), items = slot?.items || [], on = i => !i.value && draft[itemKey(i)] === '1';
    return {vehicles:items.filter(i=>i.kind === 'car' && on(i)).length + basket.veh.size,
      weapons:items.filter(i=>i.kind === 'gun' && on(i)).length + basket.guns[0].size + basket.guns[1].size,
      wardrobe:wardUi.sel[0].size + wardUi.sel[1].size + wardUi.custom[0].size + wardUi.custom[1].size,
      presets:[0, 1].reduce((a, n)=>a + basket.named[n].size + basket.nclear[n].size + basket.oedit[n].size, 0) + basket.presets[0].size + basket.presets[1].size + basket.wearMain.filter(Boolean).length + [0, 1].filter(n=>wearOnly(n) !== null).length + basket.pieces[0].size + basket.pieces[1].size + basket.drops[0].size + basket.drops[1].size,
      tattoos:[0, 1].reduce((a,n)=>a + ttSel(n).size + basket.tatOff[n].size, 0), trophies:recordItems().filter(recordPicked).length + trCount()};
  }
  // Unlocks panel: one place for everything a game-written save can give, in tabs. Every tab stays in the page (only the
  // open one shows), so switching is instant and nothing picked in a tab is lost.
  // 0.8.5: the catalog tabs this save has and each one's content, for the categories
  function unlockInfo(slot) {
    const cars = slot.items.filter(i=>i.kind === 'car'), guns = gunItems(), ward = [0, 1].map(wardItem).filter(Boolean);
    const phone = phoneOpen(), kits = catOk() && [0, 1].some(n=>kitRow(n)), presets = hasOutfits();
    const none = !cars.length && !phone && !guns.length && !kits && !ward.length && !outfitItems().length && !recordItems().length && !presets;
    const picked = pickedCounts();
    const tabs = none ? [] : [['vehicles','car',t('tabVehicles'),cars.length + (phone ? (vehCat()?.items || []).length : 0),cars.length || phone], ['weapons','weapon',t('tabWeapons'),guns.length,guns.length || kits],
      ['wardrobe','shirt',t('tabClothing'),ward.reduce((a,i)=>a + i.max,0) + [0,1].reduce((a,n)=>a + Math.max(0,(rowOf('garments', n)?.max || 0)),0),ward.length],
      ['presets','hanger',t('tabOutfits'),[0,1].reduce((a,n)=>a + Math.max(0,(rowOf('presets', n)?.max || 0) - (rowOf('presets', n)?.value || 0)),0),!!presets],
      ['tattoos','user',t('tabTattoos'),ttWorn(aux.tattoos?.data?.characters?.lucia).length + ttWorn(aux.tattoos?.data?.characters?.jason).length,!!selected && selected !== LIB], ['trophies','star',t('tabTrophies'),recordItems().length,recordItems().length || selected !== LIB]].filter(x=>x[4]);
    const body = id => id === 'vehicles' ? vehiclesTab(slot) : id === 'weapons' ? weaponsTab() : id === 'presets' ? (edCat === 'outfits' ? window.OutfitsPage.page(outfitsHost()) : '') : id === 'tattoos' ? outfitsTab() : id === 'trophies' ? trophiesTab() : clothesPage();
    return {tabs, picked, body, none};
  }
  // Prepare is held back while the phone picks pass the room (Garage copies ticked after them take room too).
  function catBlock() {
    if (!phoneOpen() || !vehCat()) return '';
    if (basket.veh.size && phoneNow().left < 0) return phoneText(phoneNow());
    const x = plateClash();              // one taken plate stops the whole Prepare in the engine (plate_taken): say it here, with the car
    return x ? tv('stPlateClash',x) : '';
  }
  function changeCount() { return getChanges().filter(i=>i.newValue !== null && (i.newValue !== i.value || keepsRow(i))).length + tunePicks().length + replOut('phone').length + oeCount() + pkCount() + ttCount() + cxCount() + trCount(); }
  function countText(n) { return n ? `${n} ${n === 1 ? 'change' : 'changes'} ready` : 'No changes yet'; }
  // the stat bar's fill (0..1) for an amount: the draft's when it is a number, else what the save holds; null: no bar
  const meterNow = new Map();
  function meterFrac(item, v) {
    const top = rowMaxValue(item);
    if (!(top > 0) || ['bank','cash','savings','other'].includes(item.kind)) return null;
    const x = v === null || v === undefined ? item.value : Math.min(v, item.max ?? v);
    return Math.min(1, Math.max(0, x / top));
  }
  // after a redraw: every bar drawn at its old fill moves to its new one (the CSS transition does the motion)
  function animateMeters() {
    for (const m of root.querySelectorAll('.meter[data-to]')) {
      if (!m.style?.setProperty || m.style.getPropertyValue('--v') === m.dataset.to) continue;
      if (typeof getComputedStyle === 'function') void getComputedStyle(m).getPropertyValue('--v');     // the old fill is the start of the transition
      m.style.setProperty('--v', m.dataset.to);
    }
  }
  function moneyRow(item,index) {
    const name = itemName(item);
    const key = itemKey(item), label = `${name} · ${t('character')} ${Number(item.inv)+1}`, v = parseAmount(draft[key]);
    const changed = v !== null && Math.min(v, item.max ?? v) !== item.value, top = rowMaxValue(item);
    const tools = `<span class="row-tools">${top !== null ? button('Max','rowMax','row-btn',blocked(),`data-key="${esc(key)}" title="Set to ${money(top)}"`) : ''}${button('↺','rowReset','row-btn icon-btn',blocked() || !changed,`data-key="${esc(key)}" title="Back to ${money(item.value)}" aria-label="Reset ${esc(label)}"`)}</span>`;
    // a GTA-style stat bar under the name (decorative): how full this stat is in the save now; money has none
    // 2026-12-04 (owner's ask): the bar follows the new amount, filling up or running down smoothly (animateMeters)
    const to = meterFrac(item, v), from = meterNow.has(key) ? meterNow.get(key) : to;
    if (to !== null) meterNow.set(key, to);
    const meter = to !== null ? `<i class="meter${to >= 1 ? ' full' : ''}${to > from ? ' up' : to < from ? ' down' : ''}" aria-hidden="true" data-meter="${esc(key)}" data-to="${to.toFixed(3)}" style="--v:${from.toFixed(3)}"></i>` : '';
    return `<div class="money-row ${changed ? 'changed' : ''}"><label class="money-label" for="amount-${index}">${statFace(item) || `<span class="money-icon" aria-hidden="true">${icon(KIND_ICON[item.kind] || 'money')}</span>`}<span>${esc(name)}<small>${item.kind === 'wardrobe' ? `${money(item.max)} items in all` : item.kind === 'ammotypes' ? `${money(item.max)} ammo types in all` : item.kind === 'fog' ? `${money(item.max)} regions in all` : item.kind === 'collect' ? `${money(item.max)} can be found${Number(item.held) > 0 ? ` here, ${money(item.held)} more are left for the game` : ''} (the game lists 1,609; one is listed twice)` : item.kind === 'health' ? `Up to ${money(item.max)}. The game saves health only for the character you saved as${WHO[item.inv] ? ` (${WHO[item.inv]})` : ''}. The other's max health is in Max skills.` :   // 2026-12-05 owner: "i dont see Jason health"
       item.kind === 'armour' ? 'Full vest 150' : item.kind === 'focus' ? 'Full meter 100' : item.kind === 'relationship' ? `${esc(REL_LEVELS[item.level] || '')} now · Hot Together at 90${item.max < 100 ? ` · story allows ${money(item.max)} yet` : ''}` : item.kind === 'bank' || item.kind === 'savings' ? esc(t('sharedAcc')) : (WHO[item.inv] ? esc(WHO[item.inv]) : `${esc(t('character'))} ${Number(item.inv)+1}`)}${item.kind === 'other' ? ' · #'+esc(item.idx) : ''}</small>${meter}</span></label><span class="current mono">${money(item.value)}</span><span class="arrow" aria-hidden="true">→</span><input class="money-input" id="amount-${index}" data-money="${esc(key)}" value="${esc(draft[key])}" inputmode="numeric" autocomplete="off" aria-label="${esc(label+' · '+t('target'))}" aria-describedby="amount-error cap-note" aria-invalid="${v === null}" ${blocked() ? 'disabled' : ''}>${tools}</div>`;
  }
  function reviewItems() {
    const changes = getChanges().filter(i=>i.newValue !== null && (i.newValue !== i.value || keepsRow(i) || (i.kind === 'phonecars' && basket.veh.size > 0)));   // a phone swap keeps the count
    // the cars already owned that the Car Studio changes (each a trial)
    const tunedCars = (vehCat()?.items || []).flatMap(c=>(c.own || []).filter(x=>studio.has('own:' + x.k) && tunePicks().some(t=>t.startsWith(x.k + '|'))).map(x=>[c, x]));
    const tl = tunedCars.map(([c, x])=>`<li><span>${esc(c.name)} <small>· ${esc(x.plate || '')} · ${esc(studioSummary(c, 'own:' + x.k).join(', '))} <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>Change</b></span></li>`).join('');
    const li = (label, detail, value) => `<li><span>${esc(label)}${detail ? ` <small>· ${detail}</small>` : ''}</span><span class="mono"><b>${esc(value)}</b></span></li>`;
    const names = list => list.slice(0, 3).map(([name, trial])=>esc(name) + (trial ? ` <span class="trial">${esc(t('reviewTrial'))}</span>` : '')).join(', ') + (list.length > 3 ? ' …' : '');
    // weapons per character: today's 'gun' ticks and the weapons built from their stock kit (0.4.0 gunkits)
    const guns = [0, 1].map(n=>{
      const builtRows = new Set([...basket.guns[n]].filter(([,p])=>p.add).map(([id])=>gunOf(n, id)?.gun).filter(Boolean));   // the engine skips their 'gun' tick
      const rows = changes.filter(i=>i.kind === 'gun' && i.inv === n && !builtRows.has(itemKey(i))), built = [...basket.guns[n]].filter(([,p])=>p.add);
      if (!rows.length && !built.length) return '';
      const kitText = (g, p) => [finishOf(g, p.finish)?.name ? finishOf(g, p.finish).name + (p.wear ? ' ' + t('reviewWorn') : '') : '', p.finishes?.length ? tv('gunVariantsTag',{n:p.finishes.length}) : '', partsSet(p) ? tv('gunKitSet',{n:partsSet(p)}) : ''].filter(Boolean).join(', ');
      const list = [...built.map(([id,p])=>{ const g = gunOf(n, id) || {name:id}, x = kitText(g, p); return [g.name + (x ? ` (${x})` : ''), gunTrial(g, p)]; }), ...rows.map(i=>[i.name, false])];
      return `<li><span>${esc(tv('reviewGuns',{who:WHO[n] || 'character ' + (n + 1)}))} <small>· ${names(list)}</small></span><span class="mono"><b>+${list.length}</b></span></li>`;
    }).join('');
    const kits = [0, 1].map(n=>{   // a finish for a weapon the character has is no new weapon
      const list = [...basket.guns[n]].filter(([,p])=>!p.add).map(([id,p])=>{ const g = gunOf(n, id) || {name:id}, f = finishOf(g, p.finish); return [`${g.name}: ${f?.name || (p.finishes?.length ? tv('gunVariantsTag',{n:p.finishes.length}) : '')}${p.wear ? ' ' + t('reviewWorn') : ''}`, gunTrial(g, p)]; });
      return list.length ? li(tv('reviewKits',{who:WHO[n]}), names(list), '+' + list.length) : '';
    }).join('');
    const cars = carItems();
    let lines = changes.filter(i=>i.kind !== 'gun' && i.kind !== 'gunkits').map(i=>i.kind === 'car'
      ? `<li><span>${esc(carName(i))} <small>· Lucia’s garage</small></span><span class="mono"><b>Add</b></span></li>`
      : i.kind === 'phonecars' ? (() => { const c = vehCat()?.items || [], list = [...basket.veh].map(id=>{ const x = c.find(v=>v.id === id), b = x ? studioSummary(x) : []; return [(x?.name || id) + (b.length ? ` (${b.join(', ')})` : ''), !!x && carTrial(x)]; }), g = cars.filter(x=>!x.value && draft[itemKey(x)] === '1').length;
          return li(t('reviewVehicles'), names(list) + (g ? ` <small>(${esc(tv('vehGarageTicked',{n:g}))})</small>` : ''), '+' + list.length); })()
      : i.kind === 'presets' ? (() => { const list = [...basket.presets[i.inv], ...(wearOnly(i.inv) !== null ? [wearOnly(i.inv)] : [])].map(k=>{ const p = presetOf(i.inv, k); return [(p ? presetName(catGet('outfits', i.inv), p) : tv('outfitUnnamed',{n:k})) + (basket.wear[i.inv] === k ? ' ' + t('reviewWorn') : ''), !!p?.trial]; })
          .concat([...basket.pieces[i.inv].values()].map(k=>{ const x = pieceOf(i.inv, k); return [(x ? (x.game ? String(x.game) : [x.name, pieceText(x)].filter(Boolean).join(' · ')) : String(k)) + ' ' + t('reviewWorn'), true]; }));
          const L = catGet('outfits', i.inv), gone = dropsOf(i.inv, L).filter(p=>basket.drops[i.inv].has(p.slot)).map(p=>[presetName(L, p), true]);
          return (list.length ? li(tv('reviewPresets',{who:WHO[i.inv]}), names(list), '+' + list.length) : '') + (gone.length ? li(tv('reviewDropped',{who:WHO[i.inv]}), names(gone), '−' + gone.length) : ''); })()
      : i.kind === 'named' ? (() => { const N = catGet('outfits', i.inv)?.named, add = [...basket.named[i.inv]].map(k=>{ const x = namedOf(i.inv, k); return [x ? namedName(x) + (x.blocked?.allow ? ` · ${t('ozAnywayTag')}` : '') : 'Outfit ' + k, true, !!x?.blocked?.allow]; }).sort((a, b)=>b[2] - a[2]),   // 2026-12-12: "Add anyway" ones first, so names() (3) always shows their words
          gone = (N?.slots || []).filter(s=>basket.nclear[i.inv].has(s.slot)).map(s=>[s.hidden ? t('ozHidden') : `${placeNo(N, s)}. ${s.name || 'Saved outfit'}`, true]);
          return (add.length ? li(`${WHO[i.inv]}’s outfit list in the game`, names(add), '+' + add.length) : '') + (gone.length ? li(`${WHO[i.inv]}’s outfit list: removed`, names(gone), '−' + gone.length) : ''); })()
      : i.kind === 'outfitwear' ? li(tv('reviewWearMain',{who:WHO[i.inv]}), '', '✓')
      : i.kind === 'garments' ? (() => { const list = wardUi.data[wardKey(i.inv)] || [], picks = wardExtras(i.inv), codes = wardUi.custom[i.inv].size, trials = picks.filter(k=>list.find(x=>x.i === k)?.trial).length + codes;
          return li(tv('reviewGarments',{who:WHO[i.inv]}) + (codes ? ` · ${codes} by code` : ''), trials ? `<span class="trial">${esc(t('reviewTrial'))} ×${trials}</span>` : '', '+' + (picks.length + codes)); })()
      : i.kind === 'wardrobe' ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> items</span></li>`
      : i.kind === 'ammotypes' ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> types</span></li>`
      : i.kind === 'fog' ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> regions</span></li>`
      : i.kind === 'profile' ? `<li><span>Criminal profile: Professional <small>· ${esc(WHO[i.inv] || 'Character ' + (i.inv + 1))} · trial</small></span><span class="mono">${esc(Number(i.profile).toFixed(1))} → <b>100</b></span></li>`
      : i.kind === 'rellock' ? `<li><span>Locked relationship: Hot Together <small>· trial</small></span><span class="mono">${money(i.rel)} → <b>100</b> Hot Together</span></li>`
      : i.kind === 'properties' ? `<li><span>Garages & properties <small>· ${esc((i.garages || []).filter(g=>propPick.has(g.id)).map(g=>g.name).join(', '))} · trial</small></span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> garages</span></li>`
      : i.kind === 'upgrades' ? `<li><span>Car upgrades <small>· ${esc((i.cars || []).filter(c=>upPick.get(c.key)?.size).map(c=>`${c.name} (${UP_ORDER.filter(u=>upPick.get(c.key).has(u)).map(u=>UP_NAME[u]).join(', ')})`).join(', '))} · trial</small></span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> upgrades</span></li>`
      : i.kind === 'variants' ? `<li><span>Weapon variants + clothes shown in game <small>· trial${otherHidingSaves().length ? ` · + ${otherHidingSaves().length} other save${otherHidingSaves().length === 1 ? '' : 's'} of this account` : ''}</small></span><span class="mono">${money((i.hidden || 0) + (i.clothes || 0))} hidden → <b>0</b></span></li>`
      : i.kind === 'tracker' ? `<li><span>Remove car trackers <small>· ${i.fixable ? `${money(i.fixable)} car${i.fixable === 1 ? '' : 's'}` : 'unlock'} · trial</small></span><span class="mono">${i.fixable ? `${money(i.fixable)} → <b>0</b>` : 'off → <b>on</b>'}</span></li>`
      : i.kind === 'gangops' ? `<li><span>Gang operations cleared <small>· trial</small></span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> / 39</span></li>`
      // 2026-12-10 Exploration pack (Trial, Whiteshark's contribution): one line each
      : i.kind === 'uniquecars' ? `<li><span>Unique cars discovered <small>· trial</small></span><span class="mono">${money(i.have || 0)} → <b>${money(i.all || 0)}</b></span></li>`
      : i.kind === 'stunts' ? `<li><span>All stunts completed <small>· trial</small></span><span class="mono">${money(i.have || 0)} → <b>${money(i.all || 0)}</b></span></li>`
      : i.kind === 'waink' ? `<li><span>WAiNK scans + map <small>· trial</small></span><span class="mono">${money(i.have || 0)} → <b>${money(i.all || 0)}</b></span></li>`
      : i.kind === 'activities' ? `<li><span>Races, ranges & drones <small>· trial</small></span><span class="mono"><b>completed</b></span></li>`
      : i.kind === 'fishing' ? `<li><span>Fishing log <small>· trial</small></span><span class="mono">${money(i.have || 0)} → <b>${money(i.all || 0)}</b></span></li>`
      : i.kind === 'explore' ? `<li><span>Explore everything <small>· trial</small></span><span class="mono"><b>all of the above</b></span></li>`
      : i.kind === 'characters' ? CH?.review(i.inv) || ''   // 2026-12-11 Characters (Trial)
      : i.kind === 'record' ? `<li><span>Death & arrest stats <small>· ${money(i.deaths || 0)} deaths, ${money(i.arrests || 0)} arrests</small></span><span class="mono"><b>Clear</b></span></li>`
      : i.kind === 'clean' ? `<li><span>Scars & grime <small>· both characters</small></span><span class="mono"><b>Remove</b></span></li>`
      : i.kind === 'collect' ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> found</span></li>`
      : i.kind === 'phonefix' ? `<li><span>Move added cars into Scooter Bros <small>· ${money(i.cars || 0)} ${i.cars === 1 ? 'car' : 'cars'} from the hidden list <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>Move</b></span></li>`
      : i.kind === 'garagemove' ? `<li><span>${gmoves.size ? 'Garage planner' : 'Cars taken out of your save'} <small>· ${[gmoves.size ? `${gmoves.size} moved` : '', gpGone.size + scGone.size ? `${gpGone.size + scGone.size} removed` : ''].filter(Boolean).join(' · ')} <span class="trial">${esc(t('reviewTrial'))}</span><br>${gpReview()}</small></span><span class="mono"><b>${gmoves.size ? 'Move' : 'Remove'}</b></span></li>`
      : i.kind === 'carfix' ? `<li><span>Garage info for added cars <small>· ${money(i.cars || 0)} ${i.cars === 1 ? 'car' : 'cars'} Scooter Bros can deliver again</small></span><span class="mono"><b>Repair</b></span></li>`
      : i.kind === 'relationship' ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b> ${esc(REL_LEVELS[Math.max(i.level || 0, relLevel(i.newValue))])}</span></li>`
      : ['health','armour','focus'].includes(i.kind) ? `<li><span>${esc(i.name)}</span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b></span></li>`
      : i.kind === 'outfit' ? `<li><span>${esc(itemName(i))} <small>· <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>+1</b></span></li>`   // 2026-12-14 the tattoo set writes as the Tattoo editor does: Trial
      : window.MoneyPage.mine(i) ? window.MoneyPage.review(moneyHost(), i)
      : `<li><span>${esc(itemName(i))} <small>· ${esc(t('character'))} ${Number(i.inv)+1}</small></span><span class="mono">${money(i.value)} → <b>${money(i.newValue)}</b></span></li>`).join('') + guns + kits;
    const rl = [...repl].map(([g, x])=>{ const c = mineOf(g), to = x.way === 'phone' ? (vehCat()?.items || []).find(v=>v.id === x.id)?.name : carName(carItems().find(v=>itemKey(v) === x.key) || {name:''});
      return c ? `<li><span>Replace ${esc(c.name)} <small>· ${esc([c.plate, placeWord(c)].filter(Boolean).join(' · '))} → ${esc(to || '?')}${x.way === 'garage' ? ' (garage)' : ''} <span class="trial">${esc(t('reviewTrial'))}</span></small>${rpStrip(g)}</span><span class="mono"><b>Swap</b></span></li>` : ''; }).join('');
    // 2026-12-08 Pocket items (Trial): what each character's pocket gets
    const pk = [0, 1].map(n=>{ const c = (aux.pocket?.data?.characters || [])[n]; const list = [...basket.pocket[n]].map(id=>c?.consumables.find(x=>x.id === id)).filter(Boolean);
      return list.length ? `<li><span>Pocket items for ${esc(WHO[n])} <small>· ${list.map(x=>`${esc(x.label)} ${x.value} → ${x.max}`).join(', ')} <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>+${list.length}</b></span></li>` : ''; }).join('');
    // 2026-12-10 trophies by name (Trial): one line per trophy whose progress is set
    const tr = [...basket.trophies].map(id=>trAll().find(x=>x.id === id)).filter(Boolean).map(x=>`<li><span>${esc(tv('trReview',{name:x.name}))} <small>· <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono">${esc(trNum(x, x.value || 0))} → <b>${esc(trNum(x, x.of - (x.leaves || 0)))}</b></span></li>`).join('');
    // 2026-12-11 Outfit editor and Outfit studio (Trial): the outfit places that change were counted and sent, but had no line here
    const oe = [0, 1].map(n=>basket.oedit[n].size ? `<li><span>Outfit editor for ${esc(WHO[n])} <small>· ${basket.oedit[n].size === 1 ? '1 outfit place' : basket.oedit[n].size + ' outfit places'} <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>${basket.oedit[n].size}</b></span></li>` : '').join('');
    // 2026-12-12 (audit): a new outfit in the wardrobe is not worn when the save loads; how to wear it, with its place
    const wl = [0, 1].map(n=>{ const p = wearPlaces(n); return p ? wearLine(n, p, 'li', 'basket-wear') : ''; }).join('');
    // 2026-12-13 Tattoo editor (Trial): the tattoos added and taken off, per character
    const tt = [0, 1].map(n=>{ const d = aux.tattoos?.data, a = basket.tatAdd[n], o = basket.tatOff[n]; if (!d?.characters || !Array.isArray(d.offer) || !(a.size + o.size)) return ''; const names = ttNames(d, n), nm = id=>esc(names.get(id) || id);
      return `<li><span>${esc(tv('ttReview',{who:WHO[n]}))} <small>· ${[...a].map(id=>'+ ' + nm(id)).concat([...o].map(id=>'− ' + nm(id))).join(', ')} <span class="trial">${esc(t('reviewTrial'))}</span></small></span><span class="mono"><b>${[a.size ? '+' + a.size : '', o.size ? '−' + o.size : ''].filter(Boolean).join(' ')}</b></span></li>`; }).join('')
      // 2026-12-14: what the Tattoo editor warns of, for both characters, also here
      + (selected !== LIB && aux.tattoos?.for === selected && aux.tattoos.data ? [0, 1].map(n=>[ttTooMany(n) && tv('ttMany',{most:aux.tattoos.data.seenMost || 17}), ttCut[n] && tv('ttSetMost',{who:WHO[n],most:aux.tattoos.data.seenMost || 17})].filter(Boolean).map(x=>`<li class="basket-items tt-warn"><span>${esc(WHO[n])}: ${esc(x)}</span></li>`).join('')).join('') : '');
    lines += oe + wl + pk + tt + tr;
    if (cxCount()) lines += CX.review();   // 2026-12-10 Completion (Trial)
    if (!lines && !tl && !rl) return '';
    // the Items the new kinds add per character, when the engine says how many the save holds (Lucia: the phone object)
    const st = vehCat() ? phoneNow() : null, add = itemsAdd(0);
    const items = st?.known && add ? `<li class="basket-items">${esc(tv('itemsLine',{who:WHO[0],now:money(st.itemsNow),add:money(add),max:money(st.most)}))}${st.itemsNow + add > st.most ? ' ' + esc(tv('itemsOver',{max:money(st.most)})) : ''}</li>` : '';
    const trials = [...basket.veh].filter(id=>{ const x = (vehCat()?.items || []).find(v=>v.id === id); return x && carTrial(x); }).length
      + [0, 1].reduce((a,n)=>a + [...basket.guns[n]].filter(([id,p])=>gunTrial(gunOf(n, id) || {}, p)).length + [...basket.presets[n]].filter(k=>presetOf(n, k)?.trial).length + basket.pieces[n].size + basket.drops[n].size + basket.named[n].size + basket.nclear[n].size + wardExtras(n).filter(k=>(wardUi.data[wardKey(n)] || []).find(x=>x.i === k)?.trial).length, 0);
    const test = testOn() && pol()?.testMode?.available === true ? `<li class="basket-test">${icon('flask')}<span>${esc(t('reviewTest'))}</span></li>` : '';   // only with a Test mode switch (none while trials are always open)
    const newTrials = oeCount() + pkCount() + ttCount() + ttListOn(0).length + ttListOn(1).length + trCount() + cxCount() + chCount() + window.MoneyPage.trials(moneyHost());   // 2026-12-11: the Outfit editor, pocket items, trophies by name, Completion and Characters picks, and the Money page's Trial rows are Trial picks too
    return test + lines + rl + tl + items + (trials + tunedCars.length + repl.size + newTrials ? `<li class="basket-trial">${icon('alert')}<span>${esc(tv('trialPicked',{n:trials + tunedCars.length + repl.size + newTrials}))}</span></li>` : '');
  }

  function libHead(slot) {
    const l = slot.library || {}, from = `${l.user || 'Unknown'} · ${l.subtitle || l.file || ''}`;
    const saved = !l.saved ? '' : l.overwritten
      ? `<div class="banner info" role="status">${icon('check')}<span><strong>Saved over “${esc(l.savedName)}”${l.overwritten > 1 ? ` (all ${l.overwritten} copies on this PC)` : ''}.</strong> Save Swap now uses the edited version. The old version is backed up in <span class="mono">${esc(l.backup || '')}</span>.</span>${state?.hasSession ? button('Go to Save Swap','libSwap','small-btn') : ''}</div>`
      : `<div class="banner info" role="status">${icon('check')}<span><strong>Saved as a new copy, “${esc(l.savedName)}”.</strong> It is in the Save Swap list under “${esc(l.savedName)}”; the save you started from is unchanged. You are now editing the new copy.</span>${state?.hasSession ? button('Go to Save Swap','libSwap','small-btn') : ''}</div>`;
    return `<header class="card-head"><div class="eyebrow">Tools · owner build</div><h1 id="screen-title" tabindex="-1">Edit a library save</h1><p>Editing a copy of <strong>${esc(from)}</strong>. <strong>Save</strong> writes your edits over this save (a backup of the old version is kept); <strong>Save as new copy</strong> keeps it and adds a new one. Only tested (released) items can be added here, never trials; only the tattoo set (Trial) can.</p></header>${saved}<div class="card-body lib-bar"><label class="field">Name for a new copy <input id="lib-name" type="text" maxlength="60" placeholder="${esc('Edited ' + (slot.subtitle || 'save'))}"></label>${button('Close this save','libClose','ghost small-btn',blocked())}</div>`;
  }
  function libEditView() {
    if (state?.libedit) return editView();
    const sw = aux.swap || {}, items = sw.data?.items || [];
    if (libWant && items.some(i=>i.user === libWant)) { libPick = items.find(i=>i.user === libWant).id; libUser = libWant; libHidden = false; libWant = ''; }   // a folder just added: its saves
    if (!items.some(i=>i.id === libPick)) libPick = items[0]?.id || '';
    const folderRow = `<form class="swap-folder" id="swap-folder-form"><label class="swap-folder-label" for="swap-folder">${icon('folder')}<span><b>Add saves from a folder</b><small>A folder, ZIP or file anywhere on this PC (Desktop, Downloads …): PS5 save images (sdimg_SAVEDATASARC0000 …) are unlocked through GarlicSaves, decrypted saves (memory.dat, SARC0000 …) are used as they are. They join the list below as “Folder: …” and get picked.</small></span></label><div class="swap-folder-row"><input class="text-input mono" id="swap-folder" name="swap-folder" placeholder="Paste a folder path, or press Browse" autocomplete="off" spellcheck="false" value="${esc(swap.folder)}" ${blocked() ? 'disabled' : ''}>${browseButtons()}<button class="btn small-btn" type="submit" ${blocked() || !swap.folder.trim() ? 'disabled' : ''}>Add</button></div></form>`;
    // Organised (owner's ask 2026-12-02): one user at a time (chips, like Save Swap), only the newest copy of each save
    // (every download keeps copies, so the same save repeats), and Hide for saves he does not need. Hide only writes a
    // list of ids (libedit_hidden.json): no file is deleted, and Save Swap still lists everything.
    const hiddenIds = new Set(state?.libeditHidden || []), who = i => i.user || 'Unknown user';
    const pool = items.filter(i=>libHidden ? hiddenIds.has(i.id) : !hiddenIds.has(i.id));
    const users = [...new Set(pool.map(who))];
    if (libWant && users.includes(libWant)) libUser = libWant;
    if (!users.includes(libUser)) libUser = users.includes(who(items.find(i=>i.id === libPick) || {})) ? who(items.find(i=>i.id === libPick)) : users[0] || '';
    const seen = new Set(), all = pool.filter(i=>who(i) === libUser).sort((a,b)=>saveT(b) - saveT(a));   // 2026-12-12: newest in the game's Load menu first
    const newest = all.filter(i=>{ const k = (i.subtitle || '') + '|' + i.file; if (seen.has(k)) return false; seen.add(k); return true; });
    const shown = libAll || libHidden ? all : newest, older = all.length - newest.length;
    if (!shown.some(i=>i.id === libPick)) libPick = shown[0]?.id || '';
    const count = u => { const k = new Set(); return pool.filter(i=>who(i) === u && (libAll || libHidden || (!k.has((i.subtitle || '') + '|' + i.file) && k.add((i.subtitle || '') + '|' + i.file)))).length; };
    // Folders (saves added from a folder: user "Folder: <name>") get their own row, folder icon and cyan look; PS5 users the user icon.
    const isFolder = u => u.startsWith('Folder: '), plain = u => isFolder(u) ? u.slice(8) : u;
    const chip = u => `<button type="button" class="swap-chip lib-chip ${isFolder(u) ? 'lib-folder' : ''} ${u === libUser ? 'on' : ''}" data-action="libUser" data-user="${esc(u)}" aria-pressed="${u === libUser}" aria-label="${esc((isFolder(u) ? 'Folder ' : 'PS5 user ') + plain(u))}">${icon(isFolder(u) ? 'folder' : 'user')}<span>${esc(plain(u))}</span><small>${count(u)}</small></button>`;
    const fUsers = users.filter(isFolder), pUsers = users.filter(u=>!isFolder(u));
    const chips = (fUsers.length ? `<div class="lib-group"><span class="lib-group-title">${icon('folder')}Folders</span><div class="class-chips">${fUsers.map(chip).join('')}</div></div>` : '')
      + (pUsers.length ? `<div class="lib-group"><span class="lib-group-title">${icon('user')}PS5 users</span><div class="class-chips">${pUsers.map(chip).join('')}</div></div>` : '');
    const card = i => `<div class="lib-card ${isFolder(who(i)) ? 'lib-card-folder' : ''}"><label class="car-pick swap-pick ${i.id === libPick ? 'on' : ''}"><input type="radio" name="lib-src" value="${esc(i.id)}" ${i.id === libPick ? 'checked' : ''} ${blocked() ? 'disabled' : ''}><span><b>${esc(i.subtitle || i.file)}</b><br><small>${esc(i.file)}${i.progress != null ? ' · ' + esc(String(i.progress)) + '%' : ''} · ${esc(gameTime(saveT(i)))}</small></span></label><button type="button" class="lib-hide" data-action="libHide" data-id="${esc(i.id)}" data-hide="${libHidden ? '0' : '1'}" ${blocked() ? 'disabled' : ''}>${libHidden ? 'Show again' : 'Hide'}</button></div>`;
    const toggles = `<div class="lib-tools"><span class="muted small">${shown.length} ${shown.length === 1 ? 'save' : 'saves'} ${isFolder(libUser) ? 'in the folder ' + esc(plain(libUser)) : 'of ' + esc(libUser || '—')}${!libAll && !libHidden && older ? ` · ${older} older ${older === 1 ? 'copy' : 'copies'} hidden` : ''}</span>${libHidden ? '' : `<label class="lib-switch"><input type="checkbox" data-lib="all" ${libAll ? 'checked' : ''}> Show older copies</label>`}<label class="lib-switch"><input type="checkbox" data-lib="hidden" ${libHidden ? 'checked' : ''}> Show hidden (${hiddenIds.size})</label></div>`;
    const list = sw.loading ? skeleton(2) : sw.error ? `<p class="inline-error">${esc(sw.error)}</p>`
      : !items.length ? '<p class="muted small">No saves on this PC yet. Download a PS5 user, or add a folder of saves above.</p>'
      : `<div class="lib-users" role="group" aria-label="Folder or PS5 user">${chips || '<span class="muted small">Nothing hidden.</span>'}</div>${toggles}${shown.length ? `<div class="car-grid">${shown.map(card).join('')}</div>` : `<p class="muted small">${libHidden ? 'No hidden saves.' : 'No saves here.'}</p>`}`;
    return `<header class="card-head"><div class="eyebrow">Tools · owner build</div><h1 id="screen-title" tabindex="-1">Edit a library save</h1><p>Pick a user (or folder), then the save to edit. Your edits are kept as a new save (the one you pick stays as it is); then find a user and swap it in as usual. Hide only takes a save off this list: nothing is deleted.</p></header><div class="card-body">${folderRow}${list}<div class="action-bar"><span class="bar-actions">${button('Close','closeView','ghost small-btn')}${button('Open for editing →','libOpen','primary',blocked() || !shown.length || libHidden)}</span></div></div>`;
  }
  // under "Edit your save": what is picked so far, else how the page works. Always one line, so nothing moves at the first pick
  const TAB_WORD = {vehicles:'tabVehicles', weapons:'tabWeapons', wardrobe:'tabClothing', presets:'tabOutfits', tattoos:'tabTattoos', trophies:'tabTrophies'};
  function catsLine(picked) {
    const list = Object.keys(TAB_WORD).filter(k=>picked[k]).map(k=>`${esc(t(TAB_WORD[k]))} <b>${picked[k]}</b>`).join(' · ');
    return list ? `<p class="small cat-picked" id="unlocks-picked">${th('unlocksPicked',{list})} ${esc(tv('unlocksApply',{button:t('generate')}))}</p>` : '<p class="muted small">Pick a category. Each one opens on its own.</p>';
  }
  // 2026-12-11 (review): one outfit that can't be saved holds Prepare back on every page: which one it is, and the way there
  function barWhy() {
    if (upOld()) return `${icon('alert')}<span>${esc(t('upWhy'))}</span>${button(t('ssDownload'), 'cmDownload', 'row-btn', blocked(), 'data-to="edit"')}`;   // 2026-12-12: after an Upload
    const b = window.OutfitStudio?.blocked?.()[0];
    return b ? `${icon('alert')}<span>${esc(tv('ozFixWhy', {who:WHO[b.who], place:b.name || t('ozOne')}))}</span>${button(t('ozFix'), 'oeFix', 'row-btn', blocked(), `data-who="${b.who}" data-slot="${esc(b.slot)}"`)}` : '';
  }
  // 2026-12-11 After a pick that drew only its own card: the bar at the bottom, the Review list and the counts at the top follow
  function refreshBar() {
    if (!MORPH) return;                       // without <template> every part is drawn with the whole page (paintPart)
    const n = changeCount(), no = blocked(), set = (id, html) => morphIn(document.getElementById(id), html);
    for (const b of root.querySelectorAll('[data-action="patch"],[data-action="patchNew"]')) b.disabled = no || !canPatch();
    for (const b of root.querySelectorAll('.action-bar [data-action="resetAll"]')) b.disabled = no || !(n || anyWrong());
    set('bar-why', barWhy()); set('change-count', esc(countText(n))); set('review-sum', esc(n ? 'Review: ' + countText(n) : 'Review changes')); set('review-list', reviewItems() || '<li class="muted">Nothing changed yet.</li>');
    const picked = pickedCounts(), rows = (currentSlot()?.items || []).filter(i=>i.kind !== 'other' && !HIDDEN_KINDS.has(i.kind));
    set('cats-line', catsLine(picked));
    for (const c of CATS) { const e = root.querySelector(`#cat-${c.id} .ecat-hint`); if (e) morphIn(e, catHint(c, catPicked(c, picked, (c.groups || []).flatMap(g=>rows.filter(i=>groupOf(i) === g))))); }
  }
  // 2026-12-12 under "Choose a save" (in the pickers' block, so the prepared-changes warning stays right under it): the times
  // are the PS5's (its zone, gameTime); Change picks another zone for this PS5 (UTC-12:00 to UTC+14:00 in 15 minute steps, or
  // Automatic: the engine's guess, else this PC's zone). Kept on this PC
  let tzOpen = false;
  function tzLine() {
    const pick = tzPicked(), opts = [`<option value=""${pick === null ? ' selected' : ''}>${esc(tv('tzAuto',{zone:tzLabel(tzAuto())}))}</option>`];
    for (let m = -720; m <= 840; m += 15) opts.push(`<option value="${m}"${pick === m ? ' selected' : ''}>${tzLabel(m, true)}</option>`);
    const change = tzOpen ? `<select class="ps5tz-pick" id="ps5tz-pick" aria-label="${esc(t('tzPick'))}">${opts.join('')}</select>` : `<button type="button" class="btn link-btn" data-action="tzOpen">${esc(t('tzChange'))}</button>`;
    return `<p class="ps5tz" id="ps5tz">${icon('clock')}<span>${esc(tv('tzLine',{zone:tzLabel(ps5Tz())}))}</span> <span aria-hidden="true">·</span> ${change}</p>`;
  }
  function editView() {
    const slots = newestFirst(state.slots || []), slot = currentSlot(), newest = latest(slots.filter(s=>!s.locked && !autoHidden(s))) || {};   // review 2026-12-12: of the saves listed (a newer hidden Autosave took Latest off all)
    if (!slot) return heading(t('moneyTitle'),t(xbox() ? 'xoNoSlots' : 'noSlots'),2)+`<div class="card-body">${xbox() ? button(t('xbReread'),'xbox_open','primary',blocked()) : button(t('redownload'),'download','primary',blocked() || needKey())}</div>`;
    const common = slot.items.filter(i=>i.kind !== 'other' && !HIDDEN_KINDS.has(i.kind)), advanced = slot.items.filter(i=>i.kind === 'other'), accs = state.accounts || [];
    // every account on the PS5 at the last download: pick one, then any of its saves; no-save accounts are shown, not pickable
    const accountDd = accs.length > 1 ? dropdown('account',`PSN accounts on ${state.console?.name || 'the PS5'}`,accs.map((a,i)=>a.noSave ? {value:'none:'+a.owner,title:a.name,sub:(a.new ? 'New account' : 'On this PS5')+' · no GTA VI save yet',badge:'No save',badgeClass:'warn',disabled:true} : {value:String(a.entryId),title:a.name,sub:(a.saved || accVer(a) ? accSaved(a) : '')+(a.downloaded === false ? ' · click to download' : ''),badge:a.new ? 'New account' : i === 0 ? 'Last played' : ''}),String(accs.find(accOpen)?.entryId ?? ''),'pickAccount',blocked())+`<p class="muted small account-note">${accs.length} ${accs.length === 1 ? 'account' : 'accounts'} on the PS5 at your last download. Added or removed one? ${button('Download again','download','link-btn',blocked() || needKey())} to refresh the list.</p>` : '';
    const saveDd = dropdown('save',t('slots'),ddOrder(slots.filter(s=>!autoHidden(s)).sort((a,b)=>(saveLabel(b.file).fav ? 1 : 0) - (saveLabel(a.file).fav ? 1 : 0))).map(s=>{ const L = saveLabel(s.file); return {value:s.file,star:{on:!!L.fav,label:`${t(L.fav ? 'favRemove' : 'favAdd')}: ${L.name || s.subtitle || slotLabel(s.file)}`},title:(L.name || s.subtitle || s.file),titleClass:'slot-title',sub:[xbox() && isAuto(s) ? t('xoAutoTag') : '', L.name ? s.subtitle || s.file : '', slotMeta(s) || `${t('revision')} ${s.revision}`].filter(Boolean).join(' · '),badge:s.locked ? 'Locked' : s.modified ? 'Prepared' : s.file === newest.file ? t(xbox() ? 'xoStartTag' : 'latest') : '',badgeClass:s.locked ? 'warn' : s.modified ? 'ok' : '',disabled:!!s.locked}; }),selected,'pickSlot',blocked());
    let n = 0;
    // 2026-12-04, the owner: less scrolling. A long group (Ammo, Skills: more than 6 rows) starts folded to one line that
    // still says how many rows are full and how many are changed; one click opens it. Rows stay on the page when folded.
    const groupMap = Object.fromEntries(GROUPS.map(([g,title,ic])=>[g, (()=>{ const items = common.filter(i=>groupOf(i) === g); if (!items.length || g === 'money') return '';
      const open = foldUi.has(g) ? foldUi.get(g) : false;   // 0.8.5c (owner: "always keep the drop down closed! for all! the user can click and drop down"): every group starts closed
      const full = items.filter(i=>{ const m = rowMaxValue(i); return m !== null && i.value >= m; }).length, changed = items.filter(i=>{ const v = parseAmount(draft[itemKey(i)]); return v !== null && v !== i.value; }).length;
      const sum = [full && g !== 'money' ? `${money(full)} of ${money(items.length)} full` : '', changed ? `<b class="fold-changed">${money(changed)} changed</b>` : ''].filter(Boolean).join(' · ');
      return `<section class="group fold${open ? ' open' : ''}" data-group="${g}"><button type="button" class="group-head fold-head" data-action="groupFold" data-group="${g}" aria-expanded="${open}">${icon(ic)}<h2>${esc(title)}</h2><span class="count">${items.length}</span><span class="fold-sum">${sum}</span><span class="fold-chev" aria-hidden="true">${icon('chevron')}</span>${foldArt(g)}</button><div class="fold-body"${open ? '' : ' hidden'}>${items.map(i=>moneyRow(i,n++)).join('')}</div></section>`; })()]));
    const U = unlockInfo(slot), tabsHere = new Set(U.tabs.map(x=>x[0]));
    const rowsOf = g => common.filter(i=>groupOf(i) === g), partsOf = c => catParts(c, slot, rowsOf, tabsHere);
    const cats = CATS.filter(c=>partsOf(c).any);
    if (!cats.some(c=>c.id === edCat)) edCat = cats[0]?.id || 'money';
    const cur = cats.find(c=>c.id === edCat), P = cur ? partsOf(cur) : {rows:[], tabs:[], feats:[]};
    if (P.tabs.length && !P.tabs.includes(unlockTab)) unlockTab = P.tabs[0];
    // every category is in the page (its rows and inputs too); only the open one shows
    const paneOf = c => { const Q = partsOf(c), on = c.id === edCat, tabNow = Q.tabs.includes(unlockTab) ? unlockTab : Q.tabs[0];
      // 2026-12-11 Share codes (Trial): ui/share.js draws all of it below the head, and only while the tab is open
      if (c.id === 'share') return `<section class="ecat-pane ecat-share" id="ecat-pane-share" role="tabpanel" aria-labelledby="cat-share" ${on ? '' : 'hidden'}><div class="ecat-pane-head"><span class="ecat-ic" aria-hidden="true">${icon(c.icon)}</span><div><h2>${esc(c.name)}</h2><p class="muted small">${esc(t('shcIntro'))}</p></div></div>${on ? window.ShareCodes.page(shareHost()) : ''}</section>`;
      // 2026-12-14 Car Editor (Trial): its own front page; the editor itself lies over the page (ui/careditor.js)
      if (c.id === 'careditor') return `<section class="ecat-pane ecat-careditor" id="ecat-pane-careditor" role="tabpanel" aria-labelledby="cat-careditor" ${on ? '' : 'hidden'}>${!on ? '' : vehCat() ? window.CarEditor.tile(carEditorHost()) : listGate('vehicles', 0, '') || skeleton(4)}</section>`;
      const subTabs = Q.tabs.length > 1 ? `<div class="ecat-sub" role="tablist">${U.tabs.filter(x=>Q.tabs.includes(x[0])).map(([id,ic,label,total])=>`<button type="button" role="tab" class="unlock-tab ecat-subtab ${tabNow === id ? 'on' : ''}" id="tab-${id}" data-action="unlockTab" data-tab="${id}" aria-selected="${tabNow === id}" aria-controls="pane-${id}">${icon(ic)}<span>${esc(label)}</span><small>${U.picked[id] ? th('tabPicked',{n:`<b>${U.picked[id]}</b>`}) : money(total)}</small></button>`).join('')}</div>` : '';
      const tabbed = c.id === 'vehicles' && phoneOpen(), extra = c.id !== 'vehicles' || (tabbed && !['garage', 'app'].includes(vehSide())) ? '' : (tabbed || !window.GaragePage ? '' : window.GaragePage.props(garageHost()) + window.GaragePage.ups(garageHost())) + shareZone(c.id, on);   // 2026-12-11: Share codes (Trial); the outfit codes are in Outfits
      // 2026-12-11 (the owner: "super organized, not everything on top of each other"): Clothes is one page and nothing else (clothesPage)
      if (c.id === 'money') return `<section class="ecat-pane ecat-money" id="ecat-pane-money" role="tabpanel" aria-labelledby="cat-money" ${on ? '' : 'hidden'}>${window.MoneyPage.pane(moneyHost())}</section>`;   // and so is Money (ui/money-page.js)
      if (c.id === 'clothing') return `<section class="ecat-pane ecat-clothing" id="ecat-pane-clothing" role="tabpanel" aria-labelledby="cat-clothing" ${on ? '' : 'hidden'}>${Q.tabs.map(id=>`<div class="unlock-pane ecat-tabpane" role="tabpanel" id="pane-${id}" aria-labelledby="cat-clothing" ${tabNow === id ? '' : 'hidden'}>${U.body(id)}</div>`).join('')}</section>`;
      return `<section class="ecat-pane ecat-${c.id}" id="ecat-pane-${c.id}" role="tabpanel" aria-labelledby="cat-${c.id}" ${on ? '' : 'hidden'}>${tabbed ? '' : `<div class="ecat-pane-head"><span class="ecat-ic" aria-hidden="true">${icon(c.icon)}</span><div><h2>${esc(c.name)}${c.trial ? ` <em class="trial-chip">${esc(t('trialTag'))}</em>` : ''}</h2><p class="muted small">${c.id === 'completion' ? esc(t('cxIntro')) : c.id === 'characters' ? CH.intro() : c.id === 'vehicles' ? 'Your cars first. Swap or modify any of them; the garages are below.' : Q.feats.length ? 'Get all in one click, or pick exactly what you want below.' : esc(c.intro || 'Pick exactly what you want.')}</p></div></div>`}${c.id === 'completion' && on && CX ? CX.pane() : c.id === 'characters' && on ? CH.pane() : ''}${c.id === 'vehicles' ? '' : (Q.feats.length ? `<div class="ecat-feats">${Q.feats.map(featureCard).join('')}</div>` : '') + xpackBlock(c, Q) + extra}${Q.rows.length ? `<div class="money-head"><span>${esc(t('item'))}</span><span>${esc(t('current'))}</span><span></span><span>${esc(t('target'))}</span><span></span></div>${(c.groups || []).map(g=>rowsOf(g).length ? groupMap[g] : '').join('')}` : ''}${Q.tabs.length ? `${subTabs}${Q.tabs.map(id=>`<div class="unlock-pane ecat-tabpane" role="tabpanel" id="pane-${id}" aria-labelledby="tab-${id}" ${tabNow === id ? '' : 'hidden'}>${U.body(id)}</div>`).join('')}` : ''}${tabbed ? extra : c.id === 'vehicles' && (Q.feats.length || extra) ? `<section class="veh-more"><h3 class="veh-h">${icon('sparkle')}<span>More for your cars</span><small>Garages to buy, upgrades, trackers</small></h3>${Q.feats.length ? `<div class="ecat-feats">${Q.feats.map(featureCard).join('')}</div>` : ''}${extra}</section>` : ''}</section>`; };
    const pane = !cats.length ? (U.none ? carsCard(slot) : '') : cats.map(paneOf).join('');
    const catsBox = `<section class="cats" id="ed-cats" tabindex="-1"><div class="cats-head"><div><h2>${icon('bolt')}Edit your save</h2><div id="cats-line">${catsLine(U.picked)}</div></div>${button(t('maxAll'),'maxEverything','max-all',blocked())}</div>${catBar(cats, U.picked, partsOf)}</section>${catRail(cats)}${pane}`;
    const lib = slot.file === LIB;
    return (lib ? libHead(slot) : heading(t('editTitle'),t('editDesc'),2))+`<div class="card-body">${lib ? '' : preparedNote()}${!lib && upOld() ? ssNoSave('edit') : ''}${testOn() && pol()?.testMode?.available === true ? `<div class="banner info test-banner" role="status">${icon('flask')}<span><strong>${esc(t('testModeTitle'))}</strong>${esc(t('testModeOn'))}</span></div>` : ''}${lib ? '' : `<div class="pickers">${accountDd}${saveDd}${xbox() ? '' : tzLine()}</div>${picksWarn()}${autoWarn(slot)}${saveTools(slot)}${xboxOnly() ? '' : swapCard(slot)}`}${catsBox}${lib ? '' : exportNote()}${advanced.length ? `<details class="advanced" id="advanced"><summary>${esc(t('advanced'))}</summary><p class="muted small">${esc(t('advancedNote'))}</p>${advanced.map(i=>moneyRow(i,n++)).join('')}</details>` : ''}<div class="action-bar"><p class="inline-error" id="amount-error" role="alert">${barWrong() ? esc(t('invalidAmount')) : ''}</p>${catBlock() ? `<p class="inline-error" id="cat-error" role="alert">${esc(catBlock())}</p>` : ''}<div class="bar-why" id="bar-why" role="status">${barWhy()}</div>${lib ? '' : picksWarnLine()}<details class="review" id="review"><summary><span id="review-sum">${esc(changeCount() ? 'Review: ' + countText(changeCount()) : 'Review changes')}</span></summary><ul class="review-list" id="review-list">${reviewItems() || '<li class="muted">Nothing changed yet.</li>'}</ul></details><span class="change-count" id="change-count">${esc(countText(changeCount()))}</span><span class="bar-actions">${button('Undo all','resetAll','ghost small-btn',blocked() || !(changeCount() || anyWrong()))}${lib ? button('Save as new copy','patchNew','ghost small-btn',blocked() || !canPatch()) : ''}${button(lib ? 'Save (overwrite)' : t('generate')+' →','patch','primary',blocked() || !canPatch())}</span></div></div>`;
  }
  function savesLine() {
    const l = limits();
    if (!l) return '';                 // the owner build and the editor outside Astra XO: no save limits, no saves line
    const left = Number(l.left) || 0, out = savesBlocked();
    const chip = l.mode === 'unlimited' ? `<span class="chip ok">${esc(t('savesUnlimited'))}</span>` : l.mode === 'off' ? `<span class="chip warn">${esc(t('savesOff'))}</span>` : `<span class="chip ${left > 0 ? 'ok' : 'warn'}">${esc(left === 1 ? t('savesLeftOne') : t('savesLeft').replace('{n}',money(left)))}</span>`;
    // The rule as the engine applies it, not a guess about this upload. An account that is Off has no save to use, so its
    // rule says only the PS5's own saves can go (the engine refuses anything else with saves_off). No refund promise: the
    // engine gives a held save back after a failed upload only when Astra XO answers in time (axo_limits.refund is best
    // effort; the bridge queues spends only), not after a crash (the server then keeps the save as used).
    const note = out ? t(l.mode === 'off' ? 'savesOffNote' : 'savesNoneNote') : t(l.mode === 'unlimited' ? 'savesUnlimitedNote' : l.mode === 'off' ? 'savesOffRule' : 'savesRule');
    // Restore original wherever this upload may use a save (not right after it: the saves are the PS5's own then). It throws
    // away what was prepared, so it stays a quiet ghost button beside a line that says so, as on the Upload complete screen.
    const edited = (state.slots || []).some(s=>s.modified);
    const restore = l.mode !== 'unlimited' && !justRestored() ? `<div class="restore-offer" id="restore-offer">${icon('undo')}<span>${esc(t(edited ? 'restoreHint' : 'restoreHintAny'))}</span>${button(t('restore'),'restore','ghost small-btn',blocked())}</div>` : '';
    return `<div class="saves-line ${out ? 'blocked' : ''}" id="saves-line" role="${out ? 'alert' : 'status'}"><span class="saves-label">${icon('upload')}${esc(t('savesLabel'))}</span>${chip}<span class="small">${esc(note)}</span></div>${restore}`;
  }
  // 2026-12-07 Trial, owner copy (owner: "i want a specific save to be uploaded only!"): send only the changed saves.
  // Changed saves are lit and go; every other save is greyed, not clickable, and stays on the PS5 as it is.
  const uploadOnlyOn = () => state?.uploadOnlyOk === true && state?.uploadOnly === true && (state.slots || []).some(s=>s.modified);
  function uploadOnlyBox() {
    if (state?.uploadOnlyOk !== true) return '';
    const slots = state.slots || [], on = state.uploadOnly === true, any = slots.some(s=>s.modified);
    const name = s => `${esc(slotLabel(s.file))}${s.subtitle ? ` <small>${esc(s.subtitle)}</small>` : ''}`;
    const list = on ? `<ul class="uo-list" aria-label="Saves in this upload">${slots.map(s=>s.modified ? `<li class="uo-item uo-go">${icon('upload')}<span>${name(s)}</span><em>Sent</em></li>` : `<li class="uo-item uo-stay" aria-disabled="true">${icon('lock')}<span>${name(s)}</span><em>Stays on PS5</em></li>`).join('')}</ul>` : '';
    return `<div class="uo-box${on ? ' on' : ''}" id="upload-only"><label class="checklist uo-switch"><input type="checkbox" id="upload-only-on" aria-label="Send only the changed saves" ${on ? 'checked' : ''} ${blocked() || !any ? 'disabled' : ''}><span><strong>Send only the changed saves <em class="trial-chip">${esc(t('trialTag'))}</em></strong><small>${any ? 'Your other saves are not sent and stay on the PS5. On the PS5, delete only the saves marked Sent.' : 'Nothing is changed yet.'}</small></span></label>${list}</div>`;
  }
  // 0.9.1 (the owner: "Everyone is complaining about this please fix this !"): some PS5s fetch the save only over IPv6, and many
  // PCs have it off (state.ipv6, engine/ipv6.py). 0.9.2 ("let it be automation"): the upload turns it on by itself. The Upload
  // page says that Windows will ask; while Windows asks, the page says to choose Yes. The button is left for an upload that
  // waits without IPv6 (the user said No): when the PS5 came without it (hint no_ipv6), or at once for a PS5 that asked for
  // IPv6 before. A PS5 known to use IPv4 (need false) never shows it.
  const v6Off = () => state?.ipv6?.ok === false && state.ipv6.need !== false && !subnetMismatch();   // another subnet: the way there can be a VPN's adapter, and the subnet warning comes first
  function ipv6Box(run, waiting) {
    const v = state?.ipv6 || {}, asked = run && state.job.hint === 'no_ipv6', off = v.ok === false;
    const asks = run && v.busy === true && state.job.stage === 'preparing';   // 0.9.2: the upload asked Windows, the user has to say Yes
    if (!(asks || asked || v.need !== false && (run ? waiting && off && v.need === true : v6Off() || v.ok === true && v.last === 'on'))) return '';
    const box = (tone,role,title,text,more = '') => `<div class="banner${tone}" id="no-ipv6" role="${role}"><div><strong>${esc(t(title))}</strong>${esc(t(text))}${more}</div></div>`;
    if (asks) return box(' info','alert','noIpv6','v6Busy');
    if (v.ok === true) return box(' info','status','v6On',run ? 'v6OnRun' : 'v6OnUp');
    if (v.last === 'restart') return box(' warn','status','v6Restart','v6RestartDesc');
    if (!run && v.fix) return v.last === 'none' ? box(' warn','status','noIpv6','v6None') : box(' info','status','v6AutoT','v6Auto');
    const note = v.busy ? 'v6Busy' : {refused:'v6Refused',failed:'v6Failed',none:'v6None'}[v.last] || 'v6Ask';
    const go = v.fix ? `<div class="v6-go">${PHONE ? '' : button(t('v6Btn'),'ipv6_on','primary',v.busy || pending || offline || exited || quitting)}<span role="status">${esc(t(PHONE ? 'v6Pc' : note))}</span></div>` : '';
    const hand = `<details class="manual" id="v6-hand"><summary>${esc(t('v6HandT'))}</summary><p>${esc(t(v.fix === false ? 'v6HandOther' : 'v6Hand'))}</p></details>`;
    return box(run ? '' : ' warn','alert','noIpv6',run ? 'noIpv6Desc' : 'v6Before',go + hand);
  }
  // 1.0.3 Restore my saves (the owner, 2026-12-12: "we need to make something so people are able to add there saves back",
  // "incase they got curropted or whatever"): a guide for a user whose GTA VI saves on the PS5 are gone or broken. It writes
  // nothing itself: a save this PC kept (each download, Documents\GTA VI Saves, a folder added to Save Swap) goes back with
  // the steps users already know, Download, Save Swap and Upload, so it carries no Trial label. It lists the saves this PC
  // has (a friend's or a Community save is not the user's own); its button starts the next step: a Download (none yet) or
  // Save Swap (saves downloaded: the first two steps are done). While it is under way (restoreOn) Save Swap opens after the
  // Download and restoreLine says what is next, on Save Swap and on the Upload page; the upload (or Restore original), Close
  // on Save Swap and Hide end it.
  // Review 1 (2026-12-12): the list is what Save Swap shows as the user's own (swapMineSet: my PS5 accounts and my folders;
  // no other PS5 user, no friend's or Community save, nothing in Deleted), in its order and with the game's Load-menu time.
  // The first two steps are done only while Save Swap can still swap into this download: a PS5 ready, not after an Upload
  // (upOld: the engine's save_download_old), not on a download older than RESTORE_HOURS (downloadOld: a save put back goes
  // only on top of a fresh download, like a backup: ssReady) and with a save to swap into. No PS5 chosen: the engine lists
  // nothing (no_console), so no list, no Add a folder: one line and the PS5's connect step; not paired: the pair step.
  // Back, a failed Download of the guide and another PS5 end it too.
  // Review 2 (2026-12-12): steps 1-2 are done only after the guide's own Download in this run (restoreOn): step 1 asks for a
  // new save first, and only a download made after that step holds it (a download made before it is no proof). Copies of
  // one save count once (swapOnce, as Save Swap merges them), and the three rows are the newest in the game's Load menu
  // (no ★ first: the line says "The newest").
  function restoreView() {
    const sw = aux.swap || {}, noKey = needKey(), con = !!state.console, ready = con && !!state.paired;
    const have = !!restoreOn && ready && !!state.hasSession && !upOld() && !state.downloadOld && (state.slots || []).some(s=>!s.locked);
    const items = sw.data?.items || [], mineSet = swapMineSet(items);
    const mine = swapOnce(items.filter(i=>swapShown(i, mineSet) && !/^(Friend|Community): /.test(i.user || '') && !swapLabOf(i).del).sort((a,b)=>saveT(b) - saveT(a) || (b.progress ?? -1) - (a.progress ?? -1)));
    const row = i => { const when = gameTime(saveT(i)); return `<li><b>${esc(swapLabOf(i).name || i.subtitle || slotLabel(i.file))}</b><small>${esc(String(i.user || '').replace(/^Folder: /, ''))} · ${esc(slotLabel(i.file))}${i.progress != null ? ` · ${pctText(i.progress)}` : ''}${when ? ` · ${esc(when)}` : ''}</small></li>`; };
    const found = sw.loading && !sw.data ? `<p class="muted">${esc(t('restoreLooking'))}</p>`
      : sw.error && !sw.data ? `<p class="muted">${esc(t('restoreListError'))}</p>`
      : mine.length ? `<p><b>${esc(t('restoreFound').replace('{n}', mine.length))}</b></p><ul class="restore-list">${mine.slice(0, 3).map(row).join('')}</ul>`
      : `<p>${esc(t(PHONE ? 'restoreNonePhone' : 'restoreNone'))}</p>`;   // the phone has no Add a folder here
    const tools = `${sw.error && !sw.data ? button(t('retry'),'swapLoad','ghost small-btn',blocked()) : ''}${PHONE ? '' : button(t('restoreFolder'),'swapBrowse','ghost small-btn',blocked())}`;
    const steps = [1,2,3,4].map(n=>`<div class="instruction${have && n < 3 ? ' done' : ''}"><div class="instruction-number">0${n}</div><span>${esc(t('restoreStep' + n))}</span></div>`).join('');
    const keyWait = noKey ? 'aria-describedby="key-first"' : '';
    const go = !con ? button(t('connectTitle'),'changeConsole','primary',pending || running())   // as the PS5 card's Change PS5
      : !ready ? button(t('pair'),'pair','primary',blocked() || noKey,keyWait)
      : have ? button(t('restorePick'),'restorePick','primary',blocked())
      : button(t('download'),'restoreDownload','primary',blocked() || noKey,keyWait);
    const need = !con ? 'restoreConnect' : !ready ? 'restorePairFirst' : '';
    return heading(t('restoreTitle'),t('restoreDesc'),stepOf(state))+`<div class="card-body">${con ? `<div class="restore-found">${found}${tools ? `<div class="actions">${tools}</div>` : ''}</div>` : ''}<div class="mission-steps">${steps}</div>${need ? `<div class="note"><b>${esc(t(need))}</b></div>` : ''}<div class="actions">${button(t('restoreBack'),'closeView','ghost')}${go}${con && !have && noKey ? keyFirst() : ''}</div></div>`;
  }
  // where 'swap': on top of Save Swap (done: its save holds a swap; after the swap made in this guide, Upload is next);
  // 'up': the Upload page, only after that swap (prepared changes alone, or a folder added, are no swap)
  function restoreLine(where, done = false) {
    if (!restoreOn || (where === 'up' && restoreOn !== 'swapped')) return '';
    const text = t(where === 'up' ? 'restoreUpLine' : done && restoreOn === 'swapped' ? 'restoreBannerUp' : 'restoreBanner');
    return `<div class="restore-banner" role="status">${icon('refresh')}<span>${esc(text)}</span>${where === 'up' ? '' : button(t('restoreHide'),'restoreHide','ghost small-btn')}</div>`;
  }
  // The guide is over (Close, Hide, Back, its upload or Restore original, a failed or refused Download, another PS5). Review 2:
  // Save Swap shows only the newest download again (the owner's 0.5.6 rule); the guide had shown every one (swap.older =
  // 'restore'). A choice the user made meanwhile (Show older downloads, another source or tab) stays.
  function restoreEnd() { if (swap.older === 'restore') swap.older = false; restoreOn = false; }
  function uploadView() {
    const head = uploadWho() + savesLine();
    const only = uploadOnlyOn(), goNames = (state.slots || []).filter(s=>s.modified).map(s=>slotLabel(s.file)).join(', ');
    return heading(t('uploadTitle'),t('uploadDesc'),3)+`<div class="card-body">${restoreLine('up')}${ipv6Box(false)}${frArrivedLine()}${ssKept()}${head ? `<div class="manifest">${head}</div>` : ''}${uploadOnlyBox()}<div class="mission-steps"><div class="instruction"><div class="instruction-number">01</div><label class="checklist"><input type="checkbox" id="deleted" ${deleted ? 'checked' : ''} ${blocked() ? 'disabled' : ''}><span><strong>${only ? `I deleted only these saves on my PS5: ${esc(goNames)}` : esc(t('deleted'))}</strong><small>${only ? 'PS5: Settings → Saved data → GTA VI: tick only those saves and delete them. Keep all the others.' : esc(t('deleteWhy'))}</small></span></label><span class="route">${crumbs(t('deletePath'))}</span></div><div class="instruction"><div class="instruction-number">02</div><strong>${esc(t('transferSecond'))}</strong><span class="route">${crumbs(t('transferPath'))}</span></div></div><div class="actions">${button('← Back to edit','editAgain','ghost back-btn',blocked())}<span class="muted small">${esc(t('checkFirst'))}</span>${button(t('upload')+' →','upload','primary',uploadBlocked(),subnetMismatch() ? 'aria-describedby="subnet-warning"' : '')}</div></div>`;
  }
  function progress() {
    const p = state.job.progress;
    if (!p) return '';
    const pct = pctOf(p), files = Math.max(0,Number(p.files) || 0);
    const detail = p.totalBytes ? `${mb(p.bytes || 0)} of ${mb(p.totalBytes)}` : Number.isFinite(p.total) && p.total > 0 ? `${p.done ?? p.files ?? 0} / ${p.total} ${p.done != null ? 'saves' : t('files')}` : `${files} ${t('files')}`;
    if (pct === null) return `<div class="progress-wrap"><div class="progress-label"><span>${esc(t('fileProgress'))}</span><span class="mono">${esc(detail)}</span></div><div class="bar indeterminate"><span></span></div><p class="muted small">${esc(t('progressUnknown'))}</p></div>`;
    pctTarget = pct;
    const v = shownPct ?? pct;
    return `<div class="progress-wrap live"><div class="pct-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="pct-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD38A"/><stop offset=".45" stop-color="#FF7A45"/><stop offset="1" stop-color="#FF2E88"/></linearGradient></defs><circle class="ring-bg" cx="60" cy="60" r="52" pathLength="100"/><circle class="ring-fg" id="pct-ring" stroke="url(#pct-grad)" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${(100 - v).toFixed(2)}"/></svg><span class="pct-num" id="pct-num">${Math.round(v)}%</span></div><div class="pct-side"><div class="progress-label"><span>${esc(t('fileProgress'))}</span><span class="mono">${esc(detail)}</span></div><div class="bar"><span id="pct-bar" style="width:${v.toFixed(2)}%"></span></div><progress class="screen-reader" aria-label="${esc(t('fileProgress'))}" value="${Math.round(pct)}" max="100"></progress></div></div>`;
  }
  // 0.3.3, the GarlicSaves wait (job.garlicJob): while GarlicSaves works on a save job of the running task, its step, a clock
  // and one note under the ring. The clock and "No new step for" move on the one-second tick(); the engine changes the
  // object only when a step comes, so a poll in between redraws nothing. Unknown or odd values fall back, never "undefined".
  const GS_STEP = {send:'gsSend',queued:'gsQueued',start:'gsStart',fetch:'gsFetch','return':'gsReturn',backup:'gsBackup',result:'gsResult'};
  const garlicJob = () => { const g = running() ? state.job.garlicJob : null; return g && typeof g === 'object' && !Array.isArray(g) ? g : null; };
  const gsClock = g => elapsedText({started:Number(g.since) || 0});
  const gsQuiet = g => ['queued','start','fetch','work','return'].includes(g.step) && Date.now() / 1000 - (Number(g.stepSince) || Date.now() / 1000) >= 30 ? t('gsNoStep').replace('{t}',elapsedText({started:Number(g.stepSince)})) : '';
  function gsStepText(g) {
    if (g.step === 'send' && state.job.hint === 'garlic_wait') return t('garlicWait');   // a refusal waited out: nothing goes meanwhile
    if (g.step !== 'work') return Object.hasOwn(GS_STEP,g.step) ? t(GS_STEP[g.step]) : t('wait');
    if (g.op === 'encrypt') return t('gsEncrypt');
    const n = Number(g.n), of = Number(g.of);
    return Number.isInteger(n) && Number.isInteger(of) && n > 0 && n <= of ? t('gsDecrypt').replace('{n}',n).replace('{of}',of) : copy().stages.decrypting;
  }
  function garlicLine() {
    const g = garlicJob();
    if (!g) return '';
    const backup = g.backup === 'sent';   // only the step text is a live region: the ticking clock is not read out every second
    return `<div class="gs-line" id="gs-line"><div class="gs-top"><p class="gs-step" role="status">${icon('key')}<span>${esc(gsStepText(g))}</span></p><span class="chip">${icon('clock')}<span class="screen-reader">${esc(t('gsClock'))}</span><span id="gs-clock" class="mono">${gsClock(g)}</span></span></div><p class="gs-quiet" id="gs-quiet">${esc(gsQuiet(g))}</p><p class="gs-note${backup ? ' backup' : ''}">${esc(t(backup ? 'gsBackupSent' : 'gsUsual'))}</p></div>`;
  }
  // /api/cancel ends the task's PS5 helper; none runs while GarlicSaves works on a save job, so Cancel would do nothing then
  function cancelButton() { return protectedTransfer() || garlicJob() ? '' : button(t('cancel'),'cancel','ghost',pending || offline); }
  function chooseView(j) {
    // Like other tools' "Choose a console user": the PS5 waits on "Preparing to transfer" until we say whose saves to send.
    const c = j.choice, left = Math.max(0, Math.round(c.deadline - Date.now() / 1000)), def = c.accounts.find(a=>a.owner === c.default);
    if (!c.accounts.some(a=>a.owner === chosenOwner)) chosenOwner = c.default;
    const pick = c.accounts.find(a=>a.owner === chosenOwner);
    const others = c.others || [];   // accounts on the PS5 without a GTA VI save yet: found, but nothing to download
    const options = c.accounts.map(a=>({value:a.owner,title:a.name,sub:(a.saved ? 'GTA VI saved '+gameTime(a.saved) : '')+((a.regions || []).length > 1 ? `${a.saved ? ' · ' : ''}2 game versions: ${a.regions.join(', ')}` : ''),badge:a.new ? 'New account' : a.owner === c.default ? 'Last played' : ''})).concat(others.map(o=>({value:'none:'+o.owner,title:o.name,sub:(o.new ? 'New account' : 'On this PS5')+' · no GTA VI save yet',badge:'No save',badgeClass:'warn',disabled:true})));
    return heading('Choose a console user','Your saves are ready. Choose whose GTA VI saves to download.',stepOf(state))+`<div class="card-body choose-page"><div class="choose-card"><div class="ok-line">${icon('check')}<span>Save list received from your PS5 · ${c.accounts.length} ${c.accounts.length === 1 ? 'account' : 'accounts'} with GTA VI saves${others.length ? ` · ${others.length} without` : ''}</span></div>${others.length ? `<p class="muted small">New user not in the list yet? Sign in as them on the PS5, play GTA VI and save once, go back to the home screen, then download again.</p>` : ''}${dropdown('owner','Console user',options,chosenOwner,'pickOwner',pending)}<div class="actions">${button(`Download ${pick ? pick.name + '’s' : ''} saves →`,'confirmOwner','primary',pending)}</div></div><p class="muted small countdown-note">The PS5 shows “Preparing to transfer” while it waits.${def ? ` If nobody chooses, it continues with ${esc(def.name)} in ${left} s.` : ''}</p>${logs()}</div>`;
  }
  function runningView() {
    const j = state.job, stageText = copy().stages[j.stage] || t('wait');
    if (j.stage === 'choose_account' && j.choice) return chooseView(j);
    const pairing = j.kind === 'pair';
    const waiting = j.kind === 'upload' && ['preparing','waiting_console'].includes(j.stage);
    const prog = progress();   // live % ring replaces the spinner whenever a percentage is known
    // no_ipv6 (0.3.2): the PS5 asked for its saves over IPv6, this PC's adapter for it has none, and it did not come over IPv4
    // (ipv6Box); ipv6_no_data (0.9.1): it got an address of this PC and never came, its next start gets another one by itself;
    // ipv6_router (0.9.2): every address failed once. The engine clears the hint when the PS5 connects again, and the banner goes too
    const hints = `${j.hint === 'console_has_save' ? `<div class="banner" role="alert"><div><strong>${esc(t('consoleHasSave'))}</strong>${esc(t('consoleHasSaveDesc'))}</div></div>` : ''}${ipv6Box(true,waiting)}${['ipv6_no_data','ipv6_router'].includes(j.hint) ? `<div class="banner warn" id="ipv6-no-data" role="alert"><div><strong>${esc(t(j.hint === 'ipv6_router' ? 'v6RouterT' : 'v6NoData'))}</strong>${esc(t(j.hint === 'ipv6_router' ? 'v6Router' : 'v6NoDataDesc'))}</div></div>` : ''}${j.hint === 'garlic_wait' ? `<div class="banner info" role="status"><div><strong>${esc(t('garlicWait'))}</strong>${esc(t('garlicWaitDesc'))} ${esc(t('garlicWaitLeft'))} <b id="garlic-wait" data-until="${Number(j.waitUntil) || 0}">${waitLeft(j.waitUntil)}</b></div></div>` : ''}`;
    const todo = pairing || waiting ? `<div class="instruction"><strong>${esc(t('consoleSteps'))}</strong><span class="route">${crumbs(pairing ? t('pairPath') : t('transferPath'))}</span></div>${pairing ? `<div class="note">${esc(t('pairNormal'))}</div>` : `<div class="note">${uploadOnlyOn() ? 'Only the changed saves are sent. On the PS5 delete only those; keep all the others.' : esc(t('deleteWhy'))}<span class="route">${crumbs(t('deletePath'))}</span></div>`}` : '';
    return heading(stageText,protectedTransfer() ? t('dontClose') : t('wait'),stepOf(state))+`<div class="card-body${protectedTransfer() ? ' run-protect' : ''}">${hints}${todo}<div class="run-grid"><div class="status-center">${STAGE_ART[j.stage] ? ps5Art(STAGE_ART[j.stage]) : ''}${prog || '<div class="status-orb running" aria-hidden="true"></div>'}${garlicLine()}<p>${esc(protectedTransfer() ? t('dontCloseDesc') : j.kind === 'download' ? t('restartInfo') : '')}</p></div>${timeline(j)}</div><div class="actions">${cancelButton()}</div>${logs()}</div>`;
  }
  function completeView() {
    // A green tick that draws itself in a glowing ring, sparkles bursting out, then "Done!". It plays once per upload:
    // the page redraws on later state changes and shows the finished tick without playing it again.
    const jobId = String(state.job?.id ?? '');
    if (celebrated !== jobId) { celebrated = jobId; celebratedAt = Date.now(); }
    const since = (Date.now() - celebratedAt) / 1000, play = since < 3, off = `style="--off:-${since.toFixed(2)}s"`;   // a redraw continues the animation where it was
    const sparks = Array.from({length:14},(_,i)=>`<span class="spark ${i % 3 === 0 ? 'star' : ''}" style="--a:${Math.round(i * 360 / 14 + (i % 2 ? 9 : -9))}deg;--d:${(0.62 + (i % 4) * 0.05).toFixed(2)}s;--r:${i % 2 ? 92 : 78}px"></span>`).join('');
    const twinkles = [[18,22,0],[82,18,0.6],[90,70,1.2],[12,74,1.8],[50,4,2.4]].map(([x,y,d])=>`<span class="twinkle" style="left:${x}%;top:${y}%;--d:${d}s"></span>`).join('');
    const hero = `<div class="done-hero ${play ? 'play' : ''}" ${off} aria-hidden="true"><div class="done-glow"></div>${sparks}${twinkles}<svg class="done-svg" viewBox="0 0 120 120"><circle class="done-disc" cx="60" cy="60" r="46"/><circle class="done-ring" cx="60" cy="60" r="46"/><path class="done-tick" d="M39 61.5 L54 76 L83 45.5"/></svg></div><div class="done-word ${play ? 'play' : ''}" ${off} role="status">${esc(t('doneWord') || '✓')}</div>`;
    const phoneHint = (state.slots || []).some(s=>s.modified && (s.changes || []).some(c=>c && c.kind === 'phonecars')) ? `<div class="note phone-howto" id="phone-howto">${icon('car')}<span>${esc(t('vehPhoneHowTo'))}</span></div>` : '';
    // 2026-12-12 (audit): each save that went up, where to open it in the game, and how to wear an outfit it put in the wardrobe
    const mods = (state.slots || []).filter(s=>s.modified);
    const open = mods.length ? `<div class="done-saves" id="done-saves"><ul>${mods.map(s=>{ const L = saveLabel(s.file); return `<li><b>${esc(L.name || s.subtitle || slotLabel(s.file))}</b>${wearDone(s)}</li>`; }).join('')}</ul>${syncTip()}</div>` : '';
    return heading(t('completeTitle'),t('completeDesc'),3)+`<div class="card-body"><div class="status-center done-center">${hero}<p>${esc(t('completeNote'))}</p></div>${phoneHint}${open}<div class="success-line"></div>${ssKept()}<p class="muted small">${esc(t('restoreInfo'))}</p><div class="actions">${button(t('restore'),'restore','ghost',blocked())}${button(t('again'),'download','primary',blocked() || needKey())}</div>${logs()}</div>`;
  }
  // Retry of the job that failed. /api/account needs the account (entryId): a job this page started with an account switch
  // sends that account again (also a download, which /api/account starts for an account not on this PC yet); an 'account'
  // job it did not start (restore_session resumes an unfinished unlock after a restart) opens Switch account to choose it.
  const switchedHere = () => !!accountRetry && accountRetry.job === state?.job?.id && ['account','download'].includes(state.job.kind);   // the kinds /api/account starts
  function retryJob() {
    if (switchedHere()) return ['account','retry'];
    if (state.job?.kind === 'account') return ['accounts','chooseAccount'];
    return [state.job?.kind || 'refresh','retry'];
  }
  function recovery(error) {
    const code = error.code;
    // 2026-12-14 the Xbox edition: a folder that is missing or refused goes back to the start screen (Choose / Search again)
    if (xboxOnly() && ['xbox_not_found','xbox_no_game','xbox_no_saves','xbox_game_version','xbox_bad_saves','xbox_bad_game','no_story_slot','xbox_mode','no_console'].includes(code)) return ['dismiss','toolBack'];
    if (xbox() || /^xbox_/.test(state?.job?.kind || '')) {      // Xbox (VODKA): read again, back to the editor, or retry
      if (['xbox_stale','save_download_old','no_session','save_layout_changed','save_verify_failed'].includes(code)) return ['xbox_open','xbReread'];
      if (['xbox_mode','no_change','nothing_to_upload','save_unreadable'].includes(code)) return ['dismiss','returnEdit'];
      if (state?.job?.kind === 'xbox_restore') return ['restore','retry'];
    }
    if (['not_paired','console_rejected','pair_failed'].includes(code)) return ['pair','goPair'];
    if (/^save_(layout_changed|verify_failed|stale_item|download_old)$/.test(code) || code === 'no_session') return ['download','redownload'];
    if (code === 'save_unreadable') return ['dismiss','returnEdit'];   // Save Swap's source does not read: choose another save (downloading again cannot help)
    // the changed file goes, using a save, with Restore original beside it (errorView); with no save to use (Off, none left)
    // that upload cannot go, so Restore original is the one way on
    if (code === 'upload_changed') return savesBlocked() ? ['restore','restore'] : ['upload','uploadAgain'];
    if (['no_change','nothing_to_upload'].includes(code)) return ['dismiss','returnEdit'];
    if (['saves_off','saves_none','saves_old_loader','saves_signin'].includes(code)) return ['dismiss','returnEdit'];   // retrying cannot help: the owner or Astra XO has to change something
    if (/^trophy_/.test(code)) return ['dismiss','returnEdit'];   // 2026-12-10: a trophy refused; take it off in the editor
    if (/^save_(explore|playas)_|^look_not_kept$/.test(code)) return ['dismiss','returnEdit'];   // 2026-12-10: a Trial card refused; turn it off in the editor
    if (code === 'garlic_unreachable' || code === 'garlic_down') return ['network','networkRetry'];   // 1.0.1: garlic_down, GarlicSaves' own server fails
    if (code === 'key_rejected') return state.garlic?.login?.status === 'done' ? retryJob() : ['garlic_login','keyLogin'];
    if (code === 'no_key' && !state.garlic?.hasKey) return ['garlic_login','keyLogin'];   // with the key ready, a plain retry below
    if (['no_console','console_not_found'].includes(code)) return ['discover','searchAgain'];
    if (code === 'console_changed') return ['change_console','Change PS5'];   // PS5 system update: pair it again
    if (code === 'busy') return ['refresh','refresh'];
    if (code === 'bad_account') return ['accounts','chooseAccount'];   // /api/account: that account is not in the list (any more)
    if (error.action) return [error.action,'retry'];
    if (['patch','swap_folder'].includes(state.job?.kind)) return ['dismiss','returnEdit'];
    return retryJob();
  }
  // 2026-12-11 the Outfits rules: what Prepare refuses for an outfit, in the page's words. The list's refusal comes as
  // save_outfit_blocked (a SaveError of the save writer), the Outfit editor's as outfit_refused with its code in the detail:
  // in the brackets, early (engine app._oe_fail: 'Outfit editor (outfit lucia:a1205245, hidden_place): ...'); the first of
  // these named there, as engine\test_outfits_must.py part F finds it
  const OZ_REFUSED = ['outfit_blocked', 'hidden_place', 'list_full', 'not_shown'];
  function errorText(error) {
    const code = String(error.code || ''), bare = code.replace(/^save_/, '');
    const hit = OZ_REFUSED.includes(bare) ? bare : code === 'outfit_refused' ? OZ_REFUSED.find(c=>new RegExp(`\\b${c}\\b`).test(String(error.detail || ''))) : '';
    return (hit && copy().errors['oz_' + hit]) || copy().errors[code] || copy().errors.internal;
  }
  function errorView(error) {
    const [action,label] = recovery(error);
    // no_key: the key card is the way out; its Log in to GarlicSaves button is this page's recovery
    if (error.code === 'no_key' && action === 'garlic_login' && ['need','error'].includes(keyMode())) return heading(t('errorTitle'),copy().errors.no_key,stepOf(state))+`<div class="card-body"><div class="status-orb error-title" aria-hidden="true">!</div>${keyCard(true)}${logs()}</div>`;
    const keyWait = KEY_WAITS.includes(action) && needKey();
    // upload_changed (0.3.2): a file changed after Upload was pressed, so nothing went and no save was held. Two ways on: Restore
    // original (ghost: it puts the PS5's own saves back, then their upload is free) or Upload again (the changed file, 1 save).
    // An account with no save to use (Off, none left) cannot send the changed file: Restore original is its one button, and
    // its text leaves Upload again out. Of the engine's detail it shows only the first sentence, the file that changed: the
    // advice after it can name Upload again (the engine leaves that out only when it knew the account had no save to use).
    const changed = error.code === 'upload_changed', noSave = changed && action === 'restore';
    const detail = noSave ? (/^[\s\S]*?[.!?](?=\s|$)/.exec(String(error.detail || '')) || [error.detail])[0] : error.detail;
    // 1.0.3 Restore my saves: a download that found no GTA VI save, or no story save it could read (every save broken; not
    // a folder's saves: swap_folder), and a Download of the guide that failed (restoreFail) offer the guide
    const rsJob = !localError && state?.job?.id != null && state.job.id === restoreFail && error === state.job.error;
    const rs = !xboxOnly() && (error.code === 'no_gta_save' || (error.code === 'no_story_slot' && state?.job?.kind !== 'swap_folder') || (restoreFail != null && (error === restoreFail || rsJob)));   // 2026-12-14: not in the Xbox edition (PS5 downloads)
    return heading(changed ? t('uploadChangedTitle') : t('errorTitle'),noSave ? t('uploadChangedNoSave') : errorText(error),stepOf(state))+`<div class="card-body"><div class="status-orb error-title" aria-hidden="true">!</div>${detail && !MOCK ? `<p class="error-detail">${esc(detail)}</p>` : ''}<div class="actions">${changed && !noSave ? button(t('restore'),'restore','ghost',blocked()) : ''}${rs ? button(t('restoreBtn'),'restoreOpen','ghost') : ''}${button(t(label) || label,'recover','primary',pending || offline || running() || keyWait || (action === 'upload' && subnetMismatch()),`data-recovery="${esc(action)}"`)}</div>${logs()}</div>`;
  }
  function powerView() {
    return `<section class="power-layout" id="power-dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="power-title"><div class="power-card">${topControls()}${quitError ? `<div class="banner" role="alert">${esc(t(quitError))}</div>` : ''}<div class="eyebrow">${esc(t('step'))} 02 · ${esc(t('consoleSteps'))}</div><h1 id="power-title">${esc(t('powerTitle'))}</h1><div class="power-grid">${ps5Art('power','power-svg',t('powerDrawing'))}<div class="power-copy"><p class="power-button-label">&#x23FB; ${esc(t('powerLabel'))}</p><h2>${esc(t('powerRelease'))}</h2><p><strong>${esc(t('powerNotPad'))}</strong></p><p class="muted">${esc(t('powerRestart'))}</p><p class="small muted">${esc(t('powerDrawing'))}</p></div></div><div class="power-footer"><div><span class="small muted">${esc(t('countdown'))}</span><span class="timer" id="countdown">05:00</span><span class="small muted" id="timer-note">${esc(t('timerNote'))}</span></div>${cancelButton()}</div><p class="small muted" style="margin-top:15px">${esc(t('powerWait'))}</p></div></section>`;
  }
  function mockPanel(power) {
    if (!MOCK) return '';
    return `<aside class="mock-panel ${power ? 'power-demo' : ''}" aria-label="${esc(t('demo'))}"><div class="mock-panel-top"><div><strong>◈ ${esc(t('demo'))}</strong><br><small>${esc(t('demoNote'))}</small></div><div class="mock-controls">${button('←','previous','small-btn',false,`aria-label="${esc(t('previous'))}"`)}<label for="scenario" class="screen-reader">${esc(t('scenario'))}</label><select id="scenario">${window.SaveDemo.scenarios.map(s=>`<option value="${s.id}" ${s.id === scenario ? 'selected' : ''}>${esc(s.type === 'stage' ? copy().stages[s.id] : s.type === 'error' ? '⚠ '+copy().errors[s.code] : copy().scenarios[s.id])}</option>`).join('')}</select>${button('→','next','small-btn',false,`aria-label="${esc(t('next'))}"`)}</div></div><div class="demo-stage">${esc(t('scenario'))} · ${window.SaveDemo.scenarios.findIndex(s=>s.id === scenario)+1} / ${window.SaveDemo.scenarios.length}</div></aside>`;
  }
  function languageControl() {
    return `<label class="screen-reader" for="language">${esc(t('language'))}</label><select class="lang" id="language">${Object.entries(window.UI_LANGUAGES).map(([id,meta])=>`<option value="${id}" lang="${meta.locale}" ${id === lang ? 'selected' : ''}>${esc(meta.name)}</option>`).join('')}</select>`;
  }
  function topControls() {
    return `<div class="top-actions">${languageControl()}${xboxOnly() ? '' : button(t(hideIp ? 'ipShow' : 'ipHide'),'ipToggle','small-btn ghost ip-toggle',false,`aria-pressed="${hideIp}" title="${esc(t('ipTitle'))}"`)}${state?.host === 'astraxo' ? '' : button(t('quit'),'quit','small-btn danger',pending || quitting || exited)}</div>`;
  }
  async function quit() {
    if (pending || quitting || exited || !window.confirm(t('quitConfirm'))) return;
    quitting = true; quitError = ''; mutation++; render();
    try {
      if (MOCK) { if (protectedTransfer()) throw {code:'busy'}; }
      else await request('quit');
      exited = true; offline = false; localError = null;
    } catch (error) { quitError = error.code === 'busy' ? 'quitBusy' : 'quitFailed'; }
    finally { quitting = false; render(); }
  }
  // 2026-12-11 Edit page: while the tiles are out of view above the page's top edge, the category rail stands there (cats-rail on
  // <html>, ui/cats.css); while no tile is in view the open tile's glow rests (cats-rest; the photos stand still since
  // 2026-12-12). Each class is set only when it changes.
  // Presentation only; the geometry calls are optional-chained because the selftest DOM has none.
  const RAIL_H = 56;   // the rail's height, the same as in ui/cats.css
  let railOn = false, catsRest = false;
  const railEnd = () => RAIL_H + (PHONE ? Math.max(0, root.querySelector('.phone-bar')?.getBoundingClientRect?.().bottom || 0) : 0);   // on a phone its own bar stands above the rail
  function spyChapter() {
    const r = root.querySelector('.ecat-bar')?.getBoundingClientRect?.(), cls = document.documentElement.classList;
    const up = !!r && r.bottom <= railEnd(), rest = !r || up || r.top >= (window.innerHeight || 0);
    if (up !== railOn) { railOn = up; cls?.toggle('cats-rail', up); if (up) railCenter(); }
    if (rest !== catsRest) { catsRest = rest; cls?.toggle('cats-rest', rest); }
  }
  function railCenter() {   // a narrow page: the rail scrolls sideways, the open category stands in its middle
    const box = document.getElementById('cat-rail-in'), btn = document.getElementById('rail-' + edCat);
    if (box && btn && box.scrollWidth > box.clientWidth) box.scrollLeft = btn.offsetLeft - (box.clientWidth - btn.offsetWidth) / 2;
  }
  // a click on the rail: the top of the new category's panel comes just under the rail
  function toPane(id) {
    const r = document.getElementById('ed-cats')?.getBoundingClientRect?.();   // the panel begins 14 px below the tiles' box (its own place moves for a moment as it comes in)
    if (!r) return;
    window.scrollTo?.(0, Math.max(0, (window.scrollY || 0) + r.bottom + 14 - railEnd() - 10)); spyChapter(); railCenter();
    if (!railOn) document.getElementById('cat-' + id)?.focus?.({preventScroll:true});   // a page too short for it: the tiles are back in view, the keyboard goes on there
  }
  // 0.7.0 (the owner: "make it faster ... keep everything the same"): a redraw changes only the parts of the page that
  // differ, instead of rebuilding all ~1,400 elements (each rebuild re-styled the whole page: 25-65 ms a click). The HTML
  // is the same as before; elements that stay keep their place, images and running animations. The app shell's --t (the
  // background loop's phase, there only so a rebuilt page did not restart it) is set once, as the shell now stays.
  // Every listener is on root (delegated), so nothing is lost. A DOM without <template> (the selftest's) gets innerHTML.
  const MORPH = typeof document.createElement === 'function' && (()=>{ try { return !!document.createElement('template').content; } catch { return false; } })();
  // 0.8.6 Hide IP (a Discord user: "also add a hide ip"): with the switch on, every IPv4 address in the page's text
  // (the log, the PS5 list, This PC on your network, toasts and copied reports) shows as 192.168.x.x, so a screenshot or
  // a pasted log shows no address. Text only: attributes and typed fields keep the real address, so nothing stops working.
  // Home-network ranges keep their first two parts (192.168, 10.x, 172.16-31); any other address hides all four.
  const IP_KEY = 'axo.hideIp';
  let hideIp = false;
  try { hideIp = localStorage.getItem(IP_KEY) === '1'; } catch { hideIp = false; }
  const IP_RE = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\.?\d)/g;
  function maskIp(text) {
    return String(text).replace(IP_RE, (all, a, b, c, d) => {
      if ([a, b, c, d].some(n => Number(n) > 255)) return all;
      const home = a === '10' || (a === '192' && b === '168') || (a === '172' && Number(b) >= 16 && Number(b) <= 31);
      return home ? `${a}.${b}.x.x` : 'x.x.x.x';
    });
  }
  const maskText = text => hideIp ? maskIp(text) : text;
  const maskHtml = html => hideIp || xboxOnly() ? String(html).split(/(<[^>]*>)/).map(p => p.startsWith('<') ? (xboxOnly() ? p.replace(TRIAL_PAREN, '') : p)
    : xboxOnly() ? untrial(hideIp ? maskIp(p) : p) : maskIp(p)).join('') : html;   // 2026-12-15 Xbox edition: no Trial wording (untrial)
  function paint(html) {
    html = maskHtml(html);
    if (!MORPH || !root.firstChild) { root.innerHTML = html; return; }
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    morphKids(root, tpl.content);
  }
  // 2026-12-11 One part of the page: the same morph, for one element. outer: the html is the element itself (its classes too)
  function paintPart(id, html, outer = false) {
    const el = document.getElementById(id);
    if (!el || !MORPH) { render(); return; }
    const tpl = document.createElement('template'); tpl.innerHTML = maskHtml(html);
    const b = outer ? tpl.content.firstElementChild : null;
    if (b) { if (sameNode(el, b)) { morphAttrs(el, b); morphKids(el, b); } else el.replaceWith(b); }
    else if (!outer) morphKids(el, tpl.content);
    sgWatch();
  }
  function sameNode(a, b) {
    return a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.tagName === b.tagName && (a.id || '') === (b.id || '') && (a.getAttribute('type') || '') === (b.getAttribute('type') || '')));
  }
  function morphKids(from, to) {
    let a = from.firstChild, b = to.firstChild;
    while (b) {
      const nb = b.nextSibling;
      if (!a) { from.appendChild(b); b = nb; continue; }
      const na = a.nextSibling;
      if (sameNode(a, b)) {
        if (a.nodeType === 1) { morphAttrs(a, b); if (a.tagName !== 'TEXTAREA' && a.id !== 'c3-host') morphKids(a, b); morphValue(a, b); }   // c3-host: the 3D car in it stays (ui/car3d.js), also while it is being turned
        else if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
        a = na;
      } else { from.replaceChild(b, a); a = na; }
      b = nb;
    }
    while (a) { const n = a.nextSibling; from.removeChild(a); a = n; }
  }
  function morphAttrs(a, b) {
    const keepT = a.classList && a.classList.contains('app-shell');
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of [...b.attributes]) {
      if (keepT && at.name === 'style' && /^--t:/.test(a.getAttribute('style') || '') && /^--t:[^;]*$/.test(at.value)) continue;
      if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    }
  }
  function morphValue(a, b) {   // what a rebuilt element had: its value / checked from the new HTML
    const tag = a.tagName;
    if (tag === 'INPUT') { const ty = (a.getAttribute('type') || '').toLowerCase();
      if (ty === 'checkbox' || ty === 'radio') { if (a.checked !== b.hasAttribute('checked')) a.checked = b.hasAttribute('checked'); }
      else if (ty !== 'file' && ty !== 'password' && a.value !== (b.getAttribute('value') ?? '')) a.value = b.getAttribute('value') ?? ''; }   // a password is never written into the page's HTML: the box keeps what was typed
    else if (tag === 'TEXTAREA') { if (a.value !== b.textContent) a.value = b.textContent; }
    else if (tag === 'SELECT') { const o = [...a.options].findIndex(x=>x.hasAttribute('selected')); a.selectedIndex = o >= 0 ? o : 0; }
    else if (tag === 'DETAILS') { if (a.open !== b.hasAttribute('open')) a.open = b.hasAttribute('open'); }
  }
  function render() {
    chLoad();     // 2026-12-11 Characters: only when the engine sends the looks
    syncDraft();
    trClash();   // 2026-12-11: the whole map turned on takes The Goodtime State out (trClash, next to trophiesTab)
    upClash();   // 2026-12-11: a Car Studio part takes the upgrade of the same place out
    ttTrim();    // 2026-12-14: the tattoo set stops at the most tattoos a game save holds
    pctTarget = null;
    const focus = document.activeElement;
    const focusId = focus?.id, selection = focus?.tagName === 'INPUT' ? [focus.selectionStart,focus.selectionEnd] : null;
    const open = [...root.querySelectorAll('details[open]')].map(e=>e.id);
    const swapBox = document.getElementById('swap-box'); if (swapBox && 'open' in swapBox && swapBox.tagName === 'DETAILS') swapOpen = !!swapBox.open;   // Save Swap reopens as left, also after a task
    const ipValue = document.getElementById('ip')?.value;
    // Keep scroll positions across the redraw (the page redraws on every new log line while a task runs): the log box
    // stays at its newest line when it was there, the page and the sidebar stay where they were, so nothing jumps.
    const logBox = root.querySelector('.logs pre'), sideBox = root.querySelector('.sidebar');
    const logAtEnd = !logBox || logBox.scrollTop + logBox.clientHeight >= logBox.scrollHeight - 4, logTop = logBox?.scrollTop || 0;
    const pageY = window.scrollY, sideTop = sideBox?.scrollTop || 0, reviewTop = root.querySelector('#review-list')?.scrollTop || 0;   // the open Review drawer keeps its place too
    // Car Studio: its parts list and side panel keep their place on a redraw of the same car and tab (a pick lower down
    // the list stays in view; before, every redraw jumped the list back to the top and a pick looked lost)
    const stKey = studioUi.id + '|' + studioUi.tab, stBody = root.querySelector('.studio .st-body'), stSide = root.querySelector('.studio .st-side');
    const stTops = stBody && stKeyWas === stKey ? [stBody.scrollTop, stSide?.scrollTop || 0] : null;
    const power = !!(!exited && !offline && state && running() && state.job.needPower);
    const step = state ? shownStep() : 0;
    // Presentation only: which screen this is (mirrors the chain below), so the card entrance plays once per screen change.
    const screenKey = exited || offline ? 'pause' : !state ? 'loading' : activeError() && !frJobErr() ? 'error' : ['history','health','about','testmode','phone'].includes(view) || (['libedit','doctor','community','restore'].includes(view) && !running()) || (view === 'friends' && (!running() || frLive())) ? view : view === 'accounts' && !running() ? 'accounts' : running() ? 'run' : pickConsole ? 'connect' : state.job?.stage === 'uploaded' && state.job.status === 'done' ? 'complete' : !state.console ? 'connect' : !state.paired ? 'pair' : !state.hasSession ? 'download' : state.readyToUpload && !editAgain ? 'upload' : 'edit';
    // The key card's green "Key ready" stays on the screen where the key arrived and is gone after the next screen change.
    if (!state?.garlic?.hasKey || state.garlic.login?.status !== 'done') keyUi.readyOn = '';
    else if (!keyUi.readyOn) keyUi.readyOn = screenKey;
    else if (keyUi.readyOn !== screenKey) keyUi.readyOn = 'gone';
    keyShown = false;
    let body;
    if (exited || offline) body = astraxoLocked && !exited && PHONE ? `<header class="card-head"><h1 id="screen-title" tabindex="-1" role="status">Scan the QR code again</h1><p>This phone is not connected to the editor any more. On your PC: GTA VI Save Editor → Tools → Use on phone, then scan the code with this phone.</p></header>` : astraxoLocked && !exited ? `<header class="card-head"><h1 id="screen-title" tabindex="-1" role="status">Sign in to Astra XO</h1><p>The GTA VI Save Editor works inside a signed-in Astra XO only. Open Astra XO, sign in, then choose PS5 Save Mods → GTA VI Save Editor.</p></header>` : `<header class="card-head"><h1 id="screen-title" tabindex="-1" role="status">${esc(t(exited ? 'quitDone' : 'offline'))}</h1></header>`;
    else if (!state) body = heading(t('loading'),t('wait'),0)+`<div class="card-body"><div class="status-orb running"></div></div>`;
    else if (activeError() && !frJobErr()) body = errorView(activeError());
    else if (view === 'history') body = historyView();
    else if (view === 'health') body = healthView();
    else if (view === 'about') body = aboutView();
    else if (view === 'testmode') body = testModeView();
    else if (view === 'phone') body = phoneView();
    else if (view === 'doctor' && !running()) body = doctorView();
    else if (view === 'inspect' && !running()) body = inspectView();   // 2026-12-10: Inspect save (read only)
    else if (view === 'lab' && state?.lab === true) body = clabView();
    else if (view === 'community' && !running()) body = communityView();   // 2026-12-05 Trial: Community saves (a Get shows its job, then Upload)   // a fix shows its progress, then this again (before / after)
    else if (view === 'friends' && (!running() || frLive())) body = friendsView();   // 2026-12-06 Trial: Share with Friends (a receive shows its own steps here, then Upload)
    else if (view === 'libedit' && !running()) body = libEditView();   // a library open or save shows its progress, then this again
    else if (view === 'restore' && !running()) body = restoreView();   // 1.0.3 Restore my saves (Add a folder shows its progress, then this again)
    else if (view === 'accounts' && !running()) body = accountsView();   // a refresh shows its progress, then the list again
    else if (running()) body = runningView();
    else if (xboxOnly() && !xbox()) body = xoStartView();   // 2026-12-14 the Xbox edition: find the saves (no PS5 screens)
    else if (pickConsole) body = connectView();   // switching to another PS5
    else if (state.job?.stage === 'uploaded' && state.job.status === 'done') body = completeView();
    else if (!state.console) body = connectView();
    else if (!state.paired) body = pairView();
    else if (!state.hasSession) body = downloadView();
    else body = state.readyToUpload && !editAgain ? (xbox() ? xboxWriteView() : uploadView()) : editView();
    const networkBanner = !exited && !offline && state && state.network?.ok !== true ? `<div class="banner ${state.network == null ? 'info' : ''}" role="alert"><span>${esc(state.network == null ? t('networkUnknown') : t(state.network.down ? 'networkDown' : 'networkBad'))}</span>${button(state.network == null ? t('networkCheck') : t('networkRetry'),'network','small-btn',pending || offline || running())}</div>` : '';
    if (screenKey !== lastScreen) { lastScreen = screenKey; enterAt = Date.now(); }
    let entering = Date.now() - enterAt;
    if (entering < 0) { enterAt = 0; entering = Infinity; }   // the clock was set back: the entrance counts as played
    const enter = entering < 700 ? `data-enter style="--enter:-${(entering / 1000).toFixed(2)}s" ` : '';
    // 2026-12-14 the Xbox edition's left column: a plain title (no Astra XO name or logo), Save Doctor, the steps, Tools and
    // the Xbox card; no Discord, members, Community saves, Share with Friends, PSN account or GarlicSaves cards
    const xo = xboxOnly(), sideCards = xo ? `${doctorCard()}${stepsNav(step)}${toolsNav()}${consoleCard()}` : `${membersCard()}${doctorCard()}${commCard()}${frCard()}${stepsNav(step)}${accountCard()}${toolsNav()}${consoleCard()}${garlicCard()}`;
    const brand = xo ? `<div class="brand xo-brand"><div><div class="brand-title xo-title">GTA VI Save Editor</div><div class="brand-sub"><span class="xo-tag">Xbox</span></div></div></div>` : `<div class="brand">${brandMark('brand-logo')}<div><div class="brand-title"><span class="wordmark" aria-label="AstraXO"><span class="wm-a">Astra</span><span class="wm-xo">XO</span></span></div><div class="brand-sub">GTA VI Save Editor</div></div></div>${discordCard()}`;
    if (PART === 'side') {   // the left column only; the main page shows every window, toast and page
      paint(`<div class="app-shell part-side-shell" style="--t:-${((Date.now() % 12000) / 1000).toFixed(2)}s"><div id="page-content" class="layout">${power ? '' : `<aside class="sidebar">${sideCards}<div class="side-foot">${topControls()}<span class="edition">${esc(t('version'))} <span class="mono">${esc(state?.version || '—')}</span></span></div></aside>`}</div></div>`);
      return;
    }
    if (PARTS && PART === 'main') PARTS.postMessage({draw: 1});
    if (!['edit', 'libedit'].includes(screenKey)) { window.PopCard?.reset(); window.ShareCodes?.shut?.(); }   // 2026-12-11: the pop-out card belongs to the edit page (2026-12-12: a car's code window too)
    // 2026-12-12 a car's code in a small window (ui/share.js dialog: Share on a car in Vehicles or in the Garage page). It is
    // drawn at every draw, outside the page, its windows and the pop-out card (#shc-root), so a redraw keeps it; while it is
    // open those three take no click and no Tab (inert), and the keyboard stays in it (below)
    const shcDlg = !power && window.ShareCodes?.opened?.() ? window.ShareCodes.dialog(shareHost()) : '';
    const noNet = networkBanner && /class="(action-bar|mission-steps)/.test(body) ? ' no-net' : '';   // only Edit and Upload step back (styles.css)
    const keyBox = keyShown ? '' : keyCard(), needsKey = /^<section class="key-card (?!ready)/.test(keyBox) ? ' needs-key' : '';
    paint(`<div class="app-shell" style="--t:-${((Date.now() % 12000) / 1000).toFixed(2)}s"><div id="page-content" class="layout${PART === 'main' ? ' no-rail' : ''}" ${power || window.PopCard?.by() || shcDlg || window.CarEditor?.isOpen() ? 'inert' : ''}>${PART === 'main' ? '' : `<aside class="sidebar">${PART === 'side' ? '' : brand}${sideCards}<div class="side-foot">${power ? '' : topControls()}<span class="edition">${esc(t('version'))} <span class="mono">${esc(state?.version || '—')}</span></span></div></aside>`}${PHONE ? `<div class="phone-scrim" data-action="phoneMenu" aria-hidden="true"></div>` : ''}${PHONE ? fsSheet() : ''}<div class="content${noNet}${needsKey}">${PHONE && !power ? phoneBar(step) : ''}${power ? '' : mockPanel(false)}${power || xo ? '' : newsBar()}${power ? '' : acctBar()}${progressHead(step)}${quitError ? `<div class="banner" role="alert">${esc(t(quitError))}</div>` : ''}${networkBanner}${keyBox}${view && view !== 'accounts' && running() && !(view === 'friends' && frLive()) ? `<div class="banner info" role="status"><span>A task is still running.</span>${button('Back to task','closeView','small-btn')}</div>` : ''}${xo ? '' : subnetWarning(step)}<main class="main-card" ${enter}aria-labelledby="screen-title" aria-busy="${pending}">${body}</main><footer class="footer"><p class="foot-main">${esc(t(xo ? 'xoFooter' : 'footer'))}</p></footer></div></div>${power ? powerView() + mockPanel(true) : ''}${power || xo ? '' : whatsNewView() + discordWelcome() + membersView() + swapInfoView()}${power || xo ? '' : membersPop()}<div class="toasts" id="toasts" aria-live="polite">${toastsHtml()}</div><div class="screen-reader" role="status" aria-live="polite">${esc(exited || offline ? t(exited ? 'quitDone' : 'offline') : state ? (xo && state.job?.stage === 'ready_to_upload' ? t('xoReadyStage') : copy().stages[state.job?.stage]) || (xo ? xoSteps()[Math.max(1, step) - 1] : t('steps')[step]) : t('loading'))}</div></div><div id="win-root" ${power || shcDlg ? 'inert' : ''}>${studioView()}${rpView()}${scPickView()}${gpAddView()}</div><div id="pop-root" ${power || shcDlg ? 'inert' : ''}>${window.PopCard ? window.PopCard.html(outfitsHost()) : ''}</div><div id="shc-root">${shcDlg}</div>`);
    document.documentElement.lang = window.UI_LANGUAGES[lang].locale;
    document.documentElement.classList?.toggle('menu-open', PHONE && menuOpen && !power);
    document.documentElement.classList?.toggle('no-trial', xboxOnly());   // 2026-12-15 the Xbox edition shows no Trial labels (styles.css)
    const live = running() && pctTarget !== null ? `${Math.round(pctTarget)}% · ` : running() ? '… ' : state?.job?.stage === 'uploaded' && state.job.status === 'done' ? '✓ ' : '';
    document.title = xboxOnly() ? `${live}GTA VI Save Editor · Xbox` : `${live}AstraXO · GTA VI Save Editor · ${t('subtitle')}`;   // 2026-12-14: no Astra XO name in the Xbox edition
    for (const id of open) { const el = document.getElementById(id); if (el) el.open = true; }
    { const lb = root.querySelector('.logs pre'), sb = root.querySelector('.sidebar'), rl = reviewTop && root.querySelector('#review-list');
      if (lb) lb.scrollTop = logAtEnd ? lb.scrollHeight : logTop;
      if (sb) sb.scrollTop = sideTop;
      if (rl) rl.scrollTop = reviewTop;
      if (stTops) { const x = root.querySelector('.studio .st-body'), y = root.querySelector('.studio .st-side'); if (x) x.scrollTop = stTops[0]; if (y) y.scrollTop = stTops[1]; }
      stKeyWas = stKey;
      if (Math.abs(window.scrollY - pageY) > 1) window.scrollTo(0, pageY); }
    if (ipValue && document.getElementById('ip')) document.getElementById('ip').value = ipValue;
    const nextFocus = focusId && document.getElementById(focusId);
    if (nextFocus && !(power && nextFocus.closest('#page-content'))) {
      nextFocus.focus({preventScroll:true});
      if (selection && typeof nextFocus.setSelectionRange === 'function') try { nextFocus.setSelectionRange(...selection); } catch { /* Non-text input. */ }
    } else if (power) document.getElementById('power-dialog').focus({preventScroll:true});
    else if (focusId === 'power-dialog' || focus?.closest('.power-layout')) document.getElementById('screen-title')?.focus({preventScroll:true});
    // 2026-12-12 a car's code window: the keyboard stays in it (also when a button in it is off while a code is made)
    if (shcDlg) { const a = document.activeElement; if (!a || a.disabled || !a.closest?.('#shc-root')) document.getElementById('shc-dlg')?.focus?.({preventScroll:true}); }
    sgWatch();
    spyChapter();
    tick();
    animatePct();
    animateMeters();
    window.OutfitStudio?.after?.(root, studioHost());   // 2026-12-10 Outfit studio: a 3D stage keeps its own element
    window.Car3D?.after(root, car3dHost());             // 2026-12-13 Car Studio 3D: the same
    vfPlace();   // 2026-12-11: an open car drop-down keeps its place
    window.PopCard?.after(); if (edCat === 'outfits') window.OutfitsPage?.after(outfitsHost()); if (edCat === 'vehicles') window.GaragePage?.measure(); if (edCat === 'money') window.MoneyPage.after(moneyHost());
  }
  function acceptState(next) {
    const changed = JSON.stringify(state) !== JSON.stringify(next);
    astraxoLocked = false;
    const html = document.documentElement;      // inside Astra XO: its sidebar, logo and galaxy frame this page
    if (html && html.classList) html.classList.toggle('embedded', next.host === 'astraxo');
    const recovered = offline;
    offline = false; failures = 0;
    if (recovered) accountRetry = null;   // the engine may have restarted meanwhile, and its job numbers with it
    if (state?.job?.id !== next.job?.id || state?.readyToUpload !== next.readyToUpload || state?.console?.host !== next.console?.host) deleted = false;
    // review 1 of 1.0.3 (R8): Add a folder (a swap_folder job) keeps the edit page with prepared changes, where Save Swap is
    if ((state?.job?.id !== next.job?.id && next.job?.kind !== 'swap_folder') || state?.console?.host !== next.console?.host || state?.user?.id !== next.user?.id) editAgain = false;
    if (picksGone && next.job?.status === 'done' && ['patch','restore'].includes(next.job.kind) && (state?.job?.id !== next.job.id || state?.job?.status !== 'done')) picksGone = null;   // wave 3a: a new Prepare or Restore original (also for a save without a saved-at stamp)
    // 2026-12-12 (audit): the Prepare this page posted has ended: done, the outfit places it wrote are the ones the Upload
    // pages name for that save (wearPrep); refused, what was prepared before stays
    if (wearSent && next.job?.kind === 'patch' && ['done','error','cancelled'].includes(next.job.status) && (wearSent.job == null || String(next.job.id) === String(wearSent.job))
      && (state?.job?.id !== next.job.id || state?.job?.status !== next.job.status)) { if (next.job.status === 'done') wearKeep(next); wearSent = null; }
    // 1.0.3 Restore my saves (review 1): the swap made in it has ended (done: Upload is next, restoreLine); a Download that
    // failed while it is under way ends it (its error card still offers it: restoreFail), and so does another PS5
    if (restoreSwap != null && next.job && String(next.job.id) === String(restoreSwap) && ['done','error','cancelled'].includes(next.job.status)) { if (next.job.status === 'done' && restoreOn) restoreOn = 'swapped'; restoreSwap = null; }
    if (restoreOn && next.job?.kind === 'download' && ['error','cancelled'].includes(next.job.status) && (state?.job?.id !== next.job.id || state?.job?.status !== next.job.status)) { restoreEnd(); restoreSwap = null; restoreFail = next.job.id; }
    if (state && state.console?.host !== next.console?.host) { restoreEnd(); restoreSwap = null; }
    let restoreInto = false;   // review 2: its Download is done: "Into" becomes the newest save (the new one of step 1), below
    if (!MOCK && view === 'restore' && state && !state.console && next.console) void Promise.resolve().then(()=>loadAux('swap'));   // a PS5 now: the guide lists the saves
    { const was = state?.garlic, now = next.garlic;   // a login that started or finished since, or a key that arrived: the failed request is old news
      if (keyUi.error && now && ((['pending','done'].includes(now.login?.status) && now.login.status !== was?.login?.status) || (now.hasKey && was?.hasKey === false))) keyUi.error = ''; }
    if (state?.job && next.job && state.job.id === next.job.id && state.job.status === 'running' && ['error','cancelled'].includes(next.job.status) && next.job.kind === 'download') cm.dlWant = false;
    if (!MOCK && state?.job && next.job && state.job.id === next.job.id && state.job.status === 'running' && next.job.status === 'done') {
      const done = {download:'Saves ready to edit',refresh_users:'User list updated',account:'Account loaded',patch:'Changes prepared — ready to upload',upload:'Upload complete',pair:'PS5 paired',restore:'Originals ready to upload',swap_folder:'Saves from the folder added to Save Swap',xbox_open:t('xbOpened'),xbox_write:t('xbWritten'),xbox_restore:t('xbRestored')}[next.job.kind];
      // 2026-12-08 owner: "when he download it to upload it, it will not send him to editor! it will get him back to the community
      // save share to click it": a download started from Share a save comes back there, its saves on top
      // 1.0.3 Restore my saves: its Download is done, so Save Swap opens with the saves this PC kept, its line on top; its
      // upload (or Restore original) ends it. Review 1: every download of the user shows (the save wanted back is in an older
      // one: swap.older), not Favorites or Pick several; a swap made before this new download is gone with it. Review 2:
      // "Into" is the newest save of this download (step 1's new save), not a save picked before it (restoreInto)
      if (next.job.kind === 'download' && restoreOn && !cm.dlWant) { restoreOn = 'on'; restoreInto = true; view = ''; editAgain = false; swapOpen = true; swap.pick = ''; swap.older = 'restore'; swap.tab = ''; swap.multi = false; void loadAux('swap').then(()=>document.querySelector?.('#swap-box')?.scrollIntoView?.({block:'start',behavior:'smooth'})); }
      if (['upload','restore'].includes(next.job.kind)) restoreEnd();
      if (next.job.kind === 'download') cm.sure = '';
      if (next.job.kind === 'download' && cm.dlWant === 'friends') { view = 'friends'; fr.mode = 'get'; fr.target = ''; cm.dlWant = false; editAgain = false; }   // 0.8.8: back to the friend's code that was typed
      if (next.job.kind === 'download' && ['get','back'].includes(cm.dlWant)) { view = 'community'; cm.tab = cm.dlWant; cm.slot = ''; cm.dlWant = false; editAgain = false; if (cm.tab === 'back') void Promise.resolve().then(bkLoad); }   // 0.8.8: back to the shared save (or the backup) that was open
      if (next.job.kind === 'download' && cm.dlWant) { cm.dlWant = false; view = 'community'; cm.tab = 'share'; cm.glow = ''; cm.older = false; editAgain = false;
        if (!cm.share.sending) cm.share = {...cm.share, source:'', card:null, loading:false, error:''};   // a new start: the old pick goes
        void loadAux('swap').then(()=>{
          const items = (aux.swap?.data?.items || []).filter(i=>!/^(Folder|Friend|Community): /.test(i.user || '') && /^\d{8}-\d{6}$/.test(i.where || '') && !swapLab(i.id).del);
          const who = state?.user?.name, pool = items.some(i=>i.user === who) ? items.filter(i=>i.user === who) : items;
          const w = pool.reduce((m,i)=>i.where > m ? i.where : m, '');
          if (w) { cm.from = {kind:'ps5', user:pool.find(i=>i.where === w).user, where:w}; toast('Downloaded. Tap the save you want to share.'); render(); document.querySelector?.('.cm-fresh')?.scrollIntoView?.({block:'center',behavior:'smooth'}); }
        }); }
      if (next.job.kind === 'swap_folder') { swap.user = swap.want; swap.pick = '';
        // 0.6.2 (owner: "maybe they want to share there own save from the folder"): back to Share a save, the folder's saves first
        if (view === 'community' && cm.folderWant) { cm.folder = cm.folderWant; cm.folderWant = ''; cm.tab = 'share'; }
        else if (view === 'friends' && fr.folderWant) { fr.folder = fr.folderWant; fr.folderWant = ''; fr.mode = 'file'; fr.source = ''; }   // Share with Friends: Upload a PS5 Save
        else { swapOpen = true; swap.tab = ''; swap.showAll = false; swap.newFrom = swap.want; }   // 2026-12-08 (owner): leave Favorites, show the new save
        if (view === 'libedit') libWant = swap.want;
        void loadAux('swap').then(()=>{   // the newest save from it is ticked and glows
          // 2026-12-08 owner: "when i click ok ... should straight away show ... glow and show me which one": Share a save picks
          // the save that came from the folder, it glows ("Just added") and the page scrolls to it
          if (view === 'community' && cm.tab === 'share' && cm.folder && !cm.share.sending) {
            const mine = (aux.swap?.data?.items || []).filter(i=>i.user === cm.folder && !swapLab(i.id).del);
            cm.from = {kind:'folder', user:cm.folder};
            if (mine.length) { cm.glow = mine[0].id; void cmLoadCard(mine[0].id); toast(`Picked: ${mine[0].subtitle || mine[0].file}. It glows below.`);
              document.querySelector?.('.cm-src.glow')?.scrollIntoView?.({block:'center',behavior:'smooth'}); }
          }
          const got = (aux.swap?.data?.items || []).filter(i=>(i.user || 'Unknown user') === swap.newFrom && !swapLab(i.id).del);
          if (swapOpen && got.length && !swap.multi && !blocked()) { swap.pick = got[0].id; render(); void loadSwapCars(swap.pick); }
        }); }
      // Share with Friends: the friend's save is in; the usual Upload screen sends it (its top line says whose it is)
      if (next.job.kind === 'friend') { fr.arrived = {...(next.job.friend || {})}; if (view === 'friends') { view = ''; fr.mode = ''; fr.code = ''; } editAgain = false; toast(tv('frArrivedT',{name:fr.arrived.from || t('frAFriend')})); chime(); }
      if (next.job.kind === 'upload') fr.arrived = null;
      if (fr.back && ['download','account'].includes(next.job.kind)) { view = fr.back; fr.back = ''; }   // Get my saves / Switch from Share with Friends: back there
      if (done) { toast(done); if (['download','account','upload'].includes(next.job.kind)) chime(); }
    }
    if (state?.user?.id !== next.user?.id) { cm.sure = ''; cm.slot = ''; if (cm.bk.items && !cm.bk.loading && !MOCK) { cm.bk = {...cm.bk,slot:''}; if (view === 'community' && cm.tab === 'back') void Promise.resolve().then(bkLoad); } }   // 0.8.8: whose backups are "mine" is asked again
    state = next;
    if (next.xboxOnly === true) void xoLook(next);   // 2026-12-14 the Xbox edition: the folders' names, when what was found changes
    if (restoreInto) selected = '';   // syncDraft (render) picks the newest normal save of the new state, as on a first download
    membersNews(next);
    if (doc.wait && next.job && next.job.id > doc.jobBefore && next.job.status !== 'running') {   // Save Doctor's fix ended: done, scan again (before / after)
      doc.wait = false;
      if (next.job.status === 'done') { doc.after = true; void loadDoctor(doc.slot, true); }
    }
    if (running() && state.job.needPower) {
      if (powerJob !== state.job.id) { powerJob = state.job.id; powerStart = Date.now(); }
    } else { powerJob = null; powerStart = 0; }
    if (changed || recovered) render();
  }
  function tick() {
    const clock = document.getElementById('elapsed');
    if (clock && state?.job) clock.textContent = elapsedText(state.job);
    if (toasts.some(x=>x.until <= Date.now())) { toasts = toasts.filter(x=>x.until > Date.now()); paintToasts(); }
    const gw = document.getElementById('garlic-wait');
    if (gw) gw.textContent = waitLeft(gw.dataset.until);
    const gc = document.getElementById('gs-clock'), gq = document.getElementById('gs-quiet'), g = garlicJob();   // 0.3.3: the GarlicSaves wait
    if (gc && g) gc.textContent = gsClock(g);
    if (gq && g) gq.textContent = gsQuiet(g);
    sgAgain();
    const el = document.getElementById('countdown');
    if (!el) return;
    const seconds = Math.max(0,300-Math.floor((Date.now()-(powerStart || Date.now()))/1000));
    el.textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    if (!seconds) document.getElementById('timer-note').textContent = t('timeElapsed');
  }
  // The picks a change carries (notes\contract-0.4.0.md section 7); only when newValue is exactly value + the picks.
  function changePick(src, inv, value, newValue) {
    const fits = list => list.length > 0 && newValue === value + list.length;
    if (src === 'characters') return CH && newValue === 1 ? CH.change(inv) : {};   // 2026-12-11 Characters: the look, with or without its clothes
    if (src === 'properties') { const ids = [...propPick]; return fits(ids) ? {ids} : {}; }
    if (src === 'upgrades') { const picks = Object.fromEntries([...upPick].filter(([, x])=>x.size).map(([k, x])=>[k, UP_ORDER.filter(u=>x.has(u))])); return upCount() && newValue === value + upCount() ? {picks} : {}; }
    if (src === 'garagemove') { const m = [...gmoves].map(([g, x])=>({g, to:x.to, k:x.k})), gone = [...gpGone, ...scGone]; return (m.length || gone.length) && newValue === 1 ? {...(m.length ? {moves:m} : {}), ...(gone.length ? {swap:gone} : {})} : {}; }
    if (src === 'wardrobe') { const base = wardBase(inv); return base.length && newValue === Math.min(wardItem(inv)?.max ?? newValue, value + base.length) ? {pick:base} : {}; }
    if (src === 'garment') { const x = wardExtras(inv), c = [...wardUi.custom[inv]].map(([h, v])=>[h, v.slot]);   // 2026-12-04: + codes added by hand
      return x.length + c.length > 0 && newValue === value + x.length + c.length ? {pick:x, ...(c.length ? {custom:c} : {})} : {}; }
    if (src === 'phone') { const coming = [...repl].filter(([,x])=>x.way === 'phone').map(([,x])=>x.id), ids = [...coming, ...[...basket.veh].filter(id=>!coming.includes(id))].map(id=>studioPick(id)), tune = tunePicks(), sw = replOut('phone');   // pick[i] comes in for swap[i], plain adds after them
      if (sw.length) return newValue === value + ids.length - sw.length && ids.length >= sw.length ? {pick:ids, ...(tune.length ? {tune} : {}), swap:sw} : {};
      return tune.length && newValue === value + ids.length ? {pick:ids, tune} : fits(ids) ? {pick:ids} : {}; }
    if (src === 'gunkit') { const p = [...basket.guns[inv]].map(([w,k])=>({w,parts:Object.values(k.parts).filter(Boolean),finish:k.finish || null,wear:!!(k.finish && k.wear),...(k.finishes?.length ? {finishes:k.finishes} : {})})); return fits(p) ? {pick:p} : {}; }
    if (src === 'named') { const p = [...basket.named[inv]], e = new Set(oeEmptied(inv)), c = [...basket.nclear[inv]].filter(s=>!e.has(s)), N = catGet('outfits', inv)?.named, pl = N ? namedPlaces(inv, N) : [], al = namedAllow(inv, p);
      if (!(p.length || c.length || e.size) || newValue !== value + p.length - c.length - e.size) return {};
      // the places the Outfit editor empties (oeEmptied) are not the list's: its count leaves them out, and with nothing else the list sends nothing
      return p.length || c.length ? {pick:p,...(c.length ? {clear:c} : {}),...(pl.length ? {place:pl} : {}),...(al.length ? {allow:al} : {}),...(e.size ? {newValue:value + p.length - c.length} : {})} : {byEditor:true}; }
    if (src === 'preset') { const p = [...basket.presets[inv]], w = wearOnly(inv), pc = [...basket.pieces[inv].values()].map(i=>pieceOf(inv, i)?.item).filter(Boolean);
      const dr = [...basket.drops[inv]];
      if (pc.length) return !dr.length && pc.length === basket.pieces[inv].size && basket.wear[inv] == null && newValue === value + p.length + piecesExtra(inv) ? {pick:p,pieces:pc} : {};
      return (p.length || w !== null || dr.length) && newValue === value + p.length - dr.length ? {pick:p,wear:basket.wear[inv] ?? null,...(dr.length ? {drop:dr} : {})} : {}; }
    return {};
  }
  // Demo scenes only: picks a scene starts with, put in as the boxes would (the same rules hold).
  function demoPicks(p) {
    for (const idx of p.garage || []) { const c = carItems().find(x=>x.idx === idx && !x.value); if (c) draft[itemKey(c)] = '1'; }
    for (const old of p.veh || []) { const id = vehId(old, vehCat()), c = (vehCat()?.items || []).find(x=>x.id === id); if (c && !c.owned && !c.locked && phoneNow().left > 0) basket.veh.add(id); }
    for (const [n, id, k] of p.guns || []) { const g = gunOf(n, id); if (!g) continue; const q = gunPick(n, id); Object.assign(q, {add:!g.owned, finish:'', parts:{}, wear:false}, k || {}); if (!g.owned && !canKit(n, g) && !gunRowOf(g)) basket.guns[n].delete(id); else gunSettle(n, g); }
    for (const [n, slot] of p.drops || []) if (dropsOf(n, catGet('outfits', n)).some(x=>x.slot === slot)) basket.drops[n].add(slot);
    for (const [n, i, wear] of p.presets || []) { const x = presetOf(n, i), L = catGet('outfits', n); if (x && L && !x.locked && basket.presets[n].size < presetCap(n, L)) { basket.presets[n].add(i); if (wear) basket.wear[n] = i; } }
    for (const n of p.wearMain || []) if (rowOf('outfitwear', n)?.value === 1) basket.wearMain[n] = true;
    for (const [n, list] of p.ward || []) for (const i of list) { const x = (wardUi.data[wardKey(n)] || []).find(y=>y.i === i); if (x && pieceOpen(n, x)) wardUi.sel[n].add(i); }
    if (p.kit) { armory.who = p.kit[0]; gunUi.kit = p.kit[1]; }
    if (p.who !== undefined) { presetUi.who = p.who; wardUi.who = p.who; }
    if (p.q) vehUi.q = p.q;
    syncPicks();
  }
  function setScenario(id) {
    if (!MOCK) return;
    const fixture = window.SaveDemo.create(id);
    exited = id === 'quit_done'; quitError = id === 'quit_busy' ? 'quitBusy' : '';
    scenario = id; consoles = fixture.consoles; searched = true; pending = false; localError = null; dismissedError = ''; deleted = false; draftVersion = ''; powerJob = null;
    keyUi = {value:'',error:'',keyError:'',readyOn:'',demoAt:0};
    restoreEnd(); restoreSwap = restoreFail = null;   // 1.0.3: every scene starts without Restore my saves under way, but the two below
    if (fixture.view || ['history','health','accounts','about','testmode','doctor','community','friends','restore'].includes(view)) view = fixture.view || '';
    fr = {...FR0(),...(fixture.friends || {})};   // Share with Friends scenes (friends, friends_ps5, friends_code, friends_get, friends_receive)
    if (fixture.community) cm = {...cm,user:null,login:CM_LOGIN0(),...fixture.community,th:fixture.community.th || CM_TH0(),share:{...CM_SHARE0(),...(fixture.community.share || {})}};
    doc = {...DOC0,...(fixture.doctor || {})};   // Save Doctor scenes bring their scan (doctor, doctor_scan, doctor_healthy, doctor_fixed)   // a scene may open a tool page (History); the others close it, and Switch account (Choose account opens it)
    unlockTab = fixture.tab || 'vehicles'; edCat = fixture.tab || fixture.way ? CATS.find(c=>(c.tabs || []).includes(unlockTab))?.id || 'vehicles' : 'money'; vehUi = {way:'scooter',cls:'all',sub:'',q:'',page:1,hideTrials:false,side:''}; gunUi = {kind:'all',kit:null}; presetUi = {who:0}; wardUi.group = 'all'; wardUi.open.clear(); wardUi.full.clear(); wardUi.cur.clear(); wardUi.wide.clear(); window.PopCard?.reset(); window.MoneyPage.reset(); window.OutfitsPage?.reset(); window.CommunityCars?.reset();
    ins = id.startsWith('inspect') ? {...INS0,...window.SaveDemo.inspectScene(id)} : {...INS0}; if (!id.startsWith('inspect') && view === 'inspect') view = '';   // Inspect save scenes (inspect, inspect_source); the others leave its page
    acceptState(fixture.state);
    restoreOn = fixture.restore || false; if (restoreOn) editAgain = false;   // restore_saves_edit ('on'), restore_saves_upload ('swapped'); after acceptState: another PS5 ends it
    offline = id === 'offline'; render();
    if (fixture.view) void loadAux(fixture.view);
    scUi = {pick:!!fixture.cars?.add,cls:'all',q:fixture.cars?.q || '',lq:'',enter:0};
    if (fixture.community?.share) { aux.cmDemo = true; void loadAux('swap'); }   // the Share scene picks from the demo Save Swap list
    else if (aux.cmDemo) { aux.cmDemo = false; aux.swap = {}; }                     // and leaves it as it found it for the next scene
    if (id.startsWith('inspect')) { aux.insDemo = true; void loadAux('swap'); }    // Inspect save scenes pick from the demo Save Swap list
    else if (aux.insDemo) { aux.insDemo = false; aux.swap = {}; render(); }                // and leave it as they found it for the next scene
    if (fixture.view === 'restore' || fixture.restore) { aux.rsDemo = true; void loadAux('swap'); }   // 1.0.3: Restore my saves lists the demo Save Swap list
    else if (aux.rsDemo) { aux.rsDemo = false; if (!aux.cmDemo && !aux.insDemo) { aux.swap = {}; render(); } }   // and leaves it as it found it
    if (fixture.load) { for (const [kind, inv] of fixture.load) void (kind === 'wardrobe' ? loadWardrobe(inv) : loadCatalog(kind, inv)); demoPicks(fixture.picks || {});
      if (fixture.cars) { vfUi.open = fixture.cars.fam ?? null; if (fixture.cars.studio) { const x = fixture.cars.studio; if (x.build) studio.set(x.id, x.build); studioOpen(x.id, '', x.tab); if (x.slot) studioUi.modSlot = x.slot; } }
      render(); }
  }
  // All real transport is centralized. Mock returns before reaching fetch.
  async function request(action, body = {}) {
    if (MOCK) throw new Error('Demo must never enter real transport');
    const response = await fetch(`/api/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(action === 'pick_folder' || (action === 'xbox_paths' && body.pick) ? 900000 : action === 'xbox_paths' ? 60000 :/^(comm_(share|photo|list|card|like|report|delete|moderate)|friend_(send|delete))$/.test(action) ? 180000 : 15000)});
    let result;
    try { result = action === 'quit' && response.ok ? {} : await response.json(); } catch { throw {code:'request_failed',detail:`HTTP ${response.status}`}; }
    if (!response.ok) throw {code:result.error || 'request_failed',detail:result.detail || ''};
    if (action === 'patch') wearSend(body, result);   // 2026-12-12: the outfit places this Prepare writes (the Upload pages)
    return result;
  }
  async function readState() {
    if (MOCK || exited || quitting) return;
    const version = mutation, serial = ++readSerial;
    try {
      const response = await fetch('/api/state',{cache:'no-store',signal:AbortSignal.timeout(5000)});
      if (response.status === 401) { if (!astraxoLocked || !offline) { astraxoLocked = true; offline = true; render(); } return; }
      if (!response.ok) throw new Error('state unavailable');
      const next = await response.json();
      if (!next || typeof next.paired !== 'boolean' || !Array.isArray(next.slots)) throw new Error('invalid state');
      if (version === mutation && serial === readSerial) acceptState(next);
    } catch {
      if (version === mutation && serial === readSerial) { failures++; if (failures >= 3 && !offline) { offline = true; render(); } }
    }
  }
  async function poll() { if (exited) return; await readState(); if (view === 'phone' && !aux.phone?.loading && Date.now() - phoneAt > 3000) void loadPhone(); if (!exited) setTimeout(poll,1000); }
  // Save Doctor: the scan has shown long enough (on the page's one-second tick, demo too)
  function docTick() { if (doc.data && !doc.revealed && !doc.loading && Date.now() - doc.at >= DOC_MIN) { doc.revealed = true; doc.shownAt = Date.now(); render(); } }
  function mockAction(action, body = {}) {
    if (action === 'forget_account') { state.accounts = (state.accounts || []).filter(a=>a.owner !== body.owner); render(); return; }
    const map = {discover:'connect',console:'pair',pair:'pair_waiting_console',download:'connecting',refresh_users:'connecting',patch:'patching',swap:'patching',swap_many:'patching',upload:'preparing',restore:'restore',account:'edit'};
    if (action === 'network') { localError = null; dismissedError = errorKey(); state.network = {ok:true,proxy:false}; render(); return; }
    if (action === 'ipv6_on') { state.ipv6 = {...state.ipv6,ok:true,fix:false,windows:false,last:'on'}; render(); return; }
    if (/^xbox_/.test(action)) { toast('Demo: the Xbox (VODKA) saves on this PC would be read or written here'); return; }   // 2026-12-14 Trial: no demo Xbox scene
    if (action === 'cancel') { setScenario({pair:'pair',download:'download',patch:'edit',upload:'upload',restore:'upload'}[state.job.kind] || 'edit'); return; }
    if (map[action]) {
      const sameSubnet = state?.console?.sameSubnet;
      setScenario(map[action]);
      if (state.console && !['discover','console'].includes(action)) {
        state.console.sameSubnet = sameSubnet;
        render();
      }
    }
  }
  async function perform(action,body = {}) {
    // Back to editor: the edit page, also when prepared changes wait for upload (they stay prepared; Go to upload is on it)
    if (action === 'dismiss') { localError = null; dismissedError = errorKey(); editAgain = !!state?.readyToUpload; view = ''; render(); return; }
    if (action === 'accounts') { localError = null; dismissedError = errorKey(); view = 'accounts'; openDd = ''; pickConsole = false; render(); return; }   // Choose account: Switch account, nothing sent
    if (action === 'refresh') { localError = null; if (MOCK) { dismissedError = errorKey(); render(); } else await readState(); return; }
    if (pending || offline || exited || quitting) return;
    if (running() && !['cancel','choose_account','ipv6_on'].includes(action)) return;
    if (action === 'cancel' && protectedTransfer()) return;
    if (['swap','swap_many'].includes(action) && upOld()) { upLead(); return; }   // 2026-12-12: after an Upload, a new download first (Save Doctor: doctorFix)
    if (!['network','discover','console','cancel','forget_account','ipv6_on','xbox_open'].includes(action) && state?.network?.ok !== true) return;
    if (action === 'xbox_open') {   // 2026-12-14: reading the Xbox saves starts a new session: say what is dropped or lost first
      if (xbox() && state?.xbox?.written && !window.confirm(t('xbRereadAsk'))) return;
      if ((state?.readyToUpload || changeCount() > 0) && !window.confirm(t('xbDropAsk'))) return;
    }
    if (action === 'upload' && (!deleted || subnetMismatch() || savesBlocked())) { localError = null; dismissedError = errorKey(); render(); return; }
    if (KEY_WAITS.includes(action) && needKey()) return;   // no GarlicSaves key yet: the key card comes first (the buttons say so)
    if (action === 'patch') {
      if (!canPatch()) return;
      body = {slot:selected,...(selected === LIB ? {libName:(root.querySelector('#lib-name')?.value || '').trim(),libMode:libSaveMode === 'new' ? 'new' : 'overwrite'} : {}),changes:getChanges().filter(i=>i.newValue !== i.value || keepsRow(i) || (i.kind === 'phonecars' && !!tuneRow())).map(i=>{ const {src,inv,idx,value,newValue} = i; return {src,inv,idx,value,newValue,...changePick(src, inv, value, newValue),...garageSwap(i),...(i.kind === 'bank' && keepsRow(i) ? {repair:true} : {})}; }).filter(c=>!c.byEditor),...(selected !== LIB && oeBody() ? {outfitEditor:oeBody()} : {}),...(selected !== LIB && pkBody() ? {pocket:pkBody()} : {}),...(selected !== LIB && ttBody() ? {tattoos:ttBody()} : {}),...(cxCount() ? {completion:CX.body()} : {}),...(selected !== LIB && trBody() ? {trophies:trBody()} : {})};
    }
    if (MOCK) { mockAction(action,body); return; }
    pending = true; localError = null; dismissedError = errorKey(); mutation++; render();
    try {
      const result = await request(action,body);
      if (['swap','swap_many'].includes(action) && restoreOn) restoreSwap = (result?.job && typeof result.job === 'object' ? result.job.id : result?.job) ?? null;   // 1.0.3: the swap of Restore my saves (acceptState)
      if (action === 'discover') { consoles = result.consoles || []; searched = true; }
      if (action === 'network' && state) state.network = result;
      if (action === 'account' && Number.isInteger(result.job)) accountRetry = {job:result.job,body};   // its Retry sends this account again
      if (action === 'open_export') toast('Folder opened in Explorer');
      if (action === 'console') { pickConsole = false; acceptState(result); }
      else if (result.job && typeof result.job === 'object' && state) acceptState({...state,job:result.job});   // the engine answers {"job": <id>}: the re-read below brings the job
      await readState();
    } catch (error) {
      localError = {code:error.code || 'request_failed',detail:error.detail || '',action,body};
      // A response may be lost after the backend accepted the command. Re-read, never auto-retry POST.
      await readState();
      if (running()) localError = null;
    } finally { pending = false; render(); }
  }
  // Garage planner drag & drop (mouse); tap a car then a spot works everywhere (phones too)
  const gpSpotAt = event => event.target?.closest?.('.gx [data-to]') || null;   // a frame, or a garage of the street with a free spot
  root.addEventListener('dragstart', event=>{ const el = gpSpotAt(event); if (!el?.dataset?.g || el.getAttribute('draggable') !== 'true') return;
    gpDrag = el.dataset.g; try { event.dataTransfer.setData('text/plain', gpDrag); event.dataTransfer.effectAllowed = 'move'; } catch {} el.classList.add('dragging'); root.querySelector('.gx')?.classList.add('dragging'); });
  root.addEventListener('dragover', event=>{ const el = gpSpotAt(event); if (!el || !gpDrag || el.dataset.g === gpDrag) return; event.preventDefault();
    root.querySelectorAll('.gx .over').forEach(x=>{ if (x !== el) x.classList.remove('over'); }); el.classList.add('over'); });
  root.addEventListener('dragleave', event=>{ const el = gpSpotAt(event); if (el && !el.contains(event.relatedTarget)) el.classList.remove('over'); });
  root.addEventListener('drop', event=>{ const el = gpSpotAt(event); if (!el || !gpDrag) return; event.preventDefault();
    const g = gpDrag; gpDrag = ''; if (gpPlace(g, el.dataset.to || '', Number(el.dataset.k))) gpRender(); });
  root.addEventListener('dragend', ()=>{ gpDrag = ''; root.querySelectorAll('.gx .over,.gx .dragging,.gx.dragging').forEach(x=>x.classList.remove('over','dragging')); });
  if (PARTS && PART === 'main') PARTS.onmessage = (m) => {   // a click in the side part: run it here as if clicked here
    const d = m.data && m.data.click;
    if (!d || typeof d !== 'object') return;
    const b = document.createElement('button');
    for (const [k, v] of Object.entries(d)) if (/^[a-zA-Z]{1,24}$/.test(k)) b.dataset[k] = String(v);
    b.type = 'button'; b.hidden = true; root.appendChild(b); b.click(); b.remove();
  };
  if (PARTS && PART === 'side') PARTS.onmessage = (m) => { if (m.data && m.data.draw) render(); };
  // a card's picture has loaded (PIC_SEEN): show it. load does not bubble, so this listens on the way down
  root.addEventListener('load', event => { const im = event.target, box = im?.closest?.('.feature-pic'); if (!box || String(im.tagName).toLowerCase() !== 'image') return;
    PIC_SEEN.add(im.getAttribute('href')); box.classList?.add('pic-ok'); }, true);
  root.addEventListener('click',event=>{
    const el = event.target.closest('[data-action]');
    if (PART === 'side' && el && PARTS) { event.preventDefault(); PARTS.postMessage({click: {...el.dataset}}); return; }
    if (el && !MOCK) unlockAudio();
    if (openDd && !event.target.closest('.dd')) { openDd = ''; if (!el) { render(); return; } }   // click outside closes the open dropdown
    vfAway(event.target);   // 2026-12-11: and the open versions of a car
    if (wardUi.pop && !event.target.closest('.cl-open')) { wardUi.pop = null; if (!/^ward/.test(el?.dataset.action || '') && !event.target.closest('.cl-dot')) paintClothes(); }   // 2026-12-11 Clothes: a click elsewhere closes the colours (a click that draws the page itself does it on the way)
    if (!el || el.disabled) return;
    const action = el.dataset.action;
    if (action === 'phoneMenu') { menuOpen = !menuOpen; render(); return; }
    if (PHONE && menuOpen && ['openView','goStep','pickAccount','quit'].includes(action)) menuOpen = false;
    if (action === 'preloadNew') { preloadUi.naming = true; render(); document.getElementById('preload-name')?.focus?.(); return; }
    if (action === 'preloadCancel') { preloadUi.naming = false; render(); return; }
    if (action === 'preloadSave') { const p = savePreload(document.getElementById('preload-name')?.value); preloadUi.naming = false; render(); toast(`Preload “${p.name}” saved`); return; }
    if (action === 'preloadUse') { preloadUi.del = ''; void usePreload(el.dataset.id); return; }
    if (action === 'preloadDel') { const id = el.dataset.id; if (preloadUi.del !== id) { preloadUi.del = id; render(); return; } const p = preloads.find(x=>x.id === id); preloads = preloads.filter(x=>x.id !== id); keepPreloads(); preloadUi.del = ''; if (pack.tier === 'pre:' + id) pack.tier = ''; render(); toast(`Preload “${p?.name || ''}” deleted`); return; }
    if (CX?.click(action, el) || CH?.click(action, el)) return;   // 2026-12-10 Completion tab, 2026-12-11 Characters
    if (action === 'xoPick') { void xoPaths({pick:el.dataset.what === 'game' ? 'game' : 'saves'}); return; }   // 2026-12-14 the Xbox edition's folders
    if (action === 'xoSearch') { void xoPaths({}); return; }
    if (action === 'xoForget') { void xoPaths({forget:el.dataset.what === 'game' ? 'game' : 'saves'}); return; }   // 2026-12-15: Use VODKA's settings
    if (action === 'ipToggle') { hideIp = !hideIp; try { localStorage.setItem(IP_KEY, hideIp ? '1' : '0'); } catch { /* this page only */ } render(); toast(t(hideIp ? 'ipHidden' : 'ipShown')); return; }
    if (action === 'tiersToggle') { hideTiers = !hideTiers; try { localStorage.setItem(TIERS_KEY, hideTiers ? '1' : '0'); } catch { /* this page only */ } render(); return; }
    if (action === 'saveFav') { const f = currentSlot()?.file; if (f) { const on = !saveLabel(f).fav; void setFav(on, {file:f}).then(ok=>ok && toast(on ? 'Added to favorites' : 'Removed from favorites')); } return; }
    if (action === 'ddStar') {   // 0.8.9: the star on a row of "Choose a save": no pick, the list stays open
      const f = el.dataset.value, on = !saveLabel(f).fav;
      const back = () => { const b = [...root.querySelectorAll('.dd-star')].find(x=>x.dataset.value === f); b?.focus?.(); };
      void setFav(on, {file:f}).then(ok=>{ back(); if (ok) toast(t(on ? 'favAdded' : 'favRemoved')); });
      return;
    }
    if (action === 'saveRename') { renameOpen = true; render(); document.getElementById('save-rename')?.focus?.(); return; }
    if (action === 'saveRenameCancel') { renameOpen = false; render(); return; }
    if (action === 'saveRenameDone') { const f = currentSlot()?.file, v = String(document.getElementById('save-rename')?.value || '').trim().slice(0, 40); if (f) setSaveLabel(f, {name:v}); renameOpen = false; render(); toast(v ? `Named “${v}” in this tool` : 'Name removed'); return; }
    if (action === 'groupFold') { const g = el.dataset.group; foldUi.set(g, el.getAttribute('aria-expanded') !== 'true'); render(); return; }   // presentation only
    if (action === 'jump' && el.dataset.tab) {   // Vehicles / Weapons: open that Unlocks tab and go straight to it
      if (unlockTab !== el.dataset.tab) { unlockTab = el.dataset.tab; render(); }
      document.getElementById('ed-unlocks')?.scrollIntoView?.({block:'start',behavior:'auto'}); loadOpenTab(); return;
    }
    if (action === 'jump') { if (root.querySelector('.dd-menu')) render(); const sec = document.getElementById(el.dataset.target || ''); const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; sec?.scrollIntoView?.({block:'start',behavior:still ? 'auto' : 'smooth'}); sec?.focus?.({preventScroll:true}); return; }   // presentation only
    if (action === 'ddToggle') { openDd = openDd === el.dataset.dd ? '' : el.dataset.dd; ddAnim = openDd; render(); ddAnim = ''; if (openDd) document.getElementById(`dd-${openDd}-0`)?.focus?.(); return; }
    if (action === 'pickSlot') { openDd = ''; if (!blocked()) selected = el.dataset.value; render(); return; }
    if (action === 'tzOpen') { tzOpen = true; render(); document.getElementById('ps5tz-pick')?.focus?.(); return; }   // 2026-12-12: the PS5's time zone
    if (action === 'openCredit') { void openCredit(el.dataset.kind || '', el.dataset.id || '', el.textContent); return; }
    if (action === 'catShow' || action === 'catRetry') { void loadCatalog(el.dataset.kind, Number(el.dataset.inv) || 0, action === 'catRetry'); return; }
    // 2026-12-11 the Garage page: what opens a window or another page, or takes the car away, closes its card first (review:
    // Remove went past it), and after Remove the keyboard goes to that car's "Keep it". Its Share (2026-12-12) keeps the card:
    // the car's code shows in a small window over it, and closing that window leaves the card where it was
    const gxCard = !!el.closest?.('.gx-pop');
    if (gxCard && ['rpOpen', 'studioOpen', 'scGo', 'gpUnNew'].includes(action)) window.GaragePage?.shut();
    if (scAction(action, el)) { if (gxCard && action === 'scGo') gxKeepFocus(el.dataset.g || ''); return; }
    if (window.OutfitStudio?.action(action, el, studioHost())) return;   // 2026-12-10 Outfit studio (Trial): its ost* actions
    if (window.ShareCodes?.action(action, el, shareHost())) return;      // 2026-12-11 Share codes (Trial): its shc* actions
    if (/^(pop|oz|cc)[A-Z]/.test(action)) { const h = outfitsHost(); if (window.PopCard?.action(action, el, h) || window.OutfitsPage?.action(action, el, h) || window.CommunityCars?.action(action, el, h)) return; }   // 2026-12-11 the pop-out card, Outfits, Community cars
    if (/^(mny[A-Z]|rowMax$|rowReset$)/.test(action) && window.MoneyPage.action(action, el, moneyHost())) return;   // 2026-12-11 the Money page: its cards, and Max and undo of its rows
    if (action === 'vehSide') { vehUi.side = el.dataset.side || ''; render(); return; }
    if (/^gx[A-Z]/.test(action) && window.GaragePage?.action(action, el, garageHost())) return;   // 2026-12-11 the Garage page
    if (window.ShareParts?.action(action, el, partsHost())) return;      // 2026-12-11 Car parts codes (Trial): its shp* actions
    if (action === 'vehClass') { vehUi.cls = el.dataset.cls || 'all'; vehUi.sub = ''; vehUi.page = 1; render(); return; }
    if (action === 'vehSub') { vehUi.sub = vehUi.sub === el.dataset.sub ? '' : (el.dataset.sub || ''); vehUi.page = 1; render(); return; }
    if (action === 'hideTrials') { vehUi.hideTrials = !vehUi.hideTrials; vehUi.page = 1; render(); return; }
    if (action === 'vehMore') { vehUi.page++; render(); return; }
    if (action === 'vehClear') { if (!blocked()) { for (const id of basket.veh) dropShared(id); basket.veh.clear(); syncPicks(); } render(); return; }
    if (action === 'gunKind') { gunUi.kind = el.dataset.kind || 'all'; render(); return; }
    if (action === 'gunKit') { gunUi.kit = gunUi.kit === el.dataset.id ? null : el.dataset.id; render(); if (gunUi.kit) document.getElementById('kit-panel')?.scrollIntoView?.({block:'nearest'}); return; }
    if (action === 'kitDone') { gunUi.kit = null; render(); return; }
    if (action === 'kitReset') { const n = armory.who, g = gunOf(n, gunUi.kit), q = g && basket.guns[n].get(g.id); if (q && !blocked()) { q.finish = ''; delete q.finishes; q.parts = {}; q.wear = false; gunSettle(n, g); syncPicks(); } render(); return; }
    // 2026-12-11 the Clothes page: its clicks draw that page only (paintClothes)
    if (action === 'wardGroup') { wardUi.group = el.dataset.group || 'all'; wardUi.page = 1; paintClothes(true); return; }
    if (action === 'wardFilter') { const f = el.dataset.f || ''; wardUi.f = wardUi.f === f ? '' : f; if (wardUi.f === 'sel') wardUi.group = 'all'; wardUi.page = 1; paintClothes(true); return; }
    if (action === 'wardQClear' || action === 'wardReset') { wardUi.q = ''; if (action === 'wardReset') { wardUi.f = ''; wardUi.group = 'all'; } wardUi.page = 1; paintClothes(true); document.getElementById('ward-search')?.focus?.({preventScroll:true}); return; }
    if (action === 'wardInfo') { wardUi.info = !wardUi.info; paintClothes(); return; }
    if (action === 'wardColours') { clothesColours(el); return; }
    if (action === 'wardSee') { wardUi.cur.set(`${wardUi.who}:${el.dataset.fam}`, Number(el.dataset.piece)); paintCard(el); return; }   // look at an owned colour
    if (action === 'wardPick' && !blocked()) { const n = wardUi.who, i = Number(el.dataset.piece); wardTick(n, i, !wardUi.sel[n].has(i)); paintCard(el); clothesPop(el); return; }
    if (action === 'wardGroupAdd') { const n = wardUi.who, list = wardUi.data[wardKey(n)]; if (list && !blocked()) { const V = wardView(n, list), add = wardBulk(V); if (add.length) { for (const x of add) wardUi.sel[n].add(x.i); wornOwn(n); } else wardTakeOut(n, wardOut(V)); syncPicks(); } paintClothes(); return; }
    if (action === 'wardFamAll' && !blocked()) {   // every colour "Add all" may add; all of them in already: every picked one out again
      const n = wardUi.who, f = clothesFam(n, el.dataset.fam), can = f ? f.pieces.filter(wardRules(n).bulk) : [], sel = wardUi.sel[n];
      if (can.some(x=>!sel.has(x.i))) { for (const x of can) sel.add(x.i); wornOwn(n); }
      else wardTakeOut(n, f?.pieces || []);
      syncPicks(); paintCard(el); clothesPop(el.closest('.cl-cell')?.querySelector('.bx-hit') || el); return;
    }
    if (action === 'testMode') { void setTestMode(!testOn()); return; }
    if (action === 'pickAccount') { openDd = ''; const a = (state.accounts || []).find(x=>String(x.entryId) === el.dataset.value); if (a && !accOpen(a) && !blocked()) void perform('account',{entryId:a.entryId}); else render(); return; }
    if (action === 'pickOwner') { openDd = ''; chosenOwner = el.dataset.value; render(); return; }
    if (action === 'confirmOwner') { void perform('choose_account',{owner:chosenOwner}); return; }
    if (action === 'openView' && ['community','friends'].includes(el.dataset.view) && state?.community === false) return;
    if (action === 'inspectOpen') { inspectOpen(el.dataset.ins || ''); return; }   // 2026-12-10 Inspect save: from Save Doctor or a save's card in Save Swap
    if (action === 'insPick') { if (!ins.loading) void loadInspect(el.dataset.kind === 'slot' ? 'slot' : 'source', el.dataset.id || ''); return; }
    if (action === 'insAll') { ins.all = !ins.all; render(); return; }
    if (action === 'insCopy') { void insCopy(); return; }
    if (action === 'openView') { view = el.dataset.view; openDd = ''; render(); if (view === 'phone') void loadPhone(); else if (view === 'doctor') doctorOpen(); else if (view === 'community') commOpen(); else if (view === 'friends') frOpen(); else if (view === 'lab') void clabLoad(); else if (view !== 'restore' || state?.console) void loadAux(['libedit','restore'].includes(view) ? 'swap' : view); return; }   // 1.0.3: no PS5 chosen, the engine lists no saves (no_console)
    if (action === 'docRescan') { void loadDoctor(docSlot()); return; }
    if (action === 'docSlot') { if (!doc.loading && el.dataset.slot !== docSlot()) { doc = {...DOC0,mockFixed:doc.mockFixed,slot:el.dataset.slot}; void loadDoctor(el.dataset.slot); } return; }
    if (/^(cm|bk)/.test(action) && cmClick(action, el)) return;
    if (action.startsWith('fr') && frClick(action, el)) return;
    if (action === 'docStuck') { doc.stuck = doc.stuck === el.dataset.k ? '' : el.dataset.k; render(); return; }
    if (action === 'docFix') { void doctorFix([el.dataset.id]); return; }
    if (action === 'docCopy') { void docCopy(); return; }
    if (action === 'clabRefresh') { void clabLoad(); return; }
    if (action === 'clabPick') { clab.pick = el.dataset.id; render(); return; }
    if (action === 'clabAll') { clab.all = !clab.all; render(); return; }
    if (action === 'clabSend') { void clabSend(); return; }
    if (action === 'clabDelete') { void clabLoad('lab_delete', {id:el.dataset.id}); return; }
    if (action === 'clabSwap') { view = ''; swapOpen = true; swap.user = 'Claude'; swap.pick = ''; swap.tab = ''; render(); void loadAux('swap'); return; }
    if (action === 'docFixAll') { void doctorFix((doc.data?.problems || []).filter(p=>p.auto).map(p=>p.id)); return; }
    if (action === 'docUpload') { view = ''; editAgain = false; render(); return; }
    if (action === 'carEditor') { if (vehCat() && !blocked()) void window.CarEditor?.open(carEditorHost(), el.dataset.id || '', el.dataset.own || ''); return; }
    if (action === 'studioOpen') { studioOpen(el.dataset.id || '', el.dataset.own || ''); return; }
    if (action === 'rpOpen') { if (replOn()) rpOpen(el.dataset); return; }
    if (action === 'rpClose') { rpUi.open = false; render(); return; }
    if (action === 'rpKeep') { rpUi.keep = !rpUi.keep; render(); return; }
    if (action === 'rpStep') { vfUi = {open:null, sure:''}; rpUi.step = el.dataset.step === 'out' ? 'out' : 'in'; rpUi.q = ''; rpUi.page = 1; render(); return; }
    if (action === 'rpMore') { rpUi.page += 1; render(); return; }
    if (action === 'rpOut') { const c = mineOf(el.dataset.g || ''); if (c && rpCanOut(c)) { rpUi.out = c.g; rpUi.step = rpUi.inId || rpUi.inKey ? '' : 'in'; rpUi.q = ''; rpUi.page = 1; } render(); return; }
    if (action === 'rpIn') { const n = rpUi.way === 'garage' ? null : vehById(el.dataset.id || ''); if (n && crashAsk(n, el)) return; vfUi = {open:null, sure:''}; if (rpUi.way === 'garage') rpUi.inKey = el.dataset.key || ''; else rpUi.inId = el.dataset.id || ''; rpUi.step = rpUi.out ? '' : 'out'; rpUi.q = ''; rpUi.page = 1; render(); return; }
    if (action === 'rpCls') { vfUi = {open:null, sure:''}; rpUi.cls = el.dataset.k || 'all'; rpUi.page = 1; render(); carTop(); return; }
    if (action === 'rpDone' || action === 'rpMod') {
      const c = mineOf(rpUi.out), modId = action === 'rpMod' ? rpUi.inId : '';
      if (!c || !rpCanOut(c) || blocked() || !replOn()) { render(); return; }
      if (rpUi.way === 'garage') { const g = carItems().find(x=>itemKey(x) === rpUi.inKey && !x.value); if (!g) { render(); return; } draft[itemKey(g)] = '1'; repl.set(c.g, {way:'garage',key:itemKey(g)}); }
      else { const n = (vehCat()?.items || []).find(x=>x.id === rpUi.inId); if (!n || !(rpCanIn(n) || basket.veh.has(n.id))) { render(); return; } basket.veh.add(n.id); repl.set(c.g, {way:'phone',id:n.id}); const old = rpUi.keep ? plateOfOld(c, n) : ''; if (old) studio.set(n.id, {...(studio.get(n.id) || {}), p:old}); }
      if (c.k) studio.delete('own:' + c.k);           // a car that goes out is not also changed
      rpUi.open = false; syncPicks(); render(); toast(`${c.name} will be replaced: it goes in with Prepare`);
      if (modId) studioOpen(modId);                   // 0.8.5: Modify first (paint, colours, rims, parts) on the car coming in
      return;
    }
    if (action === 'swapCarsMore') { const id = el.dataset.id || ''; if (swapCarsAll.has(id)) swapCarsAll.delete(id); else swapCarsAll.add(id); render(); return; }
    if (action === 'gpSpot') { const tok = el.dataset.tok || '', to = el.dataset.to || '', k = Number(el.dataset.k); gpLand = new Set();   // a frame of the Garage page
      if (tok) window.GaragePage?.open(tok, garageHost(), el); else if (!blocked()) { gpAdd = {open:true,to,k,q:'',cls:'all',enter:Date.now()}; render(); }
      return; }
    if (action === 'gpBack') { gpHomeward(el.dataset.g || ''); syncPicks(); gpRender(); return; }
    if (action === 'gpUnNew') { const key = String(el.dataset.tok || '').slice(4); gpNew.delete(key); draft[key] = '0'; syncPicks(); gpRender(); return; }
    if (action === 'gpAddClose') { gpAdd.open = false; render(); return; }
    if (action === 'gpCls') { gpAdd.cls = el.dataset.k || 'all'; render(); carTop(); return; }
    if (action === 'gpAddPick') { const key = el.dataset.key || '', c = gpCopy(key); const freeVis = [...gpLayout().values()].flat().filter(x=>!x).length, waiting = carItems().filter(x=>!x.value && draft[itemKey(x)] === '1' && !gpNew.has(itemKey(x)) && !replFor('garage', itemKey(x))).length;
      if (c && waiting >= freeVis) { toast(`${waiting} garage ${waiting === 1 ? 'car is' : 'cars are'} already waiting for a free spot (Garage copies).`, 'error'); gpAdd.open = false; render(); return; }
      if (c && !c.value && !blocked()) { draft[key] = '1'; gpNew.set(key, {to:gpAdd.to, k:gpAdd.k}); gpLand = new Set(['new:' + key]); syncPicks(); window.GaragePage?.show(gpAdd.to); } gpAdd.open = false; gpRender(); window.GaragePage?.reveal('new:' + key); return; }
    if (action === 'rpUndo') { const x = repl.get(el.dataset.g || ''); if (x) { repl.delete(el.dataset.g); if (x.way === 'phone') { basket.veh.delete(x.id); studio.delete(x.id); } else draft[x.key] = '0'; syncPicks(); } render(); return; }
    if (action === 'studioOwn') { studioUi.own = el.dataset.k || studioUi.own; studioUi.modSlot = ''; studioUi.raw = null; render(); return; }
    if (window.Car3D?.action(action, el, {render})) return;      // 2026-12-13 Car Studio 3D: its car3d* actions
    if (action === 'studioClose') { studioUi.id = ''; render(); return; }
    if (action === 'studioTab') { studioUi.tab = el.dataset.tab || 'rims'; studioUi.modSlot = studioUi.open = ''; render(); return; }
    if (action === 'studioSlot') { const v = el.dataset.slot || ''; studioUi.open = studioUi.open === v ? '' : v; render(); return; }   // 2026-12-13: a place of the car, beside the 3D stage
    if (action === 'studioCol') { const v = el.dataset.col || ''; studioUi.col = /^#[0-9a-f]{6}$/i.test(v) ? v : ''; render(); return; }
    if (action === 'studioFam') { studioUi.fam = el.dataset.fam || 'all'; studioUi.page = 1; render(); return; }
    if (action === 'studioMore') { studioUi.page++; render(); return; }
    if (action === 'studioRim') { studioSet('r', el.dataset.h || ''); return; }
    if (action === 'studioPaint') { studioSet('l', el.dataset.h || ''); return; }
    if (action === 'studioArmour') { const a = armourNow(studioCar()), v = el.dataset.v; if (a && /^[012]$/.test(v || '')) studioSet('b', v === String(a.level) ? '' : v); return; }   // 1.1.0
    if (action === 'studioRandom') {    // a random rim (when the car has a rim part) and a random paint job (when it has some)
      const c = studioCar(), info = c?.studio || {}, s = ownPick({...(studio.get(stId()) || {})}), rims = studioData?.ok ? studioData.rims : [];
      const pick = a => a[Math.floor(Math.random() * a.length)];
      if (info.rim && rims.length) s.r = pick(rims).h;
      if ((info.paints || []).length) s.l = pick(info.paints);
      if (c && Object.keys(s).length) { studio.set(stId(), s); render(); }
      return;
    }
    if (action === 'studioMod') {        // one part per slot; 'As it comes' clears the slot
      const id = stId(), sv = ceDrop(ownPick({...(studio.get(id) || {})}), el.dataset.slot), m = {...(sv.m || {})};
      if (el.dataset.h) m[el.dataset.slot] = el.dataset.h; else delete m[el.dataset.slot];
      studioUi.modSlot = el.dataset.slot || '';          // the picture zooms to where this part sits
      if (Object.keys(m).length) sv.m = m; else delete sv.m;
      if (Object.keys(sv).length) studio.set(id, sv); else studio.delete(id);
      render(); return;
    }
    if (action === 'studioKeep') { const p = el.dataset.p || '', on = el.getAttribute('aria-pressed') === 'true'; studioUi.raw = null; studioSet('p', on ? '' : p); return; }
    if (action === 'studioReset') { studioUi.raw = null; studio.delete(stId()); render(); return; }
    if (action === 'studioDone') {      // a typed plate never vanishes without a word
      const c = studioCar(), k = stId(), typed = String(studioUi.raw || '').trim();
      if (typed && !plateLay(studioUi.raw)) { studioUi.tab = 'plate'; render(); document.getElementById('studio-plate')?.focus?.(); toast(t('stPlateBad'), 'error'); return; }
      if (!studioUi.own) studioTick(c); studioUi.id = ''; studioUi.own = ''; syncPicks(); render(); if (c && studio.has(k)) toast(`${c.game || c.name}: ${k.startsWith('own:') ? 'changes saved, they go in with Prepare' : 'build saved'}`); return; }
    if (action === 'newsTry') { void newsSeen(); view = 'phone'; openDd = ''; render(); void loadPhone(); return; }
    if (action === 'newsClose') { void newsSeen(); return; }
    if (action === 'wnClose') { void whatsNewSeen(); return; }
    if (action === 'dcwJoin') { void dcwSeen(true); return; }
    if (action === 'dcwLater') { void dcwSeen(false); return; }
    if (action === 'mbOpen') { mbFresh = new Set((state?.members?.new || []).map(m=>m.id)); mbOpen = true; mbPop = null; render(); void membersSeen(); return; }
    if (action === 'mbClose') { mbOpen = false; render(); return; }
    if (action === 'mbPopClose') { mbPop = null; render(); return; }
    if (action === 'phoneStart') { void loadPhone('phone_start'); return; }
    if (action === 'phoneStop') { void loadPhone('phone_stop'); return; }
    if (action === 'phoneNew') { void (async()=>{ await loadPhone('phone_stop'); await loadPhone('phone_start'); })(); return; }
    if (action === 'fsOpen') { fsUi = {open:true,path:'',data:null,loading:false,error:'',enter:Date.now()}; void fsGo(''); return; }
    if (action === 'fsClose') { fsUi.open = false; render(); return; }
    if (action === 'fsGo') { void fsGo(el.dataset.path || ''); return; }
    if (action === 'fsUse') { fsUse(el.dataset.path || fsUi.path); return; }
    if (action === 'phonePick') { root.querySelector('#phone-file')?.click(); return; }
    if (action === 'libOpen' && !blocked()) { const src = root.querySelector('input[name="lib-src"]:checked')?.value || libPick; if (src) void perform('libedit_open',{source:src}); return; }
    if (action === 'histClear') { histConfirm = true; render(); return; }
    if (action === 'histCancel') { histConfirm = false; render(); return; }
    if (action === 'histClearYes') {
      histConfirm = false;
      if (MOCK) { aux.history = {...(aux.history || {}),data:{items:[]}}; toast('Demo: History would be cleared'); render(); return; }
      aux.history = {...(aux.history || {}),loading:true}; render();
      request('history_clear').then(r=>{ aux.history = {loading:false,error:'',t:Date.now(),data:{items:r.items || []}}; toast('History cleared'); render(); })
        .catch(error=>{ aux.history = {...(aux.history || {}),loading:false,error:error.detail || error.code || String(error)}; render(); });
      return;
    }
    if (action === 'patchNew' && !blocked()) { libSaveMode = 'new'; void perform('patch').finally(()=>{ libSaveMode = ''; }); return; }
    if (action === 'libUser') { libUser = el.dataset.user || ''; libPick = ''; render(); return; }
    if (action === 'libHide' && !blocked()) { void perform('libedit_hide',{ids:[el.dataset.id],hide:el.dataset.hide === '1'}); return; }
    if (action === 'libClose' && !blocked()) { void perform('libedit_close'); return; }
    if (action === 'libSwap') { view = ''; swapOpen = true; render(); void loadAux('swap'); return; }
    if (action === 'closeView') { if (view === 'restore') restoreEnd(); view = ''; histConfirm = false; render(); return; }   // 1.0.3: Back on Restore my saves ends it
    if (action === 'rerunHealth') { void loadAux('health'); return; }
    if ((action === 'rowMax' || action === 'rowReset') && !blocked()) {
      const item = (currentSlot()?.items || []).find(i=>itemKey(i) === el.dataset.key);
      if (item) { draft[itemKey(item)] = money(action === 'rowMax' ? Math.min(rowMaxValue(item), item.max ?? rowMaxValue(item)) : item.value); render(); }
      return;
    }
    if (action === 'carsAll' && !blocked()) {
      let left = (Number(currentSlot()?.garageFree) || 0) - carItems().filter(c=>!c.value && draft[itemKey(c)] === '1').length;
      const phoneBy = phoneByGarage();   // one of each model: a car picked on the phone list is not copied again
      for (const c of carsShown()) if (!c.value && draft[itemKey(c)] !== '1' && left > 0 && !phoneBy.has(c.idx)) { draft[itemKey(c)] = '1'; left--; }
      render(); return;
    }
    if (action === 'maxEverything' && !blocked()) { maxEverything(); return; }
    if (action === 'recordsAll' && !blocked()) { for (const r of recordItems()) if (r.value < r.max) draft[itemKey(r)] = money(r.max); render(); return; }
    if (action === 'recordsClear' && !blocked()) { for (const r of recordItems()) draft[itemKey(r)] = money(r.value); render(); return; }
    if (action === 'outfitWho') { outfitUi.who = Number(el.dataset.who); outfitUi.edit = ''; render(); return; }
    if (action === 'ttZone') { const z = el.dataset.zone || ''; if (tatUi.open.has(z)) tatUi.open.delete(z); else tatUi.open.add(z); render(); return; }   // 2026-12-13 a body part's drop-down
    if (action === 'ttPick' && !blocked()) { const n = outfitUi.who, id = el.dataset.id; if (ttSel(n).has(id)) ttUnpick(n, id); else basket.tatAdd[n].add(id); syncPicks(); render(); return; }   // 2026-12-13 a tattoo's card: pick it to add, or not
    if (action === 'ttOff' && !blocked()) { const n = outfitUi.who, id = el.dataset.id; if (ttSel(n).has(id)) ttUnpick(n, id); else if (basket.tatOff[n].has(id)) basket.tatOff[n].delete(id); else basket.tatOff[n].add(id); syncPicks(); render(); return; }
    if ((action === 'ttOn' || action === 'ttOnAll') && !blocked()) { const n = outfitUi.who, c = aux.tattoos?.data?.characters?.[TT_WHO[n]];   // 2026-12-14: owned, not worn
      for (const id of action === 'ttOn' ? [el.dataset.id] : ttIdle(c).filter(x=>!basket.tatOff[n].has(x))) if (c?.have?.[id]) { basket.tatOff[n].delete(id); basket.tatAdd[n].add(id); }
      syncPicks(); render(); return; }
    if (action === 'ttClear' && !blocked()) { const n = outfitUi.who; for (const id of ttSel(n)) ttUnpick(n, id); basket.tatOff[n].clear(); syncPicks(); render(); return; }
    if (action === 'outfitRename') { outfitUi.edit = el.dataset.item || ''; render(); const f = document.getElementById('outfit-name'); if (f) { f.focus(); f.select(); } return; }
    if ((action === 'outfitsAll' || action === 'outfitsBoth') && !blocked()) { for (const i of action === 'outfitsBoth' ? outfitItems() : outfitItems(outfitUi.who)) if (!i.value) draft[itemKey(i)] = '1'; render(); return; }
    if (action === 'outfitsClear' && !blocked()) { for (const i of outfitItems()) draft[itemKey(i)] = money(i.value); render(); return; }
    if (action === 'oeFix') {   // the bar's "Fix it": Create, on that outfit, with what is wrong in view
      if (!hasOutfits()) return;
      const n = el.dataset.who === '1' ? 1 : 0; presetUi.who = n; window.OutfitStudio.show(n, 's' + (el.dataset.slot || ''), true); window.OutfitsPage.goMake(); openCategory('outfits');
      document.getElementById('ost-save')?.scrollIntoView?.({block:'center'}); return;
    }
    if (action === 'edCat') { const c = CATS.find(x=>x.id === el.dataset.cat); if (!c) return; openCategory(c.id); if (el.dataset.jump) toPane(c.id); return; }
    if (action === 'unlockTab') { unlockTab = el.dataset.tab; edCat = CATS.find(c=>(c.tabs || []).includes(unlockTab))?.id || edCat; render(); if (unlockTab === 'wardrobe') void loadWardrobe(wardUi.who); else loadOpenTab(); return; }
    if (action === 'wardWho') { wardUi.who = Number(el.dataset.who); wardUi.page = 1; wardUi.pop = null; wardUi.error = ''; paintClothes(true); void loadWardrobe(wardUi.who); return; }
    if (action === 'wardMore') { wardUi.page++; paintClothes(); return; }
    if (action === 'wardRetry') { wardUi.error = ''; void loadWardrobe(wardUi.who, true); return; }
    if (action === 'wardCodeAdd' && !blocked()) { const n = wardUi.who, c = wardUi.code, r = c.res, hex = wardCode(wardUi.q), sl = (r?.slots || []).find(x=>x.slot === c.slot);
      if (hex && r && hex === c.hex && c.n === n && sl && (r.state === 'known' || r.state === 'unknown') && rowOf('garments', n)) { wardUi.custom[n].set(hex, {slot:sl.slot, label:sl.label, name:r.state === 'known' ? r.name : ''}); syncPicks(); paintClothes(); }
      return; }
    if (action === 'wardCodeDel' && !blocked()) { wardUi.custom[wardUi.who].delete(el.dataset.code); syncPicks(); paintClothes(); return; }
    if (action === 'wardClear' && !blocked()) { const n = wardUi.who; wardUi.sel[n].clear(); basket.pieces[n].clear(); if (lookKept[n]) lookKept[n].pieces = []; const it = wardItem(n); if (it) draft[itemKey(it)] = money(it.value); syncPicks(); paintClothes(); return; }
    if (action === 'carsGroup') { carUi.cls = el.dataset.cls || 'All'; render(); return; }
    if (action === 'carsNone' && !blocked()) { for (const c of carItems()) draft[itemKey(c)] = money(c.value); render(); return; }
    if (action === 'phoneRepair' && !blocked()) { const fix = phoneFix(); if (fix) draft[itemKey(fix)] = draft[itemKey(fix)] === '1' ? money(fix.value) : '1'; render(); return; }
    if (action === 'carsRepair' && !blocked()) { const fix = carFix(); if (fix) draft[itemKey(fix)] = draft[itemKey(fix)] === '1' ? money(fix.value) : '1'; render(); return; }
    if (action === 'resetAll' && !blocked()) { pack = {tier:'',money:0,on:new Set()}; for (const i of currentSlot()?.items || []) draft[itemKey(i)] = money(i.value); window.MoneyPage.reset(); resetBasket(); syncPicks(); render(); toast('All changes undone'); return; }
    if (action === 'quit') { void quit(); return; }
    if (action === 'previous' || action === 'next') {
      const all = window.SaveDemo.scenarios, index = all.findIndex(s=>s.id === scenario);
      setScenario(all[(index+(action === 'next' ? 1 : -1)+all.length)%all.length].id); return;
    }
    if (action === 'account' && !blocked()) { const a = state.accounts[Number(el.dataset.index)]; if (!accOpen(a)) void perform('account',{entryId:a.entryId}); return; }
    if (action === 'slot' && !blocked()) { selected = state.slots[Number(el.dataset.index)].file; render(); return; }
    if (action === 'trSet') { trPick(el.dataset.id); return; }   // 2026-12-10 trophies by name: asks first (trAsk)
    if (action === 'trFilter') { trUi.f = el.dataset.f; render(); return; }
    if (action === 'trSpoil') { trUi.spoil = !trUi.spoil; render(); return; }
    if (action === 'trFold') { trUi.open = !trUi.open; render(); return; }
    if (action === 'trRetry') { aux.trophies = null; render(); return; }
    if (action === 'pocketAll') { const n = armory.who, c = (aux.pocket?.data?.characters || [])[n], can = pocketOf(c).filter(x=>x.state === 'add' || x.state === 'raise');
      if (can.every(x=>basket.pocket[n].has(x.id))) basket.pocket[n].clear(); else can.forEach(x=>basket.pocket[n].add(x.id)); syncPicks(); render(); return; }
    if (action === 'armoryWho') { armory.who = Number(el.dataset.who); armory.cls = 'All'; gunUi.kit = null; gunUi.kind = 'all'; render(); if (unlockTab === 'weapons') void loadCatalog('weapons', armory.who); return; }
    if (action === 'swapLoad' && !blocked()) { void loadAux('swap'); return; }
    if (action === 'swapBrowse' && !blocked()) { void browseFolder(); return; }
    if (action === 'swapClose') { restoreEnd(); swap.clean = false; aux.swap = {}; swap.pick = ''; swap.tab = swap.ren = swap.info = swap.delAll = ''; render(); return; }
    // 1.0.3 Restore my saves: the guide (from the Download page, Tools, or a download that found no GTA VI save: that error
    // steps aside), its next step, and Hide on its line
    // review 1: no PS5 chosen, no list (no_console); the guide's Download refused ends it (its card still offers the guide);
    // Choose shows every download of the user (swap.older), not Favorites or Pick several, and keeps a swap made in it.
    // Review 2: every way the guide ends goes through restoreEnd (Save Swap shows only the newest download again)
    if (action === 'restoreOpen') { localError = null; dismissedError = errorKey(); view = 'restore'; openDd = ''; pickConsole = false; render(); if (state?.console) void loadAux('swap'); return; }
    // The last check of 1.0.3 (2026-12-12): its Download drops changes not uploaded yet (prepared, or typed and not prepared), so
    // with any it asks first, the question of Download from my PS5 (cmDownload). Cancel sends nothing: the guide and the
    // changes stay as they were. No changes: no question. Its lines (Save Swap, the Upload page) have no Download
    if (action === 'restoreDownload') { if ((state?.readyToUpload || changeCount() > 0) && !window.confirm('Download from your PS5 now? Changes you have not uploaded yet are dropped.')) return; restoreOn = 'on'; restoreSwap = restoreFail = null; view = ''; editAgain = false; void perform('download').then(()=>{ if (restoreOn && localError?.action === 'download') { restoreEnd(); restoreFail = localError; render(); } }); return; }
    if (action === 'restorePick') { if (restoreOn !== 'swapped') restoreOn = 'on'; restoreFail = null; view = ''; editAgain = !!state?.readyToUpload; swapOpen = true; swap.pick = ''; swap.older = 'restore'; swap.tab = ''; swap.multi = false; render(); void loadAux('swap').then(()=>document.querySelector?.('#swap-box')?.scrollIntoView?.({block:'start',behavior:'smooth'})); return; }
    if (action === 'restoreHide') { restoreEnd(); render(); return; }
    if (action === 'swapUser') { swap.older = false; swap.clean = false; swap.user = el.dataset.user || ''; swap.showAll = false; swap.tab = swap.delAll = ''; render(); return; }   // picking a source hides the others again
    // 2026-12-05 (0.5.0): Favorites / Deleted tabs, star, name, delete, restore, the info card (setSwapLabel: this PC only)
    if (action === 'swapTab') { swap.older = false; swap.clean = false; swap.tab = el.dataset.tab || ''; swap.showAll = false; swap.delAll = ''; render(); return; }
    if (action === 'swapFav') { const id = el.dataset.id, on = !swapFavId(id); void setFav(on, {id}).then(ok=>ok && toast(on ? 'Added to favorites' : 'Removed from favorites')); return; }
    if (action === 'swapRen') {
      const id = el.dataset.id, it = (aux.swap?.data?.items || []).find(x=>x.id === id);
      if (!it) return;
      if (swap.info) { swap.info = ''; if (!(swap.tab === 'fav' && swapFavId(id))) { swap.tab = ''; swap.user = it.user || 'Unknown user'; } }
      swap.ren = id; render(); document.getElementById('swap-ren')?.focus?.(); return;
    }
    if (action === 'swapRenCancel') { swap.ren = ''; render(); return; }
    if (action === 'swapRenDone') { const id = el.dataset.id || swap.ren, v = String(document.getElementById('swap-ren')?.value || '').replace(/\s+/g, ' ').trim().slice(0, 40); swap.ren = ''; if (id) void setSwapLabel([id], {name:v}).then(ok=>ok && toast(v ? `Named “${v}” (in this tool only)` : 'Name taken off')); else render(); return; }
    if (action === 'swapDel') { const id = el.dataset.id; if (swap.pick === id) swap.pick = ''; swap.many.delete(id); if (swap.info === id) swap.info = ''; void setSwapLabel([id], {del:true}).then(ok=>ok && toast('Moved to Deleted: it can go back any time')); return; }
    if (action === 'swapRestore') { const id = el.dataset.id; void setSwapLabel([id], {del:false}).then(ok=>ok && toast('Back in the list')); return; }
    if (action === 'swapRestoreAll') { const ids = (aux.swap?.data?.items || []).filter(i=>swapLab(i.id).del).map(i=>i.id); if (ids.length) void setSwapLabel(ids, {del:false}).then(ok=>{ if (ok) { swap.tab = ''; render(); toast(`${ids.length} back in the list`); } }); return; }
    if (action === 'swapOlder') { swap.older = !swap.older; render(); return; }
    if (action === 'swapClean') {
      if (!swap.clean) { swap.clean = true; swap.delAll = ''; render(); return; }   // the first click asks, the second one moves them
      swap.clean = false;
      const ids = swapStale(aux.swap?.data?.items || []).map(i=>i.id);
      if (ids.includes(swap.pick)) swap.pick = '';
      ids.forEach(id=>swap.many.delete(id));
      swap.user = ''; swap.showAll = false;
      if (ids.length) void setSwapLabel(ids, {del:true}).then(ok=>ok && toast(`${ids.length} older saves moved to Deleted: they can go back any time`)); else render();
      return;
    }
    if (action === 'swapDelAll') {
      const u = el.dataset.user || '';
      if (swap.delAll !== u) { swap.delAll = u; swap.clean = false; render(); return; }   // the first click asks, the second one deletes
      swap.delAll = '';
      const ids = (aux.swap?.data?.items || []).filter(i=>(i.user || 'Unknown user') === u && !swapLab(i.id).del).map(i=>i.id);
      if (ids.includes(swap.pick)) swap.pick = '';
      ids.forEach(id=>swap.many.delete(id));
      if (ids.length) void setSwapLabel(ids, {del:true}).then(ok=>ok && toast(`${ids.length} moved to Deleted: they can go back any time`)); else render();
      return;
    }
    if (action === 'swapInfo') { swap.info = el.dataset.id || ''; swap.infoAt = Date.now(); swap.delAll = ''; render(); document.querySelector('.si-card .wn-x')?.focus?.(); void loadSwapCars(swap.info); return; }
    if (action === 'swapInfoClose') { swap.info = ''; render(); return; }
    if (action === 'swapInfoPick') {
      const id = el.dataset.id || swap.info, it = (aux.swap?.data?.items || []).find(x=>x.id === id);
      swap.info = '';
      if (it && !blocked() && !swapLab(id).del) { swap.pick = id; if (!(swap.tab === 'fav' && swapFavId(id))) { swap.tab = ''; swap.user = it.user || 'Unknown user'; } render(); void loadSwapCars(id); }
      else render();
      return;
    }
    if (action === 'swapShowAll') { swap.showAll = !swap.showAll; swap.q = ''; swap.showHidden = false; render(); if (swap.showAll) root.querySelector('#swap-q')?.focus(); return; }
    if (action === 'swapHidden') { swap.showHidden = !swap.showHidden; render(); return; }
    if (action === 'swapMine') { const u = el.dataset.user || ''; if (u) { swapMineToggle(u, aux.swap?.data?.items); if (swap.user === u && !swapMineSet(aux.swap?.data?.items).has(u)) swap.user = ''; } render(); return; }
    if (action === 'swap') { if (swap.pick && !blocked()) void perform('swap',{source:swap.pick,slot:selected}); return; }
    if (action === 'swapMulti') { swap.multi = !swap.multi; swap.many.clear(); render(); return; }
    if (action === 'swapMany') { const pairs = [...swap.many].map(([source, slot])=>({source,slot})); if (pairs.length && new Set(pairs.map(p=>p.slot)).size === pairs.length && !blocked()) { void perform('swap_many',{pairs}); swap.many.clear(); swap.multi = false; } return; }
    if (action === 'armoryClass') { armory.cls = el.dataset.cls; render(); return; }
    if (action === 'gunsAdd' && !blocked()) {
      const both = el.dataset.scope === 'both';
      const gq = (armory.q || '').trim().toLowerCase();
      const fromCat = el.dataset.scope === 'cat' ? new Set(gunsShownCat(armory.who).filter(g=>!g.owned && !basket.guns[armory.who].get(g.id)?.add).map(g=>g.gun).filter(Boolean)) : null;   // 0.4.0: the weapons the catalog shows
      for (const i of both ? gunItems() : fromCat ? gunItems(armory.who).filter(x=>fromCat.has(itemKey(x))) : gunItems(armory.who).filter(x=>(armory.cls === 'All' || x.cls === armory.cls) && (!gq || x.name.toLowerCase().includes(gq) || x.cls.toLowerCase().includes(gq)))) if (!i.value) draft[itemKey(i)] = '1';
      if (both) pack.on.add('weapons');
      render(); return;
    }
    if (action === 'gunsVariants' && !blocked()) {   // every variant the character lacks, as one pick per weapon (a trial)
      const n = armory.who;
      for (const [g, ids] of variantsOpen(n)) { const q = gunPick(n, g.id); q.finish = ''; q.wear = false; q.finishes = ids; if (!g.owned) q.add = true; gunSettle(n, g); }
      syncPicks(); render(); toast(tv('gunVariantsDone',{who:WHO[n]})); return;
    }
    if (action === 'gunsClear' && !blocked()) { for (const i of gunItems()) draft[itemKey(i)] = money(i.value); basket.guns[0].clear(); basket.guns[1].clear(); syncPicks(); pack.on.delete('weapons'); render(); return; }
    if (action === 'upPick' && !blocked()) { const k = el.dataset.key, u = el.dataset.up, c = upCars().find(x=>x.key === k), x = upPick.get(k) || new Set(); if (!c) return; if (x.has(u)) x.delete(u); else if (upFree(c).includes(u)) x.add(u); upPick.set(k, x); upSync(); render(); return; }
    if (action === 'upAll' && !blocked()) { upFill(upCount() !== upLeft()); render(); return; }
    if (action === 'propPick' && !blocked()) { const id = el.dataset.id; if (propPick.has(id)) propPick.delete(id); else propPick.add(id); propSync(); render(); return; }
    if (action === 'propAll' && !blocked()) { const r = propRow(); const lack = r ? r.garages.filter(g=>!g.owned && !g.wait).map(g=>g.id) : []; const all = lack.length && lack.every(id=>propPick.has(id)); propPick.clear(); if (!all) lack.forEach(id=>propPick.add(id)); propSync(); render(); return; }
    if (action === 'trialZone') { trialOpen = !trialOpen; trialAt = Date.now(); render(); return; }   // 0.5.1: fold / unfold New features
    if (action === 'toggleFeature' && !blocked()) {
      const id = el.dataset.feature;
      if (id === 'money' && !pack.money) pack.money = Infinity;
      if (id === 'medals' && !pack.on.has(id) && !window.confirm(MEDAL_WARN)) return;   // 2026-12-05: a trophy cannot be taken back
      if (ACT_WARN[id] && !pack.on.has(id) && !window.confirm(ACT_WARN[id])) return;     // 2026-12-10: races, ranges & drones give trophies too
      setFeature(id, !pack.on.has(id)); render(); return;
    }
    if (action === 'changeConsole') { localError = null; dismissedError = errorKey(); pickConsole = true; view = ''; render(); return; }   // an error page would hide the picker, so clear it first
    if (action === 'goStep') { goStep(Number(el.dataset.step)); return; }
    if (action === 'editAgain') { editAgain = true; view = ''; openDd = ''; render(); document.getElementById('screen-title')?.focus({preventScroll:true}); return; }
    if (action === 'toUpload') { editAgain = false; view = ''; render(); return; }
    if (action === 'forgetUser') { const name = el.dataset.name || 'User'; void perform('forget_account',{owner:el.dataset.owner}).then(()=>{ if (!localError) toast(`${name} removed from the list`); }); return; }
    if (action === 'switchTo') { const a = (state.accounts || []).find(x=>String(x.entryId) === el.dataset.entry && !x.noSave); if (a && !accOpen(a) && !blocked()) { view = ''; editAgain = false; void perform('account',{entryId:a.entryId}); } return; }
    if (action === 'download') { view = ''; editAgain = false; }   // the download page / progress replaces Switch account
    if (action === 'chooseAccount') { void perform('choose_account',{owner:el.dataset.owner}); return; }
    if (action === 'garlicLogin') { void startLogin(); return; }
    if (action === 'garlicSite') { void openGarlicSite(); return; }
    if (action === 'openDiscord') { void openDiscord(); return; }
    if (action === 'keyReopen') { void reopenLogin(); return; }
    if (action === 'keyKeep') { void keepKey(); return; }
    if (action === 'console') { void perform('console',{host:consoles[Number(el.dataset.index)].host}); return; }
    if (action === 'recover') {
      const r = el.dataset.recovery;
      if (r === 'change_console') { localError = null; dismissedError = errorKey(); pickConsole = true; view = ''; render(); }
      else if (r === 'garlic_login') void startLogin();
      else void perform(r,localError?.body || (r === 'account' && switchedHere() ? accountRetry.body : null) || {});   // Retry of a switch: the same account
      return;
    }
    void perform(action);
  });
  // 0.4.0 boxes: the phone list, weapon kits and saved outfits. Every one checks the rules itself (room, owned, locked
  // trials, kit, worn finish, free slots): a disabled box is not the only guard.
  function catChange(el) {
    const d = el.dataset || {};
    if (!['nv','gw','finish','wearGun','part'].some(k=>d[k] !== undefined)) return false;
    if (blocked()) { render(); return true; }
    const n = armory.who, g = d.gw !== undefined ? gunOf(n, d.gw) : gunOf(n, gunUi.kit);
    if (d.nv !== undefined) {             // one of each model; never past the room
      const c = (vehCat()?.items || []).find(x=>x.id === d.nv);
      if (c && phoneOpen() && !c.owned && !c.locked && !(isTrial(c) && !trialsOpen())) {
        if (!el.checked) { basket.veh.delete(c.id); dropShared(c.id); }
        else if (!basket.veh.has(c.id) && !isCrash(c) && !famShut(c) && phoneNow().left > 0 && !(c.garage !== null && c.garage !== undefined && garageTicked(c.garage))) basket.veh.add(c.id);
      }
    } else if (d.gw !== undefined) {      // Add: today's 'gun' tick, or built from its stock kit when it has no 'gun' row
      if (g && !g.owned) {
        const r = gunRowOf(g), q = basket.guns[n].get(g.id);
        if (!el.checked) { if (r) draft[itemKey(r)] = money(r.value); basket.guns[n].delete(g.id); }
        else if (r && !(q && (q.finish || partsSet(q)))) draft[itemKey(r)] = '1';
        else if (canKit(n, g)) { gunPick(n, g.id).add = true; gunSettle(n, g); }
      }
    } else if (d.finish !== undefined) {  // a finish: added (with its weapon when the character lacks it) or put to use
      const f = d.finish ? finishOf(g, d.finish) : null;
      const ok = g && weaponsCat(n)?.kits === true && (g.owned ? !!kitRow(n) && g.kitOk !== false : canKit(n, g));
      if (ok && !(d.finish && (!f || f.worn || (f.trial && !trialsOpen())))) {
        const q = gunPick(n, g.id); q.finish = d.finish; delete q.finishes; q.wear = !!(f && f.owned);   // a finish the gun has: only to use it
        if (d.finish && !g.owned) q.add = true;
        gunSettle(n, g);
      }
    } else if (d.wearGun !== undefined) {
      const w = gunOf(n, d.wearGun), q = w && basket.guns[n].get(w.id), f = q && finishOf(w, q.finish);
      if (f) q.wear = f.owned ? true : el.checked;
    } else if (d.part !== undefined) {    // a part replaces the stock part of its slot; only for a weapon built here
      const s = g && (g.parts || []).find(x=>x.slot === d.part), v = el.value, o = s && (s.options || []).find(x=>x.id === v);
      if (g && s && canKit(n, g) && (!v || (o && (!o.trial || trialsOpen())))) {
        const q = gunPick(n, g.id);
        if (v) { q.parts[s.slot] = v; q.add = true; } else delete q.parts[s.slot];
        gunSettle(n, g);
      }
    }
    syncPicks(); render();
    return true;
  }
  root.addEventListener('change',event=>{
    if (CX?.change(event.target) || CH?.toggled(event.target)) return;   // 2026-12-10 Completion tab, 2026-12-11 Characters (its switch)
    if (/^ost-/.test(event.target.id || '') && window.OutfitStudio?.change(event.target, studioHost())) return;   // 2026-12-10 Outfit studio: place and name
    if (/^shp-/.test(event.target.id || '') && window.ShareParts?.change(event.target, partsHost())) return;   // 2026-12-11 Car parts codes: the car, a file
    if (event.target.name === 'lib-src') { libPick = event.target.value; render(); return; }
    if (event.target.dataset?.lib) { if (event.target.dataset.lib === 'all') libAll = event.target.checked; else { libHidden = event.target.checked; libPick = ''; } render(); return; }   // library list: the pick survives every redraw
    if (event.target.id === 'language' && Object.hasOwn(window.UI_COPY,event.target.value)) {
      lang = event.target.value;
      try { localStorage.setItem(LANGUAGE_KEY,lang); } catch { /* Keep the selection for this page. */ }
      render(); return;
    }
    if (event.target.id === 'scenario') setScenario(event.target.value);
    if (event.target.id === 'ps5tz-pick') { tzSet(event.target.value); tzOpen = false; render(); document.querySelector('#ps5tz [data-action="tzOpen"]')?.focus?.(); return; }   // 2026-12-12: kept for this PS5
    if (event.target.id === 'cm-q') { cm.q = event.target.value.slice(0, 60); cm.open = ''; void loadComm(); return; }
    if (event.target.id === 'ss-sure') { cm.sure = event.target.checked ? event.target.dataset.k : ''; render(); return; }
    if (event.target.id === 'cm-fix') { cm.share.fix = event.target.checked; return; }
    if (event.target.id === 'cm-photo') { const files = event.target.files ? [...event.target.files] : []; event.target.value = ''; void cmAddPhotos(files); return; }
    if (event.target.id === 'ward-code-slot') { wardUi.code.slot = event.target.value; paintClothes(); return; }
    if (event.target.dataset?.ward && !blocked()) { const el = event.target, [n, i] = el.dataset.ward.split(':').map(Number), on = !!el.checked; wardTick(n, i, on); paintCard(el); if (on) clothesPop(el.closest?.('.cl-cell')?.querySelector?.('.bx-hit') || el); return; }
    if (event.target.dataset?.wearpiece && !blocked()) {   // 2026-12-05: a single piece worn now (one per body slot; not owned: added too)
      const [n, i] = event.target.dataset.wearpiece.split(':').map(Number), x = pieceOf(n, i); if (x) basket.worn[n].delete(x.slot);   // his own choice now (studioWear)
      if (x && !event.target.checked) { if (basket.pieces[n].get(x.slot) === i) basket.pieces[n].delete(x.slot); }
      else if (x && basket.drops[n].size) toast(t('outfitNoMix'), 'error');   // outfit replace and single pieces: not in one go
      else if (x && canWearPiece(n, x)) {
        if (!x.owned && !wardUi.sel[n].has(i)) wardUi.sel[n].add(i);
        basket.pieces[n].set(x.slot, i); basket.wear[n] = null; basket.wearMain[n] = false;
      }
      syncPicks(); paintCard(event.target); return;
    }
    if (catChange(event.target)) return;
    if (event.target.dataset?.swapm && !blocked()) { const id = event.target.dataset.swapm; if (event.target.checked) { if (swap.many.size < SWAP_MANY_MAX) swapManyAdd(id); } else swap.many.delete(id); render(); return; }
    if (event.target.dataset?.swapinto && !blocked()) { swap.many.set(event.target.dataset.swapinto, event.target.value); render(); return; }
    if (event.target.dataset?.pocket && !blocked()) { const n = armory.who, id = event.target.dataset.pocket; if (event.target.checked) basket.pocket[n].add(id); else basket.pocket[n].delete(id); syncPicks(); render(); return; }   // 2026-12-08 Pocket items (Trial)
    if (event.target.dataset?.swap && !blocked()) { swap.pick = event.target.dataset.swap; render(); void loadSwapCars(swap.pick); return; }
    if (event.target.dataset?.car && !blocked()) { const c = carItems().find(x=>itemKey(x) === event.target.dataset.car); if (!(event.target.checked && c && phoneByGarage().has(c.idx))) draft[event.target.dataset.car] = event.target.checked ? '1' : '0'; syncPicks(); render(); return; }
    if (event.target.dataset?.record && !blocked()) { const r = recordItems().find(x=>itemKey(x) === event.target.dataset.record); if (r) draft[itemKey(r)] = money(event.target.checked ? r.max : r.value); render(); return; }
    if (event.target.dataset?.outfit && !blocked()) { draft[event.target.dataset.outfit] = event.target.checked ? '1' : '0'; render(); return; }
    if (event.target.dataset?.gun && !blocked()) { draft[event.target.dataset.gun] = event.target.checked ? '1' : '0'; render(); return; }
    if (event.target.id === 'upload-only-on') {
      const on = event.target.checked; deleted = false;
      if (MOCK) { state.uploadOnly = on; render(); return; }
      request('upload_only',{on}).then(r=>{ state.uploadOnly = r.uploadOnly === true; render(); }).catch(e=>{ toast(String(e?.message || e)); render(); });
      return;
    }
    if (event.target.id === 'deleted') { deleted = event.target.checked; const button = root.querySelector('[data-action="upload"]'); if (button) button.disabled = uploadBlocked(); }
  });
  root.addEventListener('input',event=>{
    const el = event.target;
    if (CX?.input(el)) return;   // 2026-12-10 Completion tab: its two searches
    if (el.id === 'garlic-key') { keyUi.value = el.value; return; }
    if (/^gx-/.test(el.id || '') && window.GaragePage?.input(el, garageHost())) return;   // 2026-12-11 the Garage page: its search
    if (/^(oz|cc)-/.test(el.id || '')) { const h = outfitsHost(); if (window.OutfitsPage?.input(el, h) || window.CommunityCars?.input(el, h)) return; }   // 2026-12-11 Outfits and Community cars: search, a pasted code
    if (/^ost-/.test(el.id || '') && window.OutfitStudio?.input(el, studioHost())) return;   // 2026-12-10 Outfit studio: search, a pasted code
    if (el.id === 'shc-text' && window.ShareCodes?.input(el, shareHost())) return;   // 2026-12-11 Share codes: the pasted text
    if (el.id === 'shp-take' && window.ShareParts?.input(el, partsHost())) return;   // 2026-12-13 a code for the car in the Car Studio
    if (el.id === 'swap-q') { swap.q = el.value.slice(0, 40).toLowerCase(); for (const r of root.querySelectorAll('.swap-drop .sd-row')) r.hidden = !!swap.q && !(r.dataset.q || '').includes(swap.q); return; }
    if (el.id === 'cm-q') { cm.q = el.value.slice(0, 60); return; }   // Community: Enter or leaving the box searches (change)
    if (el.id === 'fr-code') { const c = frClean(el.value), v = frShow(c); fr.code = c; if (el.value !== v) el.value = v; const b = root.querySelector('[data-action="frImport"]'); if (b) b.disabled = c.length !== 8 || !ssReady() || ssMustTick(b.dataset.slot) && cm.sure !== ssKey('friend', b.dataset.slot) || !b.dataset.slot || blocked() || needKey(); return; }   // Share with Friends: XXXX-XXXX as it is typed
    if (el.id === 'cm-user' || el.id === 'cm-pw') { cm.login[el.id === 'cm-user' ? 'name' : 'pw'] = el.value; return; }   // the free app's sign-in (kept in memory only)
    if (el.id === 'cm-cmt') { cm.th.text = el.value.slice(0, 500); const b = root.querySelector('[data-action="cmSend"]'); if (b) b.disabled = cm.th.sending || !cm.th.text.trim(); return; }
    if (el.id === 'cm-vu' || el.id === 'cm-vd') { cm[el.id === 'cm-vu' ? 'vu' : 'vd'] = el.value.slice(0, 8); return; }
    if (el.id === 'cm-title' || el.id === 'cm-body') { const look = root.querySelector(el.id === 'cm-title' ? '.cm-prev .cm-title' : '.cm-prev .cm-desc'); if (look) look.textContent = el.value.trim(); cm.share[el.id === 'cm-title' ? 'title' : 'body'] = el.value; const b = root.querySelector('[data-action="cmShare"]'); if (b) b.disabled = !(cm.share.card && !cm.share.loading && cm.share.title.trim().length >= 3 && !cm.share.sending && !cm.share.adding && cmSources().some(x=>x.id === cm.share.source)); return; }
    if (el.id === 'car-search') { carUi.q = el.value; render(); return; }
    if (el.id === 'veh-search') { vehUi.q = el.value; vehUi.cls = 'all'; vehUi.page = 1; paintVehicles(); return; }
    if (el.id === 'gp-q') { gpAdd.q = el.value; carPaint(gpAddParts()); return; }      // the car windows: the types and the cards only
    if (el.id === 'sc-q') { vfUi = {open:null, sure:''}; scUi.q = el.value; carPaint(scPickParts()); return; }
    if (el.id === 'rp-q') { vfUi = {open:null, sure:''}; rpUi.q = el.value; rpUi.page = 1; carPaint(rpParts()); return; }
    if (el.id === 'sc-lq') { scUi.lq = el.value; const pos = el.selectionStart; render(); const n = document.getElementById('sc-lq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } return; }
    if (el.id === 'tt-search') { tatUi.q = el.value; paintTattoos(); return; }
    if (el.id === 'gun-search') { armory.q = el.value; if (catOk() && weaponsCat(armory.who)) { gunUi.kind = 'all'; paintGuns(); } else render(); return; }
    if (el.id === 'ward-search') { wardUi.q = el.value; wardUi.page = 1; wardUi.group = 'all'; wardUi.pop = null; paintClothes(true, true); return; }
    if (el.id === 'studio-q') { studioUi.q = el.value; studioUi.page = 1; render(); const q = document.getElementById('studio-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } return; }
    if (el.id === 'studio-plate') {   // the plate in the game's layout; 0.8.5: a new car's too (a Trial)
      const v = el.value.toUpperCase().replace(/[^A-Z0-9 ]/g,'').slice(0,8); if (el.value !== v) el.value = v;   // 8 places, A-Z, 0-9 and space
      const ok = !!plateLay(v), c = studioCar(), mine = ownCopy(c, studioUi.own), now = (mine?.plate || '').trim();
      studioUi.raw = v;
      const show = document.getElementById('st-plate-show'); if (show) show.innerHTML = v.trim() ? plateShow(v) : plateNowShow(mine);
      const tag = document.querySelector('.st-tag-plate'); if (tag) tag.innerHTML = ok ? plateShow(v) : now ? plateNowShow(mine) : esc(t('stRandom'));
      const sk = stId(), sv = {...(studio.get(sk) || {})}; if (ok && (plateTyped(v) !== plateKey(now) || plateLost(plateNow(mine)))) ownPick(sv).p = plateSend(v); else delete sv.p;   // the plate it has already is no change
      if (Object.keys(sv).length) studio.set(sk, sv); else studio.delete(sk);
      const say = plateSay(c, v), msg = document.getElementById('st-plate-msg'); if (msg) { msg.textContent = say.text; msg.setAttribute('class', `small st-plate-msg ${say.cls}`); }
      el.setAttribute('aria-invalid', String(say.cls === 'bad')); return; }
    if (el.id === 'phone-file') { void phoneUpload(el.files?.[0]); el.value = ''; return; }
    if (el.id === 'clab-note') { clab.note = el.value; const b = root.querySelector('[data-action="clabSend"]'); if (b) b.disabled = !clab.pick || !clab.note.trim() || clab.sending; return; }
    if (el.id === 'swap-folder') { swap.folder = el.value; const b = root.querySelector('#swap-folder-form [type=submit]'); if (b) b.disabled = blocked() || !swap.folder.trim(); return; }
    if (!el.dataset.money) return;
    draft[el.dataset.money] = el.value;
    el.setAttribute('aria-invalid',String(parseAmount(el.value) === null));
    document.getElementById('amount-error').textContent = barWrong() ? t('invalidAmount') : '';
    root.querySelector('[data-action="patch"]').disabled = blocked() || !canPatch();
    for (const b of root.querySelectorAll('.action-bar [data-action="resetAll"]')) b.disabled = blocked() || !(changeCount() || anyWrong());   // follows the typing, also wrong text
    const counter = document.getElementById('change-count');
    if (counter) counter.textContent = countText(changeCount());
    const n = changeCount(), sum = document.getElementById('review-sum'), list = document.getElementById('review-list');
    if (sum) sum.textContent = n ? 'Review: ' + countText(n) : 'Review changes';
    if (list) list.innerHTML = reviewItems() || '<li class="muted">Nothing changed yet.</li>';
    const row = el.closest('.money-row'), item = (currentSlot()?.items || []).find(i=>itemKey(i) === el.dataset.money), v = parseAmount(el.value);
    if (row && item) row.setAttribute('class', 'money-row' + (v !== null && Math.min(v, item.max ?? v) !== item.value ? ' changed' : ''));
    const bar = row?.querySelector('.meter[data-meter]'), to = item && v !== null ? meterFrac(item, v) : null;
    if (bar && to !== null) {     // typing: the bar follows at once, up or down
      const from = Number(bar.dataset.to) || 0;
      bar.classList.toggle('up', to > from); bar.classList.toggle('down', to < from); bar.classList.toggle('full', to >= 1);
      bar.dataset.to = to.toFixed(3); bar.style?.setProperty?.('--v', bar.dataset.to); meterNow.set(el.dataset.money, to);
    }
    window.MoneyPage.input(el, moneyHost());   // 2026-12-11: its cards follow while he types
  });
  root.addEventListener('focusout',event=>{
    const el = event.target;
    if (el.dataset.money && parseAmount(el.value) !== null) { draft[el.dataset.money] = money(parseAmount(el.value)); el.value = draft[el.dataset.money]; }
    if (el.dataset.money) window.MoneyPage.leave(el, moneyHost());   // 2026-12-11: an empty box is wrong once he leaves it
  });
  root.addEventListener('submit',event=>{
    if (event.target.id === 'swap-folder-form') { event.preventDefault(); addFolder(); return; }
    if (event.target.id === 'garlic-key-form') { event.preventDefault(); void saveKey(); return; }
    if (event.target.id !== 'ip-form') return;
    event.preventDefault();
    const value = document.getElementById('ip').value.trim(), parts = value.split('.');
    if (parts.length !== 4 || parts.some(p=>!/^\d{1,3}$/.test(p) || Number(p)>255)) { document.getElementById('ip-error').textContent = t('ipInvalid'); return; }
    void perform('console',{host:parts.map(Number).join('.')});
  });
  root.addEventListener('keydown',event=>{
    if (PHONE && menuOpen && event.key === 'Escape') { menuOpen = false; render(); return; }
    if (state?.whatsNew && !wnClosed && event.key === 'Escape') { void whatsNewSeen(); return; }
    if (mbOpen && event.key === 'Escape') { mbOpen = false; render(); return; }
    if (window.ShareCodes?.opened?.() && window.ShareCodes.key(event, shareHost())) return;   // 2026-12-12 a car's code window: Escape; it stands over the card
    if (window.PopCard?.by() && window.PopCard.key(event, outfitsHost())) return;   // 2026-12-11 the pop-out card: Escape, the arrows
    if (event.key === 'Enter' && event.target?.id === 'fr-code') { event.preventDefault(); const b = root.querySelector('[data-action="frImport"]'); if (b && !b.disabled) void frImport(b.dataset.slot); return; }
    if (event.key === 'Enter' && (event.target?.id === 'cm-user' || event.target?.id === 'cm-pw')) { event.preventDefault(); void cmLogin(); return; }
    if (!dcwClosed && state?.news?.discord === false && event.key === 'Escape' && root.querySelector('.dcw-card')) { void dcwSeen(false); return; }
    if (event.key === 'Enter' && event.target?.id === 'shp-take') { event.preventDefault(); root.querySelector('[data-action="shpTakeIn"]')?.click(); return; }   // 2026-12-13 the code's box in the Car Studio
    if (studioUi.id && event.key === 'Escape') { studioUi.id = ''; render(); return; }
    if ((scUi.pick || rpUi.open || gpAdd.open) && event.key === 'Escape') {      // the open car first, then the window
      const open = root.querySelector('.vf-open .vf-card'); if (open) { vfShow(''); document.getElementById(open.id)?.focus?.({preventScroll:true}); } else { scUi.pick = rpUi.open = gpAdd.open = false; render(); }
      return; }
    if (swap.info && event.key === 'Escape') { swap.info = ''; render(); return; }
    if (event.target.id === 'swap-ren') {
      if (event.key === 'Enter') { event.preventDefault(); root.querySelector('[data-action="swapRenDone"]')?.click(); return; }
      if (event.key === 'Escape') { event.preventDefault(); swap.ren = ''; render(); return; }
    }
    if (event.target.id === 'preload-name') {
      if (event.key === 'Enter') { event.preventDefault(); root.querySelector('[data-action="preloadSave"]')?.click(); return; }
      if (event.key === 'Escape') { event.preventDefault(); preloadUi.naming = false; render(); return; }
    }
    if (event.target.id === 'save-rename') {
      if (event.key === 'Enter') { event.preventDefault(); root.querySelector('[data-action="saveRenameDone"]')?.click(); return; }
      if (event.key === 'Escape') { event.preventDefault(); renameOpen = false; render(); return; }
    }
    if (event.target.id === 'outfit-name') {
      if (event.key === 'Enter') { event.preventDefault(); void saveOutfitName(event.target.dataset.item, event.target.value.trim()); return; }
      if (event.key === 'Escape') { event.preventDefault(); outfitUi.edit = ''; render(); return; }
    }
    if ((event.key === 'Enter' || event.key === ' ') && event.target?.dataset?.action === 'goStep') { event.preventDefault(); goStep(Number(event.target.dataset.step)); return; }
    if (wardUi.pop && event.key === 'Escape') { clothesShut(); return; }   // 2026-12-11 Clothes: the open colours
    if (openDd && event.key === 'Escape') { const id = openDd; openDd = ''; render(); document.getElementById(`dd-${id}`)?.focus?.(); return; }
    if (openDd && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const opts = [...root.querySelectorAll('.dd-option')].filter(o=>!o.disabled);
      if (opts.length) { event.preventDefault(); const i = opts.indexOf(document.activeElement); opts[(i + (event.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus(); }
      return;
    }
    if (event.key !== 'Tab' || !document.querySelector('.power-layout')) return;
    const nodes = [...root.querySelectorAll('.power-layout button:not(:disabled), .power-layout select, .power-demo button:not(:disabled), .power-demo select')];
    const first = nodes[0], last = nodes[nodes.length-1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement.id === 'power-dialog')) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  window.addEventListener('beforeunload',event=>{ if (!exited && !offline && protectedTransfer() && !MOCK) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('scroll',spyChapter,{passive:true});
  // 2026-12-11 (the owner saw a cyan ring around what he clicked with the mouse): focus rings show after a key moved the focus
  // (Tab, arrows), not after a click. The one rule is in styles.css, section 2
  window.addEventListener('keydown',event=>{ if (event.key === 'Tab' || (/^(Arrow|Home$|End$)/.test(event.key || '') && !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || ''))) document.documentElement.classList?.add('keys'); },true);
  window.addEventListener('pointerdown',()=>document.documentElement.classList?.remove('keys'),true);
  window.addEventListener('resize',()=>vfPlace(),{passive:true});
  // 2026-12-08 (owner: "why i have to press only back back ... make it clickable this GTA VI Save Editor"): Astra XO's
  // GTA VI Save Editor tile asks the editor to go to its main screen: open pages and dialogs close, the picks stay
  function goHome() {
    view = ''; histConfirm = false; openDd = ''; cm.open = ''; scUi.pick = false; rpUi.open = false; gpAdd.open = false; window.PopCard?.reset();
    render(); document.getElementById('screen-title')?.scrollIntoView?.({block:'start'}); window.scrollTo?.(0, 0);
  }
  window.addEventListener('message',event=>{ if (PART !== 'side' && event.source === window.parent && window.parent !== window && event.data?.axo === 'home') goHome(); });   // lights the chapter in view; reads the open tab's list there
  if (MOCK) setScenario('edit');
  else { render(); void poll(); }
  setInterval(()=>{ demoKey(); tick(); docTick(); clabTick(); mbTick(); frTick(); },1000);
})();
