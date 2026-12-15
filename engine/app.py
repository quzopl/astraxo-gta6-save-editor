"""GTA6 Save Editor 本地服务：http://127.0.0.1:46606  —— UI 只跟这里的 /api 说话。接口说明见 docs/API.md。"""
import json, os, sys, zlib, subprocess, threading, time, shutil, struct, zipfile, sqlite3, mimetypes, re, traceback, hashlib, hmac
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import money, garlic, build_kind
import same_user                       # 2026-12-12: without Astra XO's token, only this user's own programs (H._local_only)
import completion as completion_tab    # 2026-12-10 Trial: the Completion tab (Save Garage, by NotHGM, engine/sgx)
# 2026-12-06 (the owner: "remove all login"): the free edition's source (the GitHub repo, the GTA app's editor) leaves
# out the Astra XO parts: save limits (axo_limits), Community saves (community), new members (members), Claude Lab.
try:
    import axo_limits                     # Astra XO save limits (users' copy inside Astra XO)
except ImportError:
    axo_limits = None
# 0.4.0 catalog modules (engine\neon data: pictures, names, phone-list cars, weapon parts and finishes, saved outfits).
# A build without one of them still runs: the new lists are not offered and nothing new is written (fail closed).
try:
    import neon_catalog
except ImportError:
    neon_catalog = None
try:
    import neon_vehicles
except ImportError:
    neon_vehicles = None
try:
    import neon_weapons
except ImportError:
    neon_weapons = None
try:
    import neon_outfits
except ImportError:
    neon_outfits = None
try:
    import claude_lab                     # 0.6.0: Claude Lab (owner copy only)
except ImportError:
    claude_lab = None
try:
    import save_doctor                    # 2026-12-05 Trial: Save Doctor, the "Fix your save" tab
except ImportError:
    save_doctor = None
try:
    import community                      # 2026-12-05 Trial: Community saves (share and get saves, engine/community.py)
except ImportError:
    community = None
try:
    import members                        # 0.6.3: new members ring + daily count (owner copy only, engine/members.py)
except ImportError:
    members = None
try:
    import sgpics                         # 2026-12-10: pictures of clothes shown from savegarage.dev (engine/sgpics.py; the switch is there)
except ImportError:
    sgpics = None
try:
    import inspect_save                   # 2026-12-10: Inspect save, what a save holds (read only, engine/inspect_save.py)
except ImportError:
    inspect_save = None
try:
    import own_looks                      # 2026-12-11 Trial: Characters: a kept copy of the own look (every build since 1.0.5)
except ImportError:
    own_looks = None
try:
    import ipv6                           # 0.9.1: is IPv6 on for the PS5's network adapter, and the button that turns it on
except ImportError:
    ipv6 = None
try:
    import stage3d                        # 2026-12-10 Trial: Outfit studio's 3D stage, Save Garage's models (engine/stage3d.py)
except ImportError:
    stage3d = None
try:
    import xbox_saves                     # 2026-12-14 Trial: Xbox saves of the VODKA emulator on this PC (engine/xbox_saves.py)
except ImportError:
    xbox_saves = None

FROZEN = getattr(sys, 'frozen', False)
ROOT = Path(getattr(sys, '_MEIPASS', None) or Path(__file__).resolve().parent.parent)
VENDOR, UI = ROOT / 'vendor', ROOT / 'ui'
MAC = sys.platform == 'darwin'
LINUX = sys.platform.startswith('linux')        # 2026-12-10: runs from source on Linux too (start.sh, docs/LINUX.md)
# 打包后程序目录只读，运行数据放到用户目录
APP_SUPPORT = Path.home() / 'Library' / 'Application Support' if MAC else Path(os.environ.get('LOCALAPPDATA', str(Path.home())))
# Windows: keep data in the home folder, not AppData. A process started from inside a packaged app (e.g. the Claude desktop
# app) has its AppData writes silently redirected into that app's private folder, so a copy started from the desktop did not
# see the GarlicSaves key or the pairing (2026-11-26). The home folder is never redirected.
DATA = (APP_SUPPORT / 'GTA6SaveEditor' if MAC else Path.home() / 'GTA6SaveEditor') if FROZEN else ROOT / 'data'
if community is not None and not MAC:
    community.REMEMBER_FILE = DATA / 'community_login.bin'     # 0.7.7b: the free edition remembers its sign-in (DPAPI)
# GarlicTransfer（Electron）的用户数据目录
GT_DIR = Path.home() / 'Library' / 'Application Support' / 'garlic-transfer' if MAC else Path(os.environ.get('APPDATA', '')) / 'garlic-transfer'
VERSION = '1.2.1'
# 2026-12-14 Xbox (VODKA) edition of this fork: Xbox saves only. No PS5, no GarlicSaves, no LAN search, no Astra XO server
# (main, public_state, XBOX_ONLY_OFF); the page hides all of it (state.xboxOnly). GSE_PS5=1 turns the PS5 editor back on.
# The editor's start (main) sets it: True unless GSE_PS5=1. An engine only imported (the engine tests, which clear every
# GSE_ variable first, and the helpers) is the PS5 editor; engine/test_xbox_saves.py turns the Xbox edition on itself.
XBOX_ONLY = False


def xbox_only_wanted():
    return os.environ.get('GSE_PS5', '').strip() != '1'
PORT = int(os.environ.get('GSE_PORT', '46606'))
if LINUX:      # 2026-12-10: where GarlicTransfer (Electron) keeps its data on Linux; the GT_DIR line above is Windows and macOS
    _xdg = os.environ.get('XDG_CONFIG_HOME') or ''     # 2026-12-12: a relative one counts as unset (XDG: it is not valid)
    GT_DIR = (Path(_xdg) if os.path.isabs(_xdg) else Path.home() / '.config') / 'garlic-transfer'
GTA_TITLES = ['PPSA01547', 'PPSA38500']          # GTA VI 各区版本
# The region each title ID is sold in (PlayStation Store listings, 2026-12-02: EP1004-PPSA01547 on the UK, Canada and
# Romania stores, EP1004-PPSA38500 on the Australia and New Zealand stores; Sony has not said more). A save's region is the
# TITLE_ID in its sce_sys\param.sfo. Save Swap keeps the target's sce_sys, so it is also the region converter.
REGIONS = {'PPSA01547': 'NA / EU', 'PPSA38500': 'AU / NZ'}
NOWIN = 0x08000000 if os.name == 'nt' else 0
PY = sys.executable
LAST_SEEN = {'t': time.time()}

# ---- Astra XO: the editor runs only inside a signed-in Astra XO (sidebar: PS5 Save Mods -> GTA VI Save Editor) ----
# The loader starts it with a fresh random key (AXO_PS5_TOKEN) and its own process id (AXO_LOADER_PID). Every request must
# carry that key in X-Astra-Token: Astra XO adds it to its own page's requests (the page never sees it), so a browser or
# any other program pointed at this port gets nothing. A packaged copy started any other way (the old desktop icon) opens
# Astra XO instead. When Astra XO goes away (closed, crashed, signed out) the editor stands down by itself, but never in
# the middle of a job such as a PS5 transfer. Source runs (python engine/main.py) keep working on their own for development.
AXO_TOKEN = os.environ.get('AXO_PS5_TOKEN') or ''
AXO_PID = int(os.environ.get('AXO_LOADER_PID') or 0) or None
AXO_SESSION = hashlib.sha256(AXO_TOKEN.encode('utf-8')).hexdigest()[:12] if AXO_TOKEN else ''
# Only the Astra XO build carries astraxo_only.flag. A build made by tools\build_editor.ps1 also has it compiled into the
# exe (build_kind.ASTRAXO_ONLY), so deleting the flag file does not turn a copy of it into a standalone editor without
# save limits (2026-12-01 review).
ASTRAXO_ONLY = FROZEN and (getattr(build_kind, 'ASTRAXO_ONLY', False) is True or (ROOT / 'astraxo_only.flag').is_file())
QUIT_WHEN_IDLE = {'on': False}
LOCKED_PAGE = ('<!doctype html><meta charset="utf-8"><title>GTA VI Save Editor</title><body style="margin:0;display:grid;'
               'place-items:center;min-height:100vh;background:#07060d;color:#f2f0fb;font:15px/1.6 Segoe UI,system-ui,sans-serif">'
               '<div style="max-width:440px;text-align:center;padding:24px"><h1 style="font-size:22px;margin:0 0 8px">Open it from Astra XO</h1>'
               '<p style="color:#a29fbd;margin:0">The GTA VI Save Editor works inside Astra XO only. Open Astra XO, sign in, then choose '
               '<b>PS5 Save Mods &rarr; GTA VI Save Editor</b>.</p></div></body>').encode('utf-8')
# 2026-12-12: the answer for a program of another user account of this PC (same_user.py; the free edition, a source run)
OTHER_USER = ('This GTA VI Save Editor is running for another user account of this computer, and it answers only the '
              'programs of that user. Close it in that account first, then start your own copy (or start yours on another '
              'port: GSE_PORT=46607). If no other account uses this computer, a security program may be passing the page '
              'on: then start the editor with GSE_ANY_USER=1.')
OTHER_USER_PAGE = ('<!doctype html><meta charset="utf-8"><title>GTA VI Save Editor</title><body style="margin:0;display:grid;'
                   'place-items:center;min-height:100vh;background:#07060d;color:#f2f0fb;font:15px/1.6 Segoe UI,system-ui,sans-serif">'
                   '<div style="max-width:440px;text-align:center;padding:24px"><h1 style="font-size:22px;margin:0 0 8px">'
                   'This editor belongs to another user</h1><p style="color:#a29fbd;margin:0">' + OTHER_USER +
                   '</p></div></body>').encode('utf-8')
# 2026-12-12: the words when a program of another user account of this PC has the editor's port (already_running)
OTHER_PORT = ('Another user account of this computer has a program on port %(port)d (maybe their own GTA VI Save Editor). '
              'For your safety this editor does not open it. Close it in that account first, or start this editor on '
              'another port: GSE_PORT=%(next)d. If no other account uses this computer, a security program may be in '
              'between: then start the editor with GSE_ANY_USER=1.')


def py_cmd(mod, *args):
    """在子进程里运行一个模块：开发时走 main.py，打包后走 exe 自己。"""
    head = [PY, '--mod'] if FROZEN else [PY, '-u', str(ROOT / 'engine' / 'main.py'), '--mod']
    return head + [mod, *map(str, args)]
LOCK = threading.RLock()

def migrate_data():
    """Copy the key, pairing, console choice and learned vehicles from the old AppData folders (the real one and any
    packaged-app redirect such as Packages\\Claude_*\\LocalCache) into DATA when DATA does not have them yet."""
    if not FROZEN or MAC:
        return
    local = Path(os.environ.get('LOCALAPPDATA', str(Path.home() / 'AppData' / 'Local')))
    olds = [local / 'GTA6SaveEditor'] + sorted(local.glob('Packages/*/LocalCache/Local/GTA6SaveEditor'))

    def has_key(f):
        try:
            return bool(json.loads(f.read_text('utf-8')).get('workerKey'))
        except Exception:
            return False

    def newest(rel, ok=lambda f: True):
        found = [o / rel for o in olds if (o / rel).is_file() and ok(o / rel)]
        return max(found, key=lambda f: f.stat().st_mtime, default=None)
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        for rel, ok in (('config.json', has_key), ('last_console.json', lambda f: True)):
            dst = DATA / rel
            if dst.is_file() and ok(dst):
                continue
            src = newest(rel, ok)
            if src:
                shutil.copyfile(src, dst)
        for o in olds:
            for f in o.glob('consoles/*/pairing-*.bin'):
                dst = DATA / 'consoles' / f.parent.name / f.name
                if not dst.is_file() and f.stat().st_size == 32:
                    dst.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(f, dst)
    except Exception:
        traceback.print_exc()


migrate_data()
CFG = {}
try:
    CFG = json.loads((DATA / 'config.json').read_text('utf-8'))
except Exception:
    pass
G = garlic.Garlic(CFG.get('serverUrl'), CFG.get('workerKey'), CFG.get('proxy'))

# Mac and Linux: every user of the computer can read the command line of a running program (ps), and curl's held the
# GarlicSaves key and a job's token. There curl reads these headers from its input instead ('-H', '@-': curl 7.55 or
# newer, of 2017). A proxy address with a user name and a password in it ('-x') goes to curl in its environment, which
# other users cannot read. Windows: other users cannot see a command line, and nothing is changed.
SECRET_HEADERS = ('x-worker-key:', 'x-job-token:')
PROXY_ENV = ('http_proxy', 'https_proxy', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY')     # what curl reads in place of -x


def curl_run(cmd, **kw):
    """subprocess.run for a curl command. Mac and Linux: what is secret in it leaves the command line (see above)."""
    if os.name == 'posix':
        cmd = list(cmd)
        at = [i for i in range(len(cmd) - 1) if cmd[i] == '-x']
        if any('@' in str(cmd[i + 1]) for i in at):
            env = dict(os.environ if kw.get('env') is None else kw['env'])
            env.update(dict.fromkeys(PROXY_ENV, str(cmd[at[-1] + 1])))      # curl uses the last -x it is given
            kw['env'] = env
            for i in reversed(at):
                del cmd[i:i + 2]
        at = [i for i in range(len(cmd) - 1) if cmd[i] == '-H' and str(cmd[i + 1]).lower().startswith(SECRET_HEADERS)]
        if at and 'input' not in kw and 'stdin' not in kw and not any(c in str(cmd[i + 1]) for i in at for c in '\r\n'):
            kw['input'] = ''.join(str(cmd[i + 1]) + '\n' for i in at).encode()
            cmd[at[0] + 1] = '@-'                   # curl reads all of them at the place of the first one
            for i in reversed(at[1:]):
                del cmd[i:i + 2]
    return subprocess.run(cmd, **kw)


class GarlicRuns:
    """Mac and Linux: stands in for the subprocess module inside garlic.py, so that its curl calls go through curl_run.
    garlic.py itself is not changed, and everything but run() is subprocess itself."""
    run = staticmethod(curl_run)

    def __getattr__(self, name):
        return getattr(subprocess, name)


if os.name == 'posix':
    garlic.subprocess = GarlicRuns()

STATE = {'console': None, 'paired': False, 'session': None, 'user': None, 'entryId': None, 'title': None, 'accounts': [],
         'slots': [], 'readyToUpload': False, 'network': None, 'exportDir': None,
         'libedit': None}     # library editor (owner build): the library save open for editing, or None
JOB = {'id': 0, 'kind': None, 'status': 'idle', 'stage': None, 'needPower': False, 'progress': None, 'error': None, 'hint': None, 'waitUntil': None, 'log': [],
       'choice': None, 'started': None, 'garlicJob': None}     # garlicJob (0.3.3): while GarlicSaves works on a save job (garlic_job)
PROC = {'p': None}
RELAY = {'r': None}


def log(msg):
    with LOCK:
        JOB['log'].append({'t': round(time.time(), 1), 'm': str(msg)[:300]})
        del JOB['log'][:-200]
        if 'invalid api key' in str(msg).lower():
            KEY_BAD['job'] = JOB['id']


# ---- Logs on disk: DATA\logs (the job log above lives in memory only, and Astra XO drops the engine's output) ----
LOG_MAX = 1 << 20                       # each file is kept under 1 MB, with one older copy (.1)
LOG_FILE_LOCK = threading.Lock()


def log_line(name, text):
    """Appends `time engine=<pid> text` to DATA\\logs\\<name>. Never raises."""
    t = time.time()
    line = '%s.%03d engine=%d %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(t)), t % 1 * 1000, os.getpid(), text)
    try:
        folder = DATA / 'logs'
        with LOG_FILE_LOCK:
            folder.mkdir(parents=True, exist_ok=True)
            f = folder / name
            try:
                if f.stat().st_size > LOG_MAX:
                    os.replace(f, folder / (name + '.1'))
            except OSError:
                pass
            with open(f, 'a', encoding='utf-8', errors='replace') as fh:
                fh.write(line)
    except Exception:
        pass


def note(msg):
    """A helper start, end or cleanup, in helpers.log and the job log: pids, module names, ports and exit codes only
    (never command lines, paths or account names). Helpers add their own lines there (main.py, GSE_LOG_DIR)."""
    log_line('helpers.log', msg)
    log(msg)


def relay():
    if RELAY['r'] is None:
        G.note = log                                    # GarlicSaves rate-limit waits show in the log
        RELAY['r'] = garlic.OracleRelay(G, log)
    return RELAY['r']


def garlic_wait(seconds):
    """GarlicSaves asked this PC to slow down: the page counts down (hint garlic_wait) until the editor carries on."""
    with LOCK:
        if seconds:
            JOB.update(hint='garlic_wait', waitUntil=round(time.time() + seconds))
        elif JOB.get('hint') == 'garlic_wait':
            JOB.update(hint=None, waitUntil=None)
    if seconds:
        log('GarlicSaves asked this PC to slow down: waiting %d s, then carrying on' % seconds)


G.on_wait = garlic_wait


def key_line(text):
    """keys.log: one line per PS5 transfer key (garlic.Garlic.derive): how it ended and how long it took, the GarlicSaves
    jobs it made, whether a second one went out, how long the first waited for a helper. Never a key or account name."""
    log_line('keys.log', text)


G.key_log = key_line


def garlic_job(info):
    """job.garlicJob (0.3.3): what the page shows while GarlicSaves works on a save job of the running task (garlic.Garlic
    decrypt_many, encrypt: _page): op, since, step, n, of, stepSince, backup (docs/API.md "## job.garlicJob"); None once
    that save job is over. Every save job ends with None before the task leaves running, so start_job needs no change."""
    with LOCK:
        JOB['garlicJob'] = info


G.on_job = garlic_job


def unlock_line(text):
    """logs\\unlocks.log: one line per GarlicSaves save job (garlic._unlock_line): how it ended, saves and MB, how long it
    took, when each step of its job (and of a backup job) first came, how long the result took. Never a job id, a key, a
    path or a name."""
    log_line('unlocks.log', text)


G.unlock_log = unlock_line


def vendor_env(extra=None):
    # Every helper ends with this engine: DT_EXIT_ON_EOF, dt_source stops at the end of its stdin, which comes only when
    # the engine is gone (spawn() never closes it); GSE_ENGINE_PID / GSE_ENGINE_BORN, main.py's watchdog; GSE_LOG_DIR,
    # where the helper writes its lines of helpers.log.
    e = dict(os.environ, PYTHONIOENCODING='utf-8', PYTHONUNBUFFERED='1', DT_EXIT_ON_EOF='1', GSE_ENGINE_PID=str(os.getpid()),
             GSE_ENGINE_BORN=engine_born(), GSE_LOG_DIR=str(DATA / 'logs'))
    e.update(extra or {})
    return e


def console_settings(host_id):
    """Per-console options (consoles/<hostId>/settings.json), e.g. {"ps5Pro": true}."""
    try:
        return json.loads((DATA / 'consoles' / host_id / 'settings.json').read_text('utf-8'))
    except Exception:
        return {}


def save_console_settings(host_id, **kw):
    s = console_settings(host_id); s.update(kw)
    p = DATA / 'consoles' / host_id / 'settings.json'
    p.parent.mkdir(parents=True, exist_ok=True); p.write_text(json.dumps(s), 'utf-8')


def console_dir():
    return DATA / 'consoles' / STATE['console']['hostId']


def prefix_path():
    c = STATE['console']
    return console_dir() / ('pairing-%s.bin' % c['firmware'])


def refresh_paired():
    c = STATE['console']
    if not c:
        STATE['paired'] = False; return
    p = prefix_path()
    if not p.is_file():                      # 沿用本机 GarlicTransfer 已有的配对
        old = GT_DIR / 'pairings' / ('%s-%s' % (c['hostId'].upper(), c['firmware'].upper())) / 'pairing-prefix.bin'
        if old.is_file() and old.stat().st_size == 32:
            p.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(old, p)
    STATE['paired'] = p.is_file() and p.stat().st_size == 32


# ---------------- 任务框架 ----------------
class Fail(Exception):
    def __init__(self, code, detail=''):
        # A PS5 system update changes the version saved at pairing, so dt_backend stops with "identity changed". Give it
        # its own code: the page says why (the update) and its button opens Change PS5 to pair again.
        if code in ('download_failed', 'upload_failed') and 'identity changed' in str(detail):
            code, detail = 'console_changed', ''
        super().__init__(code); self.code, self.detail = code, detail


# When GarlicSaves refuses the key, jobs fail with misleading errors (pairing "TimeoutError", decrypt failures). Note it
# in log() and report it plainly, with what to do.
KEY_BAD = {'job': None}
KEY_MSG = ('GarlicSaves rejected this app’s key. Click "Log in to GarlicSaves" below and approve the code in the '
           'browser page that opens; then retry.')
# 0.3.2: no shared GarlicSaves key any more (garlic.py). Without this PC's own key, every action that needs the PS5's
# session keys (they come from GarlicSaves through the relay) is refused at its very start with no_key: pairing,
# download, the PS5 user list refresh and upload as a job error, switching accounts as HTTP 409, before any save is held
# (hold_save), any helper starts or GarlicSaves is asked. Any other GarlicSaves call fails at once with no_key too
# (garlic.GarlicNoKey, see _job_error). The page then shows its GarlicSaves key card. A key saved later
# (/api/garlic_login, /api/garlic_key: _save_key sets G.key) is used at once.
NO_KEY_DETAIL = ('This PC has no GarlicSaves key yet. Click "Log in to GarlicSaves" and approve the code in the browser '
                 'page that opens, or paste a key you already have in the GarlicSaves card. Nothing was sent to the PS5.')
NO_KEY_HEALTH = ('No GarlicSaves key on this PC yet. Pairing, downloads and uploads need one (free, once per PC).',
                 'Click “Log in to GarlicSaves” and approve the code in the browser page that opens. Already have a key? '
                 'Paste it in the GarlicSaves card.')


def need_key():
    """Fail('no_key') when this PC has no GarlicSaves key (G.key: config.json workerKey, or the key just saved)."""
    if not G.key:
        raise Fail('no_key', NO_KEY_DETAIL)


def start_job(kind, fn):
    with LOCK:
        if JOB['status'] == 'running':
            raise Fail('busy')
        JOB.update(id=JOB['id'] + 1, kind=kind, status='running', stage='starting', needPower=False, progress=None, error=None, hint=None, waitUntil=None, log=[],
                   choice=None, friend=None, started=round(time.time(), 1))      # started: the page shows the elapsed time

    def run():
        result = None
        try:
            fn()
            result = {'status': 'done'}
        except Fail as e:
            log('FAIL %s %s' % (e.code, e.detail))
            result = {'status': 'error', 'error': _job_error(e.code, str(e.detail), e)}
        except Exception as e:
            log(traceback.format_exc()[-600:])
            result = {'status': 'error', 'error': _job_error('garlic_busy', LIMIT_DETAIL, e) if isinstance(e, garlic.GarlicRateLimited) else _job_error('internal', repr(e), e)}
        finally:
            # The job's helper is gone before the job stops being 'running': a Retry can never meet the old helper on the
            # PS5 ports. A BaseException (none expected) still ends the job instead of leaving it 'running' for ever.
            try:
                kill_proc()
            finally:
                with LOCK:
                    JOB.update(needPower=False, choice=None, **(result or {'status': 'error', 'error': {'code': 'internal', 'detail': 'the job stopped'}}))
    threading.Thread(target=run, daemon=True).start()
    return JOB['id']


# In-app GarlicSaves login (device authorization, as GarlicTransfer 0.4): any PC without a key, e.g. a copy of the app
# given to someone else, gets its own key without Python or the desktop helper. The new key is used at once.
# 0.8.9 (the owner: users whose GarlicSaves account became a priority one need its new key): the same login also runs on a
# PC that has a key. The old key stays in use until the new one is here (_save_key), and "Keep my old key" stops the wait
# (garlic_login_cancel). replaced: what the key saved last did to the one before it: None (there was none), 'new' or 'same'.
# approved: the new key is here and waits for the running task to end.
LOGIN = {'status': None, 'code': None, 'url': None, 'error': None, 'replaced': None, 'approved': False}
LOGIN_RUN = {'n': 0}        # the login that counts: a newer one, a pasted key or a cancel ends the wait of every older one
KEY_NOT_KEPT = 'The key could not be saved on this PC. Check the free disk space, then try again.'
KEY_BUSY = 'A task is still running with the key you have now. Wait until it is done, then change the key.'


def _garlic_post(path, body):
    """POST JSON to GarlicSaves with curl (Cloudflare refuses Python's own HTTP client). Mac and Linux: the body goes to
    curl through its input, not on its command line (the login's device code is in it; see curl_run)."""
    data, more = json.dumps(body), {}
    if os.name == 'posix':
        data, more = '@-', {'input': data.encode()}
    cmd = [G.curl, '-sS', '-m', '30'] + (['-x', G.proxy] if G.proxy else []) + [
        '-X', 'POST', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json',
        '--data-binary', data, '-w', '\n%{http_code}', G.server + path]
    r = curl_run(cmd, capture_output=True, timeout=40, creationflags=NOWIN, **more)
    out, _, code = r.stdout.decode('utf-8', 'replace').rpartition('\n')
    try:
        ans = json.loads(out or '{}')
    except ValueError:
        ans = None
    # 2026-12-11 review: an answer that is no JSON object is named by its number only. Its text went into the key card, the
    # state and the phone page, and a page around a valid answer would have carried the key with it.
    return int(code or 0), ans if isinstance(ans, dict) else {'error': 'GarlicSaves answered HTTP %s' % (code or '?')}


def keep_private(path, mode):
    """Mac and Linux: `path` is for this user only (mode 0o700 for a folder, 0o600 for a file). The data folder holds the
    GarlicSaves key, the pairing and the saves, and a folder made the usual way can be read by every user of the
    computer. Only what this user owns is touched, and a file system without such rights is left as it is. Windows:
    nothing to do (the data folder is in the user's own home folder)."""
    if os.name == 'nt':
        return
    try:
        st = os.stat(path)
        if st.st_uid == os.getuid() and st.st_mode & 0o777 & ~mode:
            os.chmod(path, st.st_mode & mode)
    except OSError:
        pass


def _write_config(cfg):
    """config.json in one step: a write that fails (disk full, the editor closed meanwhile) leaves the old file as it was."""
    DATA.mkdir(parents=True, exist_ok=True)
    keep_private(DATA, 0o700)                   # Mac and Linux: the key, the pairing and the saves are this user's only
    tmp = DATA / 'config.json.new'
    try:
        if os.name != 'nt':     # Mac and Linux: the new file is 0600 before the key goes in, so no other user of the
            tmp.unlink(missing_ok=True)         # computer can read config.json, not even for a moment (a file that a
            os.close(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600))     # power cut left keeps its rights)
        tmp.write_text(json.dumps(cfg, indent=2), 'utf-8')
        with open(tmp, 'r+b') as fh:
            os.fsync(fh.fileno())                   # on the disk before it takes the old file's place (a power cut)
        os.replace(tmp, DATA / 'config.json')
    finally:
        tmp.unlink(missing_ok=True)


def _save_key(r, run=None):
    """Keep the key and use it from now on. run: the login it came from (LOGIN_RUN), None for a pasted key. A task that
    runs keeps the key it started with (GarlicSaves knows its jobs by it): a login's key waits for its end, a pasted one is
    refused. Returns False, with nothing changed, when that login no longer counts."""
    while True:
        with LOCK:
            if run is not None and run != LOGIN_RUN['n']:
                return False
            if G.key and JOB['status'] == 'running':
                if run is None:
                    raise Fail('busy', KEY_BUSY)
                LOGIN['approved'] = True
            else:
                cfg = {}
                try:
                    cfg = json.loads((DATA / 'config.json').read_text('utf-8'))
                except FileNotFoundError:
                    pass
                except Exception:
                    cfg = dict(CFG)                     # there but not readable: the settings this run started with
                cfg.update(workerKey=r['worker_key'], installationId=r.get('installation_id', ''), authorizedUser=r.get('username', ''))
                try:
                    _write_config(cfg)
                except OSError:
                    raise Fail('login_failed', KEY_NOT_KEPT)
                replaced = None if not G.key else 'same' if G.key == r['worker_key'] else 'new'
                CFG.update(cfg); G.key = r['worker_key']; KEY_BAD['job'] = None
                if replaced == 'new':                   # a "slow down" was for the old key
                    G.refused_until = G.rate_limited_at = 0
                LOGIN_RUN['n'] += 1
                LOGIN.update(status='done', error=None, replaced=replaced, approved=False)
                return True
        time.sleep(0.5)


GARLIC_KEY_PAGE = 'https://garlicsaves.com/dashboard'     # signed out: GarlicSaves shows its sign-in page first
DISCORD_INVITE = 'https://discord.gg/vmpcVMerAN'            # Tools > Join Discord (the same invite as the Astra XO loader)


def garlic_set_key(text):
    """A worker key the user already has (pasted on the page instead of the browser login). GarlicSaves is asked first:
    a valid key gets "Job not found" for a made-up job, a wrong one "Invalid API key". Saved only on this PC (config.json)."""
    key = re.sub(r'\s+', '', str(text or ''))
    if not re.fullmatch(r'[A-Za-z0-9_\-]{16,200}', key):
        raise Fail('login_failed', 'That does not look like a GarlicSaves worker key. Copy the whole key and paste it again.')
    if G.key and JOB['status'] == 'running':
        raise Fail('busy', KEY_BUSY)
    cmd = [G.curl, '-sS', '-m', '20'] + (['-x', G.proxy] if G.proxy else []) + [
        '-H', 'X-Worker-Key: ' + key, '-H', 'Accept: application/json', '-o', os.devnull, '-w', '%{http_code}',
        G.server + '/api/v1/jobs/00000000-0000-0000-0000-000000000000']
    try:
        code = int(curl_run(cmd, capture_output=True, timeout=30, creationflags=NOWIN).stdout.decode().strip() or 0)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        code = 0
    if code == 401 or code == 403:
        raise Fail('login_failed', 'GarlicSaves says this key is not valid. Check it, or use “Log in to GarlicSaves” instead.')
    if code >= 500:     # 1.0.1: GarlicSaves' own server fails
        raise Fail('garlic_down', GARLIC_DOWN_MSG)
    if code not in (200, 404):
        raise Fail('garlic_unreachable', 'GarlicSaves did not answer (%s). Check the internet connection and try again.' % (code or 'no reply'))
    _save_key({'worker_key': key})
    log('GarlicSaves key pasted on the page and saved on this PC')


def _key_waits():
    """GarlicSaves approved a new key and it waits for the running task: until _save_key wrote it, it lives in memory only."""
    return LOGIN['status'] == 'pending' and bool(LOGIN.get('approved'))


def garlic_login_cancel():
    """Stop waiting for a login, or put away one that failed: this PC stays as it was, with the key it had. A key GarlicSaves
    has approved is not thrown away (2026-12-11 review): it is used as soon as the running task is done."""
    with LOCK:
        if _key_waits():
            return
        LOGIN_RUN['n'] += 1                 # also a login whose code is still being asked for
        if LOGIN['status'] in ('pending', 'error'):
            LOGIN.update(status=None, code=None, url=None, error=None, approved=False)


def garlic_login():
    with LOCK:
        waiting, again = LOGIN['status'] == 'pending', str(LOGIN['url'] or '')
        if not waiting:
            LOGIN_RUN['n'] += 1
        run = LOGIN_RUN['n']
    if waiting:
        # 0.3.2 review: a login already waits for its code: open that code's page in the browser again, no new code (the
        # key card's "Open the page again"; the page inside Astra XO cannot open a window itself: no allow-popups)
        if again.startswith('https://garlicsaves.com/'):
            try:
                import webbrowser
                webbrowser.open(again)
            except Exception:
                pass
        return
    st, c = _garlic_post('/api/v1/device/code', {'name': 'GTA6 Save Editor'})
    if st >= 300 or not c.get('device_code') or not c.get('user_code'):
        raise Fail('login_failed', str(c.get('error') or 'GarlicSaves answered %s' % st))
    url = c.get('verification_uri_complete') or c.get('verification_uri') or ''
    if not url.startswith('https://garlicsaves.com/'):
        raise Fail('login_failed', 'unexpected login address')
    with LOCK:
        if run != LOGIN_RUN['n']:
            return
        LOGIN.update(status='pending', code=c['user_code'], url=url, error=None, replaced=None, approved=False)
    try:
        import webbrowser
        webbrowser.open(url)
    except Exception:
        pass

    def failed(why):
        with LOCK:
            if run == LOGIN_RUN['n']:
                LOGIN.update(status='error', error=why)

    def poll():
        deadline = time.time() + min(int(c.get('expires_in') or 600), 900)
        while time.time() < deadline:
            time.sleep(max(3, int(c.get('interval') or 3)))
            if run != LOGIN_RUN['n']:
                return
            try:
                st, r = _garlic_post('/api/v1/device/token', {'device_code': c['device_code']})
            except Exception:
                continue
            if st in (202, 429) or r.get('status') == 'authorization_pending':
                continue
            if st < 300 and r.get('status') == 'authorized' and r.get('worker_key'):
                try:
                    _save_key(r, run)
                except Fail as e:
                    failed(e.detail)
                return
            return failed(str(r.get('error') or r.get('status') or st))
        failed('the code expired; click the button again')
    threading.Thread(target=poll, daemon=True).start()


def _job_error(code, detail, exc):
    if isinstance(exc, garlic.GarlicNoKey):         # a GarlicSaves call with no key on this PC: nothing was sent (0.3.2)
        return {'code': 'no_key', 'detail': NO_KEY_DETAIL}
    if KEY_BAD['job'] == JOB['id'] or 'invalid api key' in str(exc).lower():
        return {'code': 'key_rejected', 'detail': KEY_MSG}
    if code == 'garlic_unreachable' and detail and garlic_down_now():   # 1.0.1: no key came (Upload, Download): GarlicSaves down?
        return {'code': 'garlic_down', 'detail': ''}
    return {'code': code, 'detail': detail[:300]}


def stage(s, **kw):
    with LOCK:
        JOB.update(stage=s, **kw)
    log('stage: ' + s)


def kill_proc():
    """Ends the job's helper and its children. Returns only once it is gone, so its PS5 ports are free for the next one.
    The engine holds the helper's process handle, so its process id cannot be reused meanwhile."""
    with LOCK:
        p = PROC['p']; PROC['p'] = None
    if not p:
        return
    if p.poll() is None:
        try:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(p.pid), '/T', '/F'], capture_output=True, creationflags=NOWIN, timeout=15)
            else:
                p.kill()
        except Exception:
            pass
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            try:
                p.kill(); p.wait(5)
            except Exception:
                pass
    note('helper %d ended (exit %s)' % (p.pid, p.poll()))


SPAWN_LOCK = threading.Lock()


def spawn(args, env=None, stdin_text=None):
    """Starts the job's helper (a module in its own process; it talks to the PS5). One helper at a time: a helper still
    in PROC is ended first, and so are helpers left by an engine that is gone (clear_ps5_ports).
    Contract: never close a helper's stdin while the helper should live (dt_source stops at its end, DT_EXIT_ON_EOF)."""
    with SPAWN_LOCK:
        kill_proc()                             # callers wait for their helper, so a live one here is a leak
        clear_ps5_ports(args[0])
        p = subprocess.Popen(py_cmd(*args), cwd=str(DATA), env=vendor_env(env), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             stdin=subprocess.PIPE, text=True, encoding='utf-8', errors='replace', creationflags=NOWIN)
        tie_to_engine(p)
        with LOCK:
            PROC['p'] = p
        note('helper %s started (pid %d)' % (args[0], p.pid))     # the module only: dl_worker's arguments name accounts
        if stdin_text is not None:
            p.stdin.write(stdin_text); p.stdin.flush()
    return p


def run_tool(args, timeout=120):
    """A short helper run to the end (discovery, metadata, import). Same as subprocess.run, but the helper joins this
    engine's job first."""
    with subprocess.Popen(py_cmd(*args), cwd=str(DATA), env=vendor_env(), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          text=True, encoding='utf-8', errors='replace', creationflags=NOWIN) as p:
        tie_to_engine(p)
        try:
            out, err = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired as exc:
            p.kill()
            exc.stdout, exc.stderr = p.communicate()
            raise
        except BaseException:
            p.kill()
            raise
    if p.returncode != 0:
        raise Fail('tool_failed', (out + err)[-300:])
    return out


# ---- Helpers end with this engine (Windows) ----
# Astra XO starts the engine in a job that Windows ends when Astra XO quits, but the engine's own children (the helpers,
# which hold the PS5 ports) break away from that job, so they outlived the engine. Every helper therefore joins a job
# of this engine that Windows ends when the engine ends, however it ends (closed, crashed, killed); their own children
# (curl) stay in it too. The engine itself stays out of it: the browser, Explorer and Astra XO it opens must not end with it.
HELPER_JOB = {'h': None, 'tried': False}       # not JOB: that is the job status above
HELPER_JOB_LOCK = threading.Lock()
JOB_KILL_ON_CLOSE, JOB_DIE_ON_UNHANDLED = 0x2000, 0x400
K32 = {}


def _k32():
    """(kernel32 with the argument types used here, JOBOBJECT_EXTENDED_LIMIT_INFORMATION). Its own copy of kernel32:
    ctypes.windll.kernel32 elsewhere keeps its defaults (and a handle is never cut to 32 bits)."""
    if 'k' not in K32:
        import ctypes
        from ctypes import wintypes
        k, H, BOOL = ctypes.WinDLL('kernel32', use_last_error=True), wintypes.HANDLE, wintypes.BOOL
        k.CreateJobObjectW.restype, k.CreateJobObjectW.argtypes = H, (ctypes.c_void_p, wintypes.LPCWSTR)
        k.SetInformationJobObject.restype, k.SetInformationJobObject.argtypes = BOOL, (H, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
        k.QueryInformationJobObject.restype = BOOL
        k.QueryInformationJobObject.argtypes = (H, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD))
        k.AssignProcessToJobObject.restype, k.AssignProcessToJobObject.argtypes = BOOL, (H, H)
        k.IsProcessInJob.restype, k.IsProcessInJob.argtypes = BOOL, (H, H, ctypes.POINTER(BOOL))
        k.GetCurrentProcess.restype, k.GetCurrentProcess.argtypes = H, ()
        k.GetProcessTimes.restype, k.GetProcessTimes.argtypes = BOOL, (H,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
        k.CloseHandle.restype, k.CloseHandle.argtypes = BOOL, (H,)

        class Basic(ctypes.Structure):
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_int64), ('PerJobUserTimeLimit', ctypes.c_int64),
                        ('LimitFlags', wintypes.DWORD), ('MinimumWorkingSetSize', ctypes.c_size_t),
                        ('MaximumWorkingSetSize', ctypes.c_size_t), ('ActiveProcessLimit', wintypes.DWORD),
                        ('Affinity', ctypes.c_size_t), ('PriorityClass', wintypes.DWORD), ('SchedulingClass', wintypes.DWORD)]

        class Limits(ctypes.Structure):        # 144 bytes on x64
            _fields_ = [('BasicLimitInformation', Basic), ('IoInfo', ctypes.c_uint64 * 6), ('ProcessMemoryLimit', ctypes.c_size_t),
                        ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t),
                        ('PeakJobMemoryUsed', ctypes.c_size_t)]
        K32.update(k=k, limits=Limits)
    return K32['k'], K32['limits']


def engine_born():
    """This engine's creation time (a FILETIME as an int, as text) for GSE_ENGINE_BORN; '' when unknown."""
    if 'born' not in K32:
        K32['born'] = ''
        if os.name == 'nt':
            try:
                import ctypes
                from ctypes import wintypes
                k = _k32()[0]
                t = [wintypes.FILETIME() for _ in range(4)]
                if k.GetProcessTimes(k.GetCurrentProcess(), *[ctypes.byref(x) for x in t]):
                    K32['born'] = str(t[0].dwHighDateTime << 32 | t[0].dwLowDateTime)
            except Exception:
                pass
    return K32['born']


def helper_job():
    """The job every helper joins, made once. Its handle is never closed, inherited or passed to a child. None on macOS
    or when Windows refuses (noted; main.py's watchdog and the end of stdin still end the helpers)."""
    if os.name != 'nt':
        return None
    with HELPER_JOB_LOCK:
        if not HELPER_JOB['tried']:
            HELPER_JOB['tried'] = True
            try:
                import ctypes
                k, Limits = _k32()
                h = k.CreateJobObjectW(None, None)
                if not h:
                    raise ctypes.WinError(ctypes.get_last_error())
                info = Limits()
                info.BasicLimitInformation.LimitFlags = JOB_KILL_ON_CLOSE | JOB_DIE_ON_UNHANDLED      # no breakaway
                if not k.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)):     # 9: extended limits
                    err = ctypes.get_last_error()
                    k.CloseHandle(h)
                    raise ctypes.WinError(err)
                HELPER_JOB['h'] = h
            except Exception as e:
                note('no job for the helpers: %s' % e)
        return HELPER_JOB['h']


def tie_to_engine(p):
    """Puts the helper `p` into this engine's job, right after it started. True when it is in."""
    h = helper_job()
    if not h:
        return False
    import ctypes
    if _k32()[0].AssignProcessToJobObject(h, int(p._handle)):
        return True
    note('helper %d is not in the job (winerror %d)' % (p.pid, ctypes.get_last_error()))
    return False


def engine_in_job():
    """True when Windows runs this engine inside a job (Astra XO's), None when unknown."""
    try:
        import ctypes
        from ctypes import wintypes
        k, r = _k32()[0], wintypes.BOOL()
        return bool(r.value) if k.IsProcessInJob(k.GetCurrentProcess(), None, ctypes.byref(r)) else None
    except Exception:
        return None


# ---- Helpers left over from an engine that is gone (Windows) ----
# Such a helper (an editor before 0.3.1 that was closed, or crashed) can hold the PS5 ports and the PS5's connection, and
# it can never finish: its keys came from the engine that is gone. spawn() ends these helpers of any copy of the editor
# first, and helpers of this engine that still hold a PS5 port (leaks). Nothing else is ever ended: a port held by
# another program fails the transfer with port_in_use, naming that program (the page shows error.detail).
PS5_TCP, PS5_UDP = (1004, 1005), (1006,)        # as in _send_upload's env and dt_pair's defaults
PORT_HELPERS = {'poc.dt_source', 'poc.dt_pair'}     # the helpers that listen on those ports
CLEANUP_SCOPE = None        # tests only: a function proc -> bool that limits what may be ended to their own processes


def helper_mod_of(cmd):
    """The module a helper command line runs, for a helper of any copy or version of the editor; else None. A packaged
    helper is GTA6SaveEditor.exe --mod <m> (py_cmd); a source one is python <ROOT>\\engine\\main.py --mod <m>, this
    tree's only. Engines never carry --mod."""
    if len(cmd) >= 3 and os.path.basename(cmd[0]).lower() == 'gta6saveeditor.exe' and cmd[1] == '--mod':
        return cmd[2]
    if cmd and os.path.basename(cmd[0]).lower().startswith('python'):
        main_py = os.path.normcase(str(ROOT / 'engine' / 'main.py'))
        for i in range(1, len(cmd) - 2):
            if os.path.normcase(cmd[i]) == main_py and cmd[i + 1] == '--mod':
                return cmd[i + 2]
    return None


def _helper_mod(proc):
    try:
        return helper_mod_of(proc.cmdline())
    except Exception:           # gone, or not ours to look at (another user's, or an elevated one)
        return None


def _may_end(proc):
    try:
        return CLEANUP_SCOPE is None or bool(CLEANUP_SCOPE(proc))
    except Exception:
        return False


def _end(procs, why):
    """Ends `procs` and their children (psutil checks each process id was not reused). Returns the pids still running."""
    import psutil
    victims, left = [], []
    for proc in procs:
        try:
            family = [proc] + proc.children(recursive=True)
        except psutil.Error:
            family = [proc]
        for v in family:
            try:
                v.kill()
                victims.append(v)
            except psutil.NoSuchProcess:
                pass
            except psutil.Error:    # access denied
                left.append(v.pid)
    gone, alive = psutil.wait_procs(victims, timeout=3)
    left += [v.pid for v in alive]
    note('%s: ended %s%s' % (why, ', '.join('%d' % v.pid for v in gone) or 'none',
                             '; could not end %s' % ', '.join(map(str, left)) if left else ''))
    return left


def end_orphans():
    """Ends the helpers whose engine is gone. A helper whose engine runs is never touched. Returns the pids that could
    not be ended."""
    if os.name != 'nt':
        return []
    import psutil
    found = []
    for proc in psutil.process_iter(['name']):
        try:
            name = (proc.info.get('name') or '').lower()
            if proc.pid == os.getpid() or not (name == 'gta6saveeditor.exe' or name.startswith('python')):
                continue
            mod = _helper_mod(proc)
            if mod and _may_end(proc) and proc.parent() is None:   # its engine is gone (or that pid is a newer process)
                found.append((proc, mod))
        except psutil.Error:
            continue
    if not found:
        return []
    return _end([p for p, _ in found], 'helpers of an engine that is gone (%s)' % ', '.join(
        '%s %d' % (m, p.pid) for p, m in found))


def port_holders():
    """[(pid, 'TCP 1004')] of every other process on a PS5 transfer port. TIME_WAIT rows have pid 0 and drop out."""
    import psutil, socket
    out = set()
    for c in psutil.net_connections('inet'):
        if not c.pid or c.pid == os.getpid() or not c.laddr:
            continue
        if c.type == socket.SOCK_STREAM and c.laddr.port in PS5_TCP and c.status in (psutil.CONN_LISTEN, psutil.CONN_ESTABLISHED, psutil.CONN_SYN_RECV):
            out.add((c.pid, 'TCP %d' % c.laddr.port))
        elif c.type == socket.SOCK_DGRAM and c.laddr.port in PS5_UDP:
            out.add((c.pid, 'UDP %d' % c.laddr.port))
    return sorted(out)


def clear_ps5_ports(mod):
    """Before a helper starts: ends helpers whose engine is gone (every helper talks to the PS5), and for a helper that
    listens on the PS5 ports checks for up to 3 s that nothing else holds them. Raises Fail('port_in_use') naming the
    holder. Any other problem is noted and ignored: this check never stops a transfer by itself, and the helper's own
    bind still refuses to share a port."""
    if LINUX and mod in PORT_HELPERS and not linux_ports_ok():
        raise Fail('port_denied', LINUX_PORTS)
    if os.name != 'nt':
        return
    try:
        import psutil
        stuck = set(end_orphans())
        if mod not in PORT_HELPERS:
            return
        deadline = time.time() + 3
        while True:
            holders, leaks = {}, {}
            for pid, port in port_holders():
                name = None
                try:
                    proc = psutil.Process(pid)
                    if pid in leaks or pid not in stuck and _helper_mod(proc) and _may_end(proc) and os.getpid() in [x.pid for x in proc.parents()]:
                        leaks[pid] = proc               # a helper of this engine outside PROC
                        continue
                    name = proc.name()
                except psutil.NoSuchProcess:
                    continue
                except psutil.Error:
                    pass
                holders.setdefault((pid, name), []).append(port)
            if leaks:
                stuck |= set(_end(list(leaks.values()), 'helpers of this engine still on a PS5 port (%s)' % ', '.join(map(str, leaks))))
            elif not holders:
                return
            elif time.time() >= deadline:
                raise Fail('port_in_use', '; '.join('%s %s used by %s (pid %d)%s' % (
                    ', '.join(ports), 'is' if len(ports) == 1 else 'are', name or 'another program', pid,
                    ', an editor helper left over that could not be ended' if pid in stuck else '') for (pid, name), ports in holders.items()))
            else:
                time.sleep(0.2)
    except Fail:
        raise
    except Exception as e:
        note('port check skipped: %r' % e)


# ---- Linux (2026-12-10). A normal user may not listen on ports below 1024 there, and the PS5 connects to this PC on
# 1004-1006 for pairing and for an upload (a download needs no such port: this PC connects to the PS5). ----
LINUX_PORTS = ('Linux does not let this app listen on ports 1004-1006, and the PS5 sends to them. Allow it once: run   '
               'sudo sysctl -w net.ipv4.ip_unprivileged_port_start=1004   in a terminal, then try again. '
               './start.sh can set it for good. More in docs/LINUX.md.')
# A refused bind (errno 13), exactly as the two helpers say it: dt_pair's error message, the last line of dt_source's
# traceback (TCP 1004/1005), and dt_source's own line for UDP 1006 (its "[dt] " prompt can share that line, as in
# power_reply_line). A file that may not be written has its name after the text (": '/home/...'"), and any other line
# that ends with these words ("[cmd] session ended: ...") is not a bind.
PORT_DENIED = re.compile(r"^(?:\[dt\] )?(?:PermissionError|Pairing stopped \(PermissionError\)|\[ddp\] UDP \d+ is in use): \[Errno 13\] [^:']*$")
LINUX_NO_DIALOG = ('No folder dialog could be opened on this PC. Install one (sudo apt install zenity), or type the folder '
                   'path into the box.')
# What zenity and kdialog say when they have no screen to open on (the editor was started outside the desktop session):
# they then end with 1, as they do when the user closes the dialog.
NO_DISPLAY = re.compile(r'\b(?:cannot|could not|unable to|failed to) (?:open|connect to|init)\w*(?: the)? (?:display|x server|server)\b', re.I)


def linux_ports_ok(proc='/proc'):
    """Linux: may this user listen on the PS5 ports? Yes for root, when the system's first port for normal users is 1004
    or lower (sysctl net.ipv4.ip_unprivileged_port_start), or when this Python may bind low ports (CAP_NET_BIND_SERVICE).
    Unknown counts as yes: the helper's own bind decides then, and its "Permission denied" becomes port_denied too."""
    try:
        if os.geteuid() == 0:
            return True
    except AttributeError:
        pass
    try:
        if int((Path(proc) / 'sys' / 'net' / 'ipv4' / 'ip_unprivileged_port_start').read_text().strip()) <= min(PS5_TCP + PS5_UDP):
            return True
    except (OSError, ValueError):
        return True
    try:
        for line in (Path(proc) / 'self' / 'status').read_text().splitlines():
            if line.startswith('CapEff:'):
                return bool(int(line.split()[1], 16) >> 10 & 1)     # bit 10: CAP_NET_BIND_SERVICE
    except (OSError, ValueError, IndexError):
        pass
    return False


def linux_ipv4s(addrs=None):
    """Linux: (IP, broadcast address) of every network card with an IPv4 address. The host name is no help there: on
    Debian and Ubuntu it resolves to 127.0.1.1 only. `addrs`: psutil.net_if_addrs()'s answer (tests pass their own)."""
    import ipaddress, socket
    if addrs is None:
        import psutil
        addrs = psutil.net_if_addrs()
    out = []
    for rows in addrs.values():
        for a in rows:
            if a.family != socket.AF_INET or not a.address:
                continue
            bc = a.broadcast
            if not bc:
                try:
                    bc = str(ipaddress.IPv4Network('%s/%s' % (a.address, a.netmask or '255.255.255.0'), strict=False).broadcast_address)
                except ValueError:
                    bc = a.address.rsplit('.', 1)[0] + '.255'
            if (a.address, bc) not in out:
                out.append((a.address, bc))
    return out


def linux_pick_folder(which=None, run=None):
    """Linux: the desktop's own folder dialog (zenity on GNOME and most desktops, kdialog on KDE); '' when the user closes
    it. Fail('no_folder_dialog') when neither is installed or none can open (no screen for it, or it crashed): the page
    shows the text and its path box still works."""
    which, run = which or shutil.which, run or subprocess.run
    title = 'Choose the folder with the saves'
    tools = [('zenity', ['--file-selection', '--directory', '--title=' + title]),
             ('kdialog', ['--title', title, '--getexistingdirectory', str(Path.home())])]
    if 'KDE' in (os.environ.get('XDG_CURRENT_DESKTOP') or '').upper():
        tools.reverse()
    for name, args in tools:
        exe = which(name)
        if not exe:
            continue
        try:
            r = run([exe] + args, capture_output=True, text=True, timeout=600)
        except subprocess.TimeoutExpired:       # left open for ten minutes: the same as closing it (no second dialog)
            return ''
        except (OSError, subprocess.SubprocessError):
            continue
        if r.returncode == 0:
            return r.stdout.strip()
        if r.returncode == 1 and not NO_DISPLAY.search(getattr(r, 'stderr', '') or ''):
            return ''                               # closed without a choice
        # anything else: it could not open, or it crashed. The other dialog is tried, then the page is told.
    raise Fail('no_folder_dialog', LINUX_NO_DIALOG)


def linux_documents(run=None):
    """Linux: the Documents folder under the name the desktop gave it ("Dokumente", "Documentos" ...), or None."""
    try:
        r = (run or subprocess.run)(['xdg-user-dir', 'DOCUMENTS'], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return None
    d = Path(r.stdout.strip()) if r.returncode == 0 and r.stdout.strip() else None
    return d if d and d.is_absolute() and d != Path.home() and d.is_dir() else None     # not set up: it answers the home folder


# ---------------- 各步骤 ----------------
def local_ipv4s():
    """本机各网卡的 (IP, 广播地址)。macOS 上 gethostbyname_ex 常只解析出 127.0.0.1，改读 ifconfig。"""
    if MAC:
        txt = subprocess.run(['/sbin/ifconfig'], capture_output=True, text=True, timeout=5).stdout
        return re.findall(r'inet (\d+\.\d+\.\d+\.\d+) netmask \S+ broadcast (\d+\.\d+\.\d+\.\d+)', txt)
    if LINUX:
        try:
            got = linux_ipv4s()
        except Exception as e:                  # no psutil, or it could not read the cards: the host name, as below
            note('linux: network cards not read (%s)' % type(e).__name__); got = []
        if got:
            return got
    import socket
    return [(ip, ip.rsplit('.', 1)[0] + '.255') for ip in set(socket.gethostbyname_ex(socket.gethostname())[2])]


def sweep(timeout=2.5):
    """广播没人回时，向本机所在 /24 的每个地址单播 SRCH。有的路由器不把广播转给主机（实测：Mac 走 Wi-Fi 时 PS5 不回广播，单播会回）。"""
    import socket, select
    from poc.dt_discovery import SRCH, parse_response
    found, socks = {}, []
    try:
        for ip, _ in local_ipv4s():
            if ip.startswith(('127.', '169.254.', '198.18.')):
                continue
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); socks.append(s)
            s.bind((ip, 0)); s.setblocking(False)
            for n in range(1, 255):
                host = ip.rsplit('.', 1)[0] + '.%d' % n
                if host != ip:
                    try:
                        s.sendto(SRCH, (host, 1006))
                    except OSError:
                        pass
        end = time.time() + timeout
        while socks and time.time() < end:
            for s in select.select(socks, [], [], 0.2)[0]:
                try:
                    d, a = s.recvfrom(4096)
                except OSError:
                    continue
                if d.startswith(b'HTTP/1.1'):
                    found[a[0]] = parse_response(d, a)
    finally:
        for s in socks:
            s.close()
    return list(found.values())


def discover():
    routes = [{'bind': '', 'target': '255.255.255.255'}]
    try:                                        # 每块网卡的子网广播各发一次，全局广播在有虚拟网卡/代理时常走错口
        for ip, bc in local_ipv4s():
            if not ip.startswith(('127.', '169.254.', '198.18.')):
                routes.append({'bind': ip, 'target': bc})
    except (OSError, subprocess.SubprocessError):
        pass
    out = run_tool(['poc.dt_discovery', '--timeout', '3', '--routes', json.dumps(routes)], timeout=30)
    cons = json.loads(out.strip().splitlines()[-1])['consoles']
    try:                                        # 上次用过的主机单独探测一次（不在同一网段时广播搜不到）
        last = json.loads((DATA / 'last_console.json').read_text('utf-8'))['host']
        if not any(c['host'] == last for c in cons):
            c = probe_host(last)
            if c:
                cons.append(c)
    except Exception:
        pass
    if not cons:
        try:
            cons = sweep()
        except (OSError, subprocess.SubprocessError):
            pass
    # 过滤掉本机上冒充主机的传输进程（hostId 02000000xxxx）
    return [{'host': c['host'], 'name': c['name'], 'hostId': c['hostId'], 'firmware': c['firmware']} for c in cons
            if c.get('hostId') and not c['hostId'].startswith('0200000000') and not c['host'].startswith('127.')]


def use_console(c):
    """Make `c` the console in use: pairing state, its last session, remembered for the next start."""
    tz_guess_view(c.get('hostId'))     # 2026-12-12 review: the PS5's time zone worked out beside the work below, so the page's first state has it
    with LOCK:
        STATE['console'] = {'host': c['host'], 'name': c['name'], 'hostId': c['hostId'], 'firmware': c['firmware'],
                            'ps5Pro': bool(console_settings(c['hostId']).get('ps5Pro'))}
        STATE.update(session=None, slots=[], readyToUpload=False, user=None, entryId=None, accounts=[], exportDir=None)
        if JOB['status'] != 'running':      # a finished job belongs to the previous console
            JOB.update(kind=None, status='idle', stage=None, needPower=False, progress=None, error=None, hint=None, waitUntil=None, log=[], choice=None)
        refresh_paired()
        try:
            restore_session()
        except Exception as e:
            log('restore skipped: %r' % e)
        (DATA / 'last_console.json').write_text(json.dumps({'host': c['host']}), 'utf-8')


def auto_connect(tries=4, wait=5):
    """At start, reconnect to the PS5 used last time, so a restart of the PC or the app needs no Search / Select.
    Gives up quietly (the page then shows Find your PS5 as before) when the PS5 is off or somewhere else."""
    try:
        host = json.loads((DATA / 'last_console.json').read_text('utf-8'))['host']
    except Exception:
        return
    for i in range(tries):
        with LOCK:
            if STATE['console'] or JOB['status'] == 'running':
                return                      # the user already picked one (or something is running)
        try:
            c = probe_host(host)
        except Exception:
            c = None
        if c and c.get('hostId') and not c['hostId'].startswith('0200000000'):
            with LOCK:
                if STATE['console'] or JOB['status'] == 'running':
                    return
                use_console(c)
            log('reconnected to %s' % c['name'])
            return
        time.sleep(wait)


def probe_host(host):
    out = run_tool(['poc.dt_discovery', '--broadcast', host, '--timeout', '3'], timeout=30)
    cons = json.loads(out.strip().splitlines()[-1])['consoles']
    return cons[0] if cons else None


PORT_BUSY = re.compile(r'winerror 100(48|13)|address already in use', re.I)     # 10013: a port that may not be shared


def job_pair():
    need_key()                                      # 0.3.2: pairing needs the PS5's session keys (GarlicSaves, the relay)
    c = STATE['console']; prefix_path().parent.mkdir(parents=True, exist_ok=True)
    opts = {'ps5Ip': c['host'], 'hostId': c['hostId'], 'systemVersion': c['firmware'], 'oracleHost': '127.0.0.1', 'oraclePort': relay().port,
            'prefixPath': str(prefix_path()), 'duration': 300}
    p = spawn(['poc.dt_pair', '-'], stdin_text=json.dumps(opts) + '\n')
    stage('pair_waiting_console')
    ok = False
    for line in p.stdout:
        line = line.strip(); log(line)
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get('type') == 'status' and 'connected' in ev.get('message', ''):
            stage('pair_reading')
        if ev.get('type') == 'paired':
            ok = True
        if ev.get('type') == 'error':
            if PORT_BUSY.search(ev.get('message') or ''):      # another program (or helper) holds 1004 / 1006
                raise Fail('port_in_use', ev.get('message'))
            if LINUX and PORT_DENIED.search(ev.get('message') or ''):
                raise Fail('port_denied', LINUX_PORTS)
            raise Fail('pair_failed', ev.get('message'))
    p.wait()
    if not ok:
        raise Fail('pair_failed')
    refresh_paired(); stage('paired')


def sfo_fields(path):
    p = Path(path).read_bytes(); out = {}
    magic, ver, kt, dt, n = struct.unpack_from('<4sIIII', p, 0)
    for i in range(n):
        ko, fmt, ln, mx, do = struct.unpack_from('<HHIII', p, 20 + 16 * i)
        k = p[kt + ko:p.index(b'\0', kt + ko)].decode()
        d = p[dt + do:dt + do + ln]
        out[k] = d.rstrip(b'\0').decode('utf-8', 'replace') if fmt == 0x204 else d
    acct = b''
    for off in (0x1b8, 0x15c):
        v = p[off:off + 8]
        if any(v):
            acct = v; break
    out['_account'] = acct.hex()
    return out


def sfo_set_text(path, key, text):
    """Set a text field of a param.sfo in place (within the room the field already has). The game's Load menu and the
    PS5's save list show SUBTITLE; the account, folder and revision fields are left as they are. False when it does not fit."""
    p = bytearray(Path(path).read_bytes())
    magic, ver, kt, dt, n = struct.unpack_from('<4sIIII', p, 0)
    raw = str(text).encode('utf-8')
    for i in range(n):
        ko, fmt, ln, mx, do = struct.unpack_from('<HHIII', p, 20 + 16 * i)
        if p[kt + ko:p.index(b'\x00', kt + ko)].decode() != key or fmt != 0x204:
            continue
        if len(raw) + 1 > mx:
            raw = raw[:mx - 1].decode('utf-8', 'ignore').encode('utf-8')
        p[dt + do:dt + do + mx] = raw + b'\x00' * (mx - len(raw))
        struct.pack_into('<I', p, 20 + 16 * i + 4, len(raw) + 1)
        Path(path).write_bytes(bytes(p))
        return True
    return False


def sfo_set_raw(path, key, raw):
    """Replace a binary field of a param.sfo with `raw` of the same length. False when the field is missing or another size.
    GTA VI keeps its Load-menu entry in SAVEDATA_LIST_PARAM: 3 bytes for the mission (its name) and 1 byte for the
    completion (x/255), so a swapped-in save needs the list param of the save it came from to show under its own name."""
    p = bytearray(Path(path).read_bytes())
    magic, ver, kt, dt, n = struct.unpack_from('<4sIIII', p, 0)
    for i in range(n):
        ko, fmt, ln, mx, do = struct.unpack_from('<HHIII', p, 20 + 16 * i)
        if p[kt + ko:p.index(b'\x00', kt + ko)].decode() != key:
            continue
        if fmt == 0x204 or len(raw) != ln:
            return False
        p[dt + do:dt + do + ln] = raw
        Path(path).write_bytes(bytes(p))
        return True
    return False


# ---- Unlocking (GarlicSaves decrypt) with as few jobs as possible: GarlicSaves limits how many jobs a key may start ----
UNLOCK_JOB_BYTES = 64 << 20         # per job: GarlicSaves sits behind Cloudflare, which refuses uploads over 100 MB
UNLOCKED = DATA / 'cache' / 'unlocked'      # unlocked copies by fingerprint, so the same save file is never unlocked twice
UNLOCKED_DAYS = 7
DECRYPTING = re.compile(r'Decrypting \S+ \((\d+)/(\d+)\)')


def fingerprint(f):
    h = hashlib.sha256()
    with open(f, 'rb') as fh:
        for b in iter(lambda: fh.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()[:40]


def _unlocked(name, fp):
    return UNLOCKED / ('%s-%s' % (fp, name))


def from_cache(name, fp, top):
    """Copy the unlocked folder of this exact save file to `top` when it was unlocked before."""
    src = _unlocked(name, fp)
    if not src.is_dir():
        return False
    try:
        shutil.copytree(src, top)
        os.utime(src)                               # entries in use stay
        return True
    except OSError:
        shutil.rmtree(top, ignore_errors=True)
        return False


def to_cache(name, fp, top):
    dst = _unlocked(name, fp)
    if dst.is_dir():
        return
    tmp = dst.with_name(dst.name + '.part')
    try:
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.copytree(top, tmp)
        os.rename(tmp, dst)
    except OSError as e:
        shutil.rmtree(tmp, ignore_errors=True)
        log('could not keep the unlocked %s: %r' % (name, e))


def prune_cache():
    cutoff = time.time() - UNLOCKED_DAYS * 86400
    for d in UNLOCKED.glob('*'):
        try:
            if d.stat().st_mtime < cutoff:
                shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass


def unlock_groups(files):
    """As few jobs as fit UNLOCK_JOB_BYTES each (largest file first, first fit; the worker takes up to 64 files)."""
    groups = []
    for f in sorted(files, key=lambda f: f.stat().st_size, reverse=True):
        n = f.stat().st_size
        g = next((g for g in groups if g[0] + n <= UNLOCK_JOB_BYTES and len(g[1]) < 32), None)
        if g:
            g[0] += n; g[1].append(f)
        else:
            groups.append([n, [f]])
    return [sorted(g[1]) for g in groups]


def unlock_slots(sess, todo):
    """Unlock (GarlicSaves decrypt) and read the story slots `todo`. A save file unlocked before comes from the cache, with
    no job; the rest go to GarlicSaves together, one job per ~64 MB instead of one per slot, one job at a time. A file a shared job did not
    bring back, or a shared job that failed, is unlocked on its own, the old way. A slot that comes back still in the
    locked ASAV form (some workers do that) goes again, 3 tries in all, as before."""
    dec = sess / 'dec'; dec.mkdir(parents=True, exist_ok=True)
    total, slots, locked, live, tries = len(todo), {}, {}, {}, {f.name: 0 for f in todo}

    def progress():                                 # live %: saves unlocked so far, counting the worker's own lines
        with LOCK:
            n = min(total, len(slots) + sum(live.values()))
            JOB['progress'] = {'done': n, 'total': total, 'percent': round(n * 100.0 / max(1, total), 1)}

    def read(f, top):
        try:
            return read_slot(f.name, Path(top))
        except Exception as e:                      # an odd layout: skipped, as before
            log('skipped %s: %s' % (f.name, e))
            return None

    prune_cache()
    fps = {f.name: fingerprint(f) for f in todo}
    left = []
    for f in todo:
        top = dec / f.name
        shutil.rmtree(top, ignore_errors=True)
        if from_cache(f.name, fps[f.name], top):
            s = read(f, top)
            if s and not s['locked']:
                slots[f.name] = s
                continue
            shutil.rmtree(_unlocked(f.name, fps[f.name]), ignore_errors=True)     # a bad copy: unlock it again
            shutil.rmtree(top, ignore_errors=True)
        left.append(f)
    if slots:
        log('%d of %d save(s) were unlocked before: no GarlicSaves job needed for them' % (len(slots), total))
    progress()

    def run(group):
        key = group[0].name
        label = key if len(group) == 1 else '%d saves in one job' % len(group)
        for f in group:
            shutil.rmtree(dec / f.name, ignore_errors=True)
            tries[f.name] += 1

        def on_log(m):
            log('GarlicSaves worker: ' + m[:200])
            r = DECRYPTING.search(m)
            if r:
                with LOCK:
                    live[key] = int(r.group(1)) - 1
                progress()
        try:
            return 'done', G.decrypt_many([str(f) for f in group], str(dec), on_status=lambda s: log('unlock %s: %s' % (label, s)),
                                          on_log=on_log)
        except garlic.GarlicRateLimited as e:
            return 'rate', str(e)
        except garlic.GarlicTooLarge as e:
            return 'large', str(e)
        except (garlic.GarlicError, OSError, subprocess.SubprocessError) as e:
            return 'failed', str(e) or repr(e)
        finally:
            with LOCK:
                live.pop(key, None)

    groups = unlock_groups(left)
    while groups:
        log('unlocking %d save(s) with %d GarlicSaves job(s), one at a time' % (sum(len(g) for g in groups), len(groups)))
        done = []
        for group in groups:                        # one job at a time: GarlicSaves blocks bursts
            done.append((group, run(group)))
            kind, val = done[-1][1]
            if kind == 'rate' or kind == 'failed' and 'invalid api key' in val.lower():
                break                               # slowed down again after the wait, or the key was refused: send nothing more
        groups, limited = [], False
        for group, (kind, val) in done:
            if kind == 'rate':
                limited = True
            elif kind == 'large' and len(group) > 1:
                groups += [group[:len(group) // 2], group[len(group) // 2:]]
            elif kind in ('large', 'failed'):
                if 'invalid api key' in val.lower():
                    log('GarlicSaves: ' + val)          # shown as "GarlicSaves rejected this app's key"
                    raise Fail('download_failed', val)
                if len(group) > 1:
                    log('the shared unlock failed (%s): unlocking those %d saves one by one' % (val[:120], len(group)))
                    groups += [[f] for f in group]
                else:
                    log('skipped %s: %s' % (group[0].name, val))
            else:
                again = []
                for f in group:
                    top = val.get(f.name)
                    s = read(f, top) if top else None
                    if s and not s['locked']:
                        slots[f.name] = s; locked.pop(f.name, None)
                        to_cache(f.name, fps[f.name], Path(top))
                    elif s:
                        locked[f.name] = s              # shown locked if no try can read it
                        if tries[f.name] < 3:
                            log('%s came back still encrypted (ASAV), retrying on another worker' % f.name)
                            again.append(f)
                    elif not top and len(group) > 1 and tries[f.name] < 3:
                        groups.append([f])              # the shared job did not bring it back: on its own
                    elif not top:
                        log('skipped %s: GarlicSaves did not unlock it' % f.name)
                groups += unlock_groups(again)
        progress()
        if limited:
            raise Fail('garlic_busy', LIMIT_DETAIL)
    out = dict(locked); out.update(slots)
    return [out[f.name] for f in todo if f.name in out]


# sce_sdmemory 是游戏的自动存档（「继续游戏」读的就是它），里面的 memory.dat 和手动存档同一格式
SLOT_RE = re.compile(r'sdimg_(SAVEDATASARC\d+|sce_sdmemory)')


def read_slot(name, top):
    """从已解密的目录读出一个存档槽的金额。"""
    inner = 'memory.dat' if name == 'sdimg_sce_sdmemory' else name.replace('sdimg_SAVEDATA', '')
    f = top / inner
    if not f.is_file():
        raise Fail('unexpected_save_layout', name)
    sfo = sfo_fields(top / 'sce_sys' / 'param.sfo')
    mp = money_policy()                 # 0.4.0: the rows of the new kinds depend on the policy (see refresh_slot_rows)
    try:
        data = f.read_bytes()
        info = scan_save(data, mp); locked = False
    except money.SaveError:             # newer saves use the encrypted ASAV format, which this editor cannot read
        info = {'items': [], 'ledger': None}; locked = True
    progress, game_saved = (None, None) if locked else swap_info(f)     # 2026-12-05: % and save time in the save list
    menu_saved, menu_title = menu_info(top)     # 2026-12-12: the time and name the game's Load menu shows (chives.dat), also after a Prepare
    return {'file': name, 'inner': inner, 'subtitle': sfo.get('SUBTITLE', ''), 'revision': sfo.get('SAVEDATA_REVISION', b'').hex() if isinstance(sfo.get('SAVEDATA_REVISION'), bytes) else '',
            'dir': str(top), 'account': sfo['_account'], 'items': info['items'], 'ledger': info['ledger'], 'modified': False, 'changes': [],
            'locked': locked, 'garageFree': info.get('garageFree'), 'policySig': policy_sig(mp), 'progress': progress, 'gameSaved': game_saved,
            'menuSaved': menu_saved, 'menuTitle': menu_title}


RESTORE_HOURS = float(os.environ.get('GSE_RESTORE_HOURS', 6))


def got_files(sess):
    """True when a download session received anything (saves, or the account it was for)."""
    if (sess / 'account.json').exists():
        return True
    saves = sess / 'lib' / 'Saves'
    return saves.is_dir() and next(saves.iterdir(), None) is not None


def restore_session():
    """App 重启后接上最近一次下载，免得再按电源键重新下载。只读本地文件，不连主机、不联网。
    已传回过、或超过 RESTORE_HOURS 小时的不接：玩家可能已在游戏里存了新档，改旧档会盖掉新进度。"""
    sessions = sorted(p for p in (console_dir() / 'sessions').glob('*') if p.is_dir())
    while sessions and not got_files(sessions[-1]):
        sessions.pop()                          # a download that stopped before any file came over (power button not
    if not sessions:                            # pressed, PS5 off): skip it so the last real download comes back
        return
    sess = sessions[-1]
    try:
        age = time.time() - time.mktime(time.strptime(sess.name, '%Y%m%d-%H%M%S'))
    except ValueError:
        return
    if age > RESTORE_HOURS * 3600 or (sess / 'uploaded').exists():
        return
    if not (sess / 'account.json').exists():    # made before the account picker: may hold another customer's save
        return
    if _xbox_account(sess):                     # an Xbox (VODKA) session is never reopened by itself (Read from Xbox again)
        return
    lib = sess / 'lib'
    db = sqlite3.connect((lib / 'Transfer-Metadata' / 'metadata.db').as_uri() + '?mode=ro', uri=True)
    try:
        rows = db.execute('SELECT id, path FROM dir_entry_info_tbl ORDER BY id').fetchall()
        names = {'%08x' % u: n or l or o for u, n, l, o in db.execute('SELECT user_id, user_name, login_id, online_id FROM user_info_tbl')}
    finally:
        db.close()
    chosen = None
    try:
        chosen = json.loads((sess / 'account.json').read_text('utf-8'))
        accounts = json.loads((sess / 'accounts.json').read_text('utf-8'))
    except Exception:
        accounts = []
    for entry_id, path in rows:                 # 和 job_download 一样取第一个 GTA 存档条目
        parts = path.strip('/').split('/')
        if len(parts) > 2 and parts[-1] in GTA_TITLES and (lib / 'Saves' / parts[2] / parts[-1]).is_dir()                 and (not chosen or entry_id == chosen['entryId']):
            owner, title = parts[2], parts[-1]
            break
    else:
        return
    slots = []
    for f in sorted((lib / 'Saves' / owner / title).glob('sdimg_*')):
        top = sess / 'dec' / f.name
        if SLOT_RE.fullmatch(f.name) and top.is_dir():
            s = read_slot(f.name, top)
            orig = sess / 'orig' / f.name
            s['modified'] = orig.is_file() and orig.read_bytes() != f.read_bytes()   # 传输库里已是改过的档
            if s['modified'] and _prepared(sess, f.name).get('editedAt'):
                s['editedAt'] = _prepared(sess, f.name)['editedAt']
            swapped = _swap_file(sess, owner, f.name)
            if s['modified'] and swapped.is_file():                                  # a Save Swap waiting for Upload
                try:
                    came = json.loads(swapped.with_name(swapped.name + '.json').read_text('utf-8'))
                except (OSError, ValueError):
                    came = None
                _use_base(s, swapped, came if isinstance(came, dict) else None)
            slots.append(s)
    if not slots or (chosen and not (sess / 'decrypted').exists()):
        if chosen and accounts:     # downloaded but decrypt did not finish: decrypt again from the files on disk
            with LOCK:
                STATE.update(session=str(sess), accounts=accounts, slots=[], user=None)
            log('resuming decrypt of ' + sess.name)
            start_job('account', lambda: load_account(sess, chosen))
        return
    mark_took(slots, owner, title)
    with LOCK:
        STATE.update(session=str(sess), user={'id': owner, 'name': names.get(owner.lower(), 'user')}, entryId=entry_id, title=title,
                     slots=slots, readyToUpload=any(s['modified'] for s in slots), accounts=accounts)
    if chosen and export_dir(sess, chosen).is_dir():
        with LOCK:
            STATE['exportDir'] = str(export_dir(sess, chosen))
    log('restored session ' + sess.name)


GARLIC_DOWN_MSG = ('GarlicSaves (the service that makes the key for every PS5 transfer) is down right now: its server answers with '
                   'an error. This is not your PC or Astra XO. Wait a few minutes, then try again.')


def garlic_fail():
    """1.0.1 (2026-12-12, the owner: "add the GarlicSaves is down when server are down"): the error for a GarlicSaves check
    that said no. garlic_down when GarlicSaves' own server failed (garlic.py server_down: HTTP 5xx to both questions, so this
    PC reached it), else garlic_unreachable as before (no answer: this PC's internet, VPN or proxy)."""
    if getattr(G, 'server_down', False) is True:
        return Fail('garlic_down')       # no detail: the page has its own text in 10 languages (GARLIC_DOWN_MSG: a pasted key)
    return Fail('garlic_unreachable')


def garlic_down_now():
    """1.0.1 (the review): True when GarlicSaves' own server fails right now, asked once more (reachable(), then server_down).
    For a transfer that stopped because no key came (Upload, or a Download's key): _job_error then reports garlic_down, so
    its page says GarlicSaves is down, not "check your network". Never raises."""
    try:
        return not G.reachable() and getattr(G, 'server_down', False) is True
    except Exception:
        return False


def net_state(ok):
    """STATE['network'] after a GarlicSaves check: {'ok', 'proxy'} as before, and 'down': True (1.0.1) when the check said no
    because GarlicSaves' own server failed (garlic_fail); the page's bar then says GarlicSaves is down, not "check your
    network". No 'down' key otherwise, so every other answer is as before."""
    st = {'ok': ok, 'proxy': bool(G.proxy)}
    if not ok and getattr(G, 'server_down', False) is True:
        st['down'] = True
    return st


def job_download(owner=None):
    """Download one PSN account's GTA saves: `owner`, or else the account that saved GTA most recently."""
    need_key()                                      # 0.3.2: before anything else (no_key)
    c = STATE['console']
    if not STATE['paired']:
        raise Fail('not_paired')
    if not G.reachable():
        raise garlic_fail()
    sess = console_dir() / 'sessions' / time.strftime('%Y%m%d-%H%M%S'); lib = sess / 'lib'; lib.mkdir(parents=True)
    opts = {'oracleHost': '127.0.0.1', 'oraclePort': relay().port, 'clientHost': c['host'], 'output': str(lib), 'interface': '',
            'hostId': c['hostId'], 'systemVersion': c['firmware'], 'hardware': 0, 'approvalPrefixPath': str(prefix_path()),
            'waitForSelection': True, 'titles': GTA_TITLES, 'owner': owner or '', 'ask': not owner, 'known': known_users()}
    known_before = None if opts['known'] is None else {str(k).lower() for k in opts['known']}
    fresh_ids = set()
    stage('connecting')
    for attempt in range(1, 4):     # the PS5 sometimes drops the first connection while it is busy
        p = spawn(['dl_worker', json.dumps(opts)])
        reached_power = False
        entries, users, nosave, err, files = [], [], False, None, 0
        got, total_bytes = 0, None       # live %: bytes of the account's save images (the PS5 reports their exact total)

        def show_progress():
            with LOCK:
                JOB['progress'] = {'files': files, 'bytes': got, 'totalBytes': total_bytes,
                                   'percent': round(min(99.0, got * 100.0 / total_bytes), 1) if total_bytes else None}
        for line in p.stdout:
            line = line.rstrip()
            if line.startswith('[file] saved'):
                files += 1; show_progress()
                log('saved file %d' % files); continue
            fm = FILE_LINE.match(line)
            if fm:                                  # "[file] /user/home/<owner>/.../sdimg_X (N bytes)"
                if total_bytes is None:
                    total_bytes = sum(int(e.get('size') or 0) for e in entries if str(e.get('owner', '')).lower() == fm.group(1).lower()) or None
                got += int(fm.group(2)); show_progress()
                log(line); continue
            try:
                ev = json.loads(line)
            except ValueError:
                if line and not line.startswith(('[ddp]', 'host-', 'device-', 'system-')):
                    log(line)
                continue
            t = ev.get('type')
            if t == 'powerRequired':
                reached_power = True
                stage('need_power', needPower=True)
            elif t == 'status' and ev.get('step') == 3:
                stage('reading_list', needPower=False)
            elif t == 'status' and ev.get('step') == 4:
                stage('downloading', needPower=False)
            elif t == 'entries':
                entries, users = ev['entries'], ev.get('users') or []
                if known_before is not None:
                    fresh_ids = {str(u['id']).lower() for u in users if u.get('id')} - known_before
                remember_users(users)                  # next time, only accounts added after this download count as new
                if ev.get('choose'):            # the PS5 waits on "Preparing to transfer" until we say whose saves to send
                    ask_account(p, build_accounts(lib, entries, users, ev.get('fresh')), ev.get('default') or '', ev.get('others') or [])
            elif t == 'nosave':
                nosave = True
            elif t == 'error':
                err = ev.get('message')
            elif t == 'log':
                log(ev.get('message'))
        p.wait()
        if err and not entries and not reached_power and EARLY_RESET.search(err) and attempt < 3:
            log('the PS5 was not ready (%s); trying again in 4 s (%d of 3)' % (err.split(':')[0][:40], attempt + 1))
            time.sleep(4)
            continue
        break
    if err:
        m = err.lower()
        if EARLY_RESET.search(err) and not entries:
            raise Fail('download_failed', 'The PS5 did not accept the transfer (it was busy). Close GTA VI, go to the PS5 home '
                                          'screen, then press Retry. If it keeps happening, restart the PS5.')
        if not entries and not reached_power and garlic_limited(300):
            raise Fail('garlic_busy', LIMIT_DETAIL)
        if KEY_NONE.search(err):                    # the relay closed without a key: GarlicSaves gave none, the PS5 is fine
            raise Fail('garlic_unreachable', KEY_NONE_MSG)
        if KEY_SLOW.search(err) and not entries and not reached_power:
            raise Fail('download_failed', KEY_SLOW_MSG)
        # 0x12: the PS5 waited its 5 minutes for the power-button press and gave up (nothing on the PS5 changed)
        raise Fail('power_timeout' if 'timed out' in m or 'timeout' in m or 'result 0x12' in m else 'console_rejected' if 'rejected' in m else 'download_failed', err)
    if nosave or not entries:
        raise Fail('no_gta_save')
    accounts = build_accounts(lib, entries, users, fresh_ids)
    if not any(a['downloaded'] for a in accounts):
        raise Fail('download_failed', 'no files')
    note_originals(sess, accounts)                  # 0.3.2 paid-by-content: what the PS5 sent, for the free/paid check of Upload
    for a in accounts:                              # untouched copies, so switching accounts can undo un-uploaded edits
        if a['downloaded']:
            shutil.copytree(lib / 'Saves' / a['owner'] / a['title'], sess / 'pristine' / a['owner'] / a['title'])
    accounts = accounts + [{'entryId': None, 'owner': u['id'], 'title': None, 'name': u['name'], 'saved': 0, 'downloaded': False,
                            'noSave': True, 'new': str(u['id']).lower() in fresh_ids}
                           for u in users or [] if u.get('id') and not any(a['owner'].lower() == str(u['id']).lower() for a in accounts)]
    (sess / 'accounts.json').write_text(json.dumps(accounts), 'utf-8')
    with LOCK:
        STATE['accounts'] = accounts
    load_account(sess, next(a for a in accounts if a['downloaded']))


EARLY_RESET = re.compile(r'10054|10053|forcibly closed|ConnectionResetError|ConnectionAbortedError|BrokenPipe', re.I)
# before the power-button step the only long wait is the GarlicSaves transfer key
KEY_SLOW = re.compile(r'timed out|TimeoutError|derive failed', re.I)
LIMIT_DETAIL = 'GarlicSaves: rate limit exceeded; try again later'


def garlic_limited(within=600):
    """GarlicSaves refused a new job from this install's key in the last `within` seconds."""
    return time.time() - (getattr(G, 'rate_limited_at', 0) or 0) < within
KEY_SLOW_MSG = ('GarlicSaves (the service that makes the key for every PS5 transfer) did not answer in time. It is busy '
                'right now. Nothing on the PS5 changed: wait a minute, then press Retry.')
# 2026-12-12, a user's download: GarlicSaves never answered the key job (4 tries of 30 s), the relay (garlic.OracleRelay)
# closed without a key, and the page said "Download failed. Return to the PS5 home screen and retry." with "EOFError:
# connection closed after 0/40 bytes", though the PS5 was fine. The relay closes without a key only when GarlicSaves gave
# none (a refused key and a rate limit have their own errors first), at any stage: garlic_unreachable, as the upload's.
KEY_NONE = re.compile(r'connection closed after 0/40 bytes')
KEY_NONE_MSG = ('GarlicSaves (the service that makes the key for every PS5 transfer) did not send the key in time. The PS5 '
                'is fine and nothing on it changed. Wait a few minutes, then try again.')
FILE_LINE = re.compile(r'^\[file\] /user/home/([0-9a-fA-F]+)/\S+ \((\d+) bytes\)')
CHOOSE_SECONDS = 120     # then continue with the account that played GTA last, so the PS5 is not left waiting


def ask_account(p, accounts, default, others=()):
    """Show "Choose a console user" (job stage choose_account); /api/choose_account or the timer answers the worker.
    `others`: accounts on the PS5 without a GTA VI save yet (shown, not pickable)."""
    default = default or (accounts[0]['owner'] if accounts else '')
    # 0.6.4, the owner: "why am I getting double account like that on same user". An account with saves of both GTA VI
    # versions (NA / EU and AU / NZ) has one entry per version, and the PS5 sends every save of the account chosen: the
    # choice lists the account once (its newest save first, build_accounts) with the versions it has.
    rows = {}
    for a in accounts:
        r = rows.setdefault(str(a['owner']).lower(), dict({k: a.get(k) for k in ('owner', 'name', 'saved', 'new')}, regions=[]))
        reg = REGIONS.get(a.get('title')) or a.get('title')
        if reg and reg not in r['regions']:
            r['regions'].append(reg)
    with LOCK:
        JOB['choice'] = {'accounts': list(rows.values()), 'default': default,
                         'others': [{'owner': o['id'], 'name': o['name'], 'new': bool(o.get('new'))} for o in others if o.get('id')],
                         'deadline': time.time() + CHOOSE_SECONDS}
    stage('choose_account', needPower=False)

    def timer():
        while True:
            with LOCK:
                ch = JOB.get('choice')
                if not ch or JOB['status'] != 'running':
                    return
                late = time.time() >= ch['deadline']
            if late:
                answer_account(default, auto=True); return
            time.sleep(1)
    threading.Thread(target=timer, daemon=True).start()


def answer_account(owner, auto=False):
    with LOCK:
        ch = JOB.get('choice'); p = PROC['p']
        if not ch or not p or p.poll() is not None:
            raise Fail('no_choice')
        if owner not in {a['owner'] for a in ch['accounts']}:
            raise Fail('bad_account')
        JOB['choice'] = None
        name = next(a['name'] for a in ch['accounts'] if a['owner'] == owner)
        p.stdin.write(json.dumps({'owner': owner}) + '\n'); p.stdin.flush()
    log('%s: %s' % ('no choice in %ds, continuing with' % CHOOSE_SECONDS if auto else 'chosen', name))
    stage('downloading')


def known_users():
    """Account ids seen on this PS5 by earlier downloads, or None the first time (then nobody counts as new)."""
    try:
        return json.loads((console_dir() / 'known_users.json').read_text('utf-8'))
    except Exception:
        return None


def remember_users(users):
    try:
        ids = sorted({str(u['id']).lower() for u in users or [] if u.get('id')})   # the PS5's list now: deleted ones drop out
        (console_dir() / 'known_users.json').write_text(json.dumps(ids), 'utf-8')
    except Exception as e:
        log('account list not saved: %r' % e)


def build_accounts(lib, entries, users, fresh=None):
    """Every account with a GTA save on the console, newest save first; `downloaded` says whose files came over
    (normally only the account the player is on; clicking another one downloads that account)."""
    try:
        db = sqlite3.connect((lib / 'Transfer-Metadata' / 'metadata.db').as_uri() + '?mode=ro', uri=True)
        try:
            when = {('%08x' % u, t): m or 0 for u, t, m in db.execute('SELECT user_id, title_id, last_modified_time FROM users_savedata_tbl')}
        finally:
            db.close()
    except Exception as ex:
        log('account order: %r' % ex); when = {}
    accounts = []
    for e in entries:
        if any(a['entryId'] == e['id'] for a in accounts):
            continue
        accounts.append({'entryId': e['id'], 'owner': e['owner'], 'title': e['title'],
                         'name': next((u['name'] for u in users or [] if u['id'].lower() == e['owner'].lower()), e['owner']),
                         'saved': when.get((e['owner'].lower(), e['title']), 0),
                         'downloaded': (lib / 'Saves' / e['owner'] / e['title']).is_dir(),
                         'new': e['owner'].lower() in {str(f).lower() for f in fresh or ()}})
    accounts.sort(key=lambda a: -a['saved'])
    return accounts


def job_refresh_users():
    """Read the PS5's user list again without downloading saves (metadata only): users deleted on the PS5 leave the
    list, new ones join it (flagged new). Needs the power-button press like a download; the PS5 restarts afterwards.
    Accounts whose saves are in the open session keep their session entry (the upload needs that entry id), also when
    their PS5 save is already deleted for the upload."""
    need_key()                                      # 0.3.2: before anything else (no_key)
    c = STATE['console']
    if not STATE['paired']:
        raise Fail('not_paired')
    if not G.reachable():
        raise garlic_fail()
    out = console_dir() / 'refresh' / time.strftime('%Y%m%d-%H%M%S'); out.mkdir(parents=True)
    known = known_users()
    opts = {'oracleHost': '127.0.0.1', 'oraclePort': relay().port, 'clientHost': c['host'], 'output': str(out), 'interface': '',
            'hostId': c['hostId'], 'systemVersion': c['firmware'], 'hardware': 0, 'approvalPrefixPath': str(prefix_path()),
            'metadataOnly': True, 'titles': GTA_TITLES, 'owner': '', 'ask': False, 'known': known}
    stage('connecting')
    for attempt in range(1, 4):     # the PS5 sometimes drops the first connection while it is busy
        p = spawn(['dl_worker', json.dumps(opts)])
        reached_power, entries, users, err = False, None, [], None
        for line in p.stdout:
            line = line.rstrip()
            try:
                ev = json.loads(line)
            except ValueError:
                if line and not line.startswith(('[ddp]', 'host-', 'device-', 'system-')):
                    log(line)
                continue
            t = ev.get('type')
            if t == 'powerRequired':
                reached_power = True
                stage('need_power', needPower=True)
            elif t == 'status' and ev.get('step') == 3:
                stage('reading_list', needPower=False)
            elif t == 'entries':
                entries, users = ev['entries'], ev.get('users') or []
            elif t == 'error':
                err = ev.get('message')
            elif t == 'log':
                log(ev.get('message'))
        p.wait()
        if err and entries is None and not reached_power and EARLY_RESET.search(err) and attempt < 3:
            log('the PS5 was not ready (%s); trying again in 4 s (%d of 3)' % (err.split(':')[0][:40], attempt + 1))
            time.sleep(4)
            continue
        break
    try:
        if entries is None:
            m = (err or '').lower()
            if err and not reached_power and garlic_limited(300):
                raise Fail('garlic_busy', LIMIT_DETAIL)
            if err and KEY_NONE.search(err):        # the relay closed without a key (as in job_download)
                raise Fail('garlic_unreachable', KEY_NONE_MSG)
            if err and KEY_SLOW.search(err) and not reached_power:
                raise Fail('download_failed', KEY_SLOW_MSG)
            if err and EARLY_RESET.search(err):
                raise Fail('download_failed', 'The PS5 did not accept the transfer (it was busy). Close GTA VI, go to the PS5 home '
                                              'screen, then press Retry. If it keeps happening, restart the PS5.')
            raise Fail('power_timeout' if 'timed out' in m or 'timeout' in m or 'result 0x12' in m else
                       'console_rejected' if 'rejected' in m else 'download_failed', err or 'no user list from the PS5')
        if err:
            log('after the user list: ' + err)
        accounts, removed = merge_users(out, entries, users, known)
    finally:
        shutil.rmtree(out, ignore_errors=True)
    log('user list: %d on the PS5, %d with a GTA VI save, %d removed' % (len(users), sum(1 for a in accounts if not a.get('noSave')), removed))
    stage('ready', needPower=False)


def merge_users(out, entries, users, known):
    """The account list for the user list just read from the PS5 (see job_refresh_users)."""
    fresh = set() if known is None else {str(u['id']).lower() for u in users if u.get('id')} - {str(k).lower() for k in known}
    remember_users(users)
    found = build_accounts(out, entries, users, fresh)          # every GTA VI save on the PS5 now, newest first
    with LOCK:
        old = list(STATE.get('accounts') or []); sess = STATE.get('session')
        cur = str((STATE.get('user') or {}).get('id') or '').lower()
    live = {str(u['id']).lower() for u in users if u.get('id')}
    same = lambda a, b: str(a.get('owner') or '').lower() == str(b.get('owner') or '').lower() and a.get('title') == b.get('title')
    mine = lambda o: not o.get('noSave') and (o.get('downloaded') or str(o.get('owner') or '').lower() == cur)
    # ids for accounts this list did not have yet: below every id in use, so they never match an entry of the session
    synth = min([0] + [o['entryId'] for o in old if isinstance(o.get('entryId'), int)])
    accounts = []
    for a in found:
        prev = next((o for o in old if not o.get('noSave') and same(o, a)), None)
        if prev and mine(prev):                                  # its files are in the open session: keep that entry
            accounts.append({**prev, 'name': a['name'], 'new': a['new']})
        else:
            if not prev:
                synth -= 1
            accounts.append({**a, 'entryId': prev['entryId'] if prev else synth, 'downloaded': False})
    for o in old:            # downloaded here, PS5 save already deleted for the upload: still yours to edit and upload
        if mine(o) and not any(same(o, a) for a in accounts) and (str(o['owner']).lower() in live or str(o['owner']).lower() == cur):
            accounts.append(o)
    have = {str(a['owner']).lower() for a in accounts}
    accounts += [{'entryId': None, 'owner': u['id'], 'title': None, 'name': u['name'], 'saved': 0, 'downloaded': False,
                  'noSave': True, 'new': str(u['id']).lower() in fresh}
                 for u in users if u.get('id') and str(u['id']).lower() not in have]
    removed = len({str(o.get('owner') or '').lower() for o in old} - {str(a['owner']).lower() for a in accounts})
    if sess:
        (Path(sess) / 'accounts.json').write_text(json.dumps(accounts), 'utf-8')
    with LOCK:
        STATE['accounts'] = accounts
    return accounts, removed


def forget_account(owner):
    """Take one user off the account list now (deleted on the PS5); a later download or refresh brings it back if it
    is still there. The open account stays."""
    owner = str(owner or '').lower()
    with LOCK:
        if JOB['status'] == 'running':
            raise Fail('busy')
        if not owner or str((STATE.get('user') or {}).get('id') or '').lower() == owner:
            raise Fail('bad_account')
        before = STATE.get('accounts') or []
        accounts = [a for a in before if str(a.get('owner') or '').lower() != owner]
        if len(accounts) == len(before):
            raise Fail('bad_account')
        STATE['accounts'] = accounts
        sess = STATE.get('session')
    if sess:
        (Path(sess) / 'accounts.json').write_text(json.dumps(accounts), 'utf-8')
    known = known_users()
    if known is not None:
        try:
            (console_dir() / 'known_users.json').write_text(json.dumps(sorted(k for k in known if str(k).lower() != owner)), 'utf-8')
        except Exception as e:
            log('account list not saved: %r' % e)
    log('removed from the account list: ' + owner)


# ---- Dated copies of every downloaded save, decrypted, in Documents / GTA VI Saves (for other save tools) ----
_BAD_NAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def documents_dir():
    """The user's Documents folder, also when Windows moved it (OneDrive). GSE_DOCUMENTS overrides it (tests)."""
    if os.environ.get('GSE_DOCUMENTS'):
        return Path(os.environ['GSE_DOCUMENTS'])
    if os.name == 'nt':
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') as k:
                d = Path(os.path.expandvars(winreg.QueryValueEx(k, 'Personal')[0]))
            if d.is_dir():
                return d
        except OSError:
            pass
    if LINUX:
        d = linux_documents()
        if d:
            return d
    return Path.home() / 'Documents'


def _file_name(text, fallback):
    t = _BAD_NAME.sub('', str(text or '')).strip().rstrip('. ')
    return t[:60] or fallback


def export_dir(sess, acc):
    """Documents / GTA VI Saves / <download date and time> - <PS5 user> (the user id when the name looks like an e-mail)."""
    try:
        when = time.strftime('%Y-%m-%d %H-%M', time.strptime(sess.name, '%Y%m%d-%H%M%S'))
    except ValueError:
        when = sess.name
    who = str(acc.get('name') or '')
    return documents_dir() / 'GTA VI Saves' / ('%s - %s' % (when, _file_name(who if '@' not in who else '', str(acc.get('owner') or 'user'))))


def export_saves(sess, acc, slots):
    """Copy every unlocked save of this account, as GarlicSaves unlocked it, into its dated folder. Never fails a job."""
    try:
        root = export_dir(sess, acc)
        for s in slots:
            if s.get('locked'):
                continue
            dst = root / ('%s (%s)' % (_file_name(s.get('subtitle'), s['file']), s['inner']))
            shutil.rmtree(dst, ignore_errors=True)
            shutil.copytree(s['dir'], dst)
        with LOCK:
            STATE['exportDir'] = str(root)
        log('decrypted copies saved in ' + str(root))
    except Exception as e:
        log('copies not saved in Documents: %r' % e)


def load_account(sess, acc):
    """Decrypt one account's GTA saves from a downloaded session and make them the editable slots."""
    lib = sess / 'lib'; owner = acc['owner']
    pristine = sess / 'pristine' / owner / acc['title']
    if pristine.is_dir():                           # drop edits of this account that were prepared but not uploaded
        for f in pristine.glob('sdimg_*'):
            shutil.copyfile(f, lib / 'Saves' / owner / acc['title'] / f.name)
    imgs = sorted((lib / 'Saves' / owner / acc['title']).glob('sdimg_*'))
    if not imgs:
        raise Fail('download_failed', 'no files')
    (sess / 'decrypted').unlink(missing_ok=True)
    for d in ('orig', 'dec', 'mod', 'enc', 'swap'):         # working folders hold one account at a time
        shutil.rmtree(sess / d, ignore_errors=True)
    (sess / 'orig').mkdir()
    for f in imgs:
        shutil.copyfile(f, sess / 'orig' / f.name)
    (sess / 'account.json').write_text(json.dumps(acc), 'utf-8')
    stage('decrypting')
    e = {'id': acc['entryId'], 'title': acc['title']}; uname = acc['name']
    todo = [f for f in imgs if SLOT_RE.fullmatch(f.name)]
    with LOCK:
        JOB['progress'] = {'done': 0, 'total': len(todo), 'percent': 0.0}
    slots = unlock_slots(sess, todo)        # slots this editor cannot read are skipped instead of failing the download
    if not slots:
        raise Fail('no_story_slot')
    slots.sort(key=lambda s: s['file'])
    mark_took(slots, owner, e['title'])
    (sess / 'decrypted').write_text(owner, 'utf-8')    # lets a restart know this account finished decrypting
    with LOCK:
        STATE.update(session=str(sess), user={'id': owner, 'name': uname}, entryId=e['id'], title=e['title'], slots=slots, readyToUpload=False)
    export_saves(sess, acc, slots)
    stage('ready')


def job_patch(slot_file, changes, oe=None, pocket=None, completion=None, trophies=None, tattoos=None):
    """Patch the chosen slot only: one GarlicSaves lock job per Prepare changes, since GarlicSaves blocks bursts of jobs.
    The page opens the autosave, which is what Continue loads."""
    if slot_file == LIBEDIT_FILE:       # library editor: edits a library save into a new library copy, no upload
        if oe or pocket or completion or trophies or tattoos:   # these parts are for a PS5 user's own save: refused, never dropped
            raise Fail('bad_request')
        if not OWNER_BUILD:
            raise Fail('bad_slot')
        slot = STATE.get('libedit')
        if not slot:
            raise Fail('bad_slot')
        pol = policy_now(test=False)    # released items only: the copy can go to any PS5 user by Save Swap later
        check_changes(slot, changes, pol)
        _patch_one(slot, changes, pol)
        return
    slot = next((s for s in STATE['slots'] if s['file'] == slot_file), None)
    if not slot:
        raise Fail('bad_slot')
    need_new_download()                 # 2026-12-12: after an Upload, a new download first (the library editor above is not a download)
    pol = policy_now()                  # 0.4.0: one policy for the whole Prepare
    check_changes(slot, changes, pol)
    _patch_one(slot, changes, pol, oe, **({'pocket': pocket} if pocket else {}),
               **({'completion': completion} if completion else {}), **({'trophies': trophies} if trophies else {}),
               **({'tattoos': tattoos} if tattoos else {}))
    if any(isinstance(c, dict) and c.get('src') == 'variants' and int(c.get('newValue') or 0) > int(c.get('value') or 0)
           for c in changes):
        _variants_other_saves(slot)


def _variants_other_saves(slot):
    """2026-12-05 (the owner: "make Weapon variants fix every save of the account, autosave too"; Trial): after the
    variants fix on one save, the same fix on every other save of that PS5 account that still hides variants. The game's
    Continue loads the autosave, so fixing only the save picked on the page looked like "not working". Each save starts
    from what is already prepared for it (an earlier edit or Save Swap stays), gets neon_variants.apply (all or nothing,
    checked) and is locked for its own account like any edit: one GarlicSaves job per save, one after another. A save
    that fails is skipped and logged; the save picked on the page is already prepared and stays so."""
    import neon_variants
    sess = Path(STATE['session'])
    with LOCK:
        others = [s for s in STATE['slots'] if s is not slot and not s.get('locked') and s.get('account')
                  and s.get('account') == slot.get('account') and s.get('file') != LIBEDIT_FILE]
    fixed = 0
    for n, s in enumerate(others, 1):
        try:
            raw = _doctor_src(s).read_bytes()             # the prepared file, as Save Doctor reads it (2026-12-11)
            r = neon_variants.read(raw)
            if r['state'] != 'hidden':
                continue
            data, _vlog = neon_variants.apply(raw)
            _check_size(s, data)            # the same size limit as any edit (file_too_big: this save is skipped)
            log('weapon variants: also fixing %s (%d hidden) - %d of %d other saves' % (s['file'], r['hidden'], n, len(others)))
            _import_slot(s, data, list(s.get('changes') or []) + [{'kind': 'variants', 'from': 0, 'to': 1}])
            fixed += 1
        except (money.SaveError, OSError, ValueError, KeyError, IndexError, TypeError, Fail, garlic.GarlicError) as e:
            log('weapon variants: %s skipped (%s)' % (s['file'], str(e)[:80]))
    if others:
        log('weapon variants: %d other save(s) of this account fixed too' % fixed)


# Save Doctor (Trial, 2026-12-05; the owner: "Save Doctor must be perfect", "in its own glowing tab", engine/save_doctor.py).
# It looks at the save as it will go to the PS5: what is prepared for it (an edit, a Save Swap), else the downloaded save.
# Scan only reads. A fix is one GarlicSaves job like any edit: it starts from those same bytes, so an earlier edit stays,
# and adds 'doctor' to the slot's changes. save_doctor.fix checks itself (all or nothing).
DOCTOR_CODES = {'layout': 'save_layout_changed', 'layout_changed': 'save_layout_changed', 'verify_failed': 'save_verify_failed',
                'stale_item': 'doctor_stale', 'cannot_fix': 'doctor_stale', 'bad_id': 'doctor_stale'}


def _doctor_slot(slot_file):
    slot = next((s for s in STATE['slots'] if s['file'] == str(slot_file or '') and not s.get('locked')), None)
    if not slot or save_doctor is None:
        raise Fail('bad_slot')
    return slot


def _doctor_src(slot):
    """The game file Save Doctor, Inspect save and the weapon-variants fix read: the prepared one when the slot is
    prepared, else the save swapped in or the download. 2026-12-11: when the prepared folder could not take the last
    Prepare (a program held its files, or the engine ended in between), the game file kept beside the note is read: it
    is the one the transfer library holds (the note's sha says so)."""
    sess = Path(STATE['session'])
    mod = sess / 'mod' / Path(slot['dir']).name / slot['inner']
    if slot.get('modified'):
        side = sess / 'mod' / (slot['file'] + '.dat')
        try:
            if side.is_file() and hashlib.sha256(side.read_bytes()).hexdigest() == _prepared(sess, slot['file']).get('sha'):
                return side
        except OSError:
            pass
        if mod.is_file():
            return mod
    return Path(slot.get('base') or Path(slot['dir']) / slot['inner'])


def doctor_scan(slot_file):
    """/api/doctor: what Save Doctor finds in one save of the page (read only)."""
    slot = _doctor_slot(slot_file)
    try:
        raw = _doctor_src(slot).read_bytes()
    except OSError:
        raise Fail('save_layout_changed')
    res = save_doctor.scan(raw, _slot_room(slot))
    res.update(slot=slot['file'], prepared=bool(slot.get('modified')), trial=True)
    return res


# Inspect save (2026-12-10; a user: "can i inspect whats in them?", the owner: "tell us exactly what the save has"). Read
# only: a report of what one save holds (engine/inspect_save.py), of a save of the page ({slot}: the bytes Save Doctor
# reads, what is prepared for it, else the downloaded save) or of any save in the Save Swap list ({source}: saves of this
# PC, also the ones taken from a folder or ZIP someone sent, job_swap_folder). Nothing is written, the open save stays.
def inspect_api(body):
    """/api/inspect {slot} | {source} -> inspect_save.report plus where the save is from."""
    if inspect_save is None:
        raise Fail('bad_slot')
    body = body if isinstance(body, dict) else {}
    if body.get('source'):
        src = next((s for s in swap_sources() if s['id'] == str(body.get('source'))), None)
        if not src:
            raise Fail('save_stale_item', 'that save is no longer on this PC')
        f = Path(src['path'])
        room, meta = _slot_room({'dir': str(f.parent)}), {'source': src['id'], 'user': src['user'], 'subtitle': src['subtitle'],
                                                          'file': src['file']}     # no 'progress': the report's own part of that name
    else:
        if not STATE['session']:
            raise Fail('no_session')
        slot = next((s for s in STATE['slots'] if s['file'] == str(body.get('slot') or '') and not s.get('locked')), None)
        if not slot:
            raise Fail('bad_slot')
        f = _doctor_src(slot)
        room, meta = _slot_room(slot), {'slot': slot['file'], 'subtitle': slot.get('subtitle') or '', 'file': slot['file'],
                                        'prepared': bool(slot.get('modified'))}
    try:
        raw = f.read_bytes()
    except OSError:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    res = inspect_save.report(raw, room)
    res.update(meta)
    return res


def _doctor_line(x):
    """The job log line of one save_doctor.fix log entry (every kind it writes)."""
    if x['kind'] == 'tracker':
        return 'Save Doctor (Trial): tracker taken out of %s (%d word, %d row)' % (x['car'], x['words'], x['rows'])
    if x['kind'] == 'wheels':                        # 0.5.8: this entry has no 'who' (KeyError 'who' in 0.5.7)
        return 'Save Doctor (Trial): wheels put back on %s' % x['car']
    if x['kind'] == 'aircraft':                      # 1.1.0: an aircraft the game cannot deliver
        return 'Save Doctor (Trial): original build put back on %s' % x['car']
    if x['kind'] == 'hidden':                        # 2026-12-06: bought clothes the wardrobe hid, shown again
        return 'Save Doctor (Trial): %s - %d hidden piece(s) of clothing shown in the wardrobe' % (x['who'], x['shown'])
    if x['kind'] == 'variants':                      # 0.7.6: owned weapon variants put in the unlock lists (no 'who': KeyError in 0.7.4/0.7.5)
        return 'Save Doctor (Trial): %d weapon variant(s) shown as unlocked in the game' % x.get('shown', 0)
    if x['kind'] == 'broken':                        # 0.6.0: a broken save structure, repaired
        return 'Save Doctor (Trial): %s repaired in inventory %d (%d)' % (
            {'registry': 'item register', 'negative': 'negative amounts'}.get(x['part'], x['part']), x['inv'], x['n'])
    if x['kind'] in ('story', 'watch'):
        return 'Save Doctor (Trial): %s - %d %s piece(s) taken out%s' % (
            x.get('who', '?'), x.get('removed', 0), 'story' if x['kind'] == 'story' else 'watch',
            ', %d kept (worn or in a saved outfit)' % x['kept'] if x.get('kept') else '')
    return 'Save Doctor (Trial): %s fixed' % x.get('kind', 'a problem')   # a kind added later never stops the fix


def job_doctor(slot_file, ids):
    """/api/doctor_fix: fix the findings `ids` of one save and get it ready to upload."""
    slot = _doctor_slot(slot_file)
    if not isinstance(ids, list) or not ids or len(ids) > 100 or not all(isinstance(x, str) and len(x) < 40 for x in ids):
        raise Fail('doctor_stale')
    need_new_download()                 # 2026-12-12: after an Upload, a new download first
    stage('patching')
    try:
        raw = _doctor_src(slot).read_bytes()
    except OSError:
        raise Fail('save_layout_changed')
    try:
        data, dlog = save_doctor.fix(raw, ids, _slot_room(slot))
    except money.SaveError as e:
        raise Fail(DOCTOR_CODES.get(str(e), 'save_verify_failed'), 'Save Doctor: %s' % e)
    if not dlog:
        raise Fail('no_change')
    _check_size(slot, data)
    for x in dlog:
        log(_doctor_line(x))
    log('Save Doctor: %d bytes -> %d bytes' % (len(raw), len(data)))
    prev = list(slot.get('changes') or []) if slot.get('modified') else \
        ([{'kind': 'swap', 'from': 0, 'to': 1}] if slot.get('base') else [])
    _import_slot(slot, data, [c for c in prev if c.get('kind') != 'doctor'] + [{'kind': 'doctor', 'from': 0, 'to': len(dlog)}])


# money.SaveError codes that the page knows by their app.Fail name (the same refusal, whichever side found it first)
APP_CODES = {'not_released': 'not_released', 'phone_not_enabled': 'not_released', 'trial_not_allowed': 'trial_not_allowed',
             'catalog_missing': 'catalog_missing'}
FILE_WARN = 2334928                     # the largest save file the game wrote on this PC (plan, engine_changes F)


def _patch_one(slot, changes, pol=None, oe=None, pocket=None, completion=None, trophies=None, tattoos=None):
    stage('patching')
    pol = pol or policy_now()
    src = Path(slot.get('base') or Path(slot['dir']) / slot['inner'])     # after a Save Swap: the swapped-in save
    raw = src.read_bytes()
    own = []                             # 2026-12-11 Characters (Trial): own looks to keep on this PC before another one goes in
    if own_looks is not None and any(_playas_change(c) for c in changes):
        changes, own = own_looks.with_copies(DATA / 'own_looks', slot.get('account'), slot['file'], raw, changes)
    # 2026-12-10 the Completion tab's picks (Save Garage's, Trial) go first: they mark what is left AND raise its counter.
    # An older card for the same things (Collectibles, the challenge sets ...) marks them without the counter; after it,
    # nothing would be left to count and the 100% line would stay short for good.
    first, cp_n = _completion_apply(raw, completion)
    if cp_n:
        _completion_items(raw, first, pol)
    if changes:
        mp = money_policy(pol)          # only when there are other changes, as before
        todo = _after_completion(raw, first, changes, mp) if cp_n else changes
    else:
        mp, todo = None, changes
    # 0.7.6: the Outfit editor's slots after the other changes (same upload); 2026-12-11 (fourth review) when that order is
    # refused, the editor's places the list does not write go first (_editor_first)
    todo, tt_why = _list_tattoos_fit(first, todo, tattoos)    # 2026-12-14: the old list's tattoos, only those that can be worn too
    data, plog, oe_n, todo = _list_and_editor(first, todo, oe, mp)
    data = _list_tattoos_wear(data, todo)
    data, pk_n = _pocket_apply(data, pocket)   # 2026-12-08: pocket items (Adrenaline, Zombix ...), Save Garage's, Trial
    data, tt_n = _tattoos_apply(data, tattoos, pol)   # 2026-12-13: tattoos by name, added or taken off, Save Garage's, Trial
    data, tr_n = _trophies_apply(data, trophies)   # 2026-12-10: trophies by name, Trial; last, so what is done already stays
    if not plog and not oe_n and not pk_n and not cp_n and not tr_n and not tt_n:
        if tt_why:                       # only the tattoo set was asked for, and none of it fits: say why
            raise Fail('tattoo_refused', 'Tattoo set: %s.' % '; '.join(tt_why))
        raise Fail('no_change')
    if oe_n or pk_n or cp_n or tr_n or tt_n or _list_tattoos(todo):      # the tattoo set writes looks too since 2026-12-14
        _check_size(slot, data)
    # 0.6.2 (the owner: "how can I know which car is added"): cars left out because the save already has them (or they were
    # picked twice); the Upload step names them. Each Prepare starts from the save as downloaded, so the list is this one's.
    skipped = [n for x in plog if isinstance(x, dict) and x.get('what') == 'cars_skipped' for n in x.get('cars') or []]
    for x in plog:                  # 2026-12-11: the clothes that came with a saved outfit, and what was left out of it
        if isinstance(x, dict) and x.get('what') == 'named' and neon_outfits is not None:
            for line in neon_outfits.named_say(x).split('\n'):   # 2026-12-12: a line per outfit let in with Add anyway
                log(line)
    with LOCK:
        if skipped:
            slot['skipped'] = skipped
        else:
            slot.pop('skipped', None)
    if any(isinstance(c, dict) and SRC_KIND.get(c.get('src')) for c in changes):
        _check_size(slot, data)         # 0.4.0 edits only: an edit with nothing new runs exactly as in 0.3.3
        _log_items(raw, data, changes, pol)
    elif any(_explore_change(c) or _playas_change(c) for c in changes):
        _check_size(slot, data)         # 2026-12-10: the exploration pack adds up to about 25 KB (lists, pools), and so
                                        # does a "Play as" look (the head data that comes with it)
    kinds = {(x.get('src', 'inv'), x['inv'], x['idx']): x['kind'] for x in slot['items']}
    done = [{'kind': kinds.get((c.get('src', 'inv'), c['inv'], c['idx'])) or SRC_KIND.get(c.get('src')) or c.get('src') or 'other',
             'from': c['value'], 'to': int(c['newValue'])}
            for c in todo if int(c['newValue']) != c['value'] or c.get('repair') is True]     # todo: what was written after the Completion picks
    # repair (2026-12-11, engine/bank.py): the bank's money moved to where shops spend it; the amount may be the same
    if slot.get('file') == LIBEDIT_FILE and slot.get('library'):
        if slot['library'].get('mode') == 'new':
            _libedit_save(slot, data, done, pol)
        else:
            _libedit_overwrite(slot, data, done, pol)
        return
    if own:
        try:
            own_looks.keep(DATA / 'own_looks', slot.get('account'), slot['file'], own)
        except OSError as e:             # no way back kept, so no look: the last prepared save stays as it was
            raise Fail('look_not_kept', type(e).__name__)
        log('Characters (Trial): the own look of %s is kept on this PC' % ' and '.join(own_looks.characters.NAME[i] for i, _ in own))
    # the History names each part once, in the order it was applied (2026-12-11: the Completion picks first)
    _import_slot(slot, data, ([{'kind': 'swap', 'from': 0, 'to': 1}] if slot.get('base') else [])
                 + ([{'kind': 'completion', 'from': 0, 'to': cp_n}] if cp_n else []) + done
                 + ([{'kind': 'outfit_editor', 'from': 0, 'to': oe_n}] if oe_n else [])
                 + ([{'kind': 'pocket', 'from': 0, 'to': pk_n}] if pk_n else [])
                 + ([{'kind': 'tattoos', 'from': 0, 'to': tt_n}] if tt_n else [])
                 + ([{'kind': 'trophies', 'from': 0, 'to': tr_n}] if tr_n else []))


# 2026-12-08 Pocket items (Trial; a user on Discord: "add adrenaline shots and zombix ... modify its count", the owner: "Yes,
# add it"). Save Garage's consumables feature (engine/sgx/consumables.py, by NotHGM, GPL-3.0) fills Adrenaline, Zombix,
# Cigarettes, the Macizo Cigar, the Driip Vape, the Joint and the two Manifesticks to the most the game itself was seen
# to write (Adrenaline 3, Zombix 5 ...), never more; it checks the inventory before and after and writes nothing it
# refuses. /api/pocket reads them (read only); /api/patch's optional 'pocket' {lucia|jason: [ids] | 'all'} is applied
# after the other changes of the same Prepare, so it goes up in the same upload.
POCKET_SAY = {'consumables_layout': "this save's pocket items are not laid out as expected",
              'item_limit': 'the save holds too many items to add more', 'not_offered': 'that item is not offered',
              'guid_overflow': 'no room for a new item number', 'verify_failed': 'the check after the change did not match',
              'inventory_damaged': "this save's inventory is damaged", 'bad_request': 'the change was not understood'}


def _pocket_mod():
    from sgx import consumables, featurelib
    return consumables, featurelib.FeatureError


# 2026-12-11: Save Garage 1.57.0 lists five more pocket items (the Trauma Kit, First Aid Kit, Energy Bar, Veterinary Pills
# and Pet Snacks), marked 'experimental' (consumables.EXPERIMENTAL: never seen in a save). Its page shows them only behind
# its Experimental switch and its 'all' never fills them. This editor has no such switch: they are not listed here, and a
# Prepare that names one is refused (not_offered), never written.
def _pocket_offered(r):
    """consumables.read's answer without the items Save Garage marks experimental."""
    for c in r.get('characters') or []:
        c['consumables'] = [x for x in c.get('consumables') or [] if not x.get('experimental')]
    return r


def _pocket_no_experiment(CN, FE, pocket):
    """Raises not_offered for a Prepare's 'pocket' that names an item Save Garage marks experimental (consumables.EXP)."""
    for want in (pocket.values() if isinstance(pocket, dict) else ()):
        for x in (want if isinstance(want, list) else ()):
            try:
                h = CN.items._hex(x)
            except FE:
                continue                         # Save Garage's own check refuses it (bad_request)
            if h in CN.EXP:
                raise FE('not_offered', x)


def pocket_read(slot_file):
    """/api/pocket: each character's pocket items, how many it carries and the most (read only); not the experimental ones."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    CN, FE = _pocket_mod()
    try:
        return _pocket_offered(CN.read(_slot_bytes(slot)))
    except FE as e:
        raise Fail('pocket_refused', 'Pocket items: %s.' % POCKET_SAY.get(str(e), str(e)))


def _pocket_apply(data, pocket):
    """(new bytes, number of items raised) for the Prepare's 'pocket'; logs each one. An experimental item: refused."""
    if not pocket:
        return data, 0
    CN, FE = _pocket_mod()
    try:
        _pocket_no_experiment(CN, FE, pocket)
        out, plog = CN.apply(data, pocket)
    except FE as e:
        raise Fail('pocket_refused', 'Pocket items: %s.' % POCKET_SAY.get(str(e), str(e)))
    for x in plog:
        log('Pocket items (Trial, Save Garage by NotHGM): %s %s -> %s' % (x.get('label'), x.get('from'), x.get('to')))
    return out, len(plog)


# 2026-12-13 Tattoo editor (Trial): each character's tattoos by name, added or taken off. Save Garage's tattoos feature
# (engine/sgx/tattoos.py, by NotHGM, GPL-3.0) writes a tattoo the way the game writes a bought one, the inventory row and
# the kit in the looks together (owned and worn are one state in the game), reads the result back and writes nothing it
# refuses. Taking one off was never seen in a game save: experimental. /api/tattoos reads them (read only); /api/patch's
# optional 'tattoos' {'add': [{'owner', 'item'}], 'remove': [...]} is applied after the pocket items, in the same upload.
TATTOO_SAY = {'tattoo_layout': "this save's tattoos are not laid out as expected", 'not_offered': 'that tattoo is not offered',
              'item_limit': 'the save holds too many items to add more', 'guid_overflow': 'no room for a new item number',
              'verify_failed': 'the check after the change did not match', 'bad_request': 'the change was not understood'}


# 2026-12-14 how many things (Items) a character may carry. Save Garage stops an add at 5,792 (its money.ITEM_MAX and
# ITEM_HEADROOM). The owner's PS5 loads and saves Lucia with more: ten days of the game's own autosaves hold 7,163 to 7,217
# (TATTOO_ITEMS_SEEN), and no other part of this editor refuses for it while trials are open (_log_items). So their stop
# is not asked for a tattoo, only there (their files stay as they are); _tattoo_items_rule is the rule instead.
TATTOO_ITEMS_SEEN = 7217


class _TattooItems:
    """Save Garage's items module as its tattoos module sees it: everything as it is, but item_over never stops an add."""

    def __init__(self, mod):
        self._mod = mod

    def __getattr__(self, name):
        return getattr(self._mod, name)

    @staticmethod
    def item_over(n, add):
        return False


def _tattoo_mod():
    from sgx import featurelib, tattoos
    if not isinstance(tattoos.items, _TattooItems):
        tattoos.items = _TattooItems(tattoos.items)
    return tattoos, featurelib.FeatureError


def _tattoo_items_rule(data, out, pol):
    """The Items rule for new tattoos, as for the editor's other new things: the policy's most refuses (a policy without
    Test mode), none (trials open) is a note in Show details past TATTOO_ITEMS_SEEN."""
    before, after = _items_of(data), _items_of(out)
    imax = (pol.get('items') or {'max': ITEMS_MAX}).get('max') if pol else None
    for n, (a, c) in enumerate(zip(before, after)):
        if c <= a:
            continue
        if imax is not None and c > imax:
            raise Fail('tattoo_refused', 'Tattoos: %s (%s would carry %d Items, the most is %d).' % (
                TATTOO_SAY['item_limit'], ('Lucia', 'Jason')[n], c, imax))
        if c > TATTOO_ITEMS_SEEN:
            log('note: %s carries %d Items with the new tattoos; the most the game was seen saving is %d (not refused: trials are open)' % (
                ('Lucia', 'Jason')[n], c, TATTOO_ITEMS_SEEN))


def _tattoo_fail(e):
    detail = getattr(e, 'detail', None)
    return Fail('tattoo_refused', 'Tattoos: %s%s.' % (TATTOO_SAY.get(str(e), str(e)), (' (%s)' % detail) if detail else ''))


# 2026-12-13 the tattoos' pictures and body parts (Game8, game8.co, used with permission, credited in About & credits):
# engine/rims/tattoos.json names each picture with its sha256 (rims/tattoos/<tattoo id>.webp) and gives each one's place
# on the body from Game8's list (the game's files store none). Display only: no pick, check or write reads it.
TATTOO_ZONES = ('head', 'torso', 'back', 'larm', 'rarm', 'lleg', 'rleg', 'legs')
TATTOO_CREDIT = 'via Game8.co'                     # Game8's terms: this on each picture, and its page linked (TATTOO_PAGE)
TATTOO_PAGE = 'https://game8.co/games/GTA-6/archives/640512'
_TATTOO_PICS = {}


def tattoo_pics():
    """engine/rims/tattoos.json, loaded once: {'pics': {tattoo id: sha256}, 'zone': {tattoo id: TATTOO_ZONES}}; an entry of
    another shape is left out, a missing or damaged file gives none."""
    if not _TATTOO_PICS:
        pics, zone = {}, {}
        try:
            root = Path(sys._MEIPASS) / 'engine' if getattr(sys, '_MEIPASS', None) else Path(__file__).resolve().parent
            d = json.loads((root / 'rims' / 'tattoos.json').read_text(encoding='utf-8'))
            pics = {k: v for k, v in (d.get('pics') or {}).items() if re.fullmatch(r'[0-9a-f]{8}', str(k)) and re.fullmatch(r'[0-9a-f]{64}', str(v))}
            zone = {k: v for k, v in (d.get('zone') or {}).items() if re.fullmatch(r'[0-9a-f]{8}', str(k)) and v in TATTOO_ZONES}
        except (OSError, ValueError, TypeError, AttributeError):
            pass
        _TATTOO_PICS.update(pics=pics, zone=zone)
    return _TATTOO_PICS


def tattoos_read(slot_file):
    """/api/tattoos: each character's tattoos and the ones its parlours sell, by name (read only); each offered tattoo
    with its picture ('pic', its id, and 'credit') and body part ('zone') when tattoos.json has them. Each character also
    with 'items', how many things it carries, and 'itemsMost', the most the game was seen saving (the page warns past it)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    TT, FE = _tattoo_mod()
    raw = _slot_bytes(slot)
    try:
        r = TT.read(raw)
    except FE as e:
        raise _tattoo_fail(e)
    from sgx import money as sg_money
    counts = sg_money.item_counts(raw)      # {} for a save it cannot read: no number, so no warning
    r['itemsMost'] = TATTOO_ITEMS_SEEN
    for who, c in r['characters'].items():
        c['items'] = counts.get({'lucia': 0, 'jason': 1}.get(who))
    tp = tattoo_pics()
    for o in r.get('offer') or ():
        o['zone'] = tp['zone'].get(o['id'])
        if o['id'] in tp['pics']:
            o['pic'], o['credit'] = o['id'], TATTOO_CREDIT
    return r


# 2026-12-14 (the review of the Tattoo editor). A tattoo a character has but does not wear is a row alone, at the end of the
# inventory and never the flagged one: the game keeps the tattoo rows together, the last one flagged (sgx/tattoos.py). So
# one that is put on is taken out first and then added, and it is written the way the game writes a bought one.
def _tattoos_put(TT, data, adds, removes=()):
    """(new bytes, what was added, what was taken off) of {'owner', 'item'} picks. Nothing is written when a step is
    refused. A row taken out only to be written again is not counted as taken off."""
    have = TT.read(data)['characters']
    state = lambda x: (have.get(x['owner']) or {}).get('have', {}).get(x['item']) or {'owned': False, 'worn': False}
    half = [x for x in adds if state(x)['owned'] and not state(x)['worn']]
    again = {(x['owner'], x['item']) for x in half}
    out, off = TT.apply(data, {'remove': half + [x for x in removes if x not in half]}) if half or removes else (data, [])
    out, on = TT.apply(out, {'add': list(adds)}) if adds else (out, [])
    return out, on, [x for x in off if (x['character'], x['item']) not in again]


def _tattoos_many(TT, data, out):
    """A note in Show details when a character now wears more tattoos, or more pieces, than a game save ever had."""
    a, b = TT.read(data)['characters'], TT.read(out)['characters']
    for who in TT.WHO:
        if a[who]['problem'] or b[who]['problem']:
            continue
        n, m = (sum(v['worn'] for h in ('have', 'otherHave') for v in c[who][h].values()) for c in (a, b))
        if m > n and (m > TT.SEEN_MOST or b[who]['lookKits'] > TT.KITS_MOST):
            log('note: %s wears %d tattoos now (%d pieces in the look); the most seen in a game save is %d (%d pieces). Some may not show.' % (
                TT.NAME[who], m, b[who]['lookKits'], TT.SEEN_MOST, TT.KITS_MOST))


# 2026-12-14 The old tattoo list (money's kind 'outfit': 17 for Lucia, 16 for Jason; "Tattoo set" and Max everything still
# use it) writes only the inventory row, so the character had the tattoo and did not wear it (31 had, 15 worn on the
# owner's Jason). The game never writes one without the other, and such rows broke the tattoo parlours (tattoos.py). So
# each tattoo of the list is put on as well, as many as a game save was seen to hold (17 tattoos, 60 pieces in the look:
# with far too many on, none showed), and a character whose looks cannot be read gets none of the list.
def _list_tattoos(changes):
    """[(inventory, idx, change)] of the old list's tattoos this Prepare adds."""
    return [(c.get('inv'), c.get('idx'), c) for c in changes or () if isinstance(c, dict) and c.get('src') == 'outfit'
            and type(c.get('value')) is int and type(c.get('newValue')) is int and c['newValue'] > c['value']]


def _list_tattoos_fit(data, changes, picks=None):
    """(the changes without the old list's tattoos that are not written, [why]): those of a character whose tattoos cannot
    be written whole (early in the Prologue the base look holds nothing yet) and those past the most seen at once; both
    are said in Show details. One the Tattoo editor adds in this Prepare too (picks) is left to it, so it counts once."""
    mine = _list_tattoos(changes)
    if not mine:
        return changes, []
    TT, _ = _tattoo_mod()
    r, why, out = TT.read(data), [], []
    ids = {(x['inv'], x['idx']): x['item'] for x in money.scan(data)['items'] if x['kind'] == 'outfit'}
    picks = picks if isinstance(picks, dict) else {}          # one that is not understood is refused later (_tattoos_apply)
    pick = {k: {(x.get('owner'), str(x.get('item')).lower()) for x in (picks[k] if isinstance(picks.get(k), list) else []) if isinstance(x, dict)}
            for k in ('add', 'remove')}
    for n, who in enumerate(TT.WHO):
        rows = [(ids.get((i, k)), c) for i, k, c in mine if i == n]
        c = r['characters'].get(who) or {'problem': True}
        if not rows:
            continue
        if r['problem'] or c['problem']:
            out += [x for _, x in rows]
            why.append('%s has no look tattoos can go on yet' % TT.NAME[who])
            continue
        worn = {h for k in ('have', 'otherHave') for h, v in c[k].items() if v['worn']}
        grew = len({h for w, h in pick['add'] if w == who} - worn) - len({h for w, h in pick['remove'] if w == who} & worn)
        room = min(TT.SEEN_MOST - len(worn), TT.KITS_MOST - c['lookKits']) - grew
        left = 0
        for item, x in rows:
            if (who, item) in pick['add']:
                out.append(x)
            elif item and item not in worn:
                if room > 0:
                    room -= 1
                else:
                    out.append(x)
                    left += 1
        if left:
            why.append('%d of %s\'s are left out: the tattoo set stops at %d tattoos worn at once, the most seen in a game save' % (left, TT.NAME[who], TT.SEEN_MOST))
    for x in why:
        log('Tattoo set: %s' % x)
    return [c for c in changes if not any(c is x for x in out)], why


def _list_tattoos_wear(data, changes):
    """The save with the old list's new tattoos worn too, not only had, each written as the game writes a bought one."""
    mine = _list_tattoos(changes)
    if not mine:
        return data
    TT, FE = _tattoo_mod()
    have = TT.read(data)['characters']
    ids = {(x['inv'], x['idx']): x['item'] for x in money.scan(data)['items'] if x['kind'] == 'outfit'}
    add = []
    for n, k, _ in mine:
        item, who = ids.get((n, k)), TT.WHO[n]
        hv = (have.get(who) or {}).get('have', {}).get(item)
        if hv and hv['owned'] and not hv['worn']:
            add.append({'owner': who, 'item': item})
    if not add:
        return data
    try:
        out, on, _ = _tattoos_put(TT, data, add)
    except FE as e:
        raise _tattoo_fail(e)
    log('Tattoos (Trial, Save Garage by NotHGM): %d of the tattoo set are worn too' % len(on))
    _tattoos_many(TT, data, out)
    return out


def _tattoos_apply(data, tattoos, pol=None):
    """(new bytes, number of tattoos added or taken off) for the Prepare's 'tattoos'; logs each one."""
    if not tattoos:
        return data, 0
    TT, FE = _tattoo_mod()
    try:
        adds, removes = ([{'owner': w, 'item': '%08x' % h} for w, h in x] for x in TT._choice(tattoos))   # checked there: bad_request, not_offered
        out, on, off = _tattoos_put(TT, data, adds, removes)
    except FE as e:
        raise _tattoo_fail(e)
    if not on and not off:               # every pick was there already (added) or gone already (taken off)
        return data, 0
    _tattoo_items_rule(data, out, pol)
    for verb, done in (('added', on), ('taken off', off)):
        for x in done:
            log('Tattoos (Trial, Save Garage by NotHGM): %s %s for %s' % (verb, TT.label_of(int(x['item'], 16)), TT.NAME[x['character']]))
    _tattoos_many(TT, data, out)
    return out, len(on) + len(off)


# 2026-12-10 Completion tab (Trial; the owner: "i want all of these from his source ... in completion tab ... and credit
# him"). Save Garage's 100% checklist, missed events, cheats, stunts, challenges, robberies, collectibles and the rest
# (engine/completion.py calls engine/sgx, by NotHGM, GPL-3.0). /api/completion reads a save, /api/completion_again asks
# which finished lines would still change, /api/completion_preview shows the checklist after the picks (all three
# write nothing); /api/patch's optional 'completion' is applied first (_patch_one), so it goes up in the same upload.
COMPLETION_SAY = {'bad_request': 'the change was not understood', 'layout_changed': 'this save is not laid out as expected',
                  'verify_failed': 'the check after the change did not match',
                  'weapons_lost': 'a weapon would have been lost', 'inventory_damaged': "this save's inventory is damaged",
                  'item_limit': 'a character carries too many things'}


def _completion_fail(e):
    part = completion_tab.PART_NAMES.get(getattr(e, 'part', None), 'Completion')
    code = str(e)
    if code == 'verify_failed' and getattr(e, 'detail', '') == 'weapons':     # our own weapon check: the same words as his
        code = 'weapons_lost'
    return Fail('completion_refused', '%s: %s.' % (part, COMPLETION_SAY.get(code, code)))


def _completion_items(raw, data, pol):
    """The Items rule for the Completion picks (2026-12-11, the review of the joined update): a pick that adds things to a
    character (the Gym memberships: 5 to 8 Items) may not take that character over the most a save is known to load, as
    for every other new thing of the editor. Policy items rule 'new': refused, nothing is written; 'warn' (its max is
    None): a note in Show details, as _log_items gives for the other kinds. Which rule a real Prepare gets is
    policy_now()'s matter: while trials are always open (TRIALS_ALWAYS_OPEN, since 2026-12-03, both builds) it is 'warn',
    so today no Prepare of a console save is refused here, users' included; 'new' is what a policy without Test mode
    gives (the library editor's: job_patch refuses Completion picks there before this runs). Review 5, 2026-12-11;
    test_big_prepare part F pins both."""
    try:
        before, after = _items_of(raw), _items_of(data)
    except (money.SaveError, KeyError, IndexError, TypeError, ValueError):
        return
    grew = [n for n, (a, c) in enumerate(zip(before, after)) if c > a]
    if not grew:
        return
    log('Items after the Completion picks: %s' % ', '.join('%s %d -> %d' % (('Lucia', 'Jason')[n], a, c) for n, (a, c) in enumerate(zip(before, after))))
    imax = (pol.get('items') or {'max': ITEMS_MAX}).get('max')      # a policy without the rule: the strict one
    over = [n for n in grew if after[n] > (ITEMS_MAX if imax is None else imax)]
    if not over:
        return
    if imax is None:
        log(_items_note(' after the Completion picks'))
        return
    n = over[0]
    raise Fail('completion_refused', 'Completion: %s (%s would carry %d Items, the most a save is known to load is %d).' % (
        COMPLETION_SAY['item_limit'], ('Lucia', 'Jason')[n], after[n], imax))


def _completion_raw(slot_file):
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    return _slot_bytes(slot)


def _after_completion(raw, data, changes, mp=None):
    """The other changes of the same Prepare, for the save as the Completion picks left it: a row a pick has moved gets
    its value of now and keeps its goal (the most means the most of now); a row already there is left out. A change that
    did not fit the save as downloaded stays as it is, so it is refused as always. Both scans are the one patch_save
    checks against (mp, the money policy, when patch_save uses it): the Explore pack's, the phone's and the gang
    operations' rows are only in that scan."""
    key = lambda x: (x.get('src', 'inv'), x.get('inv'), x.get('idx'))
    pol = mp if mp and _patch_policy(changes, mp) else None
    was, now = ({key(x): x for x in money.scan(b, pol)['items']} for b in (raw, data))
    out = []
    for c in changes:
        o, n = (was.get(key(c)), now.get(key(c))) if isinstance(c, dict) else (None, None)
        if not o or not n or o['value'] != c.get('value') or n['value'] == o['value'] or type(n['value']) is not int:
            out.append(c)
            continue
        goal = n.get('max') if c.get('newValue') == o.get('max') else c.get('newValue')
        if type(goal) is int and goal > n['value']:
            out.append(dict(c, value=n['value'], newValue=goal))
    return out


def _completion_apply(data, pick):
    """(new bytes, number of things changed) for the Prepare's 'completion'; logs how many of each part."""
    if not pick:
        return data, 0
    try:
        out, clog = completion_tab.apply(data, pick)
    except money.SaveError as e:
        raise _completion_fail(e)
    if clog:
        log('Completion (Trial, Save Garage by NotHGM): %s - %d thing(s) changed' % (
            ', '.join(completion_tab.PART_NAMES[k] for k in pick if pick[k]), len(clog)))
    return out, len(clog)


# 2026-12-10 Trophies by name (Trial; the owner: "what about trophies? we don't have them by name like that"):
# engine/trophies.py. /api/trophies lists the 55 trophies with what this save has done for each (read only); /api/patch's
# optional 'trophies' [ids] sets the progress behind the chosen ones, after every other change of the same Prepare, so
# what another change already did is left as it is. The game gives the trophy, never the editor. All or nothing:
# 'trophy_<code>' refuses the Prepare and names the trophy.
def trophies_read(slot_file):
    """/api/trophies: every trophy by name with its state in this save (read only)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    import trophies
    try:
        return trophies.read(_slot_bytes(slot))
    except trophies.TrophyError as e:
        raise Fail('trophy_' + str(e), e.detail)


def _trophies_apply(data, ids):
    """(new bytes, number of trophies whose progress was set) for the Prepare's 'trophies'; logs each one."""
    if not ids:
        return data, 0
    import trophies
    try:
        out, tlog = trophies.apply(data, ids)
    except trophies.TrophyError as e:
        raise Fail('trophy_' + str(e), e.detail)
    for x in tlog:
        log('Trophy progress (Trial): %s, %s of %s -> done%s' % (x['name'], x['from'], x['of'], ' (race areas the game has '
            'not made yet, left out: %s)' % ', '.join(x['skipped']) if x.get('skipped') else ''))
    return out, len(tlog)


# 0.7.6 Outfit editor (Trial; the owner: "start" on porting Save Garage's). Save Garage's Custom Outfit Editor
# (engine/sgx/outfiteditor.py, by NotHGM, GPL-3.0, found through Sidesave by JTA2K) rewrites one or more of a
# character's 11 saved-outfit slots with chosen garments; it checks every piece (other character, pieces a PS5 showed
# hiding a whole outfit, the 934 garments a PS5 drops, two pieces at one place, unknown ways of wearing) and writes
# nothing it refuses. Here: /api/outfit_editor reads the save as Prepare starts from (download or Save Swap),
# /api/outfit_editor_check checks an edit (nothing written), and /api/patch's optional 'outfitEditor' is applied
# after the other changes of the same Prepare, so it goes up in the same upload.
OE_SAY = {
    'not_compatible': 'is one of the other character\'s pieces',
    'hides_outfit': 'made the whole outfit disappear on a PS5',
    'garment_dropped': 'is deleted by the PS5 when the save loads',
    'unowned_garment': 'is a costume piece this character does not own',
    'unverified_garment': 'is not known for this character',
    'slot_clash': 'two pieces go in the same place',
    'bad_state': 'has a way of wearing the game never uses',
    'unknown_state': 'has a way of wearing not seen on this piece yet',
    'unknown_label': 'uses a name not seen on an outfit yet',
    'bad_label': 'uses a name the game does not have',
    'unnamed_outfit': 'an outfit with clothes needs a name',
    'too_many_kits': 'too many pieces in one outfit',
    'slot_worn': 'the outfit being worn now cannot be changed',
    'not_offered': 'that slot is one of the game\'s own',
    'unverified_flag': 'that outfit setting is not known',
    'outfits_layout': 'this save\'s outfits are not laid out as expected',
    'items_layout': 'this save\'s clothing list is not laid out as expected',
    'verify_failed': 'the check after the change did not match',
    'bad_request': 'the change was not understood',
    'story_garment': 'is a story piece this character does not own yet. Take it off this outfit first: owning it early can stop the story',
    # 2026-12-11 review (save-safety-2): _oe_guard's refusal of a hideout watch, in words (the user saw the raw code)
    'hideout_watch': 'is a hideout watch this character does not own yet. Take it off this outfit first: owning it early can stop a gang hideout\'s watch counting',
    # 2026-12-11 (Trial; the owner: "when I go in game, I have to see them"): _oe_guard's newer refusals
    'not_shown': 'was never shown on this character by a console, so the outfit may not show. Take it off this outfit first',
    'hidden_place': 'the game never lists this outfit place, so an outfit there does not show. It can only be emptied',
    'list_full': 'the game shows 10 saved outfits at most (the hidden place counts). Empty one first',
    # 2026-12-12 (Trial): _oe_look's refusal (LOOK RECORDS below)
    'look_garment': 'is a piece of another character\'s look, not this character\'s own clothes, so the game may hide this outfit. Take it off, or allow it (Trial)',
}
# 2026-12-10 (an independent review): OE.apply adds every catalogue garment an outfit names to the wardrobe, and nothing
# there checks money.STORY_GARMENTS, so 23 Mud Club stall pieces could be put into a save from before Thrillbillies with
# one edit (Save Doctor: story stall 23, the softlock). The page only offers owned pieces (_oe_pieces), but /api/patch and
# the two endpoints take any body: _oe_guard refuses it in the engine, before OE.check and OE.apply on every path. A story
# piece the character already owns stays allowed (the game gave it; nothing is added). Of the three flags that relax OE's
# own checks, two are never sent by the page: an edit carrying one is refused. The third, allowUnwritten, lets costume
# pieces the character cannot be given into ONE outfit (2026-12-11, Trial; the owner, on pasting a share code into an outfit
# slot: "it will get everything whats in code and apply it in this slot", as Save Garage does it): it is taken in an outfit
# slot's target only, and only as true. Outfits like that were worn on a PS5, but the game may hide one or drop a piece.
OE_FLAGS = ('allowUntested', 'acknowledgeUnverified')
OE_ALLOW = 'allowUnwritten'


def _oe_guard(OE, b, oe):
    """Raises (a SaveError, as OE's own refusals) for an outfit edit the app never writes: one carrying a flag of OE_FLAGS, or
    OE_ALLOW anywhere but as true in a slot's target (bad_request), one naming a money.STORY_GARMENTS garment the character
    does not own (story_garment, with the piece and the outfit), one naming a money.LUXURY_WATCHES hideout watch it does
    not own (hideout_watch, the same way), with OE_ALLOW or without it, or, in a slot with OE_ALLOW, a piece made for the
    other character's body (not_compatible, the same way; OE refuses that itself for the pieces its catalogue knows) or one
    that hides the outfit of a character that does not own it (hides_outfit: lookcodes.needs_owning, body armour).
    2026-12-11 (Trial; the owner: "when I go in game, I have to see them"; Save Garage 1.57.0's rules, by NotHGM, and two
    stricter ones of our own), also refused, with OE_ALLOW or without it: a piece no console has shown on the character
    (not_shown: neon_outfits.not_shown); body armour or another piece only an owner can wear (neon_outfits.owner_only) that
    the character does not own, also in a whole outfit of the game (hides_outfit; a place whose record holds it already
    keeps it, as in Save Garage); a record into the hidden place a1205245, which the game never lists (hidden_place: it may
    only be emptied or left as it is). The 10 outfits are counted on the Prepare's result (_oe_ten), not here: the checks
    of one place (outfit_editor_check, a pasted code) do not count, the same Prepare can empty another place. 2026-12-12
    (Trial), after those: for a character with another character's look on, a piece of that look that only the look
    proves (look_garment without OE_ALLOW, or the refusal it gets without the look; _oe_look, LOOK RECORDS below). Nothing
    is read from the save unless one of these can apply."""
    from sgx import featurelib, money as sgmoney
    import lookcodes
    if isinstance(oe, dict):
        for c in oe.values():
            if not isinstance(c, dict):
                continue
            slots = c.get('slots')
            if any(f in c for f in OE_FLAGS + (OE_ALLOW,)) or (isinstance(slots, dict) and any(
                    isinstance(x, dict) and (any(f in x for f in OE_FLAGS) or x.get(OE_ALLOW, True) is not True)
                    for x in slots.values())):
                raise featurelib.FeatureError('bad_request')
    plan = OE._norm(oe)                  # OE's own reading of the edit (ids parsed as apply parses them); raises as it does
    allowed = OE._allowed(oe)            # the outfit slots with OE_ALLOW
    N = neon_outfits
    shy = N.not_shown() if N is not None else frozenset((0x408405aa, 0x7fe398da))
    only = (lambda g, who: N.owner_only(g, OE.WHO.index(who))) if N is not None else lookcodes.needs_owning
    # 2026-12-11 review (save-safety-2): a hideout watch the character does not own is refused the same way (a gang hideout
    # gives it; owning it first can stop that watch counting, the 0.6.5 rule). The Outfit studio offered it as a plain
    # piece. No saved outfit in 584 saves here holds a watch its character does not own, so no slot gets stuck.
    story = [(who, si, g, st) for who, (slots, _ack, _unt) in plan.items() for si, (kits, _label, _flag) in slots.items()
             for g, st in kits if (g & 0xffffffff) in money.STORY_GARMENTS or (g & 0xffffffff) in money.LUXURY_WATCHES
             or (g & 0xffffffff) in shy or only(g & 0xffffffff, who)
             or (si in allowed.get(who, ()) and lookcodes.body_of(g) not in (None, who))]
    hidden = getattr(OE.O, 'HIDDEN', 0xa1205245)
    into = [(who, si, x) for who, (slots, _ack, _unt) in plan.items() for si, x in slots.items() if si == hidden and (x[0] or x[1])]
    if not story and not into:
        return _oe_look(OE, b, plan, allowed)
    owned, evs = {}, {}
    s = featurelib.Save(b)
    try:
        t, inv = s.text(OE.SEC), s.text(sgmoney.SEC_INV)
    except (KeyError, ValueError, TypeError, IndexError):
        t = inv = None
    for who, si, g, st in story:
        if who not in owned:
            evs[who], owned[who] = None, set()   # until shown otherwise: ownership not shown, so refused
            try:
                ev = OE._Evidence(t, inv, who) if t is not None else None
                if ev is not None and ev.inv_ok:
                    evs[who], owned[who] = ev, {x & 0xffffffff for x in ev.owned}
            except (KeyError, ValueError, TypeError, StopIteration, IndexError):
                pass                             # the wardrobe can't be read
        g32 = g & 0xffffffff
        if g32 in shy:
            code = 'not_shown'
        else:
            code = lookcodes.stays_out(who, evs[who], owned[who], g32)
            if code is None and g32 not in owned[who] and only(g32, who):
                code = 'hides_outfit'
            if code == 'hides_outfit' and g32 not in owned[who] and only(g32, who) and evs[who] is not None \
                    and any((k & 0xffffffff) == g32 for k, _ in evs[who].recs.get(si, ((), 0, 0))[0]):
                code = None              # Save Garage 1.57.0: a place whose record holds it already keeps it
        if code:
            # a slot the game filled can hold such a piece already (one save of 411 here: Peep Toe Stilettos in a saved
            # outfit, not owned). Any write of that slot would add it, so the message names the piece to take off.
            try:
                x = evs[who].component(g, st) if evs[who] is not None else {}
                name = x.get('label') or x.get('name')
            except Exception:                    # noqa: BLE001 - a name for the message only
                name = None
            e = featurelib.FeatureError(code, '%08x%s' % (g & 0xffffffff, ' (%s)' % name if isinstance(name, str) and name else ''))
            e.part, e.field = 'outfitEditor', '%s:%08x' % (who, si)
            raise e
    for who, si, (kits, label, flag) in into:            # the hidden place: emptied, or left as it is
        try:
            was = OE._Evidence(t, inv, who).recs.get(si) if t is not None else None
        except (KeyError, ValueError, TypeError, StopIteration, IndexError):
            was = None
        if was is None or (tuple(was[0]), was[1], was[2]) != (tuple(kits), label, flag):
            e = featurelib.FeatureError('hidden_place')
            e.part, e.field = 'outfitEditor', '%s:%08x' % (who, si)
            raise e
    _oe_look(OE, b, plan, allowed)


# 2026-12-12 (Trial; an audit of the owner's save; Save Garage 1.57.0's rule UNOWNED, by NotHGM): LOOK RECORDS. A character
# can have another character's look on, which an editor put there. Its pieces are in the look's records of the character's
# entry (the look writer's FIVE: 3db5f65a, 2750d0b2, 13cbed55, a714bf1a and 9d26590d, the outfit worn); the game only saves them
# again. The Outfit editor takes every record of the save as the game's own proof (outfiteditor._Evidence). So a whole copy
# of what she wore (12 pieces on the owner's save: she owned none and none is in the catalogue) passed every check as a whole
# outfit of the game, and with one piece less the rest were unowned_garment. Save Garage's notes say a Lucia outfit with
# costume pieces she did not own was hidden on a PS5. So, for a character who has such a look on (the rule money.patch
# refuses saved outfits by: its look_on), the pieces of the look in a place written with clothes are judged again on the
# save without them. A piece of the look: in those records, a kit that only a look puts on (_oe_look_kits: the looks' own
# data) and that she does not own and cannot own (OE's ownable). A piece the save does not prove then is look_garment,
# which the place's OE_ALLOW (the page's "Allow", Trial) lets in as it lets in any costume piece, or the refusal it gets
# without them when OE_ALLOW cannot lift that one (not_compatible, hides_outfit, garment_dropped, unknown_state ...). Her
# own clothes in those records stay proof, costume pieces too: the game writes the outfit worn itself (a save here has
# another look's face with her own clothes on, and the way she wears her necklace is in that record alone; a test save
# with a look on without its clothes wears three costume pieces of her own there, one of them a piece the PS5 drops). A
# character without such a look, and a build without the modules that read looks (no rows from money.playas_items and
# npc_look_items), are checked exactly as before.
_OE_LOOKS_ON = {}                        # save bytes -> _oe_looks_on's answer, the last few (the page checks one save often)


def _oe_looks_on(b):
    """frozenset of the characters (0 Lucia, 1 Jason) of save b that have another character's look on, by money.patch's
    own rule (look_on: a look row that says 1, or a look that is not the own one; 'mixed' counts). Empty without those rows."""
    memo = isinstance(b, bytes)
    hit = _OE_LOOKS_ON.get(b) if memo else None
    if hit is not None:
        return hit
    rows = money.playas_items(b) + money.npc_look_items(b)
    on = frozenset(x['inv'] for x in rows if x.get('kind') == 'playas' and x.get('value') == 1
                   or x.get('kind') == 'characters' and x.get('now') not in (None, 'own'))
    if memo:
        if len(_OE_LOOKS_ON) >= 4:
            _OE_LOOKS_ON.clear()
        _OE_LOOKS_ON[b] = on
    return on


def _oe_look_records():
    """The records a look is written into (the look writer's FIVE), ints."""
    try:
        import characters
        return frozenset(characters.FIVE)
    except ImportError:                  # the rows came from the older module alone: the same five records
        import play_as
        return frozenset((play_as.BASE, play_as.LOOK2, play_as.BOTH, play_as.LOOK3, play_as.MAIN))


_OE_LOOK_KITS = {}


def _oe_look_kits(who):
    """The kits that only another character's look puts on character who ('lucia' | 'jason'), ints: the face, hair and
    body kits the look writer counts as a look's (its _MARKS: not the start look's, not what a barber or a salon
    sells) and every look's clothes (Save Garage's looks: their outfit and worn record; the older module's: its three
    records), less the start look's kits. None when those modules are not there as known: then every kit of the look's
    records that she cannot own counts (the stricter rule)."""
    if who not in _OE_LOOK_KITS:
        try:
            import characters
            import play_as_looks
            from sgx import charlooks as CL
            inv = characters.WHO.index(who)
            start = {k for g in CL.GROUPS for k in CL.OWN_LOOK[who][g]}
            kits = {int(x, 16) for x in characters._MARKS[inv]}
            for p in CL.PRESETS.values():
                if p['who'] == who and p['id'] != 'own':
                    kits |= {int(k, 16) for part in ('outfit', 'worn') for k, _ in p.get(part, ()) if k not in start}
            for x in play_as_looks.LOOKS:
                if x['who'] == inv:
                    kits |= {k for part in ('base', 'both', 'worn') for k in x[part] if '%08x' % k not in start}
            _OE_LOOK_KITS[who] = frozenset(kits)
        except Exception:                # noqa: BLE001 - missing, or not laid out as known: the stricter rule
            _OE_LOOK_KITS[who] = None
    return _OE_LOOK_KITS[who]


def _oe_without(OE, t, who, recs, drop):
    """The PlayerAppearance text t without the garments `drop` in the records `recs` of character who's entry, for the
    Outfit editor's evidence (it reads the text parsed, so it is parsed and written again; nothing is written to a save)."""
    doc = json.loads(t)
    for r in OE._entry(doc, who)[OE.O.K_OUTFITS]:
        if int(r['$key'], 16) in recs:
            r[OE.equip.K_KITS] = [k for k in r[OE.equip.K_KITS] if int(k[OE.equip.K_KIT]['$data'], 16) not in drop]
    return json.dumps(doc, separators=(',', ':'))


def _oe_look(OE, b, plan, allowed):
    """LOOK RECORDS (above) for _oe_guard's plan (OE._norm's reading of the edit) and `allowed` (OE._allowed: the places
    with OE_ALLOW): raises the first refusal, as _oe_guard does (its code, the piece and its name, the place). Reads
    nothing unless a place gets clothes for a character, and judges again only the look's pieces, of a character with a
    look on. A save whose outfits it cannot read is left to OE's own refusal."""
    dressed = [who for who, (slots, _ack, _unt) in plan.items() if any(kits for kits, _label, _flag in slots.values())]
    if not dressed:
        return
    on = _oe_looks_on(b)
    who_on = [who for who in dressed if OE.WHO.index(who) in on]
    if not who_on:
        return
    from sgx import featurelib, money as sgmoney
    recs = _oe_look_records()

    def fine(codes):                     # written as it is: no code, or only those the place's switch lets in
        return all(c in OE.ALLOWED_CODES for c in codes)
    for who in who_on:
        slots, _ack, unt = plan[who]
        try:
            s = featurelib.Save(b)
            t, inv = s.text(OE.SEC), s.text(sgmoney.SEC_INV)
            ev = OE._Evidence(t, inv, who)                   # the proof OE.check and OE.apply take
            only = _oe_look_kits(who)
            look = {g for si, (kits, _label, _flag) in ev.recs.items() if si in recs for g, _ in kits
                    if not ev.ownable(g) and (only is None or g in only)}
            new = {g for kits, _label, _flag in slots.values() for g, _ in kits}
            if not look & new:
                continue                                     # no piece of the look in these places: as before
            bare = OE._Evidence(_oe_without(OE, t, who, recs, look), inv, who)   # the same without the look's pieces
        except (sgmoney.SaveError, KeyError, ValueError, TypeError, StopIteration, IndexError):
            return                                           # OE.check refuses this layout itself
        for si, (kits, _label, _flag) in slots.items():
            if not look & {g for g, _ in kits}:
                continue
            mine = si in allowed.get(who, ())
            whole, whole0 = OE._whole(ev, si, kits), OE._whole(bare, si, kits)
            for g, st in kits:
                if g not in look:
                    continue                                 # her own clothes: judged by OE as before
                alone = bare.garment(g, st, mine, g in whole0, unt)
                if fine(alone):
                    continue                                 # the save proves it without the look too
                lift = alone if mine else bare.garment(g, st, True, g in whole0, unt)
                if fine(lift):
                    code = 'look_garment'                    # the place's switch lets it in (Trial)
                elif fine(ev.garment(g, st, mine, g in whole, unt)):
                    code = next(c for c in lift if c not in OE.ALLOWED_CODES)   # only the look proved it
                else:
                    continue                                 # refused with the look too: OE.check says why, as before
                try:
                    x = ev.component(g, st)
                    name = x.get('label') or x.get('name')
                except Exception:                # noqa: BLE001 - a name for the message only
                    name = None
                e = featurelib.FeatureError(code, '%08x%s' % (g & 0xffffffff, ' (%s)' % name if isinstance(name, str) and name else ''))
                e.part, e.field = 'outfitEditor', '%s:%08x' % (who, si)
                raise e


def _oe_places(b):
    """{character (0 Lucia, 1 Jason): {outfit place: whether it holds an outfit}} of the 11 places of the save b, or {} when
    its outfits can not be read (OE.apply refuses a layout it can not read itself). A place holds an outfit unless it holds
    the game's empty record or a leftover (neon_outfits._vacant, Save Garage's outfits._vacant): an empty record named
    "Outfit" counts, as in Save Garage and on the page's list (the game writes it for an outfit the player saved with nothing
    on, and lists it)."""
    N = neon_outfits
    if N is None:
        return {}
    try:
        ents, secs, *_ = money._load(b)
        E = N._outfit_entries(secs[money._sec(ents, N.SEC_LOOKS)])
    except (money.SaveError, KeyError, IndexError, TypeError, ValueError, AttributeError):
        return {}
    return {n: {x['key']: not N._vacant(x) for x in e['slots'] if x['key'] in N.LABEL_SLOTS} for n, e in E.items()}


def _oe_ten(before, out):
    """2026-12-11 (Trial; the owner: "when I go in game, I have to see them"; Save Garage 1.57.0's rule, by NotHGM): raises
    list_full (a SaveError, as OE's refusals) when, on the Prepare's result `out`, a character's 11 outfit places hold more
    than LIST_LIMIT outfits and more than on `before`, the save as the Prepare got it: the game lists 10 a character, the
    hidden place counts, a save that holds more already keeps them (never more than before). The places are counted as the
    page counts them (_oe_places). The refusal names the first place that holds an outfit now and did not before."""
    from sgx import featurelib
    N = neon_outfits
    was, now = _oe_places(before), _oe_places(out)
    for n in sorted(now):
        after, had = now[n], was.get(n)
        if had is None or sum(after.values()) <= max(N.LIST_LIMIT, sum(had.values())):
            continue
        e = featurelib.FeatureError('list_full')
        k = next((k for k in N.LABEL_ORDER if after.get(k) and not had.get(k)), None)
        e.part, e.field = 'outfitEditor', ('%s:%08x' % (_oe()[0].WHO[n], k)) if k is not None else ''
        raise e


def _oe():
    from sgx import outfiteditor, savedit
    return outfiteditor, savedit.SaveError


def _oe_fail(e):
    """outfit_refused for a refusal of the Outfit editor: its code in the brackets, early (the page finds it there and says
    it in the user's language, ui/app.js errorText; a job's detail is cut at 300 characters), then the piece and OE_SAY's
    sentence: 'Outfit editor (outfit lucia:a1205245, hidden_place): the game never lists ...'."""
    code = str(e) or 'bad_request'
    where = getattr(e, 'field', '') or ''
    detail = getattr(e, 'detail', None)
    what = OE_SAY.get(code, code)
    piece = (' Piece %s' % detail) if isinstance(detail, str) and detail else ''
    head = ', '.join(x for x in (('outfit %s' % where) if where else '', code) if x)
    return Fail('outfit_refused', 'Outfit editor (%s):%s %s.' % (head, piece, what))


def outfit_editor_read(slot_file):
    """/api/outfit_editor: both characters' 11 saved-outfit slots, what they wear and own (read only)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    OE, SE = _oe()
    try:
        b = _slot_bytes(slot)
        r = OE.read(b)
        return _oe_pieces(OE, b, r)
    except SE as e:
        raise _oe_fail(e)


def _oe_pieces(OE, b, r):
    """The page's piece list: each character's wardrobe clothes (owned) as Save Garage shows a garment (name, wardrobe
    place, category), with the way of wearing it the editor would write (seen in this save or a PS5, else its model's,
    else Save Garage's guess) and 'untested' when nothing shows that way (the editor refuses those: left out of the list).
    The bulky evidence lists the page doesn't use are dropped."""
    from sgx import featurelib, money as sgmoney
    s = featurelib.Save(b)
    try:
        t, inv = s.text(OE.SEC), s.text(sgmoney.SEC_INV)
    except Exception:                    # noqa: BLE001 - no pieces list; read() already says what is wrong
        t = inv = None
    for c in r.get('characters', []):
        shown, model, guess, unt = c.get('shown') or {}, c.get('modelStates') or {}, c.get('guessStates') or {}, set(c.get('untested') or [])
        pieces = []
        if t is not None and c.get('owned'):
            try:
                ev = OE._Evidence(t, inv, c['key'])
                for g in c['owned']:
                    if g in unt:
                        continue
                    st = (shown.get(g) or [None])[0] or model.get(g) or guess.get(g) or '44e21c90'
                    x = ev.component(int(g, 16), int(st, 16))
                    if (x.get('label') or x.get('name')) and x.get('catalog') != 'other':   # never the other body's clothes
                        pieces.append(x)
            except (KeyError, ValueError, TypeError, StopIteration, IndexError):
                pieces = []
        c['pieces'] = sorted(pieces, key=lambda x: (x.get('cat') or '~', x.get('label') or x.get('name') or ''))
        for k in ('shown', 'modelStates', 'guessStates', 'untested', 'wholeOutfits'):
            c.pop(k, None)
    return r


def outfit_editor_check(slot_file, oe, soft=False):
    """/api/outfit_editor_check: {'problems': {who: {slot: [codes]}}} for an edit, nothing written; a refusal is
    outfit_refused. soft (2026-12-11): a refusal is an answer, {'problems': {}, 'refused': {code, piece, who, slot, text}}
    (piece: 8 hex or None, the one to take off; text: the sentence outfit_refused gives), so the page can say it in the
    user's language; 'refused' is None when the check passes."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    OE, SE = _oe()
    b = _slot_bytes(slot)
    try:
        _oe_guard(OE, b, oe)
        r = {'problems': OE.check(b, oe)}
    except SE as e:
        if not soft:
            raise _oe_fail(e)
        return {'problems': {}, 'refused': _oe_refused(OE, b, oe, e)}
    return dict(r, refused=None) if soft else r


def _oe_refused(OE, b, oe, e):
    """A refusal of the Outfit editor as data (outfit_editor_check's soft)."""
    import lookcodes
    who, _, si = (getattr(e, 'field', None) or '').partition(':')
    m = re.match(r'[0-9a-f]{8}\b', str(getattr(e, 'detail', None) or '')) if who else None
    piece = m.group(0) if m else None
    if who and str(e) == 'slot_clash':           # OE names no piece for two at one wardrobe place: the later one
        piece = lookcodes.clash(b, who, OE._norm(oe)[who][0][int(si, 16)][0])
    return {'code': str(e) or 'bad_request', 'piece': piece, 'who': who or None, 'slot': si or None, 'text': _oe_fail(e).detail}


# 2026-12-10 Outfit studio (Trial; the owner: "like a dummy of Lucia and Jason ... mix and match items ... save the outfit as
# preset"): one read-only call with the picker's places, the character's garments by model with the state the Outfit
# editor would write, and the ready-made looks (engine/outfit_studio.py). Saving goes through the Outfit editor (its check
# and Prepare's 'outfitEditor'): nothing here writes.
def outfit_studio_read(slot_file, who):
    """/api/outfit_studio: the Outfit studio's data for one character (who 0 Lucia, 1 Jason) of the save (read only)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    if type(who) is not int or who not in (0, 1):
        raise Fail('bad_request', 'Pick Lucia or Jason.')
    import outfit_builder                # outfit_studio.studio and, 2026-12-11, the new Outfit editor's keys (read only)
    OE, SE = _oe()
    try:
        return outfit_builder.studio(_slot_bytes(slot), who)
    except SE as e:
        raise _oe_fail(e)


def _oe_write(data, oe, before=None):
    """(new bytes, the editor's log) for the Prepare's 'outfitEditor', nothing logged yet; a refusal raises its Fail.
    before (2026-12-11): the save as the Prepare got it, when this write is the Prepare's last: its result is held to the
    10 outfits (_oe_ten). None: not counted (a write the list still comes after, or a test of the write alone)."""
    OE, SE = _oe()
    try:
        _oe_guard(OE, data, oe)
        out, olog = OE.apply(data, oe)
        if before is not None:
            _oe_ten(before, out)
        return out, olog
    except SE as e:
        raise _oe_fail(e)


def _oe_say(olog):
    """Logs each outfit slot the editor wrote; returns how many."""
    n = 0
    for x in olog:
        if isinstance(x, dict) and x.get('what') == 'outfits':
            n += 1
            log('Outfit editor (Trial, Save Garage by NotHGM): %s, %s piece(s)%s' % (
                x.get('label'), x.get('garments'), ', costume pieces allowed' if 'unwritten_garment' in (x.get('unverified') or ()) else ''))
    return n


def _oe_apply(data, oe, before=None):
    """(new bytes, number of outfit slots changed) for the Prepare's 'outfitEditor'; logs each slot. before: _oe_write's."""
    if not oe:
        return data, 0
    out, olog = _oe_write(data, oe, before)
    return out, _oe_say(olog)


def _list_then_editor(first, todo, oe, mp):
    """(bytes, log, editor slots, todo): the other changes (patch_save, the list's among them), then the Outfit editor's
    slots, the order since 0.7.6. The editor's write is the last: its result is held to the 10 outfits against `first`."""
    try:
        data, plog = patch_save(first, todo, mp) if todo else (first, [])
    except money.SaveError as e:
        raise Fail(APP_CODES.get(str(e), 'save_' + str(e)), getattr(e, 'detail', '') or '')
    data, n = _oe_apply(data, oe, first)
    return data, plog, n, todo


def _list_and_editor(first, todo, oe, mp):
    """_list_then_editor; when that is refused, _editor_first, and when that does not work either, the first refusal.
    So an edit that was written before is written exactly as before."""
    try:
        return _list_then_editor(first, todo, oe, mp)
    except Fail as e:
        alt = _editor_first(first, todo, oe, mp) if todo and oe else None
        if alt is None:
            raise e
        return alt


# 2026-12-11 (fourth review of the Outfits work). The Outfit editor's proof that a character may wear a piece is the save it
# is given (outfiteditor._whole: a copy of a whole outfit of the save passes). Written after the list ('named'), a copy lost
# that proof when the list replaced the outfit it came from: Copy to, Empty, then an outfit of the list into the emptied
# place (unowned_garment, 6 of 25 such moves on the test saves). And a place emptied in Create made no room for the list,
# which counts it until the editor has run: the hidden place emptied to make room (no_outfit_slot, 40 of 40). So, when
# the old order is refused: the editor's places the list does not write go first, on the save as downloaded; then the
# list, with its count of now (value and newValue moved by the same number) and every pick in the place it would have
# taken on the save as downloaded (neon_outfits._put_named's order), so nothing lands anywhere else than the page showed;
# then the list's own places (its clears and the places its picks go to: an outfit of the list changed in Create needs
# the clothes the list gives). A place emptied in Create stays for after the list when a place written after it uses one
# of its pieces (its outfit is their proof). Not used (None): no list change, no editor place outside it, a save the
# page did not see (its count), another row of the Prepare that the editor moved (a garment it gave), or any refusal.
def _editor_first(raw, todo, oe, mp):
    """(bytes, log, editor slots, todo) in the order above, or None, also for a request it cannot read (the old
    refusal is what the page gets). todo is the page's own: the History shows the list's numbers as the old order does."""
    try:
        return _editor_first_try(raw, todo, oe, mp)
    except Exception:                    # noqa: BLE001 (any doubt: the old order's refusal)
        return None


def _editor_first_try(raw, todo, oe, mp):
    if neon_outfits is None or not isinstance(oe, dict):
        return None
    N = neon_outfits
    named = [c for c in todo if isinstance(c, dict) and c.get('src') == 'named']
    if not named:
        return None
    OE, SE = _oe()
    from sgx import equip
    try:
        ents, secs, *_ = money._load(raw)
        E = N._outfit_entries(secs[money._sec(ents, N.SEC_LOOKS)])
    except (money.SaveError, KeyError, IndexError, TypeError, ValueError, AttributeError):
        return None
    goes, places = {}, {}                # who -> the list's places; id(change) -> where each of its picks goes
    for c in named:
        n = c.get('inv')
        e = E.get(n) if n in (0, 1) else None
        pick, clear, place = c.get('pick') or [], c.get('clear') or [], c.get('place') or []
        if e is None or OE.WHO[n] in goes or type(c.get('value')) is not int or type(c.get('newValue')) is not int \
                or not all(isinstance(v, list) for v in (pick, clear, place)):
            return None
        try:
            by_key = {x['key']: x for x in e['slots']}
            clears = [N._key_of(x) for x in clear]
            at = {x[0]: N._key_of(x[1]) for x in place}
            if len(at) != len(place) or any(i not in pick for i in at):
                return None              # a place for an outfit not picked, or twice: refused as always
            free = [k for k in N.LABEL_ORDER if k != N.HIDDEN_SLOT and (k in clears or N._vacant(by_key[k]))
                    and k not in at.values()]
        except (money.SaveError, KeyError, IndexError, TypeError):
            return None
        auto = [i for i in pick if i not in at]
        if len(auto) > len(free):
            return None
        at.update(zip(auto, free))
        goes[OE.WHO[n]] = set(clears) | set(at.values())
        places[id(c)] = [[i, '%08x' % at[i]] for i in pick]
    pre, post = {}, {}
    for who, c in oe.items():
        if not isinstance(c, dict) or not isinstance(c.get('slots'), dict):
            return None
        mine, a, b = goes.get(who), {}, {}
        for sk, x in c['slots'].items():
            si = equip.parse_hash(sk) if isinstance(sk, str) else None
            if si is None:
                return None
            (a if mine is not None and si not in mine else b)[sk] = x
        if a:
            pre[who] = dict(c, slots=a)
        if b:
            post[who] = dict(c, slots=b)
    for who, c in list(pre.items()):     # an emptied place whose pieces a later place uses: after the list too
        used = {g & 0xffffffff for x in ((post.get(who) or {}).get('slots') or {}).values() if isinstance(x, dict)
                for k in (x.get('kits') or []) if isinstance(k, (list, tuple)) and k and isinstance(k[0], str)
                for g in [equip.parse_hash(k[0])] if g is not None}
        if not used:
            continue
        by_key = {x['key']: x for x in E[OE.WHO.index(who)]['slots']}
        for sk, x in list(c['slots'].items()):
            k = by_key.get(equip.parse_hash(sk))
            if (x is None or (isinstance(x, dict) and not x.get('kits'))) and k is not None \
                    and {g & 0xffffffff for g, _ in k['kits']} & used:
                post[who]['slots'][sk] = c['slots'].pop(sk)
        if not c['slots']:
            del pre[who]
    if not pre:
        return None
    key = lambda x: (x.get('src', 'inv'), x.get('inv'), x.get('idx'))
    pol = mp if mp and _patch_policy(todo, mp) else None
    try:
        was = {key(x): x for x in money.scan(raw, pol)['items']}
        if any((was.get(key(c)) or {}).get('value') != c['value'] for c in named):
            return None                  # the page saw another save: refused as always
        d0, log0 = _oe_write(raw, pre)                   # not counted yet: the list and the rest come after it
        now = {key(x): x for x in money.scan(d0, pol)['items']}
        out = []
        for c in todo:
            k = key(c) if isinstance(c, dict) else None
            if id(c) in places and k in now:
                d = now[k]['value'] - was[k]['value']
                out.append(dict(c, value=c['value'] + d, newValue=c['newValue'] + d, place=places[id(c)]))
            elif k is not None and k in was and (k not in now or now[k]['value'] != was[k]['value']):
                return None
            else:
                out.append(c)
        d1, plog = patch_save(d0, out, mp)
        d2, log1 = _oe_write(d1, post, raw) if post else (d1, [])
        if not post:
            _oe_ten(raw, d2)                             # the result, held to the 10 outfits as in the old order
    except (Fail, money.SaveError):
        return None
    log('Outfit editor (Trial): its places that the list does not write went first (a copy keeps the outfit it '
        'comes from as its proof, an emptied place makes room)')
    return d2, plog, _oe_say(log0) + _oe_say(log1), todo


def _take_place(new, live, tries=30):
    """The folder `new` (mod\\.new\\<folder>: what the transfer library holds now) takes the place of the prepared folder
    `live`. True when `live` holds the new files afterwards. It never fails the Prepare, which has worked already. While
    a reader holds the old file open, Windows refuses to rename its folder: that is tried for 3 s, then the new files are
    copied over the old ones, which works while a reader holds them. The old folder is set aside under a name of its
    own (one that could not be deleted last time is never in the way), and it goes back when the new one cannot move
    in, so the prepared folder is never missing or half built (third review). The game file itself is safe either way:
    _import_slot keeps it beside the note until this returns True (_doctor_src)."""
    aside = new.parent / ('old-%d-%d' % (os.getpid(), time.time_ns()))
    why, done = None, False
    for left in range(tries - 1, -1, -1):
        try:
            if live.exists():
                live.rename(aside)
            try:
                new.rename(live)
            except OSError:                                # a program holds a file of the new folder: the old one goes back
                if aside.exists() and not live.exists():
                    aside.rename(live)
                raise
            done = True
            break
        except OSError as e:                               # a reader (Inspect save, Save Doctor) holds the old file open
            why = e
            if left:
                time.sleep(0.1)
    if not done:
        try:
            for top, _ds, fs in os.walk(new):
                to = live / Path(top).relative_to(new)
                to.mkdir(parents=True, exist_ok=True)
                for f in fs:
                    shutil.copyfile(Path(top) / f, to / f)
            done = True
        except OSError as e:
            log('the prepared folder on this PC could not take the new files (%s, then %s). Upload sends the new save; '
                'Save Doctor and Inspect save read it from the copy kept beside it.' % (type(why).__name__, type(e).__name__))
    shutil.rmtree(new.parent, ignore_errors=True)          # the folder before it, and what is left of an older try
    return done


def _import_slot(slot, data, changes, label=None, list_param=None):
    """Write `data` as the slot's game file into a copy of the slot's own folder (its sce_sys stays), encrypt it for the
    slot's own account, and import it into the transfer library for Upload."""
    sess = Path(STATE['session'])
    # 2026-12-11 review (a refused Prepare left half a state): the new file is built beside the prepared one, in
    # mod\.new\<folder>, and takes its place only after GarlicSaves encrypted it and the transfer library took it. Before,
    # the prepared folder and the saved-at time were replaced first: when the encrypt was refused (no network, "slow
    # down"), Upload still sent the Prepare before it, but Inspect save and Save Doctor read the refused file, and a
    # Save Doctor fix built on it. Now a Prepare that fails leaves the file, its time and the change list as they were.
    live = sess / 'mod' / Path(slot['dir']).name          # the prepared folder: what Inspect save and Save Doctor read
    mod = sess / 'mod' / '.new' / live.name               # the one this call builds (same folder name: the zip's paths)
    note = sess / 'mod' / (slot['file'] + '.json')        # 0.8.8: what the library holds for this slot (safe_backup asks)
    shutil.rmtree(mod.parent, ignore_errors=True)
    shutil.copytree(slot['dir'], mod)
    # 0.6.0 Trial (the owner: "which one is the one I just updated?"): the save's own saved-at time becomes now, so the
    # edited save looks just saved; the page shows that time and where to open it in the game (Upload step)
    data, edited_at = money.stamp_saved(data, time.time())
    (mod / slot['inner']).write_bytes(data)
    # After a Save Swap the slot's label (the name in the game's Load menu) takes the name of the save swapped in, so the
    # menu shows the game that is really inside. A save without a name (a bare SARC file) keeps the slot's own label.
    came = (slot.get('swappedFrom') or {}) if slot.get('base') else {}
    label = label or came.get('subtitle')
    if list_param is None and came.get('listParam'):
        list_param = bytes.fromhex(came['listParam'])
    sfo = mod / 'sce_sys' / 'param.sfo'
    if label and sfo.is_file() and sfo_set_text(sfo, 'SUBTITLE', label):
        log('save name on the PS5: %s' % label)
    # The game's own Load menu reads SAVEDATA_LIST_PARAM (mission + completion), not SUBTITLE: take it from the save swapped in.
    if list_param and sfo.is_file() and sfo_set_raw(sfo, 'SAVEDATA_LIST_PARAM', list_param):
        log('Load menu entry taken from the save swapped in (%s)' % list_param.hex())
    # 2026-12-14 Xbox (VODKA) save (Trial): no GarlicSaves and no transfer library. Write to Xbox packs the prepared file
    # with the game's own code (job_xbox_write); the Load menu keeps the save's own name and time, as on a PS5.
    z = None if _xbox_slot(slot) else sess / 'mod' / (slot['file'] + '.zip')
    if z is not None:
        with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for root, ds, fs in os.walk(mod):
                ds.sort()
                for f in sorted(fs):
                    fp = Path(root) / f
                    zf.write(fp, fp.relative_to(mod.parent).as_posix())
    try:
        if z is not None:
            stage('encrypting')
            enc = sess / 'enc'; enc.mkdir(exist_ok=True)
            out = G.encrypt(str(z), slot['account'], str(enc / slot['file']), on_status=lambda s: log('encrypt: ' + s))
            stage('importing')
            run_tool(['poc.dt_local_saves', 'import', str(sess / 'lib'), str(STATE['entryId']), slot['file'], out])
    except BaseException:
        shutil.rmtree(mod.parent, ignore_errors=True)      # refused: the last prepared file stays the one the page reads
        raise
    # 2026-12-11 second review: the library holds the new save from here on and Upload sends it, so nothing below may fail
    # the Prepare (a folder that could not change places left the page saying "failed" while Upload sent the new save).
    # The game file and the note come first: if the engine ends before the folders changed places, or they cannot, the
    # note still names what the library holds (safe_backup then leaves the older prepared file out, the page shows the
    # right saved-at time) and Save Doctor, Inspect save and the weapon-variants fix read the kept file (_doctor_src).
    side = sess / 'mod' / (slot['file'] + '.dat')
    try:
        side.write_bytes(data)
    except OSError:
        pass
    try:
        note.write_text(json.dumps({'sha': hashlib.sha256(data).hexdigest(), 'editedAt': edited_at, 'kinds': sorted({str(c.get('kind')) for c in changes or [] if isinstance(c, dict)})}), 'utf-8')
    except OSError:
        pass
    try:
        if _take_place(mod, live):
            side.unlink(missing_ok=True)                   # the prepared folder holds it now
    except Exception as e:                                 # whatever happens here, the Prepare stands
        log('the prepared folder on this PC could not take the new files (%s)' % type(e).__name__)
    with LOCK:
        slot['editedAt'] = edited_at
        slot['modified'] = True; slot['changes'] = changes
        STATE['readyToUpload'] = True
    stage('ready_to_upload')


# Save Swap (2026-11-29, as GarlicSaves' Save Swap does it): put another save's game data into this user's save. The target
# keeps its own sce_sys (param.sfo with its account ID, title id and region, and its keys); only the game file is replaced
# (memory.dat and SARCnnnn hold the same JSAV format), then it is encrypted for the target's account like any edit, so
# Upload sends it to this user and Restore can put the old one back. Sources: every decrypted GTA VI save on this PC, from
# any PS5 user: the sessions' dec folders and the dated copies in Documents\GTA VI Saves.
_SWAP_INFO = {}


def swap_info(f):
    """(completion %, the game's own save time in Unix seconds) of a decrypted save, read from its stats and spawn sections
    only, cached by file, size and time; None for a value the save does not have."""
    st = f.stat()
    key = (str(f), st.st_size, int(st.st_mtime))
    if key not in _SWAP_INFO:
        progress = saved = None
        try:
            ents, secs, *_ = money._load(f.read_bytes())
            try:                                  # the checklist's overall figure: totalprogressmade, no qualifier, story owner
                root = json.loads(secs[money._sec(ents, money.SEC_STAT)])[money.CODE][money._sk(money.SEC_STAT)]
                tb, tq, to = ([h & 0xffffffff for h in money._data(root.get(k))] for k in (money.T_BASE, money.T_QUAL, money.T_OWNER))
                cols = [money._data(root[money.G_FLOAT].get(k)) for k in (money.K_ST_BASE, money.K_ST_QUAL, money.K_ST_OWNER, money.K_ST_VAL)]
                progress = next((round(min(float(v), 100.0), 1) for b, q, o, v in zip(*cols)
                                 if tb[b] == money.TOTAL_PROGRESS and tq[q] == 0 and to[o] == money.STORY and isinstance(v, (int, float))), None)
            except (money.SaveError, KeyError, IndexError, TypeError, ValueError, AttributeError):
                pass
            try:
                j = json.loads(secs[money._sec(ents, money.SEC_SPAWN)])
                for k in money.SPAWN_TIME:
                    j = j[k]
                saved = j if isinstance(j, int) and j > 1000000000 else None
            except (money.SaveError, KeyError, IndexError, TypeError, ValueError):
                pass
        except (OSError, ValueError, IndexError, struct.error, money.SaveError):     # IndexError: a JSAV file with no sections
            pass
        _SWAP_INFO[key] = (progress, saved)
    return _SWAP_INFO[key]


# 2026-12-12 (the owner: "the game save and in tool should show the same timing! and recent saves etc"): the time the game's
# Load menu shows for a save (menuSaved). The game reads it from the ASAV header in the save folder's chives.dat: b'SLAYER1\0',
# then from offset 12 blocks of u32 name length, the name, u64 size and that many bytes; the block whose bytes start with
# ASAV is the header: +0x20 the save time (UTC Unix seconds), +0x28 the title, +0x128 the slot name, +0x150 the autosave
# flag, +0x158 the %. The editor never changes chives.dat and Upload sends it back as it was, so the game keeps listing an
# edited save under its old time. Not swap_info's save time (gameSaved, the JSAV spawn time): Prepare sets that one to "now"
# (money.stamp_saved). No readable chives.dat: the PS5's own save time in sce_sys\param.sfo, PARAMS +0x68 (sgx/savetimes.py;
# the same second for a save made by hand, a few seconds later for the Autosave).
# The title there is the name the game's Load menu lists (menuTitle, review 2026-12-12): param.sfo's SUBTITLE can be another
# one (the owner's SARC0005: SUBTITLE "Das Ende des Weges", the header and his Load menu "The End of the Road").
MENU_EARLIEST, MENU_LATEST = 1577836800, 4102444800      # 2020-01-01 and 2100-01-01 UTC: anything else is no save time
MENU_HEAD = 1 << 16                                     # chives.dat is read this far first (the header sits at byte 32 or 34)
MENU_MAX = 8 << 20                                      # and never further than this (real ones: 0.85 to 2.1 MB)
_MENU_TIME = {}


def _asav_time(b):
    """(the save time in the ASAV header of chives.dat's first len(b) bytes or None, the title there or None; True when the
    header may lie, or end, past them)."""
    if b[:8] != b'SLAYER1\0':
        return None, None, False
    at = 12
    while True:                                         # every block moves `at` on by 12 bytes at least: the walk ends
        if at + 4 > len(b):
            return None, None, True
        at += 4 + struct.unpack_from('<I', b, at)[0]    # the block's name
        if at + 8 > len(b):
            return None, None, True
        size = struct.unpack_from('<Q', b, at)[0]
        at += 8
        if at + 4 > len(b):
            return None, None, True
        if b[at:at + 4] == b'ASAV':
            if size < 0x28:
                return None, None, False
            if at + min(size, 0x128) > len(b):          # the time, and the title when the block has room for it
                return None, None, True
            t = struct.unpack_from('<Q', b, at + 0x20)[0]
            if not MENU_EARLIEST <= t < MENU_LATEST:
                return None, None, False
            title = b[at + 0x28:at + 0x128].decode('utf-16-le', 'replace').split('\0', 1)[0].strip()[:80] if size >= 0x128 else ''
            return t, title or None, False
        at += size


def _menu_time(ch, sfo):
    t = title = None
    try:
        with open(ch, 'rb') as fh:
            b = fh.read(MENU_HEAD)
            t, title, more = _asav_time(b)
            if t is None and more and len(b) == MENU_HEAD:       # the header lies further in: read on, MENU_MAX in all
                t, title, _more = _asav_time(b + fh.read(MENU_MAX - MENU_HEAD))
    except (OSError, ValueError, struct.error):
        t = title = None
    if t is None:
        title = None
        try:
            p = sfo_fields(sfo).get('PARAMS')
            v = struct.unpack_from('<Q', p, 0x68)[0] if isinstance(p, bytes) and len(p) >= 0x70 else None
            t = v if v is not None and MENU_EARLIEST <= v < MENU_LATEST else None
        except Exception:                               # no param.sfo, or a damaged one
            t = None
    return t, title


def menu_info(folder):
    """(the save time the game's Load menu shows for a save folder, in UTC Unix seconds, the name it lists it with): the
    ASAV header of its chives.dat; with none there, the time in its sce_sys\\param.sfo (PARAMS +0x68) and no name; else
    (None, None). Read only, never raises; cached by the two files' path, size and time."""
    try:
        folder = Path(folder)
        ch, sfo = folder / 'chives.dat', folder / 'sce_sys' / 'param.sfo'

        def sig(p):
            try:
                st = p.stat()
                return st.st_size, st.st_mtime_ns
            except OSError:
                return None
        key = (str(folder), sig(ch), sig(sfo))
        if key not in _MENU_TIME:
            _MENU_TIME[key] = _menu_time(ch, sfo) if key[1] or key[2] else (None, None)
        return _MENU_TIME[key]
    except Exception:
        return None, None


def menu_time(folder):
    """The save time the game's Load menu shows for a save folder (menu_info), in UTC Unix seconds, or None."""
    return menu_info(folder)[0]


def _menu_saved(v):
    """`v` when it is a save time menu_time can give (kept in a backup's info.json), else None."""
    return v if isinstance(v, int) and not isinstance(v, bool) and MENU_EARLIEST <= v < MENU_LATEST else None


# The PS5's time zone (2026-12-12): the PS5 shows a save's time in its own time zone, and no save file holds it. The names of
# its captures (each download's lib\Transfer-Metadata\metadata.db, capture_info_tbl.path: .../YYYYMMDD_HHMMSS_xxxxxxxx.jxr)
# are in the PS5's own clock. A capture first listed in download k and not in the one before was made between the two, so
# the PS5's offset from UTC lies in [its name - download k - 15 min, its name - download k-1); a download's moment is its
# session folder's name read with this PC's own time rules (job_download names it with time.strftime). Every such capture of
# the newest TZ_SESSIONS downloads narrows the interval. The answer (review 2026-12-12: not the 15-minute step nearest the
# middle, which was off when two steps fit, UTC+3:45 for the owner once): this PC's own offset when it lies in the interval
# (most users have the PS5 and the PC in one zone), else the one zone in use (TZ_REAL) in it, else none.
# On the owner's PC (2026-12-12): the newest 40 downloads give [+3.75 h, +4.01 h), +240 minutes, as his PS5 shows.
TZ_SESSIONS, TZ_MARGIN, TZ_WIDEST, TZ_RECHECK = 40, 15 * 60, 2 * 3600, 20
TZ_REAL = frozenset([h * 60 for h in range(-12, 15)] + [-570, -210, -150, 210, 270, 330, 345, 390, 525, 570, 630, 765, 825])   # minutes
CAPTURE_RE = re.compile(r'(?:^|/)(\d{8})_(\d{6})_[0-9A-Fa-f]{8}\.')
SESSION_RE = re.compile(r'\d{8}-\d{6}')
_TZ = {}                    # str(console folder) -> {'key', 'guess', 'at'}
_TZ_CAPS = {}               # (str(metadata.db), size, mtime_ns) -> the capture times it lists (the PS5's clock read as UTC)
_TZ_BUSY = set()
_TZ_LOCK = threading.Lock()


def _tz_sessions(console_dir):
    """[(folder name, metadata.db, size, mtime_ns)] of the newest TZ_SESSIONS downloads that have a metadata.db, oldest first."""
    root = Path(console_dir) / 'sessions'
    try:
        names = sorted((n for n in os.listdir(root) if SESSION_RE.fullmatch(n)), reverse=True)
    except (OSError, ValueError):                       # ValueError: a name with a NUL in it
        return []
    out = []
    for n in names:
        db = root / n / 'lib' / 'Transfer-Metadata' / 'metadata.db'
        try:
            st = db.stat()
        except OSError:
            continue
        if st.st_size:
            out.append((n, db, st.st_size, st.st_mtime_ns))
            if len(out) >= TZ_SESSIONS:
                break
    return out[::-1]


def _tz_caps(db, size, mtime_ns):
    """The capture times a download's metadata.db lists (its names read as UTC), cached; None when it does not read. The
    database is opened read only (mode=ro): nothing is ever written next to it."""
    import calendar
    key = (str(db), size, mtime_ns)
    if key in _TZ_CAPS:
        return _TZ_CAPS[key]
    try:
        con = sqlite3.connect(Path(db).absolute().as_uri() + '?mode=ro', uri=True)
    except (sqlite3.Error, ValueError):
        return None
    try:
        out = set()
        for (p,) in con.execute('SELECT path FROM capture_info_tbl'):
            m = CAPTURE_RE.search(p) if isinstance(p, str) else None
            if m:
                try:
                    out.add(calendar.timegm(time.strptime(m.group(1) + m.group(2), '%Y%m%d%H%M%S')))
                except (ValueError, OverflowError):
                    pass
    except sqlite3.Error:                               # no capture table, or a download still writing it: not kept
        return None
    finally:
        con.close()
    _TZ_CAPS[key] = frozenset(out)
    return _TZ_CAPS[key]


def _tz_from(snaps):
    """ps5_tz_guess's answer for [(folder name, metadata.db, size, mtime_ns)], oldest first."""
    lo = hi = prev = seen = None
    for n, db, size, mt in snaps:
        try:
            d = time.mktime(time.strptime(n, '%Y%m%d-%H%M%S'))     # this PC's clock, with its own time zone rules
        except (ValueError, OverflowError):
            continue
        caps = _tz_caps(db, size, mt)
        if not caps:                                    # no list, or an empty one: this download tells nothing
            continue
        if seen is not None:
            for c in caps - seen:                       # made after download k-1 listed what was there, before download k did
                lo = c - d - TZ_MARGIN if lo is None else max(lo, c - d - TZ_MARGIN)
                hi = c - prev if hi is None else min(hi, c - prev)
            seen |= caps
        else:
            seen = set(caps)
        prev = d
    if lo is None or lo >= hi or hi - lo > TZ_WIDEST:
        return None
    pc = _pc_tz()
    if pc % 900 == 0 and lo <= pc < hi:                 # the PS5 can be on this PC's clock: then it is (the page's own default)
        return pc // 60
    fits = [m for m in sorted(TZ_REAL) if lo <= m * 60 < hi]
    return fits[0] if len(fits) == 1 else None          # two zones in use fit (UTC+5:30 and +5:45, UTC+0 and +1): no guess


def _pc_tz():
    """This PC's offset from UTC now, in seconds, by its own time zone rules."""
    import calendar
    now = int(time.time())
    return calendar.timegm(time.localtime(now)) - now


def ps5_tz_guess(console_dir):
    """The PS5's offset from UTC in minutes (a multiple of 15) as its captures tell it (see above), or None: no capture
    appeared between two downloads, or they disagree, or they leave more than 2 hours open, or two zones in use and this
    PC's is not one of them. Read only, never raises; cached by the newest downloads' folder names and their metadata.db's
    size and time, and this PC's offset."""
    try:
        snaps = _tz_sessions(console_dir)
        key = (_pc_tz(),) + tuple((n, size, mt) for n, _db, size, mt in snaps)
        got = _TZ.get(str(console_dir))
        guess = got['guess'] if got and got['key'] == key else _tz_from(snaps)
        _TZ[str(console_dir)] = {'key': key, 'guess': guess, 'at': time.monotonic()}
        if len(_TZ_CAPS) > 4 * TZ_SESSIONS:             # only the lists of the downloads in use stay
            live = {(str(db), size, mt) for _n, db, size, mt in snaps}
            for k in [k for k in list(_TZ_CAPS) if k not in live]:
                _TZ_CAPS.pop(k, None)
        return guess
    except Exception:
        return None


def tz_guess_view(host_id):
    """state.console.tzGuess: ps5_tz_guess of that PS5's folder, without the state call waiting for it. The answer comes from
    the cache; the check for new downloads runs in the background, at most every TZ_RECHECK seconds (None until the first;
    use_console starts one when a PS5 is chosen). Never raises: public_state calls it (a hostId that is no folder name: None)."""
    try:
        if not host_id:
            return None
        cdir = str(DATA / 'consoles' / host_id)
        got = _TZ.get(cdir)
        with _TZ_LOCK:
            start = (got is None or time.monotonic() - got['at'] > TZ_RECHECK) and cdir not in _TZ_BUSY
            if start:
                _TZ_BUSY.add(cdir)
        if start:
            def run():
                try:
                    ps5_tz_guess(cdir)
                finally:
                    with _TZ_LOCK:
                        _TZ_BUSY.discard(cdir)
            try:
                threading.Thread(target=run, daemon=True).start()
            except Exception:                           # no thread now (the editor is stopping): the next state call tries again
                with _TZ_LOCK:
                    _TZ_BUSY.discard(cdir)
        return got['guess'] if got else None
    except Exception:
        return None


def swap_sources(limit=None):
    """[{id, user, subtitle, file, where, saved, progress, gameSaved, menuSaved, path}] newest first, one per distinct save file."""
    cands = []
    sessions = (console_dir() / 'sessions') if STATE.get('console') else None      # 0.6.0: Claude Lab can list with no PS5 paired
    for sess in sorted(sessions.glob('*'), reverse=True) if sessions else []:
        try:
            acc = json.loads((sess / 'account.json').read_text('utf-8'))
        except (OSError, ValueError):
            acc = {}
        for d in sorted((sess / 'dec').glob('*')) if (sess / 'dec').is_dir() else []:
            for f in list(d.glob('memory.dat')) + sorted(d.glob('SARC*')):
                cands.append((f, d, str(acc.get('name') or acc.get('owner') or ''), sess.name))
    docs = documents_dir() / 'GTA VI Saves'
    for top in sorted(docs.glob('*'), reverse=True) if docs.is_dir() else []:
        for d in sorted(top.glob('*')):
            for f in list(d.glob('memory.dat')) + sorted(d.glob('SARC*')):
                cands.append((f, d, top.name.split(' - ', 1)[1] if ' - ' in top.name else '', top.name))
    for top in sorted(SWAP_LIB.glob('*'), reverse=True) if SWAP_LIB.is_dir() else []:     # saves taken from a folder (job_swap_folder)
        try:
            meta = json.loads((top / 'source.json').read_text('utf-8'))
            label = meta.get('label') or top.name
        except (OSError, ValueError, AttributeError):
            continue
        comm = meta.get('kind') == 'community'                # 2026-12-05: a save got from Community saves (job_comm_get)
        for d in sorted(top.glob('*')):
            for f in list(d.glob('memory.dat')) + sorted(d.glob('SARC*')):
                cands.append((f, d, ('Community: ' if comm else 'Friend: ' if meta.get('kind') == 'friend' else 'Folder: ') + str(label), top.name)
                             + ((str(meta.get('subtitle') or '')[:80],) if comm else ()))
    seen, out = set(), []
    for f, d, who, where, *more in cands:
        try:
            st = f.stat()
            if not f.is_file() or st.st_size < 1024:
                continue
            with open(f, 'rb') as fh:
                if fh.read(4) != b'JSAV':
                    continue
        except OSError:
            continue
        key = (st.st_size, int(st.st_mtime))     # a Documents copy keeps the size and time of the file it was copied from
        if key in seen:
            continue
        seen.add(key)
        try:
            sf = sfo_fields(d / 'sce_sys' / 'param.sfo')
        except Exception:
            sf = {}
        sub = sf.get('SUBTITLE', '') or (more[0] if more else '') or ''     # a community save has no sce_sys: its mission name came with it
        title = sf.get('TITLE_ID') if isinstance(sf.get('TITLE_ID'), str) else None     # its region (None: a bare file)
        progress, game_saved = swap_info(f)
        out.append({'id': hashlib.sha1(str(f).encode('utf-8')).hexdigest()[:16], 'user': who, 'subtitle': str(sub), 'file': f.name,
                    'where': where, 'saved': int(st.st_mtime), 'progress': progress, 'gameSaved': game_saved, 'path': str(f),
                    'title': title, 'region': REGIONS.get(title) if title else None,
                    'menuSaved': menu_time(d)})        # 2026-12-12: its folder's chives.dat or param.sfo; None for a bare file
    out.sort(key=lambda x: -x['saved'])
    return out if limit is None else out[:limit]


_SWAP_CARS = {}


def swap_cars(source_id):
    """{id, cars: [...]} (neon_vehicles.save_cars) of a Save Swap source, cached by file, size and time; cars is None when
    the save's car list does not read. Reads the decrypted file only, never writes."""
    src = next((s for s in swap_sources() if s['id'] == source_id), None)
    if not src:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    f = Path(src['path'])
    try:
        st = f.stat()
        key = (str(f), st.st_size, int(st.st_mtime))
        if key not in _SWAP_CARS:
            _SWAP_CARS[key] = neon_vehicles.save_cars(f.read_bytes())
        cars = _SWAP_CARS[key]
    except (OSError, ValueError, KeyError, IndexError, TypeError, struct.error, money.SaveError):
        cars = None
    try:
        if ('sum',) + key not in _SWAP_CARS:
            _SWAP_CARS[('sum',) + key] = save_summary(f.read_bytes())
        summary = _SWAP_CARS[('sum',) + key]
    except (OSError, ValueError, KeyError, IndexError, TypeError, struct.error, money.SaveError, NameError):
        summary = None
    return {'id': source_id, 'cars': cars, 'summary': summary}


# ---- Saved car looks (2026-12-07, Trial; neon_vehicles "Saved car looks"): a car's exact look from any save on this PC,
# kept in DATA/car_looks.json, then put on a new phone car or onto the same model the edited save already has.
CAR_LOOKS, CAR_LOOKS_MAX = DATA / 'car_looks.json', 200


def _looks_read():
    try:
        d = json.loads(CAR_LOOKS.read_text('utf-8'))
        return [x for x in d if isinstance(x, dict) and neon_vehicles.look_parts(x.get('parts')) is not None
                and isinstance(x.get('model'), str)] if isinstance(d, list) else []
    except (OSError, ValueError):
        return []


def _looks_write(looks):
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = CAR_LOOKS.with_name(CAR_LOOKS.name + '.tmp')
    tmp.write_text(json.dumps(looks, indent=1), 'utf-8')
    os.replace(tmp, CAR_LOOKS)


def car_looks():
    """/api/car_looks: the saved looks, newest first: [{id, model, name, n, from, added, parts}]."""
    offer = neon_vehicles.catalog_data()['offer']
    return {'looks': [x for x in _looks_read() if x['model'] in offer]}


def _look_flies(lk):
    """1.1.0: an aircraft's look with parts no build of that aircraft has is not kept (neon_vehicles.air_foreign: the game
    could not deliver it)."""
    m = neon_vehicles.catalog_data()['offer'].get(lk['id'])
    if m is not None and neon_vehicles.air_foreign(m['hash'], neon_vehicles.look_parts(lk['parts']) or ()):
        raise Fail('save_aircraft_parts', lk['name'])


def car_look_save(source_id, key, name=None):
    """/api/car_look_save {source, k[, name]}: keep the look of car k of a Save Swap source (read only)."""
    src = next((s for s in swap_sources() if s['id'] == str(source_id or '')), None)
    if not src:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    try:
        lk = neon_vehicles.car_look(Path(src['path']).read_bytes(), key)
    except (OSError, ValueError, KeyError, IndexError, TypeError, struct.error, money.SaveError):
        lk = None
    if not lk:
        raise Fail('bad_request', 'The look of this car cannot be copied.')
    _look_flies(lk)
    with LOCK:
        looks = _looks_read()
        same = next((x for x in looks if x['model'] == lk['id'] and x['parts'] == lk['parts']), None)
        if same:
            return {'look': same, 'had': True}
        label = str(name or '').strip()[:40] or lk['name']
        look = {'id': neon_vehicles.look_id(lk['id'], lk['parts']), 'model': lk['id'], 'name': label,
                'car': lk['name'], 'n': lk['n'], 'from': ('%s · %s' % (src.get('user') or '', src.get('subtitle') or '')).strip(' ·')[:80],
                'plate': lk.get('plate') or '', 'added': int(time.time()), 'parts': lk['parts']}
        _looks_write(([look] + looks)[:CAR_LOOKS_MAX])
    log('car look saved (Trial): %s (%d parts) from %s' % (look['car'], look['n'], look['from']))
    return {'look': look, 'had': False}


def car_look_import(text):
    """/api/car_look_import {text}: keep the look of the car in a XenoKing .xkcar file (Trial, 2026-12-08)."""
    lk = neon_vehicles.car_look_file(text)
    if not lk:
        raise Fail('bad_request', 'This car file cannot be read, or its car is not in this editor.')
    _look_flies(lk)
    with LOCK:
        looks = _looks_read()
        same = next((x for x in looks if x['model'] == lk['id'] and x['parts'] == lk['parts']), None)
        if same:
            return {'look': same, 'had': True}
        look = {'id': neon_vehicles.look_id(lk['id'], lk['parts']), 'model': lk['id'],
                'name': lk['label'] or lk['name'], 'car': lk['name'], 'n': lk['n'], 'from': 'car file via XenoKing',
                'plate': '', 'added': int(time.time()), 'parts': lk['parts']}
        _looks_write(([look] + looks)[:CAR_LOOKS_MAX])
    log('car look added from a car file (Trial): %s (%d parts)' % (look['car'], look['n']))
    return {'look': look, 'had': False}


def car_look_delete(look_id):
    with LOCK:
        looks = _looks_read()
        _looks_write([x for x in looks if x['id'] != look_id])
    return car_looks()


# ---- Share codes (0.8.9 Trial; the owner, 2026-12-10: "someone can share with others in our tool?"): Save Garage's SG1
# outfit codes and SGV1 vehicle codes (engine/sharecodes.py, Save Garage by NotHGM, GPL-3.0). Nothing here writes a save:
# a pasted outfit goes on through the Outfit editor (its checks and _oe_guard), a pasted car through the phone list.
# 2026-12-11: the short codes of Save Garage 1.57.0 (SG2, SGV2) read the same way; both code routes give one as 'short'.
def _share():
    import sharecodes
    from sgx import savedit
    return sharecodes, savedit.SaveError


def _share_fail(e):
    return Fail(str(e) or 'bad_request', str(getattr(e, 'detail', '') or ''))


def share_read(text):
    """/api/share_read {text}: what a pasted share code holds (sharecodes.read), nothing written."""
    S, SE = _share()
    try:
        return S.read(text)
    except SE as e:
        raise _share_fail(e)


def share_outfit_code(slot_file, who, outfit):
    """/api/share_outfit_code {slot, who, outfit}: the SG1 code of one outfit slot of the open save (read only)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    S, SE = _share()
    b = _slot_bytes(slot)
    try:
        return S.outfit_code(b, who, outfit)
    except SE as e:
        raise _share_fail(e)
    except (KeyError, IndexError, TypeError, ValueError):
        raise Fail('not_offered', 'this outfit cannot be read')


def share_look_code(who, look):
    """/api/share_look_code {who, look}: the SG1 code of an outfit of our own lists ('n57' of the game's outfit list, 'p12' a
    "Wear now" preset), engine/lookcodes.py. No save is read."""
    _, SE = _share()
    import lookcodes
    try:
        return lookcodes.code(who, look)
    except SE as e:
        raise _share_fail(e)


def share_kits_code(who, kits, label, flag):
    """/api/share_kits_code {who, kits, label, flag}: the SG1 code of the outfit as it is on the page now, also before it is
    saved (engine/lookcodes.py). No save is read."""
    _, SE = _share()
    import lookcodes
    try:
        return lookcodes.kits_code(who, kits, label, flag)
    except SE as e:
        raise _share_fail(e)


def share_apply(slot_file, who, outfit, text, pick=None):
    """/api/share_apply {slot, who, outfit, text, pick}: what a pasted share code, outfit file or piece number gives for one
    outfit slot of the open save (lookcodes.apply), nothing written. 'problems' is the Outfit editor's own check of the
    target (_oe_guard and OE.check, what its write goes through): a target it refuses is never handed out."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    _, SE = _share()
    OE, _ = _oe()
    import lookcodes
    b = _slot_bytes(slot)
    try:
        r = lookcodes.apply(b, who, outfit, text, pick)
    except SE as e:
        raise _share_fail(e)
    except (KeyError, IndexError, TypeError, ValueError, StopIteration) as e:
        log('share code for an outfit slot: %r' % e)
        raise Fail('not_offered', 'this outfit cannot be read')
    if r.get('target'):
        try:
            _oe_guard(OE, b, lookcodes.edit(r))
            r['problems'] = OE.check(b, lookcodes.edit(r))[r['who']][r['slot']]
        except SE as e:
            raise _oe_fail(e)
    return r


def share_car_code(slot_file, key):
    """/api/share_car_code {slot, key}: the SGV1 code of one car of the open save (read only)."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    S, SE = _share()
    b = _slot_bytes(slot)
    try:
        return S.car_code(b, key)
    except (SE, money.SaveError) as e:
        raise _share_fail(e)
    except (KeyError, IndexError, TypeError, ValueError, struct.error):
        raise Fail('share_unsupported', 'this car cannot be read')


def _share_parts(slot_file, fn, *a):
    """2026-12-11 Trial: car parts codes (engine/partscode.py; the format is Save Garage's, NotHGM). Read only, as the other
    share routes: the parts go on through the Car Studio's choices."""
    slot = _find_slot(slot_file)
    if not slot:
        raise Fail('bad_slot')
    import partscode
    _, SE = _share()
    b = _slot_bytes(slot)
    try:
        return getattr(partscode, fn)(b, *a)
    except (SE, money.SaveError) as e:
        raise _share_fail(e)
    except (KeyError, IndexError, TypeError, ValueError, struct.error):
        raise Fail('share_unsupported', 'these parts cannot be read')


def share_parts_fit(slot_file, code, also=None):
    """/api/share_parts_fit {slot, code, id}: an SGP code on every owned car the Car Studio can change and on the plain new car
    of its model: what goes on, what is left out and why (partscode.fits). id: the new car open in the Car Studio, or None."""
    return _share_parts(slot_file, 'fits', code, also)


def share_parts_code(slot_file, key):
    """/api/share_parts_code {slot, key}: the SGP3 code of an owned car's parts that differ from its plain build."""
    return _share_parts(slot_file, 'car_code', key)


def share_build_code(slot_file, pick):
    """/api/share_build_code {slot, pick}: the same for a car as it stands in the Car Studio, its picks not saved yet."""
    return _share_parts(slot_file, 'build_code', pick)


def share_file(text):
    """/api/share_file {text}: the outfits or cars of a Save Garage share file (engine/sharefiles.py), each read as
    /api/share_read reads its code; nothing written."""
    import sharefiles
    _, SE = _share()
    try:
        return sharefiles.read(text)
    except SE as e:
        raise _share_fail(e)


def share_picks():
    """/api/share_picks: the ready shared builds (engine/rims/shared_builds.json), each read as /api/share_read reads it."""
    return {'picks': _share()[0].picks()}


# ---- Claude Lab (0.6.0, owner build only; engine/claude_lab.py): the owner sends a save and a note to Claude, on this PC
# only; Claude answers in the lab folder and puts the saves it makes into Save Swap as "Claude".
def lab_api(path, body):
    if not OWNER_BUILD or claude_lab is None:
        raise Fail('not_found', 'Claude Lab is in the owner copy only')
    docs = documents_dir()
    try:
        if path == '/api/lab_send':
            src = next((x for x in swap_sources() if x['id'] == str(body.get('source') or '')), None)
            if not src:
                raise Fail('save_stale_item', 'that save is no longer on this PC')
            claude_lab.send(docs, src, body.get('note'))
        elif path == '/api/lab_delete':
            claude_lab.delete(docs, body.get('id'))
    except claude_lab.LabError as e:
        raise Fail('lab_' + str(e), str(e))
    except OSError as e:
        raise Fail('lab_copy_failed', str(e))
    sources = swap_sources()
    return {'folder': str(claude_lab.lab_dir(docs)), 'requests': claude_lab.requests(docs),
            'results': [x for x in sources if x['user'] == 'Claude'],
            'sources': [x for x in sources if x['user'] != 'Claude'][:80]}


def save_summary(b):
    """2026-12-05, the owner: what a Save Swap source holds, as numbers only (no car pictures), grouped: money, garage,
    Lucia, Jason and progress. Read only. A part that does not read is left out, never guessed."""
    out = {}
    items = money.scan(b)['items']
    one = lambda k: next((i for i in items if i['kind'] == k), None)
    per = lambda k, n: next((i for i in items if i['kind'] == k and i.get('inv') == n), None)
    vm = lambda i: {'v': i.get('value', 0), 'max': i.get('max')} if i else None
    # 0.8.7: the collect row's max is found + what the editor may add now; the ones it leaves to the game ('held': Wyman's
    # cars, locked scans) still count in what the save holds: found of every findable one, as before
    cm = lambda i: {'v': i.get('value', 0), 'max': i['max'] + i['held']} if i and type(i.get('max')) is int and type(i.get('held')) is int else vm(i)
    out['money'] = {k: (one(k) or {}).get('value') for k in ('bank', 'cash', 'savings') if one(k)}
    try:
        cars = neon_vehicles.save_cars(b)
        st = neon_vehicles._state(*_veh_texts(b))
        gm = neon_vehicles.garage_map(st)
        spots = sum(g['spots'] for g in gm)
        out['garage'] = {'cars': len(cars) if cars is not None else None, 'garages': len(gm), 'spots': spots,
                         'free': spots - sum(len(g['cars']) for g in gm)}
        # 0.8.5e: the game keeps the first LIMIT rows of the list only (PS5_ROWS_PROOF): the cars past it, by name
        cut = [c for c in neon_vehicles.my_cars(st) if c.get('cut')] if st.get('why') != 'layout' else []
        out['garage'].update(limit=neon_vehicles.LIMIT, cut=len(cut), cutNames=[c.get('app') or c.get('game') or c['name'] for c in cut])
    except Exception:                       # noqa: BLE001 - a summary line, never a reason to fail the list
        out['garage'] = None
    chars = []
    for n in (0, 1):
        c = {}
        try:
            ws = neon_weapons.offer(b, n)['weapons']          # the same counts as the Weapons tab
            fs = [f for w in ws for f in w.get('finishes') or []]
            c['weapons'] = {'v': sum(1 for w in ws if w.get('owned')), 'max': len(ws)}
            c['variants'] = {'v': sum(1 for f in fs if f.get('owned')), 'max': len(fs)}
        except Exception:                   # noqa: BLE001
            pass
        for k, name in (('wardrobe', 'clothes'), ('presets', 'outfits')):
            if per(k, n):
                c[name] = vm(per(k, n))
        sk = [i for i in items if i['kind'] == 'skill' and i.get('inv') == n]
        if sk:
            c['skills'] = {'full': sum(1 for i in sk if i.get('max') and i['value'] >= i['max']), 'of': len(sk)}
        chars.append(c)
    out['chars'] = chars
    tr = [i for i in items if i['kind'] == 'trophyset']
    out['progress'] = {k: v for k, v in (
        ('map', vm(one('fog'))), ('collectibles', cm(one('collect'))),
        ('records', {'v': sum(i.get('done', i['value']) for i in tr), 'max': sum(i.get('total', i.get('max') or 0) for i in tr)} if tr else None)) if v}
    return out


def _veh_texts(b):
    ents, secs, gaps, head, tail = money._load(b)
    return secs[money._sec(ents, money.SEC_INV)], secs[money._sec(ents, neon_vehicles.SEC_VEH)]


# Save Swap re-pad (0.3.2): the game file goes in as the game writes it, no longer byte for byte as it was found. Its JSON
# stays byte for byte and only the bytes after it change, to the game's 2..17 zero bytes (money._padding): money._load +
# money._rebuild with no edit, as every edit is written. A source written by another tool, or uploaded by 0.3.1 with its
# old padding and given back by the PS5, kept that padding before. On the owner's PC (2026-12-01) 130 of the 131 distinct
# sources already end as the game writes them and go in byte for byte; one had 13 zero bytes where the game writes 15.
def _repad(data):
    """(`data` with the game's zero bytes after its JSON, how many bytes it had there, how many zero bytes it has now).
    ValueError when anything before those bytes would change (its sections are not one after another) or its JSON document
    does not read; money._load and money._rebuild raise their own errors (SaveError, struct.error, IndexError, ValueError)."""
    ents, secs, gaps, head, tail = money._load(data)
    end = ents[-1][3] + ents[-1][4] + len(tail)                  # just past the JSON document's closing ']\r\n}'
    out = money._rebuild(head, ents, secs, gaps, tail)
    if len(out) != end + money._padding(end) or out[:end] != data[:end]:
        raise ValueError('its sections are not one after another')
    json.loads(out[out.index(b'{', 16 + 20 * len(ents)):end])    # the whole document reads, as the game reads it
    return out, len(data) - end, len(out) - end


# ---- Safe swap (2026-12-10, the owner: "they have option to backup save and they can restore later if they didnt like that
# save"): before any save is replaced (Community, Share with Friends, Save Swap, a restore), the user's own save is kept in
# DATA/safe_backups; Community -> My backups lists them and puts one back, also weeks later and into any of their saves.
SAFE_KEEP = 60                  # per PS5 user; the newest stay
_SAFE_SHA = {}


def _safe_dir():
    return DATA / 'safe_backups'


def _file_sha(f):
    """sha256 of a file that does not change, cached by path, size and time."""
    st = f.stat()
    key = (str(f), st.st_size, st.st_mtime_ns)
    if key not in _SAFE_SHA:
        _SAFE_SHA[key] = hashlib.sha256(f.read_bytes()).hexdigest()
    return _SAFE_SHA[key]


def _safe_rows():
    """Every kept save on this PC, newest first, with its path; the copies Share with Friends made before 0.8.8 too."""
    rows, seen = [], set()
    for root in (_safe_dir(), FRIEND_BACKUPS):
        for d in sorted((x for x in root.glob('*') if x.is_dir() and not x.name.startswith('.')), reverse=True) if root.is_dir() else []:
            try:
                info = json.loads((d / 'info.json').read_text('utf-8'))
                f = next(x for x in sorted(d.iterdir()) if x.is_file() and (x.name == 'memory.dat' or x.name.startswith('SARC')))
                with open(f, 'rb') as fh:
                    if fh.read(4) != b'JSAV':
                        continue
                sha, size, when = _file_sha(f), f.stat().st_size, int(info.get('when') or 0)
                if info.get('sha256') not in (None, sha):       # changed on the disk since: never offered as "your save"
                    log('safe swap: the backup %s is damaged, left out' % d.name)
                    continue
                progress, game_saved = swap_info(f)
                # 2026-12-12: the game's Load-menu time, kept when the backup was made (_safe_put); a backup from before that
                # (or from Share with Friends) has the save's param.sfo beside it: the PS5's save time in it
                menu = _menu_saved(info.get('menuSaved')) or menu_time(d)
            except (OSError, ValueError, AttributeError, TypeError, StopIteration):     # also: deleted while this list is made
                continue
            uid, name = str(info.get('userId') or ''), str(info.get('user') or '')       # two PS5 users can have the same name
            if (sha, uid or '@' + name) in seen:
                continue
            seen.update({(sha, uid), (sha, '@' + name)} if uid else {(sha, '@' + name)})
            came = info.get('for') if isinstance(info.get('for'), dict) else {}
            rows.append({'id': d.name, 'save': str(info.get('save') or '')[:80], 'user': str(info.get('user') or '')[:80],
                         'userId': str(info.get('userId') or ''), 'slot': str(info.get('slot') or ''), 'when': when, 'size': size,
                         'progress': progress, 'gameSaved': game_saved, 'menuSaved': menu, 'edited': info.get('edited') is True,
                         'before': str(came.get('title') or '')[:80], 'sha': sha, 'path': f,
                         'at': info['at'] if isinstance(info.get('at'), int) and info['at'] // 10 ** 9 == when else when * 10 ** 9,
                         'whose': info.get('whose') if info.get('whose') in ('shared', 'was') else 'own', 'wasTitle': str(info.get('wasTitle') or '')[:80]})
    return sorted(rows, key=lambda r: -r['at'])         # exact: two made in the same second keep their order


def safe_backups():
    """POST /api/backups: the kept saves (no path, no account id); mine: of the PS5 user on this page."""
    u = STATE.get('user') or {}
    return {'items': [{**{k: v for k, v in r.items() if k not in ('path', 'sha', 'userId', 'whose', 'wasTitle', 'at')},
                       'mine': bool(u) and (r['userId'] == str(u.get('id') or '') if r['userId'] else r['user'] == str(u.get('name') or ''))}
                      for r in _safe_rows()]}


def _safe_put(f, sce, slot, title, edited, holds=('own', '')):
    """Keep one save file. The same bytes of the same user are kept once (it moves to the top). Read back and compared."""
    u, data = STATE.get('user') or {}, f.read_bytes()
    sha, uid = hashlib.sha256(data).hexdigest(), str(u.get('id') or '')
    info = {'v': 1, 'slot': slot['file'], 'save': slot.get('subtitle') or '', 'user': u.get('name') or '', 'userId': uid,
            'when': int(time.time()), 'at': time.time_ns(), 'sha256': sha, 'edited': edited, 'for': {'title': title}, 'whose': holds[0], 'wasTitle': holds[1],
            # 2026-12-12: the time the game's Load menu shows for it, from the slot's own folder (its chives.dat is not kept here;
            # an edited save is listed under that same time, the editor never changes chives.dat)
            'menuSaved': menu_time(slot['dir'] if slot.get('dir') else sce.parent)}
    had = next((r for r in _safe_rows() if r['sha'] == sha and r['userId'] == uid and r['path'].parent.parent == _safe_dir()), None)
    if had:
        tmp = had['path'].parent / 'info.json.tmp'
        tmp.write_text(json.dumps(info, ensure_ascii=False), 'utf-8')
        os.replace(tmp, had['path'].parent / 'info.json')
        return had['id']
    name = '%s-%s-%s' % (time.strftime('%Y%m%d-%H%M%S'), re.sub(r'[^0-9A-Za-z_-]', '_', slot['file'])[:40], hashlib.sha256((sha + uid).encode()).hexdigest()[:10])
    tmp = _safe_dir() / ('.' + name)
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / 'sce_sys').mkdir(parents=True)
    g = tmp / Path(slot['inner']).name
    g.write_bytes(data)
    if (sce / 'param.sfo').is_file():               # its name and its entry in the game's Load menu come back with it
        shutil.copyfile(sce / 'param.sfo', tmp / 'sce_sys' / 'param.sfo')
    (tmp / 'info.json').write_text(json.dumps(info, ensure_ascii=False), 'utf-8')
    if g.read_bytes() != data:
        raise OSError('the copy does not match')
    os.rename(tmp, _safe_dir() / name)
    return name


def safe_backup(slot, title=''):
    """Keep the user's own save of this slot before another one replaces it: the save as the PS5 gave it, always, and the
    edited one when there is one. A save that was only swapped in and never uploaded is not the user's, so it is not kept.
    Nothing is replaced when this fails (backup_failed)."""
    try:
        _safe_dir().mkdir(parents=True, exist_ok=True)
        own = Path(slot['dir']) / slot['inner']
        bid = _safe_put(own, Path(slot['dir']) / 'sce_sys', slot, title, False, _holds({k: v for k, v in slot.items() if k != 'base'}))
        sess = Path(STATE['session'])
        mod = sess / 'mod' / Path(slot['dir']).name / slot['inner']
        if slot.get('modified') and mod.is_file() and mod.read_bytes() != own.read_bytes():
            done = _prepared(sess, slot['file'])          # what the last finished import of this slot wrote, and its changes
            whole = not done or done.get('sha') == hashlib.sha256(mod.read_bytes()).hexdigest()     # no: a try that failed half way
            edits = (slot.get('changes') or []) if not done else done.get('kinds') or []
            edited = any((c.get('kind') if isinstance(c, dict) else c) != 'swap' for c in edits)
            if whole and (not slot.get('base') or edited or (sess / 'uploaded').exists()):
                label = (slot.get('swappedFrom') or {}).get('subtitle') if slot.get('base') else ''
                bid = _safe_put(mod, mod.parent / 'sce_sys', {**slot, 'subtitle': label or slot.get('subtitle')}, title, True, _holds(slot))
    except (OSError, ValueError) as e:
        raise Fail('backup_failed', 'Your own save could not be copied first, so nothing was replaced (%s).' % type(e).__name__)
    log('safe swap: your own save "%s" is kept on this PC (%s)' % (slot.get('subtitle') or slot['file'], bid))
    return bid


def _safe_trim(keep=''):
    """Only the newest SAFE_KEEP of this PS5 user stay. Runs after a swap has finished, never before: a save that is being
    put back, or one kept a moment ago, is not deleted on the way. `keep`: the id of a save just put back."""
    uid = str((STATE.get('user') or {}).get('id') or '')
    for r in [r for r in _safe_rows() if r['userId'] == uid and r['path'].parent.parent == _safe_dir()][SAFE_KEEP:]:
        if r['id'] != keep:
            shutil.rmtree(r['path'].parent, ignore_errors=True)


def _prepared(sess, slot_file):
    """What the last finished _import_slot of this slot wrote: {sha, kinds}; {} for a download from before 0.8.8."""
    try:
        v = json.loads((Path(sess) / 'mod' / (slot_file + '.json')).read_text('utf-8'))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def download_old():
    """True when this download may be older than what is on the PS5 now: it was uploaded already, or it is more than
    RESTORE_HOURS old (restore_session's rule). Upload sends every save of the download, so progress made in the game since
    would go back; putting another save in place then needs a new download first (save_download_old)."""
    if not STATE.get('session') or not STATE.get('slots'):
        return False
    if xbox_mode():         # Xbox (VODKA): Write to Xbox checks the save itself (it refuses when the game saved since)
        return False
    sess = Path(STATE['session'])
    if (sess / 'uploaded').exists():
        return True
    try:
        return time.time() - time.mktime(time.strptime(sess.name, '%Y%m%d-%H%M%S')) > RESTORE_HOURS * 3600
    except (ValueError, OverflowError):
        return False


def need_fresh():
    if download_old():
        raise Fail('save_download_old', 'Download your saves from the PS5 again first, so nothing you played since is lost.')


def uploaded():
    """True when this download went up to the PS5 already (job_upload's 'uploaded' marker in the session folder)."""
    if not STATE.get('session') or not STATE.get('slots'):
        return False
    return (Path(STATE['session']) / 'uploaded').exists()


def need_new_download():
    """2026-12-12 (the owner: an outfit change was gone after a second Upload from the same download): a Prepare, Save Swap
    or Save Doctor fix after an Upload needs a new download first. Each of them starts from the downloaded saves and Upload
    sends all saves of the download, so a second Upload took the first one's changes off again and put the other saves
    (the autosave too) back as they were. Only the Upload counts here, not RESTORE_HOURS (need_fresh); Restore original
    stays allowed."""
    if uploaded():
        raise Fail('save_download_old', 'Download your saves from the PS5 again first, so nothing you played since is lost.')


def _took_file():
    return _safe_dir() / 'took.json'


def _took():
    try:
        v = json.loads(_took_file().read_text('utf-8'))
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _whose(src):
    """Whose game a swapped-in save is: 'shared' (Community, a friend), 'own' (a save kept as the user's own), 'was'
    when that is not known (a folder, another PS5 user, also an older download: it can hold a shared save): the page then
    asks, it never guesses."""
    who = str((src or {}).get('user') or '')
    if who.startswith(('Community: ', 'Friend: ')):
        return 'shared'
    return 'own' if who == 'your backup' else 'was'


def _holds(slot):
    """(whose, title) of the game this slot holds now, for note_took and for a backup's own note."""
    if slot.get('base'):
        came = slot.get('swappedFrom') or {}
        return came.get('whose') or _whose(came), str(came.get('wasTitle') or came.get('subtitle') or '')[:80]
    for key, whose in (('took', 'shared'), ('tookWas', 'was')):
        if slot.get(key) is not None:
            return whose, str(slot[key])[:80]
    return 'own', ''


def _took_key(uid, title):
    return '%s|%s' % (uid or '', title or '')        # one PS5 user can have saves of two game versions, with the same slot names


def note_took(sess):
    """After an Upload, written new for every save of this PS5 user: does it hold somebody else's game, and the time inside
    it. So the page never calls a shared save the main one, and never calls the user's own game spare because it has less
    progress. What a slot holds comes from this download and this Upload only, never from the note before; only a save that is
    not on this page (it could not be unlocked) keeps its old note."""
    try:
        key, all_ = _took_key((STATE.get('user') or {}).get('id'), STATE.get('title')), _took()
        here = {s['file'] for s in STATE.get('slots') or [] if not s.get('locked')}
        mine = {f: v for f, v in (all_.get(key) or {}).items() if f not in here}
        for s in STATE.get('slots') or []:
            if s['file'] not in here:
                continue
            whose, title = _holds(s)
            if whose != 'own':
                mine[s['file']] = {'title': title, 'whose': whose, 'saved': (s.get('editedAt') if s.get('modified') else s.get('gameSaved')) or 0}
        all_[key] = mine
        _safe_dir().mkdir(parents=True, exist_ok=True)
        tmp = _took_file().with_suffix('.tmp')
        tmp.write_text(json.dumps(all_, ensure_ascii=False), 'utf-8')
        os.replace(tmp, _took_file())
    except (OSError, ValueError, TypeError, AttributeError) as e:
        log('safe swap: the note about swapped saves was not written (%s)' % type(e).__name__)


def mark_took(slots, uid, title):
    """slot['took'] = the title of the shared save an earlier Upload put there, while nobody has played on in it;
    slot['tookWas'] when it was played since, or it is not known whose it is: the page asks before that one is replaced."""
    mine = _took().get(_took_key(uid, title)) or {}
    for s in slots:
        t = mine.get(s['file']) if isinstance(mine, dict) else None
        if isinstance(t, dict):
            same = t.get('whose') == 'shared' and t.get('saved') and s.get('gameSaved') == t['saved']
            s['took' if same else 'tookWas'] = str(t.get('title') or '')
    return slots


def job_backup_restore(backup_id, slot_file):
    """/api/backup_restore {id, slot}: put a kept save back into a save of the user on this page, then Upload."""
    slot = next((s for s in STATE['slots'] if s['file'] == slot_file and not s.get('locked')), None)
    if not slot:
        raise Fail('bad_slot')
    r = next((x for x in _safe_rows() if x['id'] == backup_id), None)
    if not r:
        raise Fail('backup_gone', 'that backup is no longer on this PC')
    need_fresh()
    orig = Path(STATE['session']) / 'orig' / slot['file']
    if _xbox_slot(slot) and r['sha'] == hashlib.sha256((Path(slot['dir']) / slot['inner']).read_bytes()).hexdigest():
        # Xbox (VODKA): the save as this session read it (or last wrote it) is the slot's own file: what is prepared goes
        if not slot['modified'] and not slot.get('base'):
            raise Fail('no_change')
        safe_backup(slot, r['save'])
        _xbox_unprepare(Path(STATE['session']), slot)
        with LOCK:
            STATE['readyToUpload'] = any(s.get('modified') for s in STATE['slots'])
        _safe_trim(r['id'])
        log('safe swap: %s is the save read from Xbox again' % slot['file'])
        stage('ready_to_upload')
        return
    if r['sha'] == hashlib.sha256((Path(slot['dir']) / slot['inner']).read_bytes()).hexdigest() and orig.is_file():
        # the very save the PS5 gave in this download: its own file goes back as it was (Restore original, this save only)
        if not slot['modified']:
            raise Fail('no_change')
        safe_backup(slot, r['save'])
        stage('importing')
        run_tool(['poc.dt_local_saves', 'import', str(Path(STATE['session']) / 'lib'), str(STATE['entryId']), slot['file'], str(orig)])
        if slot.get('base'):
            Path(slot['base']).unlink(missing_ok=True)
            _use_base(slot, None)
        with LOCK:
            slot['modified'] = False; slot['changes'] = []; slot.pop('editedAt', None); slot.pop('skipped', None)
            STATE['readyToUpload'] = True
        _safe_trim(r['id'])
        log('safe swap: %s is the downloaded save again' % slot['file'])
        stage('ready_to_upload')
        return
    title = _slot_title(str(r['path'].parent))
    job_swap(None, slot_file, {'user': 'your backup', 'subtitle': r['save'], 'file': r['path'].name, 'path': str(r['path']),
                               'progress': r['progress'], 'title': title, 'region': REGIONS.get(title) if title else None,
                               'whose': r['whose'], 'wasTitle': r['wasTitle']})
    _safe_trim(r['id'])


def job_swap(source_id, slot_file, src=None):
    """Swap the game data of `source_id` (from swap_sources) into the slot `slot_file` of the user on this page. The source
    goes in with its JSON byte for byte and the game's zero bytes after it (_repad); one that does not read is refused."""
    slot = next((s for s in STATE['slots'] if s['file'] == slot_file and not s.get('locked')), None)
    if not slot:
        raise Fail('bad_slot')
    need_new_download()                           # 2026-12-12: after an Upload, a new download first
    src = src or next((s for s in swap_sources() if s['id'] == source_id), None)      # src: a kept save (job_backup_restore)
    if not src:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    stage('patching')
    raw = Path(src['path']).read_bytes()
    try:
        money.scan(raw)                           # a readable GTA VI story save
        data, had, now = _repad(raw)              # its JSON as it is, then the zero bytes the game writes after it
    except (money.SaveError, ValueError, IndexError, KeyError, TypeError, AttributeError, struct.error) as e:
        # money's own errors too (0.3.2 review): a source cut short or damaged at its end is SaveError('layout_changed')
        # since item tail-check, and save_layout_changed sends the page to "Download again", which cannot help a source
        raise Fail('save_unreadable', 'That save cannot be swapped in: it is damaged or not a GTA VI story save (%s: %s). '
                                      'Choose another save.' % (type(e).__name__, str(e)[:80]))
    if data == Path(slot.get('base') or Path(slot['dir']) / slot['inner']).read_bytes() and \
            (not src['subtitle'] or src['subtitle'] == (slot.get('swappedFrom') or {}).get('subtitle', slot.get('subtitle'))):
        raise Fail('no_change')      # the same game is there already; a different name still goes through, so the menu shows it
    try:
        lp = sfo_fields(Path(src['path']).parent / 'sce_sys' / 'param.sfo').get('SAVEDATA_LIST_PARAM')
        lp = lp if isinstance(lp, bytes) and len(lp) == 4 else None
    except Exception:
        lp = None                                 # a bare SARC file has no label: the slot keeps its own menu entry
    safe_backup(slot, src.get('subtitle') or src.get('user') or '')      # 0.8.8: the user's own save first, always
    log('save swap: %s %s (%s) -> %s of %s' % (src['user'], src['subtitle'], src['file'], slot['file'], (STATE.get('user') or {}).get('name')))
    to_title = _slot_title(slot.get('dir'))
    if src.get('title') and to_title and src['title'] != to_title:     # the target keeps its sce_sys: the save takes its region
        log('region converter: %s (%s) -> %s (%s)' % (REGIONS.get(src['title'], '?'), src['title'], REGIONS.get(to_title, '?'), to_title))
    if data != raw:
        log('save swap: end of the save set as the game writes it, %d zero bytes after its JSON (it had %d bytes there)' % (now, had))
    _import_slot(slot, data, [{'kind': 'swap', 'from': 0, 'to': 1}], label=src['subtitle'] or None, list_param=lp)
    base = _swap_file(Path(STATE['session']), (STATE.get('user') or {}).get('id'), slot['file'])     # later edits of this slot start from here
    base.parent.mkdir(parents=True, exist_ok=True)
    base.write_bytes(data)
    _use_base(slot, base, {'user': src['user'], 'subtitle': src['subtitle'], 'file': src['file'], 'progress': src.get('progress'),
                           'listParam': lp.hex() if lp else '', 'title': src.get('title'), 'region': src.get('region'),
                           'whose': src.get('whose') or _whose(src), 'wasTitle': src.get('wasTitle') or ''})
    try:                                          # an editor restart before Upload still knows what came in (restore_session)
        base.with_name(base.name + '.json').write_text(json.dumps(slot['swappedFrom'], ensure_ascii=False), 'utf-8')
    except OSError:
        pass
    if src['user'] != 'your backup':              # job_backup_restore does it itself: the save just put back stays
        _safe_trim()


SWAP_MANY_MAX = 3      # 2026-12-04, the owner: "highlight 2 or 3 saves and swap them" in one go


def job_swap_many(pairs):
    """Several Save Swaps in one job (owner 2026-12-04): [{source, slot}], each slot once, at most SWAP_MANY_MAX. They
    run one after another exactly as job_swap; each finished swap stays prepared even if a later one fails, and all of
    them go up in the same Upload (it sends the whole transfer library)."""
    if not isinstance(pairs, list) or not 1 <= len(pairs) <= SWAP_MANY_MAX:
        raise Fail('bad_request', 'pick 1 to %d saves' % SWAP_MANY_MAX)
    todo = [(str(p['source']), str(p['slot'])) for p in pairs]
    if len({slot for _, slot in todo}) != len(todo):
        raise Fail('bad_slot', 'each of your saves can take one swapped save')
    for _, slot in todo:                          # all targets checked before the first swap starts
        if not next((s for s in STATE['slots'] if s['file'] == slot and not s.get('locked')), None):
            raise Fail('bad_slot')
    need_new_download()                           # 2026-12-12: after an Upload, a new download first (before the first swap)
    for n, (source, slot) in enumerate(todo, 1):
        log('save swap %d of %d' % (n, len(todo)))
        try:
            job_swap(source, slot)
        except Fail as e:
            if e.code != 'no_change' or len(todo) == 1:
                raise
            log('save swap %d of %d: that game is there already, nothing to change' % (n, len(todo)))


# ---- Community saves (Trial, 2026-12-05; engine/community.py) ----
# The owner: "every user can share and every user can pick up saves", "a couple of clicks", "make it top tier". Share: a
# save from the Save Swap list, ONLY its game file (never sce_sys), with an automatic "what's inside" card, an optional
# Save Doctor check (and fix, in memory only: the save on this PC is never written), a title, a short text, tags and up
# to 4 photos the page made small. Get: download, check, put in Save Swap's folder library, swap into the user's own slot
# (their sce_sys and account stay; Restore original works as for every swap), then Upload as after any edit.
COMM_LOCK = threading.Lock()
COMM_PICS = DATA / 'community' / 'pics'
COMM_DRAFTS = DATA / 'community' / 'drafts'      # photos picked for a share, made small by the page, until they are sent
DRAFT_RE = re.compile(r'[0-9a-f]{16}')


def comm_photo_put(body):
    """/api/comm_photo {data: base64 WebP}: keep one photo the page made small, for its preview and the share. -> {stem}"""
    import base64, binascii
    try:
        b = base64.b64decode(str(body.get('data') or ''), validate=True)
    except (binascii.Error, ValueError):
        raise Fail('comm_bad_photo', 'the photo did not read')
    if community is None or not community.is_webp(b) or len(b) > community.PHOTO_MAX:
        raise Fail('comm_bad_photo', 'a photo must be a WebP picture of 512 KB at most')
    stem = hashlib.sha256(b).hexdigest()[:16]
    COMM_DRAFTS.mkdir(parents=True, exist_ok=True)
    now = time.time()
    for f in COMM_DRAFTS.glob('*.webp'):                 # drafts older than a day are never needed again
        try:
            if now - f.stat().st_mtime > 86400:
                f.unlink()
        except OSError:
            pass
    (COMM_DRAFTS / (stem + '.webp')).write_bytes(b)
    return {'stem': stem}


def comm_draft(stem):
    """The bytes of a draft photo, or None."""
    if not DRAFT_RE.fullmatch(str(stem or '')):
        return None
    try:
        b = (COMM_DRAFTS / (stem + '.webp')).read_bytes()
    except OSError:
        return None
    return b if community is not None and community.is_webp(b) and hashlib.sha256(b).hexdigest()[:16] == stem else None


def _members_fetch(since):
    """0.6.3 (owner copy): accounts made since `since` (admins only on the server; the Community pass)."""
    return community._api('GET', '/api/community/members?since=%d' % int(since), timeout=20)


def _comm():
    if community is None:
        raise Fail('comm_old_loader', 'this editor has no Community saves')
    return community


def comm_signin(body):
    """/api/comm_signin {username, password, create}: the free edition's Community sign-in (engine/community.py signin)."""
    c = _comm()
    if c.uses_bridge():
        raise Fail('comm_old_loader', 'Astra XO signs this editor in')
    try:
        r = c.signin(body.get('username'), body.get('password'), body.get('create') is True)
    except c.CommError as e:
        raise _comm_fail(e)
    log('community: signed in as %s%s' % (r['name'], ' (new account)' if r['made'] else ''))
    return r


def comm_signout():
    """/api/comm_signout: forget the free edition's Community sign-in."""
    c = _comm()
    if not c.uses_bridge():
        c.signout()
    return {'ok': True}


def _comm_fail(e):
    # "Already shared": the detail is that save's id, so the page opens it (app.js cmShare)
    if e.code == 'comm_already' and e.extra.get('id'):
        return Fail(e.code, e.extra['id'])
    return Fail(e.code, e.detail)


def _comm_source(source_id):
    src = next((s for s in swap_sources() if s['id'] == str(source_id or '')), None)
    if not src:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    try:
        raw = Path(src['path']).read_bytes()
        money.scan(raw)
    except (OSError, money.SaveError, ValueError, IndexError, KeyError, TypeError, struct.error) as e:
        raise Fail('save_unreadable', 'That save cannot be shared: it is damaged or not a GTA VI story save (%s).' % type(e).__name__)
    return src, raw


def comm_info(b, src):
    """The "what's inside" card of a save: numbers only (save_summary), its story mission and % complete. Never a name."""
    try:
        summary = save_summary(b)
    except Exception:                       # noqa: BLE001 - a card, never a reason to refuse a share
        summary = {}
    return {'v': 1, 'mission': str(src.get('subtitle') or '')[:80], 'progress': src.get('progress'), 'size': len(b), 'summary': summary}


def _comm_doctor(b):
    if save_doctor is None:
        return None
    try:
        r = save_doctor.scan(b, None)
    except Exception:                       # noqa: BLE001
        return None
    keep = ('id', 'kind', 'level', 'fix', 'auto', 'who', 'n', 'of', 'car', 'kept', 'size', 'room', 'why')
    return {'ok': r.get('ok') is True, 'count': r.get('count', 0), 'tips': r.get('tips', 0), 'fixable': r.get('fixable', 0),
            'problems': [{k: p.get(k) for k in keep if k in p} for p in r.get('problems') or []][:40]}


def comm_card(source_id):
    """/api/comm_card: what sharing this save would send: its card and Save Doctor's check (read only)."""
    src, raw = _comm_source(source_id)
    return {'id': src['id'], 'user': src['user'], 'subtitle': src['subtitle'], 'file': src['file'], 'size': len(raw),
            'info': comm_info(raw, src), 'doctor': _comm_doctor(raw)}


def comm_share(body):
    """/api/comm_share {source, title, body, tags, fix, photos: [base64 WebP]} -> {id}. Only the game file goes."""
    c = _comm()
    if not COMM_LOCK.acquire(blocking=False):
        raise Fail('busy')
    try:
        src, raw = _comm_source(body.get('source'))
        photos = []
        for p in (body.get('photos') or [])[:community.PHOTOS + 1]:     # the stems comm_photo_put gave (drafts on this PC)
            b = comm_draft(p)
            if b is None:
                raise Fail('comm_bad_photo', 'a photo is no longer on this PC: add it again')
            photos.append(b)
        data, checked = raw, False
        doc = _comm_doctor(raw)
        if body.get('fix') is True and save_doctor is not None and doc and doc['ok'] and doc['fixable']:
            ids = [p['id'] for p in doc['problems'] if p.get('auto')]
            try:
                data, _dlog = save_doctor.fix(raw, ids, None)        # in memory only: the save on this PC stays as it is
                money.scan(data)
            except Exception as e:          # noqa: BLE001 - share as it is is still possible; the page says it did not fix
                raise Fail('comm_fix_failed', 'Save Doctor could not fix it (%s). Share it as it is, or pick another save.' % type(e).__name__)
            doc = _comm_doctor(data)
        checked = bool(doc and doc['ok'] and doc['count'] == 0)
        log('community: sharing %s (%s, %d bytes, %d photos%s)' % (src['subtitle'] or src['file'], src['user'], len(data), len(photos),
                                                                   ', checked' if checked else ''))
        try:
            cid = c.share(data, body.get('title'), body.get('body'), body.get('tags') or [], comm_info(data, src), checked, photos)
        except c.CommError as e:
            if e.code == 'comm_already' and e.extra.get('id'):
                raise Fail('comm_already', e.extra['id'])
            raise _comm_fail(e)
        log('community: shared as %s' % cid)
        return {'id': cid, 'checked': checked}
    finally:
        COMM_LOCK.release()


def comm_list(body):
    c = _comm()
    try:
        return c.listing(body.get('sort'), body.get('q'), body.get('offset'))
    except c.CommError as e:
        raise _comm_fail(e)


def comm_action(kind, body):
    """vote / votes (admin) / comments / comment / comment_del / report / delete / moderate (admin) for a shared save."""
    c = _comm()
    try:
        cid = body.get('id')
        if kind == 'vote':
            return c.vote(cid, body.get('vote'))
        if kind == 'votes':
            return c.set_votes(cid, body.get('ups'), body.get('downs'))
        if kind == 'comments':
            return c.comments(cid, body.get('offset'))
        if kind == 'comment':
            return c.comment(cid, body.get('body'))
        if kind == 'comment_del':
            return c.comment_delete(cid, body.get('n'))
        if kind == 'report':
            return c.report(cid, body.get('why'))
        if kind == 'delete':
            return c.delete(cid)
        return c.moderate(cid, body.get('action'))
    except c.CommError as e:
        raise _comm_fail(e)


def comm_photo(cid, n):
    c = _comm()
    try:
        return c.photo(cid, n, COMM_PICS)
    except c.CommError:
        return None


def _comm_folder(cid):
    return SWAP_LIB / ('community-' + cid)


def job_comm_get(item, slot_file):
    """/api/comm_get {item: {id, sha256, size, title, info}, slot}: get a shared save and swap it into the user's slot."""
    c = _comm()
    slot = next((s for s in STATE['slots'] if s['file'] == slot_file and not s.get('locked')), None)
    if not slot:
        raise Fail('bad_slot')
    need_fresh()
    cid = str(item.get('id') or '')
    if not c.CID_RE.fullmatch(cid):
        raise Fail('comm_gone')
    sha = str(item.get('sha256') or '')
    top = _comm_folder(cid)
    f = top / 'save' / 'SARC0001'
    have = None
    try:
        have = f.read_bytes() if f.is_file() else None
    except OSError:
        have = None
    if have is None or hashlib.sha256(have).hexdigest() != sha:
        stage('downloading')
        log('community: getting %s' % cid)
        try:
            data = c.fetch(cid, sha or None, item.get('size') if isinstance(item.get('size'), int) else None)
        except c.CommError as e:
            raise _comm_fail(e)
        try:
            money.scan(data)
            _repad(data)
        except (money.SaveError, ValueError, IndexError, KeyError, TypeError, AttributeError, struct.error) as e:
            raise Fail('save_unreadable', 'That shared save is damaged or not a GTA VI story save (%s). Pick another one.' % type(e).__name__)
        info = item.get('info') if isinstance(item.get('info'), dict) else {}
        tmp = SWAP_LIB / ('.community-%s-%d' % (cid, os.getpid()))
        shutil.rmtree(tmp, ignore_errors=True)
        (tmp / 'save').mkdir(parents=True)
        (tmp / 'save' / 'SARC0001').write_bytes(data)
        (tmp / 'source.json').write_text(json.dumps({'label': c.clean_text(item.get('title'), 60) or cid, 'kind': 'community', 'id': cid,
                                                     'subtitle': c.clean_text(info.get('mission'), 80), 'added': int(time.time())}), 'utf-8')
        shutil.rmtree(top, ignore_errors=True)
        os.rename(tmp, top)
        old = sorted((d for d in SWAP_LIB.glob('*') if d.is_dir() and not d.name.startswith('.')), key=lambda d: d.stat().st_mtime, reverse=True)
        for d in old[FOLDER_KEEP:]:
            shutil.rmtree(d, ignore_errors=True)
    else:
        log('community: %s is on this PC already' % cid)
    src = next((s for s in swap_sources() if Path(s['path']) == f), None)
    if not src:      # the same game file is in the list already under another name (the same size and time): use that one
        st = f.stat()
        src = next((s for s in swap_sources() if Path(s['path']).stat().st_size == st.st_size and Path(s['path']).read_bytes() == f.read_bytes()), None)
    if not src:
        raise Fail('save_stale_item', 'the shared save did not reach the Save Swap list')
    job_swap(src['id'], slot_file)


# ---- Share with Friends (2026-12-06, the owner: "Share with Friends ... three simple options ... fully automated") ----
# Send: one game file (a save of the PS5 download on this page, or one taken out of a folder / ZIP on this PC by Save
# Swap's folder job) goes privately to the server and comes back as a code that works for 24 hours (engine/community.py
# friend_share). Receive: the code -> the file is downloaded and checked -> the slot's own save is backed up on this PC ->
# the usual Save Swap puts it into the friend's own slot (their sce_sys and account stay: the account conversion) -> the
# page then starts the usual Upload (GarlicSaves encrypts, the PS5 gets it). Never sce_sys, never a name of the save.
FRIENDS = DATA / 'friends'
FRIEND_SENT = FRIENDS / 'sent.json'          # the codes this PC made, so the page can show them again (24 hours)
FRIEND_BACKUPS = FRIENDS / 'backups'         # the recipient's own save, as it was before a friend's save replaced it
FRIEND_BACKUPS_KEEP = 20


def _friend_sent_read():
    try:
        rows = json.loads(FRIEND_SENT.read_text('utf-8'))
    except (OSError, ValueError):
        rows = []
    now_t = int(time.time())
    return [r for r in rows if isinstance(r, dict) and isinstance(r.get('code'), str) and int(r.get('exp') or 0) > now_t][:30]


def _friend_sent_write(rows):
    FRIENDS.mkdir(parents=True, exist_ok=True)
    FRIEND_SENT.write_text(json.dumps(rows[:30]), 'utf-8')


def friend_sent():
    """/api/friend_sent: the codes this PC made that still work (newest first)."""
    return {'items': _friend_sent_read()}


def _friend_source(body):
    """The game file to send: {slot} (a save of the download on this page) or {source} (a Save Swap source). -> (label, bytes, progress)"""
    if body.get('slot'):
        slot = next((x for x in STATE['slots'] if x['file'] == str(body['slot']) and not x.get('locked')), None)
        if not slot:
            raise Fail('bad_slot')
        f = Path(slot['dir']) / slot['inner']          # as the PS5 has it now (the download), not an edit waiting for Upload
        label, progress = slot.get('subtitle') or slot['file'], slot.get('progress')
    else:
        src = next((x for x in swap_sources() if x['id'] == str(body.get('source') or '')), None)
        if not src:
            raise Fail('save_stale_item', 'that save is no longer on this PC')
        f, label, progress = Path(src['path']), src.get('subtitle') or src.get('file'), src.get('progress')
    try:
        raw = f.read_bytes()
        money.scan(raw)
    except (OSError, money.SaveError, ValueError, IndexError, KeyError, TypeError, struct.error) as e:
        raise Fail('save_unreadable', 'That save cannot be sent: it is damaged or not a GTA VI story save (%s).' % type(e).__name__)
    return str(label or '')[:80], raw, progress


def friend_send(body):
    """/api/friend_send {slot} or {source}: send one game file privately -> {code, exp, label}."""
    c = _comm()
    if not COMM_LOCK.acquire(blocking=False):
        raise Fail('busy')
    try:
        label, raw, progress = _friend_source(body)
        log('friends: sending %s (%d bytes)' % (label, len(raw)))
        try:
            r = c.friend_share(raw)
        except c.CommError as e:
            raise _comm_fail(e)
        row = {'code': r['code'], 'exp': r['exp'], 'label': label, 'progress': progress, 'made': int(time.time())}
        _friend_sent_write([row] + [x for x in _friend_sent_read() if x['code'] != r['code']])
        log('friends: sent, code ready (works 24 hours)')
        return row
    finally:
        COMM_LOCK.release()


def friend_take_back(body):
    """/api/friend_delete {code}: the sender takes a code back (the server deletes the file at once)."""
    c = _comm()
    code = c.friend_code(body.get('code'))
    try:
        c.friend_delete(code)
    except c.CommError as e:
        if e.code != 'friend_no_code':
            raise _comm_fail(e)
    _friend_sent_write([x for x in _friend_sent_read() if x['code'] != code])
    return friend_sent()


def _friend_backup(slot):
    """Copies the slot's own game file (and its sce_sys) to FRIEND_BACKUPS before a friend's save replaces it."""
    f = Path(slot['dir']) / slot['inner']         # 0.8.8: never a save that was only tried here (slot['base'])
    d = FRIEND_BACKUPS / ('%s-%s' % (time.strftime('%Y%m%d-%H%M%S'), re.sub(r'[^0-9A-Za-z_-]', '_', slot['file'])))
    d.mkdir(parents=True, exist_ok=True)
    shutil.copy2(f, d / Path(slot['inner']).name)
    sce = Path(slot['dir']) / 'sce_sys'
    if sce.is_dir():
        shutil.copytree(sce, d / 'sce_sys', dirs_exist_ok=True)
    (d / 'info.json').write_text(json.dumps({'slot': slot['file'], 'save': slot.get('subtitle') or '', 'user': (STATE.get('user') or {}).get('name'),
                                             'userId': str((STATE.get('user') or {}).get('id') or ''), 'when': int(time.time())}), 'utf-8')
    old = sorted((x for x in FRIEND_BACKUPS.glob('*') if x.is_dir()), key=lambda x: x.name, reverse=True)
    for x in old[FRIEND_BACKUPS_KEEP:]:
        shutil.rmtree(x, ignore_errors=True)
    return d


def job_friend_get(code, slot_file):
    """/api/friend_get {code, slot}: get a friend's save and put it into the user's slot (then the page starts Upload)."""
    c = _comm()
    slot = next((s for s in STATE['slots'] if s['file'] == slot_file and not s.get('locked')), None)
    if not slot:
        raise Fail('bad_slot')
    need_fresh()
    code = c.friend_code(code)
    if not code:
        raise Fail('friend_no_code', 'A code has 8 letters and numbers, like ABCD-EFGH.')
    stage('friend_get')
    log('friends: getting a save with a code')
    try:
        data, sender = c.friend_fetch(code)
    except c.CommError as e:
        raise _comm_fail(e)
    stage('friend_check')
    try:
        money.scan(data)
        _repad(data)
    except (money.SaveError, ValueError, IndexError, KeyError, TypeError, AttributeError, struct.error) as e:
        raise Fail('save_unreadable', "Your friend's save is damaged or not a GTA VI story save (%s)." % type(e).__name__)
    top = SWAP_LIB / ('friend-' + code)
    tmp = SWAP_LIB / ('.friend-%s-%d' % (code, os.getpid()))
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / 'save').mkdir(parents=True)
    (tmp / 'save' / 'SARC0001').write_bytes(data)
    (tmp / 'source.json').write_text(json.dumps({'label': sender or 'a friend', 'kind': 'friend', 'added': int(time.time())}), 'utf-8')
    shutil.rmtree(top, ignore_errors=True)
    os.rename(tmp, top)
    stage('friend_backup')
    b = _friend_backup(slot)
    log('friends: your own save is backed up in %s' % b.name)
    f = top / 'save' / 'SARC0001'
    src = next((s for s in swap_sources() if Path(s['path']) == f), None)
    if not src:
        st = f.stat()
        src = next((s for s in swap_sources() if Path(s['path']).stat().st_size == st.st_size and Path(s['path']).read_bytes() == f.read_bytes()), None)
    if not src:
        raise Fail('save_stale_item', "the friend's save did not reach the Save Swap list")
    job_swap(src['id'], slot_file)
    with LOCK:
        JOB['friend'] = {'from': sender or '', 'slot': slot_file, 'backup': b.name}


def _swap_file(sess, owner, slot_file):
    """Where a swapped-in save waits for Upload: under its own account, so it can only be used for that account."""
    return Path(sess) / 'swap' / re.sub(r'[^0-9A-Za-z_-]', '_', str(owner or 'unknown')) / slot_file


def _use_base(slot, base, swapped_from=None):
    """Make `base` (a swapped-in save, or None for the slot's own file) what the page shows and edits start from."""
    f = Path(base) if base else Path(slot['dir']) / slot['inner']
    mp = money_policy()
    info = scan_save(f.read_bytes(), mp)
    with LOCK:
        slot.update(items=info['items'], ledger=info['ledger'], garageFree=info.get('garageFree'), policySig=policy_sig(mp))
        if base:
            slot['base'] = str(base); slot['swappedFrom'] = swapped_from or slot.get('swappedFrom') or {}
        else:
            slot.pop('base', None); slot.pop('swappedFrom', None)


# Save Swap from a folder (2026-11-30): a folder, ZIP or single file on this PC that holds GTA VI saves joins the Save Swap
# list under "Folder: <name>". PS5 save images (sdimg_SAVEDATASARCnnnn, sdimg_sce_sdmemory) are unlocked by GarlicSaves with
# the same code as a download (one job per ~64 MB, kept by content so the same folder is unlocked once); decrypted saves
# (memory.dat, SARCnnnn) are used as they are. Swapping then encrypts for the chosen account as always (job_swap).
SWAP_LIB = DATA / 'swaplib'
FOLDER_FILES, FOLDER_BYTES, FOLDER_KEEP = 4000, 1 << 30, 40


def _file_url_path(t, windows):
    """The path a file:// address names (a folder dragged into the box from the file manager, or copied from a browser).
    Windows: file:///C:/Users/u/My%20Saves -> C:/Users/u/My Saves. A network share, written file://nas/share/x or (Firefox)
    file://///nas/share/x -> //nas/share/x.
    Mac and Linux: file:///home/u/My%20Saves -> /home/u/My Saves (the first / belongs to the path). An address that names
    another computer (file://nas/share/x) is left as it is: no such path is on this one."""
    from urllib.parse import unquote
    rest = unquote(t[7:])
    if windows:
        if rest[:10].lower() == 'localhost/':       # file://localhost/C:/Users/u/x
            rest = rest[10:]
        rest = rest.lstrip('/')
        return rest if not rest or re.match(r'[A-Za-z]:', rest) else '//' + rest
    host, slash, path = rest.partition('/')
    return '/' + path if slash and host.lower() in ('', 'localhost') else t


def _clean_path(text):
    """A typed or pasted path (quotes of "Copy as path", file://, %VARS%, ~), or None when it is empty."""
    t = str(text or '').strip().strip('"\'').strip()
    if t.lower().startswith('file://'):
        t = _file_url_path(t, os.name == 'nt')
    return Path(os.path.expandvars(os.path.expanduser(t))) if t else None


def _unzip(zip_path, out):
    """Extract a ZIP into `out`: no absolute or '..' names, within the file and size limits."""
    try:
        with zipfile.ZipFile(zip_path) as zf:
            infos, left = [i for i in zf.infolist() if not i.is_dir()], FOLDER_BYTES
            if len(infos) > FOLDER_FILES:
                raise Fail('no_story_slot', 'That ZIP holds too many files.')
            for i in infos:
                n = i.filename.replace('\\', '/')
                if n.startswith('/') or ':' in n or '..' in n.split('/'):
                    continue
                dst = out / n
                dst.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(i) as a, open(dst, 'wb') as b:
                    while True:
                        chunk = a.read(1 << 20)
                        if not chunk:
                            break
                        left -= len(chunk)
                        if left < 0:
                            raise Fail('no_story_slot', 'That ZIP is too big.')
                        b.write(chunk)
    except (zipfile.BadZipFile, OSError, RuntimeError, NotImplementedError) as e:
        raise Fail('no_story_slot', 'That ZIP cannot be opened (%s).' % str(e)[:80])


def _find_saves(root):
    """(PS5 save images, decrypted saves, ZIP files) in `root`: a single file, or a folder searched 8 levels deep."""
    imgs, plain, zips, seen = [], [], [], 0

    def take(p):
        try:
            size = p.stat().st_size
            if SLOT_RE.fullmatch(p.name) and size >= 1 << 20:
                imgs.append(p)
            elif (p.name == 'memory.dat' or re.fullmatch(r'SARC\d+', p.name)) and size >= 1024:
                with open(p, 'rb') as fh:
                    if fh.read(4) == b'JSAV':
                        plain.append(p)
            elif p.suffix.lower() == '.zip':
                zips.append(p)
        except OSError:
            pass

    if root.is_file():
        take(root)
        return imgs, plain, zips
    top = str(root)
    for base, dirs, files in os.walk(root):
        depth = len(Path(base).relative_to(root).parts)
        dirs[:] = [] if depth >= 8 else sorted(d for d in dirs if not d.startswith(('.', '$')))
        for f in sorted(files):
            seen += 1
            if seen > FOLDER_FILES:
                raise Fail('no_story_slot', 'That folder holds too many files. Choose the folder with the saves in it.')
            take(Path(base) / f)
    return imgs, plain, [z for z in zips if len(Path(z).relative_to(top).parts) <= 2]


def job_swap_folder(text):
    """Add the GTA VI saves of a folder, ZIP or file to the Save Swap list."""
    path = _clean_path(text)
    if not path or not path.exists():
        raise Fail('no_story_slot', 'Nothing is at that path. Check it, or use Browse.')
    home = Path.home()
    if path.is_dir() and (path.parent == path or path in (home, home.parent)):
        raise Fail('no_story_slot', 'That is a whole drive or user folder. Choose the folder with the saves in it.')
    stage('reading_list')
    label = path.stem if path.is_file() else path.name
    work = SWAP_LIB / ('.work-%s' % time.strftime('%H%M%S'))
    shutil.rmtree(work, ignore_errors=True)
    try:
        imgs, plain, zips = _find_saves(path)
        for n, z in enumerate(zips[:8]):                  # a ZIP given directly, or ZIPs inside the folder
            out = work / 'zip' / str(n)
            out.mkdir(parents=True)
            log('opening %s' % z.name)
            _unzip(z, out)
            i2, p2, _ = _find_saves(out)
            imgs += i2; plain += p2
        if not imgs and not plain:
            raise Fail('no_story_slot', 'No GTA VI story save is there. It needs the PS5 save images (sdimg_SAVEDATASARC0000, '
                                        'sdimg_sce_sdmemory …) or decrypted saves (memory.dat, SARC0000 …).')
        key = hashlib.sha1('|'.join(sorted('%s:%s' % (f.name, fingerprint(f)) for f in imgs + plain)).encode('utf-8')).hexdigest()[:12]
        dest = SWAP_LIB / ('%s-%s' % (_file_name(label, 'folder')[:40], key))
        if not (dest / 'source.json').is_file():
            log('%d save image(s) and %d decrypted save(s) in %s' % (len(imgs), len(plain), label))
            tmp = SWAP_LIB / ('.new-' + key)
            shutil.rmtree(tmp, ignore_errors=True)
            tmp.mkdir(parents=True)
            stage('decrypting')
            groups = {}
            for f in imgs:
                groups.setdefault(str(f.parent), []).append(f)
            made = 0
            for k, (folder, files) in enumerate(sorted(groups.items())):
                for s in unlock_slots(work / ('unlock-%d' % k), files):
                    if s.get('locked'):
                        log('%s is in the locked form, skipped' % s['file'])
                        continue
                    shutil.copytree(s['dir'], tmp / ('%d-%s' % (k, s['file'])))
                    made += 1
            for k, f in enumerate(plain):
                d = tmp / ('plain-%d-%s' % (k, f.name))
                d.mkdir()
                shutil.copy2(f, d / f.name)
                if (f.parent / 'sce_sys').is_dir():
                    shutil.copytree(f.parent / 'sce_sys', d / 'sce_sys')
                try:
                    money.scan((d / f.name).read_bytes())
                    made += 1
                except (money.SaveError, ValueError, IndexError, KeyError, TypeError, struct.error) as e:
                    log('%s is not a save this editor can read (%r), skipped' % (f.name, e))
                    shutil.rmtree(d, ignore_errors=True)
            if not made:
                raise Fail('no_story_slot', 'The saves there could not be unlocked. Download the saves again, or ask who gave them to you.')
            (tmp / 'source.json').write_text(json.dumps({'label': label, 'path': str(path), 'added': int(time.time())}), 'utf-8')
            shutil.rmtree(dest, ignore_errors=True)
            os.rename(tmp, dest)
        else:
            log('this folder was added before: no GarlicSaves job needed')
        os.utime(dest)
        old = sorted((d for d in SWAP_LIB.glob('*') if d.is_dir() and not d.name.startswith('.')), key=lambda d: d.stat().st_mtime, reverse=True)
        for d in old[FOLDER_KEEP:]:
            shutil.rmtree(d, ignore_errors=True)
        log('saves of %s are in the Save Swap list' % label)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    stage('ready')


# ---- Library editor (owner build only; owner's ask 2026-12-02) ----
# Before loading any PS5 user: pick a save from the Save Swap list, edit it with the normal edit page, and keep the result as
# a NEW save in Documents\GTA VI Saves\<date> - Edited <name>\. Save Swap already lists that folder (swap_sources), so the
# edited copy is swapped to any user exactly like any other save; Save Swap itself is not changed. The source save is never
# written. The edits follow the policy without Test mode (policy_now(test=False)): a library copy can reach any PS5 user,
# so it never holds an untested (trial) item.
LIBEDIT_FILE = 'LIBRARY'


def job_libedit_open(source_id):
    """Open `source_id` (from swap_sources) as the library slot the edit page edits."""
    if not OWNER_BUILD:
        raise Fail('libedit_owner', 'Editing a library save is in the owner build only.')
    src = next((s for s in swap_sources() if s['id'] == source_id), None)
    if not src:
        raise Fail('save_stale_item', 'that save is no longer on this PC')
    stage('patching')
    f = Path(src['path'])
    mp = money_policy(policy_now(test=False))
    try:
        info = scan_save(f.read_bytes(), mp)
    except (money.SaveError, ValueError, IndexError, KeyError, TypeError, AttributeError, struct.error, OSError) as e:
        raise Fail('save_unreadable', 'That save cannot be edited: it is damaged or not a GTA VI story save (%s). '
                                      'Choose another save.' % type(e).__name__)
    slot = {'file': LIBEDIT_FILE, 'inner': f.name, 'dir': str(f.parent), 'subtitle': src['subtitle'] or f.name,
            'revision': 'library', 'account': None, 'items': info['items'], 'ledger': info['ledger'], 'modified': False,
            'changes': [], 'locked': False, 'garageFree': info.get('garageFree'), 'policySig': policy_sig(mp),
            'library': {'user': src['user'], 'subtitle': src['subtitle'], 'file': f.name, 'progress': src.get('progress'),
                        'name': '', 'saved': None, 'savedName': None}}
    with LOCK:
        STATE['libedit'] = slot
    log('library editor: opened %s %s (%s); edits make a new save, this one stays as it is' % (src['user'], src['subtitle'], f.name))
    stage('ready')


def _find_slot(name):
    """The unlocked slot of the page by its file name, the library slot included (catalog and wardrobe lists)."""
    name = str(name or '')
    if name == LIBEDIT_FILE:
        return STATE.get('libedit') if OWNER_BUILD else None
    return next((s for s in STATE['slots'] if s['file'] == name and not s.get('locked')), None)


SWAP_LABELS = DATA / 'swap_labels.json'     # 0.5.0: the user's stars, names and deletes in Save Swap's list; no file is deleted
SWAP_ID = re.compile(r'[0-9a-f]{16}')         # a swap_sources id: sha1 of the save's path, 16 hex


def swap_labels():
    """{id: {'name'?: str, 'fav'?: True, 'del'?: int}} for Save Swap's list, kept on this PC only (the game never sees them).
    'del' (a time) takes a save off the list into Deleted, where Restore puts it back: no save file is deleted."""
    try:
        v = json.loads(SWAP_LABELS.read_text('utf-8'))
    except (OSError, ValueError):
        return {}
    out = {}
    for k, x in (v.items() if isinstance(v, dict) else ()):
        if not (isinstance(k, str) and SWAP_ID.fullmatch(k) and isinstance(x, dict)):
            continue
        e = {}
        if isinstance(x.get('name'), str) and x['name'].strip():
            e['name'] = x['name'].strip()[:40]
        if x.get('fav') is True:
            e['fav'] = True
        if isinstance(x.get('del'), int) and not isinstance(x.get('del'), bool) and x['del'] > 0:
            e['del'] = x['del']
        if e:
            out[k] = e
    return out


def set_swap_label(body):
    """POST /api/swap_label {ids, name?, fav?, del?} -> the labels. name ('' takes it off) needs exactly one id; fav and
    del are true or false (false: Restore). Only swap_labels.json is written: no save file is touched or deleted."""
    ids = body.get('ids') if isinstance(body.get('ids'), list) else []
    ids = list(dict.fromkeys(str(x) for x in ids if isinstance(x, str) and SWAP_ID.fullmatch(x)))
    if not ids or len(ids) > 5000 or not any(k in body for k in ('name', 'fav', 'del')):
        raise Fail('bad_ids')
    if 'name' in body and len(ids) != 1:
        raise Fail('bad_ids')
    cur, now = swap_labels(), int(time.time())
    for k in ids:
        e = dict(cur.get(k, {}))
        if 'name' in body:
            n = re.sub(r'\s+', ' ', str(body.get('name') or '')).strip()[:40]
            if n:
                e['name'] = n
            else:
                e.pop('name', None)
        if 'fav' in body:
            if body.get('fav') is True:
                e['fav'] = True
            else:
                e.pop('fav', None)
        if 'del' in body:
            if body.get('del') is True:
                e['del'] = now
            else:
                e.pop('del', None)
        if e:
            cur[k] = e
        else:
            cur.pop(k, None)
    SWAP_LABELS.parent.mkdir(parents=True, exist_ok=True)
    tmp = SWAP_LABELS.with_suffix('.tmp')
    tmp.write_text(json.dumps(cur, ensure_ascii=False, sort_keys=True), 'utf-8')
    os.replace(tmp, SWAP_LABELS)
    return cur


LIBEDIT_HIDDEN = DATA / 'libedit_hidden.json'     # saves the owner hid from the library list (ids of swap_sources); no file is deleted


def libedit_hidden():
    """The ids hidden from the library editor's list (never from Save Swap; nothing is deleted)."""
    try:
        v = json.loads(LIBEDIT_HIDDEN.read_text('utf-8'))
        return sorted({str(x) for x in v if isinstance(x, str)}) if isinstance(v, list) else []
    except (OSError, ValueError):
        return []


def libedit_hide(ids, hide):
    """POST /api/libedit_hide {ids, hide}: hide or show saves in the library editor's list. Only a list of ids is written."""
    if not OWNER_BUILD:
        raise Fail('libedit_owner', 'Editing a library save is in the owner build only.')
    ids = {str(x) for x in (ids if isinstance(ids, list) else []) if isinstance(x, str) and re.fullmatch(r'[0-9a-f]{16}', x)}
    cur = set(libedit_hidden())
    cur = (cur | ids) if hide else (cur - ids)
    LIBEDIT_HIDDEN.parent.mkdir(parents=True, exist_ok=True)
    tmp = LIBEDIT_HIDDEN.with_suffix('.tmp')
    tmp.write_text(json.dumps(sorted(cur)), 'utf-8')
    os.replace(tmp, LIBEDIT_HIDDEN)


def libedit_close():
    """POST /api/libedit_close: put the library save away (the saved copies stay)."""
    if JOB['status'] == 'running':
        raise Fail('busy')
    with LOCK:
        STATE['libedit'] = None


def libedit_name(slot, wanted):
    """The folder name of the new copy: the owner's name for it, else 'Edited <the save's name>'."""
    base = str(wanted or '').strip()[:60] or ('Edited ' + (slot.get('subtitle') or slot.get('inner') or 'save'))
    return _file_name(base, 'Edited save')


LIBEDIT_BACKUPS, LIBEDIT_BACKUP_KEEP = DATA / 'libedit_backups', 60


def _libedit_twins(f):
    """`f` and every other copy of it that swap_sources would show as the same save (same file name, size and time: the
    dated Documents copies, sessions, added folders). Overwriting only `f` would bring the old version back from a twin."""
    f = Path(f)
    st = f.stat()
    key = (f.name, st.st_size, int(st.st_mtime))
    dirs = []
    for sess in (console_dir() / 'sessions').glob('*') if (console_dir() / 'sessions').is_dir() else []:
        dirs += list((sess / 'dec').glob('*')) if (sess / 'dec').is_dir() else []
    docs = documents_dir() / 'GTA VI Saves'
    for top in docs.glob('*') if docs.is_dir() else []:
        dirs += [d for d in top.glob('*') if d.is_dir()]
    for top in SWAP_LIB.glob('*') if SWAP_LIB.is_dir() else []:
        dirs += [d for d in top.glob('*') if d.is_dir()]
    out, seen = [f], {os.path.normcase(str(f.resolve()))}
    for d in dirs:
        c = d / f.name
        try:
            cs = c.stat()
        except OSError:
            continue
        r = os.path.normcase(str(c.resolve()))
        if r not in seen and c.is_file() and (c.name, cs.st_size, int(cs.st_mtime)) == key:
            seen.add(r)
            out.append(c)
    return out


def _libedit_overwrite(slot, data, done, pol):
    """Save over the library save being edited (owner's ask 2026-12-02): a backup of the old version first (in the
    editor's data folder, the newest LIBEDIT_BACKUP_KEEP kept), then the edited file over it and over every copy of it
    (_libedit_twins), all with the same time so the list keeps showing one save. Refused for a save of the PS5 user loaded
    now: that user's edit page works on the same file."""
    stage('patching')
    lib = slot['library']
    f = Path(slot['dir']) / slot['inner']
    twins = _libedit_twins(f)
    sess = STATE.get('session')
    if sess:
        here = os.path.normcase(str(Path(sess).resolve()))
        if any(os.path.normcase(str(t.resolve())).startswith(here + os.sep) for t in twins):
            raise Fail('libedit_in_use', 'This save belongs to the PS5 user that is open now, so it cannot be overwritten here. '
                                         'Use "Save as new copy", or choose another account first.')
    old = f.read_bytes()
    money.scan(data)                                    # what Save Swap will read back
    name = libedit_name(slot, slot.get('subtitle'))
    bdir = LIBEDIT_BACKUPS / ('%s - %s' % (time.strftime('%Y-%m-%d %H-%M-%S'), name))
    n = 2
    while bdir.exists():
        bdir = LIBEDIT_BACKUPS / ('%s - %s (%d)' % (time.strftime('%Y-%m-%d %H-%M-%S'), name, n)); n += 1
    bdir.mkdir(parents=True)
    (bdir / f.name).write_bytes(old)
    (bdir / 'where.json').write_text(json.dumps({'file': f.name, 'paths': [str(t) for t in twins], 'saved': int(time.time())}, indent=1), 'utf-8')
    stamp = time.time()
    for t in twins:
        tmp = t.with_name(t.name + '.libedit-tmp')
        tmp.write_bytes(data)
        os.replace(tmp, t)
        os.utime(t, (stamp, stamp))
    olds = sorted((d for d in LIBEDIT_BACKUPS.iterdir() if d.is_dir()), key=lambda d: d.name, reverse=True)
    for d in olds[LIBEDIT_BACKUP_KEEP:]:
        shutil.rmtree(d, ignore_errors=True)
    mp = money_policy(pol)
    info = scan_save(data, mp)
    with LOCK:
        slot.update(items=info['items'], ledger=info['ledger'], garageFree=info.get('garageFree'), policySig=policy_sig(mp),
                    modified=True, changes=done)
        lib.update(saved=str(f.parent), savedName=slot.get('subtitle') or f.name, name='', overwritten=len(twins), backup=str(bdir))
    log('library editor: saved over %s (%d %s). The old version is backed up in %s' % (f, len(twins), 'copy' if len(twins) == 1 else 'copies', bdir))
    stage('ready')


def _libedit_save(slot, data, done, pol):
    """Write the edited library save as a new save in Documents\\GTA VI Saves (with the source's sce_sys, unchanged), then
    keep editing from the new copy, so another round makes another copy."""
    stage('patching')
    lib = slot['library']
    name = libedit_name(slot, lib.get('name'))
    root = documents_dir() / 'GTA VI Saves'
    top = root / ('%s - %s' % (time.strftime('%Y-%m-%d %H-%M'), name))
    n = 2
    while top.exists():
        top = root / ('%s - %s (%d)' % (time.strftime('%Y-%m-%d %H-%M'), name, n)); n += 1
    src_dir = Path(slot['dir'])
    dest = top / (src_dir.name if src_dir.name and src_dir.name not in ('.', '') else 'save')
    tmp = root / ('.libedit-' + os.urandom(4).hex())
    shutil.rmtree(tmp, ignore_errors=True)
    try:
        (tmp / dest.name).mkdir(parents=True)
        if (src_dir / 'sce_sys').is_dir():
            shutil.copytree(src_dir / 'sce_sys', tmp / dest.name / 'sce_sys')
        (tmp / dest.name / slot['inner']).write_bytes(data)
        money.scan((tmp / dest.name / slot['inner']).read_bytes())      # what Save Swap will read back
        os.rename(tmp, top)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    new_file = dest / slot['inner']
    mp = money_policy(pol)
    info = scan_save(data, mp)
    with LOCK:
        slot.update(dir=str(dest), items=info['items'], ledger=info['ledger'], garageFree=info.get('garageFree'),
                    policySig=policy_sig(mp), modified=True, changes=done)
        lib.update(saved=str(top), savedName=top.name.split(' - ', 1)[1], name='', overwritten=0, backup=None)
    log('library editor: saved as a new save: %s. It is in the Save Swap list as "%s".' % (new_file, top.name.split(' - ', 1)[1]))
    stage('ready')


def pick_folder(title=None):
    """The folder chosen in the system's own dialog (in front of the window that is in front now), or ''. title: what the
    Windows dialog asks for (2026-12-14: the Xbox save folder and game; Save Swap's words when None)."""
    if MAC:
        r = subprocess.run(['osascript', '-e', 'POSIX path of (choose folder with prompt "Choose the folder with the saves")'],
                           capture_output=True, text=True, timeout=600)
        return r.stdout.strip() if r.returncode == 0 else ''
    if LINUX:
        return linux_pick_folder()
    import ctypes
    from ctypes import wintypes

    class BROWSEINFO(ctypes.Structure):
        _fields_ = [('hwndOwner', wintypes.HWND), ('pidlRoot', ctypes.c_void_p), ('pszDisplayName', wintypes.LPWSTR),
                    ('lpszTitle', wintypes.LPCWSTR), ('ulFlags', wintypes.UINT), ('lpfn', ctypes.c_void_p), ('lParam', ctypes.c_void_p),
                    ('iImage', ctypes.c_int)]
    ole, shell, user = ctypes.windll.ole32, ctypes.windll.shell32, ctypes.windll.user32
    shell.SHBrowseForFolderW.restype = ctypes.c_void_p
    ole.CoInitializeEx(None, 2)
    try:
        name = ctypes.create_unicode_buffer(260)
        info = BROWSEINFO(hwndOwner=user.GetForegroundWindow(), pszDisplayName=ctypes.cast(name, wintypes.LPWSTR),
                          lpszTitle=title or 'Choose the folder or the save file (SARC0001, memory.dat, ZIP)', ulFlags=0x1 | 0x10 | 0x40 | 0x4000)   # folders and files (0.7.7b: the owner's loose SARC0001), with a path box
        pidl = shell.SHBrowseForFolderW(ctypes.byref(info))
        if not pidl:
            return ''
        try:
            buf = ctypes.create_unicode_buffer(32768)
            return buf.value if shell.SHGetPathFromIDListEx(ctypes.c_void_p(pidl), buf, 32768, 0) else ''
        finally:
            ole.CoTaskMemFree(ctypes.c_void_p(pidl))
    finally:
        ole.CoUninitialize()


def job_restore():
    """把原档放回传输库（之后照常上传即可恢复）。"""
    sess = Path(STATE['session']); stage('importing')
    for s in STATE['slots']:
        if s['modified']:
            run_tool(['poc.dt_local_saves', 'import', str(sess / 'lib'), str(STATE['entryId']), s['file'], str(sess / 'orig' / s['file'])])
            with LOCK:
                s['modified'] = False; s['changes'] = []; s.pop('editedAt', None); s.pop('skipped', None)
        if s.get('base'):                         # a Save Swap is undone too: the page shows the slot's own save again
            Path(s['base']).unlink(missing_ok=True)
            _use_base(s, None)
    restore_by_content(sess)                      # 0.3.2 review: and every other file that is not its orig copy
    with LOCK:
        STATE['readyToUpload'] = True
    stage('ready_to_upload')


def restore_by_content(sess):
    """Restore original after the slots marked modified (job_restore), by content (0.3.2 review): every other save file of
    this account whose copy in the transfer library is not its orig copy (the PS5's file, as load_account copied it) is
    imported from orig too. That is a file changed outside the editor, or one whose edit failed after its import had
    replaced it (that slot is not marked modified). An upload is priced by those bytes (upload_check), so before this
    Restore original could leave an upload that holds a save with no way back in the editor. A file without an orig
    copy, or missing from the library, is left as it is."""
    sess = Path(sess)
    with LOCK:
        owner, title, entry_id = str((STATE.get('user') or {}).get('id') or ''), str(STATE.get('title') or ''), STATE.get('entryId')
    folder = sess / 'lib' / 'Saves' / owner / title
    for o in sorted((sess / 'orig').glob('sdimg_*')):
        f = folder / o.name
        if owner and title and o.is_file() and f.is_file() and _sha256(o) != _sha256(f):
            run_tool(['poc.dt_local_saves', 'import', str(sess / 'lib'), str(entry_id), o.name, str(o)])
            log('Restore original: %s was not the downloaded file; put back' % o.name)


# ---- Xbox (VODKA emulator) saves on this PC (Trial, 2026-12-14; engine/xbox_saves.py) ----
# Read from Xbox (job_xbox_open) makes a session like a download, under a console of its own (XBOX_CONSOLE: no PS5, no
# pairing file, never last_console.json, so auto_connect and restore_session never see it): xbox\<SARCnnnn>\ holds untouched
# copies of each story save's version folder (and <SARCnnnn>.jsav its JSAV as read), dec\<SARCnnnn>\<SARCnnnn> the JSAV the
# editor edits, account.json {platform 'xbox', user, container, src: what VODKA holds now (relative path, version, sha256 of
# every file), orig: what it held when read}. Every edit then works as for a PS5 save (_import_slot leaves out GarlicSaves
# and the transfer library). Write to Xbox (job_xbox_write) packs the prepared saves with the game's own code (a helper
# process), backs up each version folder and commits the edit as the save's next version folder the way VODKA does (staged
# v<N+1>.new, read back, one rename; xbox_saves.write_one); the session then starts from what was written. Put back my original (job_xbox_restore) writes the xbox\ copies back the same way. After an
# editor restart an Xbox session is not reopened: Read from Xbox again.
XBOX_HOST_ID = 'xbox-vodka'
XBOX_CONSOLE = {'host': '', 'name': 'Xbox (VODKA)', 'hostId': XBOX_HOST_ID, 'firmware': '', 'ps5Pro': False, 'platform': 'xbox'}
XBOX = {'data': None, 'exe': None, 'user': None}      # this run's VODKA folders (paths stay here, never in STATE)
XBOX_BACKUPS = DATA / 'xbox_backups'
if xbox_saves is not None:
    xbox_saves.CHOICE['file'] = DATA / 'xbox_paths.json'       # Choose save folder / Choose game folder (xbox_paths_post)
XBOX_PATHS = {'t': 0.0, 'v': None, 'busy': False}
XBOX_GAME = {'key': None, 'ok': None}          # the helper's last word on the game build (_xbox_game_ok)
XBOX_LAST = {'where': None, 'code': None, 'detail': None}     # Read from Xbox's last refusal, for those folders (_xbox_last)
# the refusals of Read from Xbox the start screen keeps showing (until the folders change or a read works)
XBOX_KEEP = ('xbox_game_version', 'no_story_slot', 'xbox_no_saves', 'xbox_not_found', 'xbox_no_game')
XBOX_NOT_FOUND = ('No VODKA saves were found on this PC. Choose the save folder (VODKA\'s data folder), or start VODKA once '
                  'and make a save in GTA VI, then try again.')
XBOX_NO_SAVES = 'VODKA has no GTA VI story save yet. Save once in the game, then try again.'
XBOX_ROOM = 4 << 20                   # the largest JSAV written to an Xbox save unless the game wrote a bigger one in it
XBOX_NO_GAME = ('The game file game_scarlett_master.exe was not found in the game folder. Choose the game folder (or check it '
                'in VODKA), then try again.')
XBOX_BAD_SAVES = ('That folder holds no VODKA saves (no 7952987A\\saves folder in it or above it). Choose VODKA\'s data '
                  'folder, or the saves folder in it.')
XBOX_BAD_GAME = 'game_scarlett_master.exe is not in that folder. Choose the folder of your game files, or the exe itself.'
XBOX_PICK_TITLE = {'saves': 'Choose VODKA\'s data folder (or the saves folder in it)',
                   'game': 'Choose the GTA VI game folder (with game_scarlett_master.exe)'}
XBOX_ONLY_DETAIL = 'This edition edits Xbox (VODKA) saves only. Start it with GSE_PS5=1 for the PS5 editor.'
# Xbox-only edition (XBOX_ONLY): what needs a PS5, GarlicSaves or the Astra XO server is refused (the page has none of it)
XBOX_ONLY_OFF = {'/api/discover', '/api/console', '/api/garlic_site', '/api/garlic_key', '/api/garlic_login',
                 '/api/garlic_login_cancel', '/api/open_discord', '/api/choose_account', '/api/ps5pro', '/api/ipv6_on',
                 '/api/pair', '/api/download', '/api/refresh_users', '/api/account', '/api/upload', '/api/upload_only',
                 '/api/forget_account', '/api/open_export', '/api/test_mode', '/api/swap_folder', '/api/comm_signin',
                 '/api/comm_list', '/api/comm_share', '/api/comm_get', '/api/friend_send', '/api/friend_get',
                 '/api/phone_start',
                 # review 2026-12-15: the rest of Community saves, Share with Friends, Save Swap, Restore my saves, the
                 # phone, Claude Lab and the library editor (PS5 saves or the Astra XO server; the page has none of them)
                 '/api/swap', '/api/swap_many', '/api/swap_sources', '/api/swap_cars', '/api/swap_label', '/api/backups',
                 '/api/backup_restore', '/api/friend_sent', '/api/friend_delete', '/api/news_seen', '/api/members_seen',
                 '/api/phone_info', '/api/phone_stop'}
XBOX_ONLY_OFF_PREFIX = ('/api/comm_', '/api/lab', '/api/libedit')
XBOX_GAME_VERSION = 'This game version is not supported yet: its saves cannot be read or written. Nothing was changed.'
XBOX_RUNNING = 'VODKA is running ({names}). Quit the game and VODKA first, so it cannot save over the change, then try again.'
XBOX_ONLY_PS5 = 'This is for a PS5, and Xbox (VODKA) saves are open. Choose your PS5 (Change PS5) to use it.'
XBOX_PS5_ONLY = {'/api/choose_account', '/api/ps5pro', '/api/ipv6_on', '/api/pair', '/api/download', '/api/refresh_users',
                 '/api/account', '/api/upload', '/api/upload_only', '/api/forget_account', '/api/open_export', '/api/test_mode'}


XBOX_ICON = (b'<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' '
             b'viewBox=\'0 0 64 64\'%3E%3Crect width=\'64\' height=\'64\' rx=\'14\' fill=\'%2318803a\'/%3E%3Ctext x=\'32\' y=\'43\' '
             b'font-family=\'Arial,sans-serif\' font-size=\'30\' font-weight=\'700\' text-anchor=\'middle\' fill=\'%23fff\'%3EVI%3C/text%3E%3C/svg%3E">')


def xbox_index(raw):
    """index.html of the Xbox edition (review 2026-12-15): marked data-edition="xbox", so the page draws the Xbox edition
    before its first state comes (no PS5, Discord or Community cards for a moment), with a plain title and icon (no Astra
    XO name or logo, LICENSE). The file itself stays the PS5 editor's."""
    return (raw.replace(b'<html lang="en">', b'<html lang="en" data-edition="xbox">', 1)
            .replace('<title>AstraXO · GTA VI Save Editor</title>'.encode('utf-8'), b'<title>GTA VI Save Editor</title>', 1)
            .replace(b'<link rel="icon" type="image/png" href="astraxo-mark.png">', XBOX_ICON, 1))


def xbox_mode():
    return (STATE.get('console') or {}).get('platform') == 'xbox'


def _xbox_slot(slot):
    return isinstance(slot, dict) and slot.get('platform') == 'xbox'


def _xbox_fail(e):
    detail = {'xbox_game_version': XBOX_GAME_VERSION,
              'xbox_running': XBOX_RUNNING.format(names=e.detail or 'VODKA')}.get(e.code, e.detail)
    return Fail(e.code, detail)


def _xbox_look():
    v = {'data': None, 'exe': None, 'dataFrom': None, 'gameFrom': None, 'dataFound': False, 'saves': 0, 'gameFound': False,
         'dataGone': False, 'gameGone': False}
    if xbox_saves is not None:
        try:
            w = xbox_saves.find_where()
            v.update(data=w['data'], exe=w['game'], dataFrom=w['dataFrom'], gameFrom=w['gameFrom'], dataGone=w['dataGone'],
                     gameGone=w['gameGone'])
            v['dataFound'] = bool(w['data']) and xbox_saves.saves_root(w['data']).is_dir()
            v['saves'] = xbox_saves.count_story(w['data']) if v['dataFound'] else 0
            v['gameFound'] = bool(w['game']) and w['game'].is_file()
        except OSError:
            pass
    return v


def _xbox_look_bg():
    try:
        v = _xbox_look()
        XBOX_PATHS.update(t=time.time(), v=v)
    finally:
        XBOX_PATHS['busy'] = False


def _xbox_where(force=False):
    """Where VODKA's saves and the game are on this PC (xbox_saves.find_where), looked at every 5 s at most (a state poll
    comes every second): {data, exe (Paths or None), dataFrom, gameFrom, dataFound, saves (story saves there), gameFound,
    dataGone, gameGone}. Review 2026-12-15: after the first look a poll never waits on the disk (a sleeping drive): an
    old answer is looked at again in the background (once at a time) and the poll gets the last one."""
    now = time.time()
    if force or XBOX_PATHS['v'] is None:
        XBOX_PATHS.update(t=now, v=_xbox_look())
    elif now - XBOX_PATHS['t'] > 5 and not XBOX_PATHS.get('busy'):
        XBOX_PATHS['busy'] = True
        threading.Thread(target=_xbox_look_bg, daemon=True).start()
    return XBOX_PATHS['v']


def _xbox_game_key(exe):
    try:
        st = Path(exe).stat()
        return str(exe), st.st_size, st.st_mtime_ns
    except (OSError, TypeError):
        return None


def _xbox_game_ok(exe):
    """True / False when the helper already said this game build is / is not the one it knows (the same exe, size and
    time), None when not checked yet."""
    k = _xbox_game_key(exe) if exe else None
    return XBOX_GAME['ok'] if k is not None and XBOX_GAME['key'] == k else None


def _xbox_game_note(exe, ok):
    XBOX_GAME.update(key=_xbox_game_key(exe), ok=ok)


def _xbox_last(w):
    """The last refusal of Read from Xbox for the folders in use now ({code, detail}), or None."""
    if XBOX_LAST['code'] and XBOX_LAST['where'] == (str(w['data']), str(w['exe'])):
        return {'code': XBOX_LAST['code'], 'detail': XBOX_LAST['detail']}
    return None


def xbox_view():
    """state.xbox: is there a VODKA data folder with story saves and the game on this PC (what named them, never a path:
    POST /api/xbox_paths {"look": true} gives the page the folders' last names), and the open Xbox session."""
    if xbox_saves is None:
        return {'available': False}
    w = _xbox_where()
    on = xbox_mode()
    slots = (STATE.get('slots') or []) if on else []
    acc = _xbox_account() if on and STATE.get('session') else {}
    written = any((acc.get('src') or {}).get(k, {}).get('shas') != v.get('shas') for k, v in (acc.get('orig') or {}).items())
    game_ok = _xbox_game_ok(w['exe']) if w['gameFound'] else None
    return {'available': os.name == 'nt', 'dataFound': w['dataFound'], 'gameFound': w['gameFound'], 'on': on,
            'savesFound': w['saves'] > 0, 'ready': os.name == 'nt' and w['saves'] > 0 and w['gameFound'] and game_ok is not False,
            'dataFrom': w['dataFrom'], 'gameFrom': w['gameFrom'], 'gameOk': game_ok,
            # 2026-12-15: a chosen folder that is gone (passed over), and why the saves could not be read at start / last time
            'dataGone': w['dataGone'], 'gameGone': w['gameGone'], 'lastError': _xbox_last(w),
            'user': (acc.get('user') or None) if on else None, 'slots': len(slots), 'written': bool(written),
            'canRestore': bool(written) or any(s.get('modified') or s.get('base') for s in slots)}


def xbox_paths_post(body):
    """POST /api/xbox_paths: the user's own save folder and / or game, {"saves": path, "game": path}, or {"pick": "saves" |
    "game"} (the system's folder dialog first; {"cancelled": true} when it was closed). Each is checked (saves: a VODKA data
    folder with story saves, from any folder in it or above it; game: the exe, which the helper must accept) and kept in
    DATA\\xbox_paths.json; nothing is kept when one is refused. {"forget": "saves" | "game"} takes that choice back.
    {} only looks again (Search again). When saves and game are both there (and the game build is not one the helper
    already refused), the saves are read at once (an xbox_open job; the page asked first when changes would be dropped).
    envWins: what was kept but is not used, because GSE_XBOX_DATA / GSE_XBOX_GAME names it.
    {"look": true}: nothing but the answer's `where`, the last two names of the folders in use (never a whole path) and
    what named them, for the page to show."""
    if xbox_saves is None or os.name != 'nt':
        raise Fail('xbox_not_found', 'Xbox (VODKA) saves need Windows.')
    body = body if isinstance(body, dict) else {}
    if body.get('look') is True:
        return {'ok': True, 'where': _xbox_where_view(_xbox_where(force=True))}
    want = {k: body[k] for k in ('saves', 'game') if isinstance(body.get(k), str) and body[k].strip()}
    if body.get('pick') in ('saves', 'game'):
        got = pick_folder(XBOX_PICK_TITLE[body['pick']])
        if not got:
            return {'ok': True, 'cancelled': True}
        want[body['pick']] = got
    keep = {}
    if 'saves' in want:
        data = xbox_saves.normalise_data(want['saves'])
        if data is None:
            raise Fail('xbox_bad_saves', XBOX_BAD_SAVES)
        if not xbox_saves.count_story(data):
            raise Fail('xbox_no_saves', XBOX_NO_SAVES)
        keep['data'] = data
    if 'game' in want:
        exe = xbox_saves.normalise_game(want['game'])
        if exe is None:
            raise Fail('xbox_bad_game', XBOX_BAD_GAME)
        xbox_saves.RUNNER['fn'] = _xbox_runner
        try:
            xbox_saves.check_game(exe)
        except xbox_saves.XboxError as e:
            raise _xbox_fail(e)
        _xbox_game_note(exe, True)
        keep['game'] = exe
    # 2026-12-15 {"forget": "saves" | "game"}: the user's choice taken back (VODKA's settings or default folder again)
    forget = {'saves': 'data', 'game': 'game'}.get(body.get('forget'))
    if keep or forget:
        try:
            xbox_saves.write_choice(**keep, **({forget: None} if forget and forget not in keep else {}))
        except OSError as e:
            raise Fail('xbox_write_failed', 'The folder could not be kept (%s).' % type(e).__name__)
        if keep:
            log('Xbox: the %s chosen by the user' % ' and '.join({'data': 'save folder', 'game': 'game'}[k] for k in keep))
        if forget:
            log('Xbox: the user\'s %s taken back' % {'data': 'save folder', 'game': 'game'}[forget])
    w = _xbox_where(force=True)
    job = None
    if w['saves'] and w['gameFound'] and _xbox_game_ok(w['exe']) is not False and JOB['status'] != 'running':
        job = start_job('xbox_open', job_xbox_open)
    # a choice kept while GSE_XBOX_DATA / GSE_XBOX_GAME is set is not used until that is gone: the page says so
    env = sorted(k for k in keep if w[k + 'From'] == 'env')
    return {'ok': True, 'job': job, 'kept': sorted(keep), 'envWins': env, 'where': _xbox_where_view(w)}


def _xbox_where_view(w):
    return {'dataPath': xbox_saves.short_path(w['data']), 'gamePath': xbox_saves.short_path(w['exe'].parent if w['exe'] else None),
            'dataFrom': w['dataFrom'], 'gameFrom': w['gameFrom'], 'dataFound': w['dataFound'], 'gameFound': w['gameFound'],
            'saves': w['saves']}


def xbox_autostart():
    """Xbox-only edition, at start: VODKA's saves and game found, the saves are read at once (the page shows them without
    a click). Nothing found: the page's start screen says what is missing."""
    try:
        w = _xbox_where(force=True)
        if os.name == 'nt' and w['saves'] and w['gameFound']:
            with LOCK:
                free = JOB['status'] != 'running' and not STATE.get('session')
            if free:
                start_job('xbox_open', job_xbox_open)
    except Exception as e:                    # never stops the editor: Search again / Read from Xbox are on the page
        note('Xbox: reading the saves at start skipped: %r' % e)


def _xbox_account(sess=None):
    try:
        v = json.loads((Path(sess or STATE['session']) / 'account.json').read_text('utf-8'))
        return v if isinstance(v, dict) and v.get('platform') == 'xbox' else {}
    except (OSError, ValueError, TypeError):
        return {}


def _xbox_account_write(sess, acc):
    tmp = Path(sess) / 'account.json.tmp'
    tmp.write_text(json.dumps(acc), 'utf-8')
    os.replace(tmp, Path(sess) / 'account.json')


def _xbox_paths(need_game=True):
    """(data folder, game exe) of VODKA on this PC, or Fail with what is missing."""
    if xbox_saves is None or os.name != 'nt':
        raise Fail('xbox_not_found', 'Xbox (VODKA) saves need Windows.')
    XBOX_PATHS['t'] = 0.0                       # the page's view looks again too
    data, exe = xbox_saves.find_paths()
    if not data or not xbox_saves.saves_root(data).is_dir():
        raise Fail('xbox_not_found', XBOX_NOT_FOUND)
    if need_game and (not exe or not exe.is_file()):
        raise Fail('xbox_no_game', XBOX_NO_GAME)
    return data, exe


def _xbox_runner(args, timeout):
    """xbox_saves' helper as every helper of the editor: main.py --mod (the exe itself when built), in the engine's job."""
    with subprocess.Popen(py_cmd('xbox_crypt', *args), cwd=str(DATA), env=vendor_env(), stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace', creationflags=NOWIN) as p:
        tie_to_engine(p)
        try:
            out, err = p.communicate(timeout=timeout)
        except BaseException:
            p.kill()
            p.communicate()
            raise
    return p.returncode, out, err


def _xbox_new_slot(name, dec, user, info):
    """A slot of the page for one Xbox save (the fields read_slot gives a PS5 save)."""
    f = Path(dec) / name
    mp = money_policy()
    try:
        data = f.read_bytes()
        scan = scan_save(data, mp); locked = False
    except (money.SaveError, struct.error, ValueError, IndexError, KeyError, TypeError):     # not a save this editor reads
        scan = {'items': [], 'ledger': None}; locked = True
    progress, game_saved = (None, None) if locked else swap_info(f)
    pct = info.get('percent')         # the % the game's Load menu shows (the ASAV header) first, the save's own count else
    menu_pct = round(float(pct), 1) if isinstance(pct, (int, float)) and 0 < pct <= 100 else None
    if menu_pct is not None:
        progress = menu_pct
    title = str(info.get('title') or '')[:80]
    return {'file': name, 'inner': name, 'subtitle': title, 'revision': '', 'dir': str(dec), 'account': 'xbox:' + user,
            'items': scan['items'], 'ledger': scan['ledger'], 'modified': False, 'changes': [], 'locked': locked,
            'garageFree': scan.get('garageFree'), 'policySig': policy_sig(mp), 'progress': progress, 'gameSaved': game_saved,
            'menuSaved': _menu_saved(info.get('time')), 'menuTitle': title or None, 'platform': 'xbox',
            'menuPct': menu_pct,
            # the game's Autosave (its header flag; the English game also starts its title so): the page names it and warns,
            # as for a PS5's memory.dat
            'auto': bool(info.get('autosave')) or title.lower().startswith('(autosave)')}


def job_xbox_open():
    """Read from Xbox (_xbox_open). Review 2026-12-15: a refusal the user has to act on (XBOX_KEEP: the game version, no
    readable save, a folder missing) is kept for these folders, so the start screen keeps saying it after Back
    (state.xbox.lastError); a read that works forgets it."""
    try:
        _xbox_open()
    except Fail as e:
        if e.code in XBOX_KEEP and xbox_saves is not None:
            try:
                data, exe = xbox_saves.find_paths()
            except OSError:
                data = exe = None
            XBOX_LAST.update(where=(str(data), str(exe)), code=e.code, detail=e.detail or '')
        raise
    XBOX_LAST.update(where=None, code=None, detail=None)


def _xbox_open():
    """Read from Xbox: the story saves of the VODKA user who saved last, as a new session (see above)."""
    stage('xbox_reading')
    data, exe = _xbox_paths()
    xbox_saves.RUNNER['fn'] = _xbox_runner
    user, recs = xbox_saves.pick_user(data)
    if not recs:
        raise Fail('xbox_no_saves', XBOX_NO_SAVES)
    root = DATA / 'consoles' / XBOX_HOST_ID / 'sessions'
    root.mkdir(parents=True, exist_ok=True)
    while True:
        sess = root / time.strftime('%Y%m%d-%H%M%S')
        try:
            sess.mkdir()
            break
        except FileExistsError:
            time.sleep(1)
    with LOCK:
        JOB['progress'] = {'done': 0, 'total': len(recs), 'percent': 0.0}
    slots, src = [], {}
    try:
        for n, rec in enumerate(recs, 1):
            name = rec['name']
            x = sess / 'xbox' / name
            x.mkdir(parents=True)
            for f in sorted(rec['path'].iterdir()):
                if f.is_file() and not f.name.endswith('.tmp'):
                    shutil.copyfile(f, x / f.name)
            rec['shas'] = xbox_saves.file_shas(x)
            xbox_saves.check_same(data, rec)            # it did not change while it was copied
            dec = sess / 'dec' / name
            dec.mkdir(parents=True)
            try:
                xbox_saves.unpack(exe, x / '0', dec / name)
                _xbox_game_note(exe, True)
            except xbox_saves.XboxError as e:
                if e.code == 'xbox_game_version':
                    _xbox_game_note(exe, False)
                    raise
                log('Xbox: %s cannot be read (%s); left out' % (name, e.detail[:80]))
                shutil.rmtree(dec, ignore_errors=True)
                continue
            shutil.copyfile(dec / name, sess / 'xbox' / (name + '.jsav'))
            slots.append(_xbox_new_slot(name, dec, user, rec['info']))
            src[name] = {'name': name, 'user': user, 'container': rec['container'], 'dir': rec['dir'], 'rel': rec['rel'],
                         'version': rec['version'], 'shas': rec['shas']}
            with LOCK:
                JOB['progress'] = {'done': n, 'total': len(recs), 'percent': round(100.0 * n / len(recs), 1)}
        if not slots:
            raise Fail('no_story_slot')
        conts = sorted({v['container'] for v in src.values()})    # each save notes its own; the one they share, if they do
        acc = {'platform': 'xbox', 'name': 'Xbox (VODKA)', 'owner': 'xbox:' + user, 'user': user, 'title': xbox_saves.TITLE_ID,
               'container': conts[0] if len(conts) == 1 else None, 'src': src, 'orig': json.loads(json.dumps(src))}
        _xbox_account_write(sess, acc)
        (sess / 'decrypted').write_text('xbox', 'utf-8')
    except xbox_saves.XboxError as e:
        shutil.rmtree(sess, ignore_errors=True)
        raise _xbox_fail(e)
    except BaseException:
        shutil.rmtree(sess, ignore_errors=True)
        raise
    mark_took(slots, 'xbox:' + user, xbox_saves.TITLE_ID)
    with LOCK:
        XBOX.update(data=data, exe=exe, user=user)
        STATE.update(console=dict(XBOX_CONSOLE), paired=True, session=str(sess), user={'id': 'xbox:' + user, 'name': 'Xbox (VODKA)'},
                     entryId=None, title=xbox_saves.TITLE_ID, accounts=[], slots=slots, readyToUpload=False, exportDir=None)
    log('Xbox (VODKA): %d story save(s) read' % len(slots))
    stage('ready')


def _xbox_need():
    if not xbox_mode() or not STATE.get('session') or not XBOX.get('data'):
        raise Fail('no_session', 'Read your saves from Xbox first.')
    acc = _xbox_account()
    if not acc:
        raise Fail('no_session', 'Read your saves from Xbox first.')
    try:
        xbox_saves.ensure_closed()          # checked again by write_one right before each save is committed
    except xbox_saves.XboxError as e:
        raise _xbox_fail(e)
    if not XBOX['exe'] or not Path(XBOX['exe']).is_file():
        raise Fail('xbox_no_game', XBOX_NO_GAME)
    return Path(STATE['session']), acc


def _xbox_unprepare(sess, slot):
    """Drop what is prepared for a slot (an edit, a Save Swap): it is the save as the session holds it again."""
    shutil.rmtree(sess / 'mod' / Path(slot['dir']).name, ignore_errors=True)
    for ext in ('.json', '.dat', '.zip'):
        (sess / 'mod' / (slot['file'] + ext)).unlink(missing_ok=True)
    if slot.get('base'):
        Path(slot['base']).unlink(missing_ok=True)
        Path(slot['base'] + '.json').unlink(missing_ok=True)
    try:
        _use_base(slot, None)
    except (money.SaveError, struct.error, ValueError, IndexError, KeyError, TypeError, OSError) as e:   # never fails what is done already
        log('Xbox: %s cannot be read now (%s)' % (slot['file'], type(e).__name__))
        with LOCK:
            slot.pop('base', None); slot.pop('swappedFrom', None)
            slot.update(items=[], ledger=None, locked=True)
    with LOCK:
        slot['modified'] = False; slot['changes'] = []; slot.pop('editedAt', None); slot.pop('skipped', None)


def _xbox_rebase(sess, slot, jsav):
    """After a write: the session starts from what the Xbox holds now (the next edit builds on it)."""
    dec = Path(slot['dir']) / slot['inner']
    tmp = dec.with_name(dec.name + '.tmp')
    tmp.write_bytes(jsav)
    os.replace(tmp, dec)
    _xbox_unprepare(sess, slot)
    progress, game_saved = swap_info(dec)
    with LOCK:
        if progress is not None and slot.get('menuPct') is None:    # the header's % stays: a write keeps the Load menu's line
            slot['progress'] = progress
        slot['gameSaved'] = game_saved


def _xbox_write(sess, acc, todo, done_stage):
    """Write [(slot, blob 0, blob 1, JSAV)] one save after another (xbox_saves.write_one); each written save is noted in
    account.json at once, so the next write knows it. A failure stops there: the saves written before it stay written."""
    data, exe = XBOX['data'], XBOX['exe']
    work = sess / 'xbox_work'
    work.mkdir(exist_ok=True)
    bset = xbox_saves.lazy_backup_set(XBOX_BACKUPS)      # made once the first save is known unchanged (no empty sets)
    stage('xbox_writing')
    written = []
    try:
        for n, (slot, b0, b1, jsav) in enumerate(todo, 1):
            rec = acc['src'][slot['file']]
            new, dest = xbox_saves.write_one(exe, data, rec, b0, b1, jsav, bset, work)
            rec.update(new)
            written.append((slot, jsav))              # on the Xbox now, whatever happens to the note below
            log('Xbox: %s written as version %d and read back (%d of %d); the version before it is in xbox_backups\\%s'
                % (slot['file'], new['version'], n, len(todo), dest.relative_to(XBOX_BACKUPS).parts[0]))
            try:
                _xbox_account_write(sess, acc)
            except OSError as e:
                raise xbox_saves.XboxError('xbox_write_failed', '%s was written, but the editor could not note it (%s). Read '
                                           'from Xbox again before you change it or put it back.' % (slot['file'], type(e).__name__))
            with LOCK:
                JOB['progress'] = {'done': n, 'total': len(todo), 'percent': round(100.0 * n / len(todo), 1)}
    except xbox_saves.XboxError as e:
        f = _xbox_fail(e)
        if written:
            f.detail = (f.detail + ' ' if f.detail else '') + 'Written: %s.' % ', '.join(s['file'] for s, _ in written)
        raise f
    finally:
        shutil.rmtree(work, ignore_errors=True)
        xbox_saves.trim_backups(XBOX_BACKUPS)
        if written:
            note_took(sess)
            record_history(sess, XBOX_CONSOLE, files={s['file'] for s, _ in written})
            for slot, jsav in written:
                _xbox_rebase(sess, slot, jsav)
            mark_took(STATE['slots'], (STATE.get('user') or {}).get('id'), STATE.get('title'))
            with LOCK:
                STATE['readyToUpload'] = any(s.get('modified') for s in STATE['slots'])
    if done_stage:
        stage(done_stage)


def job_xbox_write():
    """Write to Xbox: every prepared save goes into its VODKA save folder (Trial). Nothing is written when one of them
    changed in VODKA since it was read, or when VODKA runs."""
    stage('xbox_packing')
    sess, acc = _xbox_need()
    mods = [s for s in STATE['slots'] if s.get('modified') and _xbox_slot(s)]
    if not mods:
        raise Fail('nothing_to_upload')
    work = sess / 'xbox_work'
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir()
    todo = []
    try:
        for s in mods:
            rec = acc['src'].get(s['file'])
            if not rec:
                raise Fail('bad_slot')
            vdir = xbox_saves.check_same(XBOX['data'], rec)
            jsav = _doctor_src(s).read_bytes()               # what the last Prepare made (the side copy when the folder could not take it)
            if hashlib.sha256(jsav).hexdigest() != _prepared(sess, s['file']).get('sha'):
                raise Fail('nothing_to_upload', '%s is not prepared completely; press Prepare changes again.' % s['file'])
            if len(jsav) > _slot_room(s):            # every edit and Save Swap: no Xbox save grows past what the game holds
                raise Fail('file_too_big', '%s: the edited save is %d bytes; this save holds at most %d. Nothing was written.'
                           % (s['file'], len(jsav), _slot_room(s)))
            j, o0, o1, n0, n1 = (work / (s['file'] + x) for x in ('.jsav', '.old0', '.old1', '.new0', '.new1'))
            j.write_bytes(jsav)
            shutil.copyfile(vdir / '0', o0)
            shutil.copyfile(vdir / '1', o1)
            xbox_saves.pack(XBOX['exe'], j, o0, o1, n0, n1)
            todo.append((s, n0.read_bytes(), n1.read_bytes(), jsav))
            log('Xbox: %s packed' % s['file'])
    except xbox_saves.XboxError as e:
        shutil.rmtree(work, ignore_errors=True)
        raise _xbox_fail(e)
    _xbox_write(sess, acc, todo, 'xbox_written')


def job_xbox_restore():
    """Put back my original: every save written in this session gets the files it had when it was read (the xbox\\ copies),
    with the same checks as a write; what is only prepared is dropped."""
    stage('xbox_packing')
    sess = Path(STATE['session'])
    acc = _xbox_account(sess)
    if not acc:
        raise Fail('no_session', 'Read your saves from Xbox first.')
    back = [s for s in STATE['slots'] if acc['src'].get(s['file'], {}).get('shas') != (acc.get('orig') or {}).get(s['file'], {}).get('shas')]
    if back:
        sess, acc = _xbox_need()
        todo = []
        for s in back:
            x = sess / 'xbox' / s['file']
            todo.append((s, (x / '0').read_bytes(), (x / '1').read_bytes(), (sess / 'xbox' / (s['file'] + '.jsav')).read_bytes()))
        _xbox_write(sess, acc, todo, None)
    for s in STATE['slots']:
        if s.get('modified') or s.get('base'):
            _xbox_unprepare(sess, s)
    with LOCK:
        STATE['readyToUpload'] = False
    log('Xbox: your saves are as they were when read' + (' (%s written back)' % ', '.join(s['file'] for s in back) if back else ''))
    stage('xbox_written')


# ---- PS5 save limits (Astra XO accounts; see axo_limits.py) ----
# One save = one finished upload that carries an edited save. Restore original is free, a failed upload gets its save back.
# The owner's own copy has no limits at all: tools\build_editor.ps1 -Kind owner writes OWNER_BUILD = True into the build's
# build_kind.py (compiled into the exe). That copy never asks the bridge, so it runs under any Astra XO. The tree says False.
OWNER_BUILD = getattr(build_kind, 'OWNER_BUILD', False) is True
# The free edition (toolsuild_editor.ps1 -Kind free; the GitHub source says so in its own build_kind.py): no Astra XO
# account at all. No save limits, no bridge, no Community saves; the owner-only parts stay off (it is not OWNER_BUILD).
FREE_BUILD = getattr(build_kind, 'FREE_BUILD', False) is True and not OWNER_BUILD
NO_LIMITS = OWNER_BUILD or FREE_BUILD or axo_limits is None
LIMITS = {'t': 0.0, 'v': None, 'busy': False}
LIMITS_LOCK = threading.Lock()
LIMITS_TTL = 20


def _refresh_limits():
    v = None
    try:
        v = axo_limits.access()
    finally:
        with LIMITS_LOCK:
            LIMITS.update(t=time.time(), v=v, busy=False)


def limits_state():
    """{mode, limit, used, left} of the signed-in Astra XO account for the page; None in the owner's copy, outside Astra XO
    or when unknown. Never waits: a value older than 20 s is refreshed in the background."""
    if NO_LIMITS or not AXO_TOKEN or not axo_limits.bridge_port():
        return None
    with LIMITS_LOCK:
        start = time.time() - LIMITS['t'] >= LIMITS_TTL and not LIMITS['busy']
        if start:
            LIMITS['busy'] = True
        v = LIMITS['v']
    if start:
        threading.Thread(target=_refresh_limits, daemon=True).start()
    return dict(v) if v else None


def _note_left(r):
    """A hold, spend or refund answer says how many saves are left: show it now, and check the rest soon."""
    with LIMITS_LOCK:
        v = LIMITS['v']
        if v and r and v.get('mode') == 'limited' and type(r.get('left')) is int:
            used = v['limit'] - r['left'] if type(v.get('limit')) is int else v.get('used')
            LIMITS['v'] = dict(v, left=r['left'], used=used)
        LIMITS['t'] = 0.0


# ---- Paid or free, by the bytes an upload sends (0.3.2, item paid-by-content) ----
# 0.3.1 let an upload go free whenever no slot was marked modified, so a save copied into the transfer library by hand
# after Restore original went to the PS5 with no save held ("finding 11"). Now the bytes decide: an upload is free only
# when every save file it sends is byte for byte (SHA-256) the PS5's own file of that download; anything else holds a
# save first. The PS5's files are noted as the download comes over (note_originals): in memory for this run, and in the
# session's originals.json for a restart. A session downloaded before 0.3.2 uses its orig\ copies (what Restore original
# imports) where they match its pristine\ copies. A free upload has dt_source check every file again as it sends it
# (DT_EXPECT_SHA256): a file changed after Upload was pressed is not sent, and the upload stops with upload_changed. The
# owner's copy (OWNER_BUILD) and the editor outside Astra XO never look: they have no limits.
# Files on this PC can be changed by its user: within one run the reference is the editor's own memory, after a restart
# the session folder (originals.json, or orig\ and pristine\ together for an older session).
ORIGINALS = {}                      # this run: {(session folder, owner, title): {file name: sha256}} as the PS5 sent them
UPLOAD_CHECK = {'expect': None,     # hold_save -> _send_upload, in the upload job's thread: a free upload's files, else None
                'judged': None}     # hold_save -> record_history: upload_check's verdict (None: not priced, owner's copy etc.)
PS5_SAVE_FILE = re.compile(r'/user/home/([0-9a-fA-F]{8})/savedata(?:_prospero)?/([A-Z0-9]{9})/([^/]+)')


def _sha256(f):
    h = hashlib.sha256()
    with open(f, 'rb') as fh:
        for b in iter(lambda: fh.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def _session_key(sess):
    return os.path.normcase(os.path.abspath(str(sess)))


def note_originals(sess, accounts):
    """Right after a download (job_download): the SHA-256 of every file the PS5 sent, per downloaded account, in memory for
    this run and in the session's originals.json for a restart. Only where an upload is priced (hold_save): the owner's
    copy and the editor outside Astra XO hash nothing, keep nothing and write no originals.json (0.3.2 review). Never
    raises: without it the session counts as one downloaded before 0.3.2."""
    if NO_LIMITS or not AXO_TOKEN:
        return
    try:
        files = {}
        for a in accounts:
            if a.get('downloaded'):
                folder = Path(sess) / 'lib' / 'Saves' / a['owner'] / a['title']
                files['%s/%s' % (str(a['owner']).lower(), str(a['title']).upper())] = {
                    f.name: _sha256(f) for f in sorted(folder.iterdir()) if f.is_file()}
        with LOCK:
            for k, v in files.items():
                ORIGINALS[(_session_key(sess),) + tuple(k.split('/'))] = v
        (Path(sess) / 'originals.json').write_text(json.dumps({'files': files}), 'utf-8')
        log('noted the PS5\'s own files of this download: %d' % sum(len(v) for v in files.values()))
    except Exception as e:
        log('the PS5\'s own files of this download were not noted (%s)' % type(e).__name__)


def originals(sess, owner, title):
    """{file name: sha256} of the PS5's own files of the download in `sess`, for account `owner` and game `title`: as noted
    when they came over (this run, else the session's originals.json). A session downloaded before 0.3.2 has its orig
    copies (what Restore original imports) where they match its pristine copies. A file without one never counts as the
    PS5's own."""
    sess, owner, title = Path(sess), str(owner or '').lower(), str(title or '').upper()
    with LOCK:
        mem = ORIGINALS.get((_session_key(sess), owner, title))
    if mem is not None:
        return dict(mem)
    rec = sess / 'originals.json'
    if rec.exists():
        try:
            got = json.loads(rec.read_text('utf-8'))['files']['%s/%s' % (owner, title)]
            return {str(k): str(v).lower() for k, v in got.items() if re.fullmatch(r'[0-9a-fA-F]{64}', str(v))}
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return {}                       # there, but nothing readable for this account: nothing counts as the PS5's own
    try:
        acc = json.loads((sess / 'account.json').read_text('utf-8'))
        acc_owner, acc_title = str(acc['owner']), str(acc['title'])
    except (OSError, ValueError, KeyError, TypeError):
        return {}
    if acc_owner.lower() != owner or acc_title.upper() != title:
        return {}                           # orig\ holds another account's files
    out = {}
    for f in sorted((sess / 'orig').glob('*')):
        twin = sess / 'pristine' / acc_owner / acc_title / f.name
        try:
            if f.is_file() and twin.is_file():
                h = _sha256(f)
                if _sha256(twin) == h:
                    out[f.name] = h
        except OSError:
            pass                            # a copy that cannot be read: that file never counts as the PS5's own
    return out


def upload_plan(lib, entry_id, user_id):
    """[(PS5 path, file name, sha256 now)] of every save file an upload of the transfer library `lib` sends: the save entry
    poc.dt_metadata picks for `entry_id` (its own load_selected_manifest, as _send_upload runs it), each file where
    dt_source looks for it (existing_payload), hashed now. Raises when that cannot be worked out; dt_metadata then fails
    the same way and nothing is sent."""
    if str(VENDOR) not in sys.path:
        sys.path.append(str(VENDOR))        # app imported without main.py (the tests); main.py puts vendor on the path
    from poc.dt_metadata import load_selected_manifest
    src = Path(lib) / 'Transfer-Metadata' / 'metadata.db'
    if not src.is_file():
        raise ValueError('the transfer library has no metadata.db')
    _, entry = load_selected_manifest(str(lib), int(entry_id), str(src), str(user_id).lower())
    return [(str(it['path']), str(it['file']), str(it['sha256']).lower()) for it in entry['files']]


def upload_check():
    """The upload about to start, by the bytes it sends: {'paid': True unless every save file it sends is the PS5's own file
    of this download (originals), 'expect': for a free upload {PS5 path: sha256}, the only files dt_source may then send,
    'changed': the files that are not the PS5's own, 'files': how many it sends}. When that cannot be worked out,
    dt_metadata cannot either and nothing goes to the PS5: edited slots decide then, as in 0.3.1, and a free upload may
    send nothing (expect {})."""
    with LOCK:
        sess, title, entry_id = STATE.get('session'), STATE.get('title'), STATE.get('entryId')
        owner = str((STATE.get('user') or {}).get('id') or '')
        edited = [s['file'] for s in STATE.get('slots') or [] if s.get('modified')]
    try:
        plan = upload_plan(Path(sess) / 'lib', entry_id, owner)
    except Exception as e:
        log('upload check: which files Upload sends cannot be worked out (%s)' % type(e).__name__)
        return {'paid': bool(edited), 'expect': None if edited else {}, 'changed': edited, 'files': 0}
    own, changed = originals(sess, owner, title), []
    for path, name, sha in plan:
        m = PS5_SAVE_FILE.fullmatch(path)
        if not (m and m.group(1).lower() == owner.lower() and m.group(2) == str(title or '').upper() and m.group(3) == name
                and own.get(name) == sha):
            changed.append(name)
    if changed:
        return {'paid': True, 'expect': None, 'changed': changed, 'files': len(plan)}
    return {'paid': False, 'expect': {path: sha for path, _, sha in plan}, 'changed': [], 'files': len(plan)}


def paid_upload():
    """True when the upload about to start would hold a save (user build): see upload_check."""
    return upload_check()['paid']


def hold_save():
    """Holds one save on the Astra XO server before anything goes to the PS5. Returns the ticket, or None for a free upload
    (every save file it sends is the PS5's own file of this download: upload_check; dt_source then checks each one again
    as it sends it), in the owner's copy or outside Astra XO. Raises Fail with a saves_* code when the account may not
    upload."""
    UPLOAD_CHECK['expect'] = None
    UPLOAD_CHECK['judged'] = None               # 0.3.2 review: this upload's verdict, for its History line (record_history)
    if NO_LIMITS or not AXO_TOKEN:
        return None
    chk = upload_check()
    UPLOAD_CHECK['judged'] = chk
    if not chk['paid']:
        UPLOAD_CHECK['expect'] = chk['expect']
        if chk['files']:
            log('free upload: all %d save files are the PS5\'s own files of this download' % chk['files'])
        return None
    if not axo_limits.bridge_port():
        raise Fail('saves_old_loader', 'This Astra XO does not support save limits yet. Update Astra XO.')
    with LOCK:
        psn = (STATE.get('user') or {}).get('name') or ''
        mods = [s for s in STATE['slots'] if s.get('modified')]
        kinds = sorted({str(ch.get('kind')) for s in mods for ch in (s.get('changes') or []) if isinstance(ch, dict) and ch.get('kind')})
    other = [n for n in chk['changed'] if n not in {s['file'] for s in mods}]     # changed on this PC, not by an edit here
    if other:
        log('upload check: not the PS5\'s own file of this download: %s' % ', '.join(other[:8]))
    n = len(mods) or len(other)
    detail = '%d %s: %s' % (n, 'save' if n == 1 else 'saves', ', '.join(kinds) or ('edited' if mods else 'not the PS5\'s own file'))
    try:
        r = axo_limits.hold(psn, detail)
    except axo_limits.LimitError as e:
        raise Fail(e.code, e.detail)
    _note_left(r)
    log('save held for %s (%s)' % (psn or 'this user', 'unlimited' if r['left'] is None else '%d left after this one' % r['left']))
    return r['ticket']


def settle_save(ticket, ok):
    """Spends the held save after a finished upload, or gives it back after a failed one. Never raises."""
    if not ticket:
        return
    r = axo_limits.spend(ticket) if ok else axo_limits.refund(ticket)
    if r is None:
        log('save %s: Astra XO did not confirm it yet' % ('spend' if ok else 'refund'))
    else:
        log('save %s%s' % ('used' if ok else 'given back', ' (sent when Astra XO is online again)' if r.get('queued') else ''))
    _note_left(r)


def job_upload():
    need_key()                                      # 0.3.2: before any save is held (hold_save) or any helper starts
    c = STATE['console']; sess = Path(STATE['session']); lib = sess / 'lib'; up = sess / 'upload'; up.mkdir(exist_ok=True)
    stage('preparing')
    ipv6_for_upload(c)                          # 0.9.2: before a save is held, Windows may ask the user
    ticket = hold_save()                        # before anything reaches the PS5
    try:
        _send_upload(c, lib, up)
    except BaseException:
        settle_save(ticket, False)
        raise
    settle_save(ticket, True)
    time.sleep(3)
    (sess / 'uploaded').touch()                 # 已传回的下载不再自动接上
    note_took(sess)
    stage('uploaded')
    with LOCK:
        STATE['readyToUpload'] = False
    record_history(sess, c)


# 2026-12-07 Trial (owner: "i want a specific save to be uploaded only!", owner copy only until he tested it on his PS5):
# Upload sends only the saves changed here (slots marked modified); every other save stays on the PS5 as it is. The PS5
# does not overwrite a save it has, so the user deletes ONLY those saves there first (the Upload page names them). The
# full library is still downloaded and kept, so Restore original + a normal upload brings everything back.
UPLOAD_ONLY_OK = False   # 2026-12-08 owner: "please remove it! it delete all my other saves": off in every copy


def upload_only_files():
    """The save files Upload sends when 'only changed' is on, or None (off, not offered, nothing changed)."""
    with LOCK:
        if not (UPLOAD_ONLY_OK and STATE.get('uploadOnly')):
            return None
        keep = {s['file'] for s in STATE.get('slots', []) if s.get('modified')}
    return keep or None


def upload_only_filter(manifest_path):
    """Leave only the changed saves in dt_metadata's upload manifest (dt_source sends what it lists and sets the sizes
    from it). Returns how many files go, or 0 when the whole library goes as before."""
    keep = upload_only_files()
    if not keep:
        return 0
    doc = json.loads(Path(manifest_path).read_text())
    n = 0
    for entry in doc.values():
        if not isinstance(entry, dict) or not isinstance(entry.get('files'), list):
            continue
        files = [f for f in entry['files'] if f.get('file') in keep]
        if not files:
            raise Fail('upload_failed', 'Only changed saves: none of them is in the upload. Turn it off, or press Retry.')
        entry['files'] = files
        n += len(files)
    Path(manifest_path).write_text(json.dumps(doc, indent=2) + chr(10))
    log('Upload only changed saves (Trial): %d file(s): %s' % (n, ', '.join(sorted(keep))))
    return n


def set_upload_only(on):
    """/api/upload_only {on}: the Upload page's switch (owner copy only)."""
    if not UPLOAD_ONLY_OK:
        raise Fail('bad_request', 'not in this copy')
    with LOCK:
        STATE['uploadOnly'] = on is True
    return {'uploadOnly': on is True}


def power_reply_line(line):
    """dt_source's line for each power request of the PS5 during an upload: which reply the PS5 got (original or
    extended) and whether its data comes over IPv4 or IPv6, with no address or ID in it. It goes to Show details, and
    whether this PS5 asks for IPv6 is remembered (0.9.1). Since 0.9.2 such a PS5 always gets a reply: over IPv4 when this
    PC has no IPv6 address for it (dt_source.pick_way)."""
    log(line[max(0, line.lower().find('[compat]')):])      # without the helper's "[dt] " prompt, if it shares the line
    if 'extended reply' in line or 'original reply' in line:
        note_ipv6_need('extended reply' in line or 'asked for IPv6' in line)


# 0.9.1 (the owner: "Everyone is complaining about this please fix this !"): a PS5 that fetches its saves over IPv6 found no
# IPv6 address on this PC. 0.9.2 ("let it be automation"): the upload turns IPv6 on by itself (ipv6_for_upload; Windows asks the
# user first), dt_source goes through this PC's addresses by itself (pick_way), and what worked is remembered per PS5
# (dataWay). state.ipv6 tells the page; POST /api/ipv6_on does it again for a user who said No.
IPV6 = {'host': None, 't': 0.0, 'v': None, 'busy': False, 'last': None, 'stop': False}
IPV6_FRESH = 2.0                # seconds a look at this PC's network adapters is kept


def note_ipv6_need(need):
    """Remember, for this PS5 and its system software, whether it asks for its saves over IPv6 (its own power request)."""
    c = STATE.get('console')
    try:
        rec = {'firmware': c['firmware'], 'need': bool(need)}
        if console_settings(c['hostId']).get('ipv6') != rec:
            save_console_settings(c['hostId'], ipv6=rec)
    except Exception as e:              # no console in use (a test), or the folder cannot be written: ask again next time
        log('IPv6: not remembered (%s)' % type(e).__name__)


def ipv6_view():
    """state.ipv6: {ok, adapter, windows, fix} of engine/ipv6.py's status for the PS5 in use, `need` (True / False: this PS5
    asked for IPv6 or not, with the system software it has now, False too when it came over IPv4 all the same the last
    time; None: not known yet), `busy` (Windows is asking the user)
    and `last` (what the last click on Turn on IPv6 brought). None without a PS5. Reads this PC's adapters only."""
    c = STATE.get('console')
    if ipv6 is None or not c:
        return None
    now = time.monotonic()
    if IPV6['host'] != c['host']:
        IPV6.update(host=c['host'], v=None, last=None)
    v = IPV6['v']
    if v is None or not IPV6['busy'] and now - IPV6['t'] >= IPV6_FRESH:     # busy: the connection may be away for a moment
        v = ipv6.status(c['host'])
        IPV6.update(v=v, t=now)
    kept = console_settings(c['hostId'])
    rec = kept.get('ipv6')
    need = rec.get('need') if isinstance(rec, dict) and rec.get('firmware') == c.get('firmware') else None
    if kept.get('dataWay') == 'ipv4':
        need = False
    return dict(v, need=need if isinstance(need, bool) else None, busy=IPV6['busy'], last=IPV6['last'])


def ipv6_on():
    """POST /api/ipv6_on: turn IPv6 on for the network adapter this PC uses for the PS5. Answers at once; state.ipv6.busy is
    true until the user answered Windows, then state.ipv6.last says what came of it (engine/ipv6.py, turn_on)."""
    c = STATE.get('console')
    if ipv6 is None or not c:
        raise Fail('no_console')
    ipv6_view()
    with LOCK:
        if IPV6['busy']:
            return
        IPV6.update(busy=True, last=None)

    def work():
        try:
            last = ipv6.turn_on(c['host'])
        except Exception as e:
            log('IPv6: %s: %s' % (type(e).__name__, e))
            last = 'failed'
        log('Turn on IPv6 for this PC\'s network connection: %s' % last)
        with LOCK:
            IPV6.update(busy=False, last=last, v=None)
    threading.Thread(target=work, daemon=True).start()


def ipv6_for_upload(c):
    """0.9.2: the upload turns IPv6 on by itself when it is off for the PS5's network adapter, unless this PS5 is known to come
    over IPv4 or Windows could not help the last time (none, restart). The upload goes on whatever Windows or the user
    answers: without IPv6 the PS5 gets this PC's IPv4 address."""
    v = ipv6_view()
    if (not v or v['ok'] is not False or not v['fix'] or v['need'] is False or v['last'] in ('none', 'restart')
            or same_subnet(c['host']) is False or c['host'].startswith('127.')):        # 127.: a test, never a PS5
        return
    log('IPv6 is off for this PC\'s network connection: turning it on, Windows asks for permission')
    IPV6['stop'] = False
    ipv6_on()
    while IPV6['busy']:
        if IPV6['stop']:                # Cancel: no helper runs yet, so this ends the job (as a helper that is gone does)
            raise Fail('upload_failed', 'process ended')
        time.sleep(0.2)


def no_save_to_use():
    """True when the signed-in Astra XO account has no save to use (Off, or limited with none left) by the limits the page
    shows right now (limits_state's value: nothing is asked, nothing waits), by the page's own rule (app.js savesBlocked).
    False when it can pay, has no limits, or that is not known yet. upload_changed's detail then leaves Upload again out
    (guard_detail), as the page does (0.3.2 final check)."""
    if NO_LIMITS or not AXO_TOKEN or not axo_limits.bridge_port():
        return False
    with LIMITS_LOCK:
        v = LIMITS['v']
    if not isinstance(v, dict):
        return False
    left = v.get('left')
    return v.get('mode') == 'off' or (v.get('mode') == 'limited' and not (type(left) is int and left > 0))


def guard_detail(line, no_save=None):
    """job.error.detail for dt_source's line "[guard] not sent: <file> (...)" (0.3.2, paid-by-content): a file of a free
    upload was no longer the PS5's own when the PS5 asked for it, so nothing of that save went. No path or ID in it.
    Restore original puts every such file back (restore_by_content, 0.3.2 review), so that way is free. With no save to
    use (`no_save`; None: no_save_to_use(), Off or none left) Upload again cannot send the file, so the advice leaves it
    out (0.3.2 final check); for an account that can pay, or whose limits are not known, the text is as before."""
    if no_save is None:
        no_save = no_save_to_use()
    m = re.search(r'\[guard\] not sent: ([\w.-]{1,80})', line)
    detail = ('%s changed after Upload was pressed, so it was not sent (a free upload sends only the PS5\'s own files). '
              'Press Restore original first to send them for free' % (m.group(1) if m else 'A save file'))
    return detail + ('.' if no_save else '; Upload again sends this file as it is and uses one of your saves.')


def _send_upload(c, lib, up):
    """Sends the transfer library to the PS5. Returns only when the PS5 took every file."""
    run_tool(['poc.dt_metadata', '--output', str(up / 'generated-metadata.db'), '--user-id', STATE['user']['id'], '--assets', str(lib),
              '--user-name', STATE['user']['name'], '--manifest-output', str(up / 'generated-upload-manifest.json'),
              '--source', str(lib / 'Transfer-Metadata' / 'metadata.db'), '--entry-id', str(STATE['entryId'])])
    total = len(list((lib / 'Saves' / STATE['user']['id'] / STATE['title']).glob('sdimg_*')))
    if UPLOAD_CHECK.get('expect') is None:
        total = upload_only_filter(up / 'generated-upload-manifest.json') or total
    env = {'DT_METADATA': str(up / 'generated-metadata.db'), 'DT_ASSETS': str(lib), 'DT_MANIFEST': str(up / 'generated-upload-manifest.json'),
           'DT_UPLOAD_KIND': 'save', 'DT_LOG': str(up / 'dt-source.log'), 'DT_PAIRING_PREFIX': str(prefix_path()), 'DT_EXPECTED_HOST_ID': c['hostId'],
           'DT_AUTO_POWER': '1', 'DT_PORT': '1004', 'DT_DATA_PORT': '1005', 'DT_DISCOVERY_PORT': '1006', "DT_HOST_NAME": "AstraXO",
           'DT_ORACLE_HOST': '127.0.0.1', 'DT_ORACLE_PORT': str(relay().port), 'DT_SYSTEM_VERSION': c['firmware']}
    # GSE_ADVERTISE=1 (2026-12-10) switches the Mac way on for Linux or Windows too: something to try when the PS5 does
    # not list this PC on Wi-Fi (docs/LINUX.md). Without it nothing changes.
    if MAC or os.environ.get('GSE_ADVERTISE') == '1':     # Mac 走 Wi-Fi 时常收不到主机的搜索广播：让传回程序主动向主机报到
        env['DT_CONSOLE_IP'] = c['host']
    # 0.3.2: no DT_PS5_PRO. dt_source picks each reply from the PS5's own power request; a saved ps5Pro is ignored.
    expect, UPLOAD_CHECK['expect'] = UPLOAD_CHECK['expect'], None     # 0.3.2: hold_save found a free upload (paid-by-content)
    if expect is not None:          # dt_source then sends only these files, the PS5's own, each one checked as it goes
        env['DT_EXPECT_SHA256'] = json.dumps(expect)
    way = console_settings(c['hostId']).get('dataWay')
    if way:                         # 0.9.2: how this PS5 came for its saves the last time, tried first
        env['DT_DATA_WAY'] = way
    rl = RELAY['r']; fails0 = getattr(rl, 'fails', 0)    # the relay this upload uses (made by relay() above)
    p = spawn(['poc.dt_source'], env=env)
    stage('waiting_console')
    files = 0; finished = False
    met = False                 # the PS5 has connected: the helper's ports were opened, so no later line is a refused port
    way, ways, tried = None, set(), set()       # 0.9.2: the way this PS5 was told, all this PC has, those that failed
    asked_ipv6 = False                  # this PS5 asks for IPv6, got its reply, and no data connection came yet
    # 2026-12-05: when GarlicSaves cannot give the transfer key, the PS5 stops ("data failed to transfer") but dt_source
    # keeps listening for it. Stop our own helper (this Popen, never by name) so the job ends with a clear error.
    key_gone = {'v': False}
    def _key_watch():
        while p.poll() is None:
            if getattr(rl, 'fails', 0) > fails0:
                key_gone['v'] = True
                time.sleep(6)               # the PS5 sees the closed key channel first
                try:
                    p.kill()
                except OSError:
                    pass
                return
            time.sleep(0.5)
    threading.Thread(target=_key_watch, daemon=True).start()
    for line in p.stdout:
        line = line.rstrip(); low = line.lower()
        if 'srch' in low or not line:
            continue
        if '[tcp] connection from' in low:
            met = True
            stage('console_connected', hint=None)
        elif 'gfp5 id=' in low and files == 0:
            stage('transferring')
        elif 'gfp5 file complete' in low:
            files += 1
            with LOCK:
                JOB['progress'] = {'files': files, 'total': total, 'percent': round(min(100.0, files * 100.0 / max(1, total)), 1)}
        elif 'response complete cmd=0xb3' in low:
            finished = True
        elif 'response complete cmd=0x94' in low:
            if finished and files:
                break
            if files == 0:
                # 主机看完清单就走了：通常是主机上还留着同名存档
                with LOCK:
                    JOB['hint'] = 'console_has_save'
                stage('waiting_console')
        elif '[compat] power request' in low:
            asked_ipv6 = 'data over ipv6' in low or 'asked for ipv6' in low
            power_reply_line(line)
        elif '[compat] way ' in low:
            m = re.search(r'\[compat\] way ([\w-]+) \(this pc has ([\w, -]+)\)', low)
            if m:
                way, ways = m[1], set(m[2].split(', '))
            log(line[low.find('[compat]'):])
        elif '[compat] no data connection' in low:
            log(line[low.find('[compat]'):])
        elif '[data] connection from' in low:
            if asked_ipv6 and way and console_settings(c['hostId']).get('dataWay') != way:
                save_console_settings(c['hostId'], dataWay=way)         # its next upload starts with the way that works
            asked_ipv6 = False
            with LOCK:
                if JOB.get('hint') in ('ipv6_no_data', 'ipv6_router'):  # it came after all
                    JOB['hint'] = None
        elif '[cmd] session ended' in low and asked_ipv6 and not files:
            # this PS5 took the reply and did not come for the data (it shows NW-102264-5 or another NW code). The helper waits
            # on, and the PS5's next start gets the next way by itself. Without any IPv6 address here: hint no_ipv6 (turn it
            # on); when every way failed once: hint ipv6_router (the VPN, the router or a phone hotspot)
            asked_ipv6 = False
            tried.add(way)
            stage('waiting_console', hint='no_ipv6' if ways == {'ipv4'} else 'ipv6_router' if ways <= tried else 'ipv6_no_data')
        elif '[guard] not sent' in low:     # 0.3.2: a file of a free upload changed after Upload was pressed (not sent)
            raise Fail('upload_changed', guard_detail(line))
        elif 'address already in use' in low or 'winerror 10048' in low or 'winerror 10013' in low:
            raise Fail('port_in_use', line)
        elif LINUX and not met and PORT_DENIED.search(line):
            raise Fail('port_denied', LINUX_PORTS)
        elif 'traceback' in low or 'error' in low:
            log(line)
    if not (finished and files) and key_gone['v']:
        raise Fail('garlic_unreachable', 'GarlicSaves could not make the PS5 transfer key (its server answered with an error), '
                                         'so the PS5 stopped the transfer. Nothing on the PS5 changed. Wait a minute, then press Retry.')
    if not (finished and files):
        raise Fail('upload_failed', 'process ended')


# ---------------- History and health check ----------------
HISTORY_FILE = DATA / 'history.jsonl'


def record_history(sess, c, files=None):
    """One line per finished upload (History page): when, which PS5 and account, and what changed. Where an upload is
    priced by its bytes (hold_save, the user build under Astra XO; 0.3.2 review) "restored" (the page's "Originals
    restored") means the upload was free, "paid" whether it used a save, and "notOwn" names the files that were not the
    PS5's own with no edit made here; a free upload lists no change. Elsewhere, as before, the slots marked modified."""
    try:
        judged = UPLOAD_CHECK.get('judged')
        with LOCK:
            user = STATE.get('user') or {}
            slots = [{'file': s['file'], 'subtitle': s.get('subtitle', ''), 'changes': s.get('changes', [])}
                     for s in STATE.get('slots', []) if s.get('modified') and (files is None or s['file'] in files)]
        rec = {'t': round(time.time()), 'console': c.get('name'), 'host': c.get('host'), 'account': user.get('name'),
               'owner': user.get('id'), 'session': sess.name, 'slots': slots, 'restored': not slots}
        if c.get('platform'):                   # 2026-12-14: a Write to Xbox (files: the saves it wrote; no PS5 save limits)
            rec['platform'] = c['platform']
        elif judged is not None:
            paid, edited = bool(judged.get('paid')), {s['file'] for s in slots}
            rec.update(slots=slots if paid else [], restored=not paid, paid=paid,
                       notOwn=[str(n) for n in judged.get('changed') or [] if n not in edited][:8])
        DATA.mkdir(parents=True, exist_ok=True)
        with open(HISTORY_FILE, 'a', encoding='utf-8') as f:
            f.write(json.dumps(rec, ensure_ascii=False) + '\n')
    except Exception as e:
        log('history not saved: %r' % e)


HISTORY_CLEARED, HISTORY_CLEARED_KEEP = DATA / 'history-cleared', 10


def clear_history():
    """POST /api/history_clear (owner's ask 2026-12-02: the History page can be cleared). The list is moved aside into
    data/history-cleared/history-<time>.jsonl (the newest HISTORY_CLEARED_KEEP kept), not deleted. History is only shown
    on the History page: nothing else reads it."""
    if JOB['status'] == 'running':
        raise Fail('busy')
    if not HISTORY_FILE.is_file():
        return 0
    try:
        n = sum(1 for line in HISTORY_FILE.read_text('utf-8').splitlines() if line.strip())
    except OSError:
        n = 0
    HISTORY_CLEARED.mkdir(parents=True, exist_ok=True)
    os.replace(HISTORY_FILE, HISTORY_CLEARED / ('history-%s.jsonl' % time.strftime('%Y%m%d-%H%M%S')))
    for old in sorted(HISTORY_CLEARED.glob('history-*.jsonl'), reverse=True)[HISTORY_CLEARED_KEEP:]:
        try:
            old.unlink()
        except OSError:
            pass
    log('History cleared (%d uploads); the old list is kept in %s' % (n, HISTORY_CLEARED))
    return n


def read_history(limit=300):
    try:
        lines = HISTORY_FILE.read_text('utf-8').splitlines()
    except OSError:
        return []
    out = []
    for line in reversed(lines):
        try:
            out.append(json.loads(line))
        except ValueError:
            continue
        if len(out) >= limit:
            break
    return out


def diagnose():
    """Health check: each item says ok / warn / fail / info and, when not ok, how to fix it. Runs the slow checks together."""
    from concurrent.futures import ThreadPoolExecutor
    c = STATE.get('console'); res = {}

    def put(cid, title, status, detail, fix=''):
        res[cid] = {'id': cid, 'title': title, 'status': status, 'detail': detail, 'fix': fix}
    if XBOX_ONLY and xbox_saves is not None:     # 2026-12-14 Xbox-only edition: VODKA's saves and game, VODKA, disk, app
        return diagnose_xbox(put, res)
    if c and c.get('platform') == 'xbox':        # 2026-12-14: Xbox (VODKA) saves are open, no PS5 in use
        x = xbox_view()
        put('xbox', 'Xbox (VODKA) saves', 'ok' if x.get('dataFound') and x.get('gameFound') else 'warn',
            '%d story saves open' % x.get('slots', 0), '' if x.get('gameFound') else XBOX_NO_GAME)
        c = None

    def internet():
        ok = G.reachable()
        if not ok and getattr(G, 'server_down', False) is True:     # 1.0.1: GarlicSaves' own server fails (HTTP 5xx); this PC reached it
            put('internet', 'Internet and GarlicSaves', 'fail', 'GarlicSaves is down right now: its server answers with an error',
                'Not your PC or Astra XO. Wait a few minutes, then run the check again.')
            return
        put('internet', 'Internet and GarlicSaves', 'ok' if ok else 'fail', 'garlicsaves.com answers' if ok else 'garlicsaves.com did not answer',
            '' if ok else 'Check this PC’s internet, VPN or proxy, then run the check again.')

    def console():
        if not c:
            put('console', 'PS5 answers on the network', 'warn', 'No PS5 selected yet', 'Click Change PS5 and pick your console.'); return
        try:
            found = probe_host(c['host'])
        except Exception:
            found = None
        put('console', 'PS5 answers on the network', 'ok' if found else 'fail',
            '%s answers at %s' % (c['name'], c['host']) if found else '%s did not answer at %s' % (c['name'], c['host']),
            '' if found else 'Turn the PS5 on (home screen, not rest mode) on the same router. If its address changed, click Change PS5 and search again.')

    def network():
        if not c:
            return
        same = same_subnet(c['host'])
        put('network', 'Same network as the PS5', 'ok' if same else ('warn' if same is None else 'fail'),
            'This PC and the PS5 share a network' if same else 'This PC and the PS5 look like different networks',
            '' if same else 'Connect both to the same router. Downloads can still work, but uploads need the same network.')

    def over_ipv6():                    # 0.9.1: only for a PS5 that is not known to fetch its saves over IPv4
        v = ipv6_view()
        if v and v['need'] is not False and v['ok'] is not None:
            put('ipv6', 'IPv6 for the upload', 'ok' if v['ok'] else 'info' if v['fix'] else 'warn',
                'On for this PC’s network connection' if v['ok'] else 'Off for this PC’s network connection. %s fetches the save over IPv6'
                % ('Your PS5' if v['need'] else 'A PS5 Pro, a PS5 Slim and some others'),
                '' if v['ok'] else 'The upload turns it on by itself. Choose Yes when Windows asks.' if v['fix']
                else 'Open the settings of this network connection and set IPv6 to automatic.')

    def other_apps():
        try:
            import psutil
            names = [(p.info.get('name') or '').lower() for p in psutil.process_iter(['name'])]
        except Exception:
            names = []
        found = sorted({label for n in names for key, label in (('ninjasaves', 'NinjaSaves'), ('garlictransfer', 'GarlicTransfer'),
                                                                 ('cloudhexer', 'CloudHexer')) if key in n})
        put('apps', 'No other PS5 transfer app open', 'ok' if not found else 'warn', 'None open' if not found else ', '.join(found) + ' is open',
            '' if not found else 'Close %s before you download or upload: it uses the same PS5 transfer connection.' % ' and '.join(found))
    with ThreadPoolExecutor(4) as pool:
        for f in [pool.submit(fn) for fn in (internet, console, network, over_ipv6, other_apps)]:
            try:
                f.result(timeout=25)
            except Exception as e:
                log('health check: %r' % e)
    has_key = bool(CFG.get('workerKey'))
    put('key', 'GarlicSaves key', 'ok' if has_key and KEY_BAD['job'] is None else 'fail',
        'Personal key saved on this PC' if has_key and KEY_BAD['job'] is None else ('GarlicSaves rejected the key' if has_key else 'No key on this PC yet'),
        '' if has_key and KEY_BAD['job'] is None else 'Click “Log in to GarlicSaves” and approve the code in the browser, or paste your own worker key in the GarlicSaves card.')
    if not has_key:                                 # 0.3.2: no key yet: what it is for, and "Log in to GarlicSaves" first
        put('key', 'GarlicSaves key', 'fail', *NO_KEY_HEALTH)
    if c:
        put('paired', 'Paired with this PS5', 'ok' if STATE['paired'] else 'fail', 'Pairing saved' if STATE['paired'] else 'Not paired yet',
            '' if STATE['paired'] else 'Click Start pairing, then on the PS5 choose GarlicTransfer Pairing. Needed once, and again after a PS5 system update.')
    try:
        free = shutil.disk_usage(str(DATA if DATA.exists() else DATA.parent)).free / 1e9
        put('disk', 'Free disk space', 'ok' if free >= 5 else ('warn' if free >= 1 else 'fail'), '%.0f GB free' % free,
            '' if free >= 5 else 'Free some space: each download needs about 0.3 GB.')
    except OSError:
        pass
    put('app', 'App', 'info', 'Version %s · data in %s' % (VERSION, DATA))
    order = ['internet', 'key', 'xbox', 'console', 'paired', 'network', 'ipv6', 'apps', 'disk', 'app']
    return [res[k] for k in order if k in res]


def diagnose_xbox(put, res):
    """Health check of the Xbox-only edition: the save folder, the game, whether VODKA runs, disk space, the app."""
    w = _xbox_where(force=True)
    src = {'env': 'set by GSE_XBOX_*', 'chosen': 'chosen in the editor', 'vodka': 'from VODKA\'s settings', 'default': 'VODKA\'s default folder'}
    if not w['dataFound']:
        put('xboxSaves', 'Xbox save folder', 'fail', 'Not found', 'Press Choose save folder and pick VODKA\'s data folder.')
    else:
        put('xboxSaves', 'Xbox save folder', 'ok' if w['saves'] else 'warn', '%s (%s): %d story saves' % (
            xbox_saves.short_path(w['data']), src.get(w['dataFrom'], '?'), w['saves']), '' if w['saves'] else XBOX_NO_SAVES)
    if not w['gameFound']:
        put('xboxGame', 'Game files', 'fail', 'game_scarlett_master.exe not found', 'Press Choose game folder and pick your GTA VI game folder.')
    else:
        ok = _xbox_game_ok(w['exe'])
        if ok is None and os.name == 'nt':      # review 2026-12-15: the build is checked too (the helper; kept for this exe)
            xbox_saves.RUNNER['fn'] = _xbox_runner
            try:
                xbox_saves.check_game(w['exe'])
                ok = True
            except xbox_saves.XboxError as e:
                ok = False if e.code == 'xbox_game_version' else None
            if ok is not None:
                _xbox_game_note(w['exe'], ok)
        where = '%s (%s)' % (xbox_saves.short_path(w['exe'].parent), src.get(w['gameFrom'], '?'))
        if ok is False:
            put('xboxGame', 'Game files', 'fail', where + ': this game version is not supported (needs v1.0.2.1)',
                'Choose the game files of v1.0.2.1.')
        else:
            put('xboxGame', 'Game files', 'ok' if ok else 'warn', where if ok else where + ': the game version could not be checked')
    try:
        names = xbox_saves.running_vodka()
        put('vodka', 'VODKA closed', 'ok' if not names else 'info', 'Not running' if not names else ', '.join(names) + ' is running',
            '' if not names else 'Quit the game and VODKA before you write to Xbox.')
    except xbox_saves.XboxError:
        put('vodka', 'VODKA closed', 'warn', 'Could not be checked', 'Writing waits until the editor can see that VODKA is closed.')
    try:
        free = shutil.disk_usage(str(DATA if DATA.exists() else DATA.parent)).free / 1e9
        put('disk', 'Free disk space', 'ok' if free >= 2 else ('warn' if free >= 0.5 else 'fail'), '%.0f GB free' % free,
            '' if free >= 2 else 'Free some space: each write keeps a copy of the save first.')
    except OSError:
        pass
    put('app', 'App', 'info', 'Version %s (Xbox edition) · data in %s' % (VERSION, xbox_saves.short_path(DATA)))
    return [res[k] for k in ('xboxSaves', 'xboxGame', 'vodka', 'disk', 'app') if k in res]


# ---------------- HTTP ----------------
def same_subnet(host):
    """电脑和主机是否在同一个 /24 网段。不在的话下载能通，但传回时主机搜不到电脑。"""
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as r:
            r.connect((host, 1006)); mine = r.getsockname()[0]
        return mine.rsplit('.', 1)[0] == host.rsplit('.', 1)[0]
    except OSError:
        return None


OUTFIT_NAMES = DATA / 'outfit_names.json'      # names the user gave whole outfits (the save has only codes), by item id


def outfit_names():
    try:
        d = json.loads(OUTFIT_NAMES.read_text('utf-8'))
        return {str(k): str(v)[:40] for k, v in d.items()} if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def set_outfit_name(item, name):
    item = str(item or '').lower()
    if not re.fullmatch(r'[0-9a-f]{8}', item):
        raise Fail('bad_slot')
    names = outfit_names()
    name = re.sub(r'\s+', ' ', str(name or '')).strip()[:40]
    if name:
        names[item] = name
    else:
        names.pop(item, None)
    DATA.mkdir(parents=True, exist_ok=True)
    OUTFIT_NAMES.write_text(json.dumps(names, ensure_ascii=False, indent=1), 'utf-8')


# ---------------- 0.4.0: catalog, policy, Test mode (plan engine_changes F; notes\contract-0.4.0.md) ----------------
# One policy for both builds: engine\tested.json (hand-edited after each PS5 test on the owner's own account; bundled with
# the build) says which new kinds users get and which trial items they may pick. Test mode (owner build only) opens
# everything for the owner's own PS5 user, marked by its account id. The owner's choices of 2026-12-01 are the switches
# below and in tested.json, one line each.
RELEASE_KINDS = ('phonecars', 'gunkits', 'presets', 'outfitwear', 'garments', 'gunrows', 'gangops')   # tested.json "release"
SRC_KIND = {'phone': 'phonecars', 'gunkit': 'gunkits', 'preset': 'presets', 'named': 'presets', 'outfitwear': 'outfitwear', 'garment': 'garments',
            'gangops': 'gangops'}
ITEMS_MAX = 5832            # choice 4: new things may not push a character over 5,832 Items (the most the game is known to load)
PHONE_LIMIT = 40            # the phone list's 40 (neon_vehicles.LIMIT; Neon Tide's figure, UNPROVEN by us)
TEST_MODE_IN_OWNER_BUILD = True     # choice 1: Test mode exists only in the owner build (tools\build_editor.ps1 -Kind owner)
TEST_MODE_IN_USER_BUILD = True      # owner's choice 2026-12-03: users get Test mode too (for their own PS5 user, switched on by them)
# Owner, 2026-12-03 (later): "remove anything in test mode, just write below them trial thats all, no test mode needed make
# everything visible". So trials are always open wherever Test mode exists: no switch, no Test mode page; each untested
# item keeps its "Trial" label. The library editor still never takes a trial (policy_now(test=False)).
TRIALS_ALWAYS_OPEN = True
# Choice 10: a credit label opens its source page: GTA Wiki its file page, GTABase its page (both from the catalog's own
# data), XenoKing its front page (neon_catalog keeps that off by default; its PAGE_RULES still check the address). None:
# a XenoKing label opens nothing (no_credit_page).
XENOKING_PAGE = 'https://www.xenoverse2saveeditor.fun/'
SG_PAGE = 'https://github.com/NotHGM/save-garage'
CREDIT_KINDS = {'v': 'vehicles', 'w': 'weapons'}
UI_TYPES = {'.woff2': 'font/woff2'}     # 2026-12-10: the page's own fonts (ui/fonts); Windows' list does not know the type
PIC_ROUTE = re.compile(r'/pic/(v|w)/([a-z0-9_]{1,48})\.webp')       # GET /pic/v|w/<stem>.webp?v=<catalog version>
SO_ROUTE = re.compile(r'/pic/s/(so_[0-9a-f]{8}_[0-9a-f]{8})\.webp')   # 0.8.4: a standout's photo (engine\standouts, DKSus17 via Save Garage)
CAR_ROUTE = re.compile(r'/pic/c/([a-z0-9_]{1,48})\.webp')         # Car Studio: a car's picture (engine\rims\cars, via six.mics.dev)
MOD_ROUTE = re.compile(r'/pic/m/([a-z0-9_]{1,48})\.webp')        # Car Studio: a car with one tuning part (engine\rims\mods, via six.mics.dev)
DRAFT_ROUTE = re.compile(r'/pic/d/([0-9a-f]{16})\.webp')        # Community saves: a photo picked for a share (its preview)
COMM_ROUTE = re.compile(r'/pic/k/([0-9a-f]{12})_([0-3])\.webp')     # Community saves: a shared save's photo (engine/community.py)
OUTFIT_ROUTE = re.compile(r'/pic/o/([a-z0-9_]{1,48})\.webp')     # Outfits: the owner's own outfit pictures (engine/rims/outfits, his screenshots)
SHARE_ROUTE = re.compile(r'/pic/share/([a-z0-9_]{1,48})\.webp')  # 0.8.9 Trial: a shared build's picture (engine/rims/shared)
CLOTH_ROUTE = re.compile(r'/pic/g/([a-z0-9_]{1,48})\.webp')      # Clothing: a style's picture (engine/rims/clothes, via six.mics.dev)
TAT_ROUTE = re.compile(r'/pic/t/([0-9a-f]{8})\.webp')            # Tattoos: a tattoo's picture (engine/rims/tattoos, via Game8.co)
RIM_ROUTE = re.compile(r'/pic/r/(rim_[a-z0-9_]{1,48})\.webp')     # Car Studio: a rim's thumbnail (engine\rims, via six.mics.dev)
# 2026-12-10: the page's own files, by their ending. mimetypes asks the Windows registry before its own table, and on
# some PCs the registry says .js is text/plain (an editor or an old installer wrote that). A browser refuses a module
# script of such a type, so the Outfit studio's 3D viewer (ui/sg3d, ui/vendor/three: ES modules) would not load there;
# a style sheet that is not text/css is refused the same way. Each value is what Python's own table says, so nothing
# changes on a PC whose registry is right (engine/test_page_types.py).
PAGE_TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
              '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm'}
RIM_PAGE = 'https://six.mics.dev/vehicles/wheels'
PIC_ID = re.compile(r'[a-z0-9_]{1,48}')
_TESTED = {'key': None, 'doc': {}}
_CATALOG_CACHE = {}         # /api/catalog answers by (file sha256, kind, inv, policy, catalog version); a few at a time
_CATALOG_LOCK = threading.Lock()
REFRESH = {'busy': False}
CREDIT_OPENED = {'url': None, 't': 0.0}



def test_mode_available():
    """Test mode can be switched on in this build: the owner build (choice 1), and since 2026-12-03 the users' build too."""
    return bool((OWNER_BUILD and TEST_MODE_IN_OWNER_BUILD) or (not OWNER_BUILD and TEST_MODE_IN_USER_BUILD))

def tested_path():
    base = getattr(sys, '_MEIPASS', None)                   # frozen: tested.json travels in the build's engine folder
    return Path(base) / 'engine' / 'tested.json' if base else Path(__file__).resolve().parent / 'tested.json'


def tested_doc():
    """engine\\tested.json as a dict, read again when it changes; {} when it is missing, unreadable or not an object, which
    releases nothing and keeps every trial locked (fail closed)."""
    p = tested_path()
    try:
        st = p.stat()
        key = (st.st_mtime_ns, st.st_size)
    except OSError:
        return {}
    if _TESTED['key'] != key:
        try:
            d = json.loads(p.read_text('utf-8'))
        except (OSError, ValueError):
            d = {}
        _TESTED.update(key=key, doc=d if isinstance(d, dict) else {})
    return _TESTED['doc']


def _tested_names(key):
    v = tested_doc().get(key)
    return {str(k).lower() for k in v if isinstance(k, (str, int))} if isinstance(v, (dict, list)) else set()


def test_accounts():
    """The PS5 users (account ids) of this console the owner switched Test mode on for: consoles\\<hostId>\\settings.json."""
    c = STATE.get('console') or {}
    if not c.get('hostId'):
        return []
    v = console_settings(c['hostId']).get('testAccounts')
    return [str(x).lower() for x in v if isinstance(x, str)] if isinstance(v, list) else []


def test_mode_on():
    """Choice 1: Test mode only in the owner build, and only while the PS5 user of this session is one the owner switched
    it on for. Anyone else he edits for never gets it, even when it was left on."""
    if not test_mode_available():
        return False
    if TRIALS_ALWAYS_OPEN:
        return True
    uid = str((STATE.get('user') or {}).get('id') or '').lower()
    return bool(uid) and uid in test_accounts()


def set_test_mode(on):
    """POST /api/test_mode: Test mode on or off for the PS5 user of this session (owner build)."""
    uid = str((STATE.get('user') or {}).get('id') or '').lower()
    if not uid or not (STATE.get('console') or {}).get('hostId'):
        raise Fail('no_test_account')
    if JOB['status'] == 'running':
        raise Fail('busy')
    with LOCK:
        ids = [x for x in test_accounts() if x != uid] + ([uid] if on else [])
        save_console_settings(STATE['console']['hostId'], testAccounts=sorted(set(ids)))
    log('Test mode %s for this PS5 user' % ('on: untested items can be picked' if on else 'off'))
    refresh_slot_rows()


def policy_now(test=None):
    """The 0.4.0 policy (state.policy; notes\\contract-0.4.0.md). Test mode: every kind released, trials open, the phone
    list counts cars only (no row cap: neon_vehicles rule 'cars'), Items only warn, both saved-outfit slot kinds, Tier 1
    weapon copies as Neon Tide writes them (gunrows). Otherwise, in both builds and for every other PS5 user: exactly
    tested.json, which starts with everything off. `test=False` forces the policy without Test mode (the library editor:
    its saves can later be swapped to any PS5 user, so they never hold a trial)."""
    t = tested_doc()
    test = test_mode_on() if test is None else bool(test)
    rel = t.get('release') if isinstance(t.get('release'), dict) else {}
    release = {k: test or rel.get(k) is True for k in RELEASE_KINDS}
    if not test and release['phonecars'] and not _tested_names('vehicles'):
        release['phonecars'] = False        # the base PS5 test is not recorded yet (as neon_vehicles.build_policy)
    # 0.8.5: always 'rows' (neon_vehicles.PS5_ROWS_PROOF: the game keeps only the first 40 rows of the vehicle table, a row
    # without a record counting too); Test mode and a tested.json phone_rule 'cars' no longer switch to Neon Tide's rule
    rule = 'rows'
    items = t.get('items') if isinstance(t.get('items'), dict) else {}
    irule = 'warn' if test else items.get('rule') if items.get('rule') in ('new', 'warn') else 'new'
    imax = items.get('max') if type(items.get('max')) is int and items.get('max') > 0 else ITEMS_MAX
    kinds = t.get('preset_kinds') if isinstance(t.get('preset_kinds'), list) else []
    return {'owner': OWNER_BUILD,
            # 'available': the Test mode page and switch; gone while trials are always open (no switch to show)
            'testMode': {'available': test_mode_available() and not TRIALS_ALWAYS_OPEN, 'on': test,
                         'account': bool((STATE.get('user') or {}).get('id'))},
            'release': release,
            'trials': test or t.get('trials_for_users') is True,
            'phone': {'rule': rule, 'maxCars': PHONE_LIMIT, 'maxRows': None if rule == 'cars' else PHONE_LIMIT},
            'items': {'rule': irule, 'max': None if irule == 'warn' else imax},
            'presetKinds': ['set', 'activity'] if test else [k for k in ('set', 'activity') if k in kinds],
            # choice 8 kept the 6 body sets (Naked and the full sets) out, Test mode too; 2026-12-05 the owner: "No, don't
            # hide it": with Test mode (always on in the owner build since trials are always open) they are listed
            'bodySets': test or t.get('body_sets') is True}


def money_policy(pol=None):
    """policy_now() as money.scan and money.patch take it: neon_vehicles' phone keys, neon_weapons' items_max_new and
    allow_trial, neon_outfits' preset_kinds (None: both kinds) and body_sets, and money's release of each new kind."""
    pol = pol or policy_now()
    rel, imax = pol['release'], pol['items']['max']
    return {'phone': rel['phonecars'], 'phone_rule': pol['phone']['rule'], 'phone_trials': pol['trials'], 'items_max': imax,
            'items_max_new': imax, 'allow_trial': pol['trials'],
            'gunkits': rel['gunkits'], 'presets': rel['presets'], 'outfitwear': rel['outfitwear'], 'garments': rel['garments'],
            'gunrows': rel['gunrows'], 'gangops': rel['gangops'],
            # 2026-12-10 Trial: the exploration pack's rows (engine/explore_trials.py, by Whiteshark). Open in every build
            # (the owner, 2026-12-03: trials are always visible). A switch here because the rows cost about half a second
            # a save: only scan_save asks for them, not the quick "is this a save" scans
            'explore': True,
            # 2026-12-10 Trial: "Play as Mandy" (engine/play_as.py; the owner: "just add it to the tool and ill test").
            # In the owner build only until he has tested it on his PS5 (no credit is owed for the look: his word,
            # 2026-12-11, NOTICE.md). When he says users get it: without the owner test, and a WHATS_NEW line.
            # Never in the library editor, whose copies can go to any PS5 user by Save Swap: its policy is the one
            # without Test mode (policy_now(test=False): testMode 'on' is False there, also on the day tested.json
            # opens trials for users). check_changes refuses the change by name wherever this is off
            'playas': pol.get('owner') is True and pol.get('trials') is True and (pol.get('testMode') or {}).get('on') is True,
            # 2026-12-11 Trial: the Characters category (engine/characters.py). Since 1.0.5 (2026-12-12, the owner: "Yes, open
            # it") in every build, as a trial: on wherever trials are open (every build, TRIALS_ALWAYS_OPEN), never in the
            # library editor (policy_now(test=False)). "Play as Mandy" above stays the owner's
            'characters': pol.get('trials') is True and (pol.get('testMode') or {}).get('on') is True,
            # 2026-12-03 Replace (a car out, the picked one in): a trial, so only where trials are open (the owner build)
            'replace': bool(pol['trials'] and rel['phonecars']),
            'preset_kinds': None if pol['testMode']['on'] else list(pol['presetKinds']), 'body_sets': pol['bodySets']}


def policy_sig(mp):
    return json.dumps(mp, sort_keys=True)


def scan_save(data, mp):
    """money.scan under the 0.4.0 policy `mp` (money_policy). The policy changes only the phone list's row, the gang
    operations row and (2026-12-10) the exploration pack's rows and the "Play as" row, so while all four are off this is
    0.3.3's call itself, with the same result (tools and tests that stand in for money work). The pack is always on in
    money_policy(), so it counts only for a money that has it (money.explore_items): an older money.py standing in gets
    0.3.3's call; the same holds for "Play as" (money.playas_items; on in the owner build only, never in its library
    editor) and for the Characters category (money.npc_look_items, 2026-12-11)."""
    pack = mp.get('explore') and hasattr(money, 'explore_items')
    playas = mp.get('playas') and hasattr(money, 'playas_items') or mp.get('characters') and hasattr(money, 'npc_look_items')
    return money.scan(data, mp) if mp.get('phone') or mp.get('gangops') or pack or playas else money.scan(data)


def _explore_change(c):
    """A change of one of the exploration pack's rows (money.EXPLORE_KINDS; 2026-12-10 Trial). Never one for a money
    without the pack (an older money.py standing in, as in scan_save)."""
    return isinstance(c, dict) and c.get('src') in getattr(money, 'EXPLORE_KINDS', ())


def _playas_change(c):
    """A change that puts a look on a character: a "Play as" row (money.playas_items; 2026-12-10 Trial, engine/play_as.py) or a
    row of the Characters category (money.npc_look_items; 2026-12-11 Trial, engine/characters.py). Both have their own
    switch in money_policy(), named as the change's src is."""
    return isinstance(c, dict) and c.get('src') in ('playas', 'characters')


def _patch_policy(changes, mp):
    """True when patch_save runs money.patch under the policy `mp` (and so checks against a scan under it)."""
    return bool(mp.get('gunrows') or any(isinstance(c, dict) and (SRC_KIND.get(c.get('src')) or c.get('swap')) for c in changes)
                or any(_explore_change(c) or _playas_change(c) for c in changes))      # these rows are only in a scan under the policy


def patch_save(data, changes, mp):
    """money.patch under the 0.4.0 policy `mp` when the edit holds a 0.4.0 kind or the policy's gunrows is on (Tier 1 rows
    and ammo as Neon Tide writes them); otherwise 0.3.3's call itself: no other part of the policy changes an old kind."""
    if _patch_policy(changes, mp):
        return money.patch(data, changes, mp)
    return money.patch(data, changes)


def refresh_slot_rows():
    """Read the slots' rows again when they were read under another policy (Test mode switched, another PS5 user,
    tested.json changed): the 0.4.0 rows (phone list room, rule, Items) depend on it. The edit itself always runs under
    the policy of that moment (job_patch), so this is only what the page shows."""
    mp = money_policy()
    sig = policy_sig(mp)
    with LOCK:
        todo = [s for s in STATE['slots'] if _stale(s, sig)]
    for s in todo:
        try:
            f = Path(s.get('base') or Path(s['dir']) / s['inner'])
            items = scan_save(f.read_bytes(), mp)['items']
        except (money.SaveError, OSError, ValueError, KeyError, IndexError, TypeError):
            continue
        with LOCK:
            if any(x is s for x in STATE['slots']) and Path(s.get('base') or Path(s['dir']) / s['inner']) == f:
                s.update(items=items, policySig=sig)


def _stale(slot, sig):
    """A slot read_slot or _use_base read (they note the policy) under another policy than `sig`."""
    return not slot.get('locked') and 'policySig' in slot and slot['policySig'] != sig


def _kick_refresh(sig):
    """public_state: rows read under another policy are read again in the background (once at a time)."""
    with LOCK:
        if REFRESH['busy'] or not any(_stale(s, sig) for s in STATE['slots']):
            return
        REFRESH['busy'] = True

    def run():
        try:
            refresh_slot_rows()
        except Exception:                       # never takes the editor down: the rows stay as they were
            pass
        finally:
            REFRESH['busy'] = False
    threading.Thread(target=run, daemon=True).start()


def catalog_summary():
    """state.catalog: {ok, version, vehicles, weapons, garments, presets} or {ok: false} (no new tab, nothing new written)."""
    if neon_catalog is None:
        return {'ok': False}
    try:
        return neon_catalog.summary()
    except Exception as e:                      # a broken catalog must not break /api/state
        log('catalog: %r' % e)
        return {'ok': False}


def _trial_picks(changes):
    """The trial picks of `changes` (choice 2: locked for users), minus what tested.json lists: phone-list cars
    (neon_vehicles.trial: aircraft, police, shared, untried), saved outfits and the 22 garments.json clothes never seen in a
    save (neon_outfits.trial_picks). Gun kits, parts and finishes are gated by their writer (neon_weapons, allow_trial).
    2026-12-10: a "Play as" look is a trial pick as well (not tested on a PS5), so the library editor refuses it by name."""
    out = []
    for ch in changes:
        if _playas_change(ch):
            out.append('play as look')
        if ch.get('src') == 'phone' and neon_vehicles is not None:
            for x in ch.get('pick') or []:
                m = neon_vehicles.pick_entry(x)
                if m is not None and neon_vehicles.trial(m):
                    out.append('vehicle %s (%s)' % (x, neon_vehicles.trial(m)))
            for x in ch.get('tune') or []:       # a car already owned, changed by the Car Studio: a trial until tested
                out.append('tune %s' % str(x).split('|')[0][:8])
        for x in ch.get('swap') or []:           # Replace (phone list or Garage copies): a trial until tested; 0.8.5
            out.append('%s %s' % ('remove' if ch.get('src') == 'garagemove' else 'replace', str(x)[-6:]))   # Remove too
        if ch.get('src') == 'garagemove' and ch.get('moves'):    # 2026-12-04 Garage planner: cars moved between garages
            out.append('garage planner: %d car(s) moved' % len(ch.get('moves') or []))
    if neon_outfits is not None:
        presets, garments = _tested_names('presets'), _tested_names('garments')
        for src, n, i, why in neon_outfits.trial_picks([c for c in changes if c.get('src') in ('preset', 'garment', 'named')]):
            if src == 'named' and isinstance(i, str) and i.startswith('allow:'):   # 2026-12-12 Add anyway (Trial)
                # asked before the save is read, so true either way; named_say names those really let in, with their pieces
                out.append('outfit list add %s with Add anyway (costume pieces may go in as they are)' % i[6:12])
            elif src == 'named':                 # 0.6.5 the game's Saved Outfits list: a trial until the owner's PS5 test
                out.append('outfit list %s' % (('remove ' + i[6:14]) if isinstance(i, str) else 'add %d' % i))
            elif src == 'preset' and isinstance(i, str) and i.startswith('piece:'):     # 2026-12-05: a single piece worn now
                out.append('clothing worn now %s' % i[6:14])
            elif src == 'preset' and isinstance(i, str) and i.startswith('drop:'):    # 2026-12-05: outfit replace
                out.append('outfit replaced %s' % i[5:13])
            elif src == 'preset' and str(i) not in presets:
                out.append('saved outfit %d' % i)
            elif src == 'garment' and why == 'custom':   # 2026-12-04: a clothing code added by hand, always a trial
                out.append('clothing code %s' % str(i)[:8])
            elif src == 'garment':
                cat = neon_outfits.garment_catalog(n)
                if '%08x' % cat[i]['item'] not in garments:
                    out.append('garment %d' % i)
    return out


def check_changes(slot, changes, pol):
    """0.4.0 gates of job_patch, before money.patch: a kind the policy has not released (not_released), a trial pick while
    trials are locked (trial_not_allowed), a Clothing ('wardrobe') pick that is not one of today's pieces
    (save_not_in_catalog: the garments.json clothes go as the 'garment' pick; money.patch would drop it silently), and a
    "Play as" change under a policy that has no such card (trial_not_allowed, 'play as look')."""
    if not isinstance(changes, list) or not all(isinstance(c, dict) for c in changes):
        raise Fail('save_stale_item')
    for ch in changes:
        kind = SRC_KIND.get(ch.get('src'))
        if kind and not pol['release'][kind]:
            raise Fail('not_released', kind)
        if ch.get('src') == 'wardrobe' and ch.get('pick'):
            size = len(money.unlocks().get('wardrobe', {}).get(str(ch.get('inv'))) or [])
            pick = ch['pick']
            if not isinstance(pick, list) or any(type(i) is not int or not 0 <= i < size for i in pick):
                raise Fail('save_not_in_catalog')
    if any(_playas_change(c) and not money_policy(pol).get(c['src']) for c in changes):
        raise Fail('trial_not_allowed', 'play as look')      # 2026-12-11: no card in this policy (a users' build, the
    if not pol['trials']:                                    # library editor): refused by name, before anything is made
        found = _trial_picks(changes)
        if found:
            raise Fail('trial_not_allowed', ', '.join(found[:8]) + (' ...' if len(found) > 8 else ''))
    elif pol['testMode']['on'] and any(SRC_KIND.get(c.get('src')) for c in changes):
        log(('Trials open' if TRIALS_ALWAYS_OPEN else 'TEST MODE (owner build, this PS5 user only)') + ': untested items may be written: %s'
            % (', '.join(_trial_picks(changes)[:8]) or 'new kinds, no trial pick'))


def _slot_room(slot):
    """The most bytes the slot's PS5 save image takes (SAVEDATA_BLOCKS x 131,072 bytes, less 1 MiB), or None when its
    param.sfo does not say (or says less than 4 MiB): then no size limit is used.
    An Xbox (VODKA) save has no param.sfo; the game's own limit is not measured, so XBOX_ROOM (the smallest room a PS5
    slot is held to here) or, when the game itself wrote a bigger JSAV in this save, that size."""
    if _xbox_slot(slot):
        try:
            first = (Path(slot['dir']).parent.parent / 'xbox' / (slot['file'] + '.jsav')).stat().st_size
        except OSError:
            first = 0
        return max(XBOX_ROOM, first)
    try:
        raw = sfo_fields(Path(slot['dir']) / 'sce_sys' / 'param.sfo').get('SAVEDATA_BLOCKS')
        blocks = int.from_bytes(raw, 'little') if isinstance(raw, bytes) else 0
    except Exception:
        blocks = 0
    room = blocks * 131072 - (1 << 20)
    return room if room >= 4 << 20 else None


def _check_size(slot, data):
    """A note when the edited file is bigger than any save the game wrote here; refused (file_too_big) when it would not
    fit the PS5 save image (_slot_room; red-team check of the plan)."""
    if len(data) > FILE_WARN:
        log('note: the edited save is %d bytes, more than the largest save the game wrote on this PC (%d)' % (len(data), FILE_WARN))
    room = _slot_room(slot)
    if room is not None and len(data) > room:
        raise Fail('file_too_big', 'the edited save is %d bytes; this save slot holds at most %d' % (len(data), room))


def _items_of(b):
    ents, secs, *_ = money._load(b)
    return [len(money._data(inv.get(money.K_ITEMS))) for inv in money._invs(secs[money._sec(ents, money.SEC_INV)])[:2]]


def _log_items(raw, data, changes, pol):
    """Show details: Items per character before and after this edit, when it holds a 0.4.0 kind (plan: log 'items')."""
    if not any(SRC_KIND.get(c.get('src')) for c in changes):
        return
    try:
        before, after = _items_of(raw), _items_of(data)
    except (money.SaveError, KeyError, IndexError, TypeError, ValueError):
        return
    log('Items: %s' % ', '.join('%s %d -> %d' % (('Lucia', 'Jason')[n], a, c) for n, (a, c) in enumerate(zip(before, after))))
    if any(c > ITEMS_MAX for c in after) and pol['items']['max'] is None:
        log(_items_note())


def _items_note(after=''):
    """Show details, Items rule 'warn': a character is over the most a save is known to load and the edit is not refused.
    There is no Test mode switch since 2026-12-03, so the line no longer names one (review 5, 2026-12-11)."""
    return 'note: above %d Items%s, the most a save is known to load (not refused: trials are open)' % (ITEMS_MAX, after)


def _slot_bytes(slot):
    f = Path(slot.get('base') or Path(slot['dir']) / slot['inner'])
    try:
        return f.read_bytes()
    except OSError:
        raise Fail('save_layout_changed')


def _weapon_variants():
    """Words that tell same-name weapons of one kind apart (Claw Hammer x3, Shovel x2): the end of the id after the part
    they share (as the page prototype, engine\\page040_mock.variants). Others: None."""
    out, by = {}, {}
    for w in neon_weapons.catalog()['weapons'].values():
        by.setdefault((w['name'], w['kind']), []).append(w['short'])
    for ids in by.values():
        if len(ids) < 2:
            continue
        common = ids[0]
        for i in ids[1:]:
            while not i.startswith(common):
                common = common[:-1]
        cut = common.rfind('_') + 1
        for i in ids:
            tail = i[cut:].replace('_', ' ').strip() or i
            out[i] = 'standard' if tail == 'default' else tail
    return out


def _pic(kind, stem, credit, allowed):
    """(stem, credit) when the picture route serves that picture with that label, else (None, None): no credit, no picture."""
    name = '%s/%s.webp' % (kind, stem) if isinstance(stem, str) else None
    return (stem, allowed[name]) if name in allowed and allowed[name] == credit else (None, None)


def _vehicles_answer(slot, b, pol):
    if neon_vehicles is None:
        raise Fail('catalog_missing')
    c = neon_vehicles.catalog(b, pol['phone']['rule'], pol['items']['max'], pol['trials'])
    allowed = neon_catalog.allowed() if neon_catalog else {}
    rel = pol['release']['phonecars']
    hidden = {k for k, g in enumerate(money.unlocks().get('cars') or [])
              if g.get('model') in money.GARAGE_HIDDEN or money._buildless(g)}      # 0.8.9: nor one nothing can build (_buildless)
    items = []
    for m in c['items'] if rel and c.get('ok') else []:
        pic, credit = _pic('vehicles', m['pic'], m['credit'], allowed)
        items.append({'id': m['id'], 'name': m['name'], 'maker': m['maker'], 'cls': m['cls'], 'clsData': m['class'],
                      'group': m['group'], 'pic': pic, 'credit': credit, 'trial': m['trial'], 'flags': m['flags'],
                      'locked': bool(m['trial']) and not pol['trials'], 'owned': m['owned'],
                      'ownedBase': bool(m.get('ownedBase')),    # 0.7.7: only the normal version of its model is owned
                      'garage': None if m['garage'] in hidden else m['garage'], 'studio': m.get('studio'), 'unique': m.get('unique'),
                      'own': m.get('own') or [],      # the owned copies the Car Studio can change (neon_vehicles.own_copies)
                      # 0.6.5: the Police & Emergency sub-group and a police configuration's facts (config, ps5, base, ...)
                      'sub': m.get('sub'), 'police': m.get('police'),      # no link to a hidden Garage copy
                      # 0.8.5 (owner: "names make them exactly as in game!"): the name the game shows and the version
                      # the editor's name ends with ("police"), neon_vehicles.game_name
                      'game': m.get('game'), 'ver': m.get('ver'),
                      # 0.8.9: the model's id for every version of it, what stands behind the car ('ok' / 'trial' /
                      # 'crash'), and a standout's own photo kind (pk 's': without it the page asks for a model picture)
                      'fam': m.get('fam'), 'proof': m.get('proof'), 'pk': m.get('pk'), 'standout': bool(m.get('standout')),
                      # every aircraft, military ones too ('plane' / 'helicopter', else None), and the search words
                      'air': m.get('air'), 'search': m.get('search')})
    garage = []
    cv = neon_catalog.catalog('vehicles') if neon_catalog else {}
    if cv.get('ok'):
        gc = cv['vehicles']['garage']
        ix = {k: gc['cols'].index(k) for k in gc['cols']}
        for r in gc['items']:
            if r[ix['i']] in hidden:
                continue                        # choice 9: the 8 aircraft and the Blade 500 boat are not offered
            stem = r[ix['pic']][:-5] if isinstance(r[ix['pic']], str) and r[ix['pic']].endswith('.webp') else None
            pic, credit = _pic('vehicles', stem, cv['credits'][r[ix['credit']]], allowed)
            garage.append({'i': r[ix['i']], 'model': r[ix['model']], 'id': r[ix['id']], 'name': r[ix['name']],
                           'pic': pic, 'credit': credit})
    # Your cars (every car on the player's list) and Replace: what the save has, for the page's own view; replace only
    # where the policy has it on
    mine = (c.get('mine') or []) if rel and c.get('ok') else []
    return {'kind': 'vehicles', 'ok': bool(c.get('ok')), 'version': _catalog_version(),
            # 0.8.9: the part lists once (neon_vehicles.pack_studio), and the ids one car had before its twin went
            'studio': neon_vehicles.pack_studio(items), 'alias': c.get('alias') or {},
            'phone': dict(c.get('phone') or {}, released=rel), 'classes': c.get('classes') or [], 'items': items,
            'garage': garage, 'mine': mine, 'garages': (c.get('garages') or []) if rel and c.get('ok') else [], 'replace': bool(money_policy(pol).get('replace'))}


def _weapons_answer(slot, b, nth, pol):
    if neon_weapons is None:
        raise Fail('catalog_missing')
    off = neon_weapons.offer(b, nth)
    kits = pol['release']['gunkits'] and bool(off['ok'])
    allowed = neon_catalog.allowed() if neon_catalog else {}
    ids = neon_weapons.catalog()['ids']
    rows = {w['item']: k for k, w in enumerate(money._weapon_catalog(nth))}
    have_row = {x['idx'] for x in slot['items'] if x.get('kind') == 'gun' and x['inv'] == nth}
    var = _weapon_variants()
    items = []
    for w in off['weapons']:
        k = rows.get(ids.get(w['id']))
        pic, credit = _pic('weapons', w['pic'], w['credit'], allowed)
        items.append({'id': w['id'], 'name': w['name'], 'variant': var.get(w['id']), 'kind': w['cls'], 'kindData': w['kind'],
                      'pic': pic, 'credit': credit, 'owned': w['owned'],
                      'gun': 'gun:%d:%d' % (nth, k) if k is not None and k in have_row else None,
                      'kit': w['kit'], 'kitTrial': w['kitTrial'], 'kitOk': w['kitOk'], 'addable': bool(kits and w['addable']),
                      'locked': bool(w['kitTrial']) and not w['owned'] and not pol['trials'],
                      'parts': w['parts'] if kits else [], 'finishes': w['finishes'] if kits else []})
    return {'kind': 'weapons', 'ok': bool(off['ok']), 'version': _catalog_version(), 'inv': nth, 'kits': kits,
            'why': off['why'], 'items': items}


def _outfits_answer(slot, b, nth, pol):
    if not pol['release']['presets']:
        raise Fail('not_released')
    if neon_outfits is None or not neon_outfits.catalog()['ok']:
        raise Fail('catalog_missing')
    o = neon_outfits.outfit_list(b, nth, body_sets=pol['bodySets'], kinds=None if pol['testMode']['on'] else pol['presetKinds'])
    done = _tested_names('presets')
    items = []
    for x in o['items']:
        trial = None if str(x['i']) in done else x['trial']
        items.append(dict(x, trial=trial, locked=bool(trial) and not pol['trials']))
    return {'kind': 'outfits', 'ok': bool(o['ok']), 'version': _catalog_version(), 'inv': nth, 'room': o['room'],
            'free': o.get('free') or [], 'drops': o.get('drops', 0), 'active': o.get('active'), 'preferred': o.get('preferred'), 'main': o.get('main'),
            'outfitwear': o.get('outfitwear', 0), 'items': items,
            'named': dict(o['named'], items=[dict(x, locked=bool(x['trial']) and not pol['trials']) for x in o['named']['items']])
            if isinstance(o.get('named'), dict) else None,
            'photos': o.get('photos')}       # 2026-12-06: the owner's outfit photos (the character's picture on the page)


def _catalog_version():
    try:
        return neon_catalog.version() if neon_catalog and neon_catalog.ok() else None
    except Exception:
        return None


def catalog_answer(body):
    """POST /api/catalog {slot, kind, inv}: the page's 0.4.0 lists for one save (notes\\contract-0.4.0.md 4)."""
    body = body if isinstance(body, dict) else {}
    kind = body.get('kind')
    if kind not in ('vehicles', 'weapons', 'outfits'):
        raise Fail('bad_kind')
    slot = _find_slot(body.get('slot'))
    if not slot:
        raise Fail('bad_slot')
    nth = 1 if int(body.get('inv') or 0) == 1 else 0           # as /api/wardrobe_list
    pol = policy_now(test=False) if slot['file'] == LIBEDIT_FILE else policy_now()
    b = _slot_bytes(slot)
    key = (hashlib.sha256(b).hexdigest(), kind, nth if kind != 'vehicles' else 0, policy_sig(money_policy(pol)),
           _catalog_version(), tuple(sorted(x['idx'] for x in slot['items'] if x.get('kind') == 'gun' and x['inv'] == nth)))
    with _CATALOG_LOCK:
        hit = _CATALOG_CACHE.get(key)
    if hit is not None:
        return json.loads(zlib.decompress(hit))
    try:
        out = (_vehicles_answer(slot, b, pol) if kind == 'vehicles' else _weapons_answer(slot, b, nth, pol) if kind == 'weapons'
               else _outfits_answer(slot, b, nth, pol))
    except money.SaveError as e:
        raise Fail(APP_CODES.get(str(e), 'save_' + str(e)))
    raw = zlib.compress(json.dumps(out, ensure_ascii=False).encode('utf-8'), 1)     # 0.8.9: the car list is several MB now
    with _CATALOG_LOCK:
        while len(_CATALOG_CACHE) >= 12:
            _CATALOG_CACHE.pop(next(iter(_CATALOG_CACHE)))
        _CATALOG_CACHE[key] = raw
    return out


def wardrobe_items(slot, nth):
    """POST /api/wardrobe_list: every Clothing piece of character nth with its garments.json name, group, style, colour,
    cut, code, item and trial (neon_outfits.wardrobe_list; without the catalog exactly money.wardrobe_list). The
    garments.json clothes today's list lacks (from the 'garments' row's first index on) only while 'garments' is released."""
    b = _slot_bytes(slot)
    if neon_outfits is None:
        return money.wardrobe_list(b, nth)
    items = neon_outfits.wardrobe_list(b, nth)
    if not policy_now()['release']['garments']:
        first = len(money.unlocks().get('wardrobe', {}).get(str(nth)) or [])
        items = [x for x in items if x['i'] < first]
    done = _tested_names('garments')
    for x in items:
        if x.get('trial') and str(x.get('item')) in done:
            x['trial'] = False
    return items


def credit_url(kind, ident):
    """The source page of a picture the route serves, from the catalog's own data only (the page never sends a URL): GTA
    Wiki's file page, GTABase's page, XenoKing's front page (XENOKING_PAGE), each checked against its rule; else None."""
    if kind == 'c':                            # Car Studio car pictures: the car's page on the source
        return 'https://six.mics.dev/vehicles?item=' + ident if neon_vehicles and isinstance(ident, str) and ident in neon_vehicles.cars_data()['cars'] else None
    if kind == 't':                            # 2026-12-13: the Tattoo editor's link to Game8's tattoo page (its terms)
        return TATTOO_PAGE if ident == 'game8' else None
    if kind == 'g':                            # 2026-12-10: the credit line of the Clothing and Outfits pages
        return SG_PAGE if ident == 'savegarage' else None
    if kind == 'm':                            # Car Studio tuning parts: the car's page on the source
        if not (neon_vehicles and isinstance(ident, str) and ident in neon_vehicles.modpics_data()['pics']):
            return None
        car = next((c for c in sorted(neon_vehicles.cars_data()['cars'], key=len, reverse=True) if ident.startswith(c + '_')), None)
        return 'https://six.mics.dev/vehicles' + ('?item=' + car if car else '')
    if kind == 'r':                            # Car Studio rims: the source's wheels page
        return RIM_PAGE if neon_vehicles and isinstance(ident, str) and ident in neon_vehicles.rims_data()['by_m'] else None
    if neon_catalog is None or kind not in CREDIT_KINDS or not isinstance(ident, str) or not PIC_ID.fullmatch(ident):
        return None
    name = '%s/%s.webp' % (CREDIT_KINDS[kind], ident)
    try:
        page = neon_catalog.credit_page(name)
        label = neon_catalog.allowed().get(name)
    except Exception:
        return None
    if page is None and label == neon_catalog.XENOKING and XENOKING_PAGE:
        page = XENOKING_PAGE
    rule = neon_catalog.PAGE_RULES.get(label)
    return page if isinstance(page, str) and rule is not None and rule.fullmatch(page) else None


def open_folder(d):
    """Show folder `d` in Explorer IN FRONT (owner, 2026-12-02: "Open folder doesn't work"). The editor runs in the
    background under Astra XO, and Windows lets a background program open a window but not bring it forward, so the
    folder opened behind Astra XO and looked like nothing happened. Explorer opens it, then the window with that folder's
    name is brought forward (a short Alt press first: Windows then allows SetForegroundWindow)."""
    if MAC:
        subprocess.Popen(['open', str(d)])
        return
    if os.name != 'nt':
        subprocess.Popen(['xdg-open', str(d)])
        return
    subprocess.Popen([str(Path(os.environ.get('SystemRoot') or r'C:\Windows') / 'explorer.exe'), str(Path(d))], close_fds=True)

    def front():
        try:
            import ctypes
            from ctypes import wintypes
            u = ctypes.windll.user32
            want = Path(d).name.lower()
            found = []
            proto = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

            def each(h, _l):
                cls, title = ctypes.create_unicode_buffer(64), ctypes.create_unicode_buffer(512)
                u.GetClassNameW(h, cls, 64)
                if cls.value == 'CabinetWClass' and u.IsWindowVisible(h):
                    u.GetWindowTextW(h, title, 512)
                    if title.value.lower() == want or title.value.lower().endswith(os.sep + want):
                        found.append(h)
                return True
            cb = proto(each)
            for _ in range(30):                       # up to 3 s for Explorer to show it
                time.sleep(0.1)
                found.clear()
                u.EnumWindows(cb, 0)
                if found:
                    h = found[0]
                    u.keybd_event(0x12, 0, 0, 0); u.keybd_event(0x12, 0, 2, 0)     # Alt down, up
                    u.ShowWindow(h, 9)                    # SW_RESTORE
                    u.SetForegroundWindow(h)
                    return
        except Exception as e:                          # never let this break the page: the folder is open anyway
            log('open folder: could not bring it to the front (%s)' % type(e).__name__)
    threading.Thread(target=front, daemon=True).start()


def _open_unelevated(url):
    """Open `url` in the user's own browser, never with this process's rights: explorer.exe hands it to the signed-in
    user's shell, so the browser does not start elevated even when the editor does (UNPROVEN on this PC: the owner checks it
    once in Task Manager, column Elevated). If explorer.exe cannot start: webbrowser, as the GarlicSaves pages open."""
    if os.name == 'nt':
        try:
            subprocess.Popen([str(Path(os.environ.get('SystemRoot') or r'C:\Windows') / 'explorer.exe'), url], close_fds=True)
            return
        except OSError as e:
            log('credit page: explorer.exe did not start (%s); opening it the usual way' % type(e).__name__)
    import webbrowser
    webbrowser.open(url)


def open_credit(kind, ident):
    """POST /api/open_credit {kind: 'v' | 'w', id}: open where a picture comes from. Never fetches the page itself."""
    url = credit_url(kind, ident)
    if not url:
        raise Fail('no_credit_page')
    now = time.time()
    if CREDIT_OPENED['url'] == url and now - CREDIT_OPENED['t'] < 2:
        return                                  # the same label twice in a row: one browser tab
    CREDIT_OPENED.update(url=url, t=now)
    _open_unelevated(url)


_TITLES = {}


def _slot_title(d):
    """The TITLE_ID of a save folder's sce_sys\\param.sfo (cached by folder), or None."""
    if not d:
        return None
    if d not in _TITLES:
        try:
            t = sfo_fields(Path(d) / 'sce_sys' / 'param.sfo').get('TITLE_ID')
            _TITLES[d] = t if isinstance(t, str) else None
        except Exception:
            _TITLES[d] = None
    return _TITLES[d]


def _characters_view(slots):
    """state.characters, the Characters category (2026-12-11 Trial; only where money_policy has it on): {'looks':
    characters.looks(), each with 'pic' (its picture in ui/, when this build has the file), 'kept': {slot file: [Lucia's,
    Jason's]}} with {'at', 'slot', 'here' (it is this slot's own), 'same' (the save has that very look on now)} of the own
    look kept on this PC for this save (own_looks.find), or None. Told here and not in the rows: the page drops its picks when
    a save's rows change, and a Prepare keeps a new copy. The copy itself stays here, and so do the two values of the rows
    that find it, 'game' and 'own': they go out of `slots`, which is public_state's own copy."""
    looks = []
    for lk in own_looks.characters.looks():
        pic = 'playas-mandy.webp' if lk['id'] == 'mandy' else 'characters/%s.webp' % lk['id']     # the owner's own photo: Mandy
        looks.append(dict(lk, pic=pic if (UI / pic).is_file() else None))
    kept = {}
    for sl in slots:
        for it in sl['items']:
            if it.get('kind') == 'characters':                       # two rows or none, Lucia's first (money.npc_look_items)
                game, mark = it.pop('game', None), it.pop('own', None)
                k = own_looks.find(DATA / 'own_looks', sl.get('account'), sl['file'], it['inv'], game)
                kept.setdefault(sl['file'], []).append({'at': k['at'], 'slot': k['slot'], 'here': k['here'],
                                                        'same': k['here'] and k['mark'] == mark} if k else None)
    return {'looks': looks, 'kept': kept}


def public_state():
    cat = catalog_summary()                     # outside LOCK: the first call reads the catalog (main() warms it up)
    # outside LOCK too: it reads this PC's network adapters; the Xbox edition never has a PS5 (no console, or the Xbox one): not read
    v6 = None if XBOX_ONLY and (not STATE.get('console') or xbox_mode()) else ipv6_view()
    if xbox_saves is not None:
        _xbox_where()                           # outside LOCK too (review 2026-12-15): the first look reads every save header
    with LOCK:
        pol = policy_now()
        sig = policy_sig(money_policy(pol))
        hide = {k for k, on in pol['release'].items() if not on}      # 0.4.0: no row (so no tab) for a kind not released
        if 'presets' in hide:
            hide.add('named')                                           # 0.6.5: the game's list goes with the saved outfits
        kinds = set(pol['presetKinds'])
        s = json.loads(json.dumps({k: v for k, v in STATE.items()}))
        s['characters'] = _characters_view(s['slots']) if own_looks is not None and money_policy(pol).get('characters') else None   # 2026-12-11
        for sl in s['slots']:
            sl['title'] = _slot_title(sl.get('dir')); sl['region'] = REGIONS.get(sl['title']) if sl['title'] else None
            sl.pop('dir', None); sl.pop('account', None); sl.pop('base', None); sl.pop('policySig', None)
            sl['items'] = [it for it in sl['items'] if it.get('kind') not in hide]
            for it in sl['items']:
                it.pop('type', None)
                if it.get('kind') == 'presets' and isinstance(it.get('freeByKind'), dict):     # the policy's slot kinds
                    it['free'] = sum(v for k, v in it['freeByKind'].items() if k in kinds and isinstance(v, int))
                    it['max'] = it['value'] + it['free']
                    it['activeSafe'] = it.get('activeKind') in kinds      # single clothes worn now: edit that slot in place
        for a in s.get('accounts') or []:   # 0.6.4: each entry's GTA VI version (one account can have saves of both)
            if isinstance(a, dict):
                a['region'] = REGIONS.get(a.get('title')) if a.get('title') else None
        s['policy'] = pol
        s['uploadOnlyOk'] = bool(UPLOAD_ONLY_OK)
        s['downloadOld'] = download_old()      # 0.8.8: getting or putting back a save needs a new download first
        s['uploaded'] = uploaded()             # 2026-12-12: this download went up already: a change needs a new download first
        if s.get('libedit'):             # the library slot: shown with the policy without Test mode, as it is edited
            lp = policy_now(test=False)
            lhide = {k for k, on in lp['release'].items() if not on}
            if 'presets' in lhide:
                lhide.add('named')
            lk = set(lp['presetKinds'])
            sl = s['libedit']
            sl.pop('account', None); sl.pop('base', None); sl.pop('policySig', None)
            sl['dir'] = None
            sl['items'] = [it for it in sl['items'] if it.get('kind') not in lhide]
            for it in sl['items']:
                it.pop('type', None)
                if it.get('kind') == 'presets' and isinstance(it.get('freeByKind'), dict):
                    it['free'] = sum(v for k, v in it['freeByKind'].items() if k in lk and isinstance(v, int))
                    it['max'] = it['value'] + it['free']
                    it['activeSafe'] = it.get('activeKind') in lk
            sl['policy'] = lp
        elif 'libedit' in s:
            s['libedit'] = None
        s['libeditAvailable'] = bool(OWNER_BUILD)
        s['phone'] = {'available': bool(OWNER_BUILD), 'on': PHONE['srv'] is not None, 'seen': PHONE['seen']}
        s['lab'] = bool(OWNER_BUILD)                               # 0.6.0: Claude Lab (owner copy only)
        s['news'] = {n: n in news_seen() for n in NEWS_IDS}      # True: that notice was seen (Try it or closed)
        s['members'] = members.view() if OWNER_BUILD and members is not None else None   # 0.6.3: new members, today's count (owner copy only)
        s['whatsNew'] = whats_new()                                # the update popup, until closed
        s['libeditHidden'] = libedit_hidden() if OWNER_BUILD else []
        s['catalog'] = cat
        s['sgPics'] = sgpics is not None and sgpics.on()           # 2026-12-10: clothes pictures from savegarage.dev (off in a users' build)
        _kick_refresh(sig)
        s.pop('session', None)
        s['hasSession'] = bool(STATE['session'])
        if s['console'] and s['console'].get('platform') == 'xbox':    # 2026-12-14 Xbox (VODKA): no PS5 network, no GarlicSaves
            s['console']['sameSubnet'] = None
            s['console']['tzGuess'] = None
            s['network'] = {'ok': True, 'proxy': False}
        elif s['console']:
            s['console']['sameSubnet'] = same_subnet(s['console']['host'])
            s['console']['tzGuess'] = tz_guess_view(s['console'].get('hostId'))     # 2026-12-12: the PS5's time zone, from the cache
        s['ipv6'] = v6                                             # 0.9.1: IPv6 on this PC, for the PS5s that need it
        s['job'] = json.loads(json.dumps(JOB)); s['job']['log'] = s['job']['log'][-40:]
        s['titles'] = GTA_TITLES
        s['garlic'] = {'hasKey': bool(CFG.get('workerKey')), 'login': dict(LOGIN)}
        s['outfitNames'] = outfit_names()
        s['version'] = VERSION
        s['host'] = 'astraxo' if AXO_TOKEN else 'standalone'
        s['limits'] = limits_state()
        s['community'] = community is not None
        # 2026-12-06 (owner: "Yes, add it"): the free edition has no Astra XO loader, so Community asks for a sign-in there
        s['commLogin'] = community is not None and not community.uses_bridge()
        s['commUser'] = community.signed_in() if s['commLogin'] and not XBOX_ONLY else None
        s['edition'] = 'free' if FREE_BUILD else 'astraxo'
        s['xbox'] = xbox_view()                                    # 2026-12-14 Trial: Xbox (VODKA) saves on this PC
        s['xboxOnly'] = XBOX_ONLY                                  # 2026-12-14: the Xbox (VODKA) edition: no PS5 anywhere in the page
        if XBOX_ONLY:          # nothing of the PS5, GarlicSaves or the Astra XO server: the page never waits on them
            s.update(network={'ok': True, 'proxy': False}, garlic=None, members=None, whatsNew=None, community=False,
                     commLogin=False, commUser=None, lab=False, libeditAvailable=False, limits=None,
                     phone={'available': False, 'on': False, 'seen': None})
        return s


class H(BaseHTTPRequestHandler):
    server_version = "GTA6SaveEditor"
    timeout = 30            # 2026-12-12: a connection that sends nothing for 30 s is closed (none is kept open forever)

    def log_message(self, *a):
        pass

    def _send(self, code, obj=None, raw=None, ctype='application/json; charset=utf-8'):
        body = raw if raw is not None else json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store'); self.end_headers(); self.wfile.write(body)

    def _authorized(self):
        if not AXO_TOKEN:
            return not ASTRAXO_ONLY
        return hmac.compare_digest((self.headers.get('X-Astra-Token') or '').encode('utf-8'), AXO_TOKEN.encode('utf-8'))

    def _send_picture(self, folder, stem):
        """GET /pic/v|w/<stem>.webp: the bytes neon_catalog read and checked once (its name rule, path inside
        engine\\neon\\pictures, RIFF/WEBP, pinned sha256, a page row with its credit); 304 for the same ETag; else 404."""
        try:
            p = neon_catalog.picture('%s/%s.webp' % (folder, stem)) if neon_catalog else None
        except Exception:
            p = None
        if not p:
            return self._send(404, {'error': 'not_found'})
        if (self.headers.get('If-None-Match') or '').strip() == p.etag:
            self.send_response(304); self.send_header('ETag', p.etag)
            self.send_header('Cache-Control', neon_catalog.CACHE_CONTROL); self.end_headers()
            return
        self.send_response(200)
        for k, v in neon_catalog.headers(p):
            self.send_header(k, v)
        self.end_headers(); self.wfile.write(p.data)

    def _send_rim(self, stem, car=False, mod=False, cloth=False, outfit=False, standout=False, tattoo=False):
        if tattoo:                                 # a tattoo's picture: only one tattoos.json names, its bytes as checked
            h = tattoo_pics()['pics'].get(stem)
            r = {'sha256': h} if h else None
            root = Path(sys._MEIPASS) / 'engine' if getattr(sys, '_MEIPASS', None) else Path(__file__).resolve().parent
            f = root / 'rims' / 'tattoos' / (stem + '.webp') if r else None
        elif standout:                               # 0.8.4: a standout photo: only one standouts.json names, its bytes as checked
            h = neon_vehicles.standout_pics().get(stem) if neon_vehicles else None
            r = {'sha256': h} if h else None
            f = Path(neon_vehicles._base()) / 'standouts' / (stem + '.webp') if r else None
        elif outfit:                                 # an own outfit's picture: only one rims/outfits.json names, its bytes as checked
            h = neon_outfits.own_pic(stem) if neon_outfits and stem else None
            r = {'sha256': h} if h else None
            root = Path(sys._MEIPASS) / 'engine' if getattr(sys, '_MEIPASS', None) else Path(__file__).resolve().parent
            f = root / 'rims' / 'outfits' / (stem + '.webp') if r else None
        elif cloth:                                  # a clothes picture: only one clothes.json names, its bytes as checked
            h = neon_outfits.pics().get(stem) if neon_outfits and stem else None
            r = {'sha256': h} if h else None
            root = Path(sys._MEIPASS) / 'engine' if getattr(sys, '_MEIPASS', None) else Path(__file__).resolve().parent
            f = root / 'rims' / 'clothes' / (stem + '.webp') if r else None
        elif mod:                                  # a tuning part picture: only one modpics.json names, its bytes as checked
            h = neon_vehicles.modpics_data()['pics'].get(stem) if neon_vehicles else None
            r = {'sha256': h} if h else None
            f = Path(neon_vehicles._base()) / 'rims' / 'mods' / (stem + '.webp') if r else None
        elif car:                                  # a car picture (or its body-paint layer): only one cars.json names, its bytes as checked
            cd = neon_vehicles.cars_data() if neon_vehicles else {'cars': {}, 'body': {}}
            h = cd['body'].get(stem[:-5]) if stem.endswith('_body') else cd['cars'].get(stem)
            r = {'sha256': h} if h else None
            f = Path(neon_vehicles._base()) / 'rims' / 'cars' / (stem + '.webp') if r else None
        else:
            r = neon_vehicles.rims_data()['by_m'].get(stem) if neon_vehicles else None
            f = Path(neon_vehicles._base()) / 'rims' / 'thumbs' / (stem + '.webp') if r else None     # the engine folder, also packaged
        try:
            data = f.read_bytes() if f else b''
        except OSError:
            data = b''
        if not data or hashlib.sha256(data).hexdigest() != r.get('sha256'):
            return self._send(404, {'error': 'not_found'})
        self.send_response(200)
        for k, v in (('Content-Type', 'image/webp'), ('Content-Length', str(len(data))), ('Cache-Control', 'max-age=31536000, immutable'),
                     ('X-Content-Type-Options', 'nosniff')):
            self.send_header(k, v)
        self.end_headers(); self.wfile.write(data)

    def _send_share(self, stem):
        """GET /pic/share/<stem>.webp (0.8.9 Trial): a shared build's picture, only when its sha256 is the one
        engine/rims/shared_builds.json names (sharecodes.pic_bytes); else 404."""
        try:
            data = _share()[0].pic_bytes(stem)
        except Exception:
            data = None
        if not data:
            return self._send(404, {'error': 'not_found'})
        self.send_response(200)
        for k, v in (('Content-Type', 'image/webp'), ('Content-Length', str(len(data))), ('Cache-Control', 'max-age=31536000, immutable'),
                     ('X-Content-Type-Options', 'nosniff')):
            self.send_header(k, v)
        self.end_headers(); self.wfile.write(data)

    def _local_only(self):
        host = (self.headers.get('Host') or '').split(':')[0]
        if host not in ('127.0.0.1', 'localhost'):
            return False
        o = self.headers.get('Origin')
        if o and re.fullmatch(r'https?://(127\.0\.0\.1|localhost)(:\d+)?', o) is None:
            return False
        # 2026-12-12: without Astra XO's token (the free edition, a source run) only programs of the user who runs the
        # editor get in, not those of another user account of this PC (same_user.py). Astra XO's copy has its token.
        self.other_user = not AXO_TOKEN and not same_user.allowed(getattr(self, 'connection', None), self.client_address)
        return not self.other_user

    def _refuse(self):
        """The 403 for a request _local_only() turned away; a program of another user account is told why."""
        if not getattr(self, 'other_user', False):
            return self._send(403, {'error': 'forbidden'})
        if self.path.split('?')[0].startswith('/api/'):
            return self._send(403, {'error': 'other_user', 'detail': OTHER_USER})
        return self._send(403, raw=OTHER_USER_PAGE, ctype='text/html; charset=utf-8')

    def do_GET(self):
        if not self._local_only():
            return self._refuse()
        path = self.path.split('?')[0]
        if path == '/api/ping':                  # no key needed: says what runs here (Astra XO, update_app.ps1)
            return self._send(200, ping_info())
        if not self._authorized():
            if path.startswith('/api/'):
                return self._send(401, {'error': 'astraxo_required'})
            return self._send(403, raw=LOCKED_PAGE, ctype='text/html; charset=utf-8')
        if path.startswith('/api/stage3d/') and stage3d is not None:    # 2026-12-10 Trial: Save Garage's 3D models, read only
            code, raw, ctype = stage3d.answer(path, self.client_address[0], self.headers)
            return self._send(code, raw=raw, ctype=ctype)
        if path == '/api/state':
            LAST_SEEN['t'] = time.time()
            return self._send(200, public_state())
        mod = MOD_ROUTE.fullmatch(path)
        if mod:                                  # Car Studio: a tuning part picture modpics.json names, its bytes as checked
            return self._send_rim(mod.group(1), mod=True)
        cp = COMM_ROUTE.fullmatch(path)
        dp = DRAFT_ROUTE.fullmatch(path)
        if (cp or dp) and XBOX_ONLY:             # 2026-12-15: the Xbox edition has no Community saves (Astra XO server)
            return self._send(404, {'error': 'not_found'})
        if cp or dp:                          # Community saves: a shared save's photo (from the Astra XO server, kept here), or a draft
            data = comm_photo(cp.group(1), int(cp.group(2))) if cp else comm_draft(dp.group(1))
            if not data:
                return self._send(404, {'error': 'not_found'})
            self.send_response(200)
            for k, v in (('Content-Type', 'image/webp'), ('Content-Length', str(len(data))), ('Cache-Control', 'max-age=86400'),
                         ('X-Content-Type-Options', 'nosniff')):
                self.send_header(k, v)
            self.end_headers(); self.wfile.write(data)
            return
        if path == '/api/share_picks':           # 0.8.9 Trial: the ready shared builds (also POST)
            return self._send(200, share_picks())
        shp = SHARE_ROUTE.fullmatch(path)
        if shp:                                  # 0.8.9 Trial: a shared build's picture shared_builds.json names, its bytes as checked
            return self._send_share(shp.group(1))
        own = OUTFIT_ROUTE.fullmatch(path)
        if own:                                  # Outfits: an own outfit's picture rims/outfits.json names, its bytes as checked
            return self._send_rim(own.group(1), outfit=True)
        tat = TAT_ROUTE.fullmatch(path)
        if tat:                                  # 2026-12-13 Tattoos: a picture tattoos.json names, its bytes as checked (sha256)
            return self._send_rim(tat.group(1), tattoo=True)
        cloth = CLOTH_ROUTE.fullmatch(path)
        if cloth:                                # Clothing: a style picture clothes.json names, its bytes as checked (sha256)
            return self._send_rim(cloth.group(1), cloth=True)
        so = SO_ROUTE.fullmatch(path)
        if so:                                   # 0.8.4: a standout photo standouts.json names, its bytes as checked (sha256)
            return self._send_rim(so.group(1), standout=True)
        if sgpics is not None and path.startswith('/pic/sg/'):    # 2026-12-10: a garment's picture from savegarage.dev (never ours to ship)
            code, raw, ctype = sgpics.answer(path, self.headers, DATA / 'cache' / 'sgpics')
            if code != 200:
                return self._send(code, raw=raw, ctype=ctype)
            self.send_response(200)
            for k, v in (('Content-Type', ctype), ('Content-Length', str(len(raw))), ('Cache-Control', 'max-age=86400'),
                         ('X-Content-Type-Options', 'nosniff')):
                self.send_header(k, v)
            self.end_headers(); self.wfile.write(raw)
            return
        car = CAR_ROUTE.fullmatch(path)
        if car:                                  # Car Studio: a car picture cars.json names, its bytes as checked (sha256)
            return self._send_rim(car.group(1), car=True)
        rim = RIM_ROUTE.fullmatch(path)
        if rim:                                  # Car Studio: only a rim rims.json names, its bytes as checked (sha256)
            return self._send_rim(rim.group(1))
        pic = PIC_ROUTE.fullmatch(path)
        if pic:                                  # 0.4.0: a catalog picture (only those a page row shows with its credit)
            return self._send_picture(CREDIT_KINDS[pic.group(1)], pic.group(2))
        rel = 'index.html' if path == '/' else path.lstrip('/')
        # 2026-12-11 review: decide on the bare path before the disk is asked. ':' served a file's hidden NTFS stream
        # (index.html:Zone.Identifier), a backslash joined to a UNC path that resolve() opened over the network, and a
        # name ending in '.' or ' ' is a Windows alias of another file. None of these is a file name of ui/.
        if ':' in rel or '\\' in rel or any(p.endswith(('.', ' ')) and p not in ('.', '..') for p in rel.split('/')) \
                or not os.path.normpath(os.path.join(str(UI), rel)).startswith(os.path.normpath(str(UI)) + os.sep):
            return self._send(404, {'error': 'not_found'})
        f = (UI / rel).resolve()
        if UI.resolve() not in f.parents or not f.is_file():
            return self._send(404, {'error': 'not_found'})
        ctype = PAGE_TYPES.get(f.suffix.lower()) or UI_TYPES.get(f.suffix.lower()) or mimetypes.guess_type(str(f))[0] or 'application/octet-stream'   # by ending first: see PAGE_TYPES
        raw = f.read_bytes()
        if XBOX_ONLY and rel == 'index.html':
            raw = xbox_index(raw)
        self._send(200, raw=raw, ctype=ctype + ('; charset=utf-8' if f.suffix in ('.html', '.js', '.css') else ''))

    def do_POST(self):
        if not self._local_only():
            return self._refuse()
        if not self._authorized():
            return self._send(401, {'error': 'astraxo_required'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}') if n else {}
            path = self.path.split('?')[0]
            if path == '/api/test_mode' and (not test_mode_available() or TRIALS_ALWAYS_OPEN):
                return self._send(404, {'error': 'not_found'})     # 0.4.0: the user build has no Test mode at all
            if XBOX_ONLY and (path in XBOX_ONLY_OFF or path.startswith(XBOX_ONLY_OFF_PREFIX)):   # 2026-12-14 Xbox-only edition: no PS5, GarlicSaves or Astra XO server
                raise Fail('xbox_mode', XBOX_ONLY_DETAIL)
            if XBOX_ONLY and path == '/api/network':  # nothing to check: the page never waits on GarlicSaves
                return self._send(200, {'ok': True, 'proxy': False})
            if path == '/api/xbox_paths':        # 2026-12-14: Choose save folder / Choose game folder / Search again
                return self._send(200, xbox_paths_post(body))
            if path == '/api/discover':
                cons = discover()
                return self._send(200, {'consoles': cons})
            if path == '/api/console':
                c = probe_host(body['host'])
                if not c:
                    raise Fail('console_not_found')
                use_console(c)
                return self._send(200, public_state())
            if path == '/api/history':           # finished uploads, newest first (History page)
                return self._send(200, {'items': read_history()})
            if path == '/api/history_clear':     # History page: Clear history (moved aside, not deleted)
                return self._send(200, {'cleared': clear_history(), 'items': read_history()})
            if path == '/api/diagnose':          # health check (Health page); read-only
                return self._send(200, {'checks': diagnose(), 't': round(time.time())})
            if path == '/api/garlic_site':        # open the user's GarlicSaves dashboard (sign-in first) to copy a worker key
                import webbrowser
                webbrowser.open(GARLIC_KEY_PAGE)
                return self._send(200, {'url': GARLIC_KEY_PAGE})
            if path == '/api/open_discord':      # Tools > Join Discord: the fixed invite, in the user's own browser (unelevated)
                _open_unelevated(DISCORD_INVITE)
                return self._send(200, {'ok': True})
            if path == '/api/open_credit':       # 0.4.0: a picture's credit label opens its source page (never a URL from the page)
                body = body if isinstance(body, dict) else {}
                open_credit(body.get('kind'), body.get('id'))
                return self._send(200, {'ok': True})
            if path == '/api/garlic_key':         # a worker key the user already has, pasted instead of the browser login
                garlic_set_key(body.get('key'))
                return self._send(200, public_state())
            if path == '/api/garlic_login':
                garlic_login()
                return self._send(200, public_state())
            if path == '/api/garlic_login_cancel':  # 0.8.9: "Keep my old key"
                garlic_login_cancel()
                return self._send(200, public_state())
            if path == '/api/network':
                ok = G.reachable()
                with LOCK:
                    STATE['network'] = net_state(ok)
                return self._send(200, STATE['network'])
            if path == '/api/cancel':
                IPV6['stop'] = True             # 0.9.2: an upload that waits for the user's answer to Windows
                kill_proc()
                return self._send(200, {'ok': True})
            if path == '/api/quit':
                if body.get('whenIdle') and JOB['status'] == 'running':     # Astra XO closing / signing out mid-job
                    QUIT_WHEN_IDLE['on'] = True
                    return self._send(200, {'ok': True, 'deferred': True})
                if JOB['status'] == 'running' and JOB['stage'] in ('console_connected', 'transferring', 'xbox_writing'):
                    raise Fail('busy')
                self._send(200, {'ok': True})
                threading.Thread(target=lambda: (time.sleep(0.3), kill_proc(), os._exit(0)), daemon=True).start()
                return
            if path == '/api/news_seen':          # a "What's new" notice was closed or followed: never shown again
                news_mark(str(body.get('id') or '') if isinstance(body, dict) else '')
                return self._send(200, public_state())
            if path == '/api/members_seen':       # 0.6.3 (owner copy): the new members list was opened: no ring for those again
                if not OWNER_BUILD or members is None:
                    raise Fail('bad_request', 'not in this copy')
                members.mark_seen(body.get('id') if isinstance(body, dict) else None)
                return self._send(200, public_state())
            if path == '/api/phone_info':         # Use on phone (owner build): the link, QR and address, PC page only
                return self._send(200, phone_info())
            if path == '/api/phone_start':
                return self._send(200, phone_start())
            if path == '/api/phone_stop':
                return self._send(200, phone_stop())
            if path == '/api/fs_list':            # the phone's folder browser (read only)
                return self._send(200, fs_list(body.get('path') if isinstance(body, dict) else ''))
            if path == '/api/studio':            # Car Studio: the rims (families, labels; 'n' the game's own name, 2026-12-11) and the source label
                rd = neon_vehicles.rims_data() if neon_vehicles else {'ok': False}
                return self._send(200, {'ok': bool(rd.get('ok')), 'families': rd.get('families') or [],
                                        'label': (rd.get('source') or {}).get('label'),
                                        'rims': [dict({'m': r['m'], 'h': '%08x' % r['hash'], 'l': r['label'], 'f': r['family']}, **({'n': r['name']} if r['name'] else {}))
                                                 for r in (rd.get('rims') or {}).values()]})
            if path == '/api/careditor':         # 1.2.0 Car Editor (Trial): its parts data (about 1 MB, the same for every save)
                raw = neon_vehicles.car_editor.page() if neon_vehicles else None
                return self._send(200, raw=raw) if raw else self._send(200, {'ok': False, 'error': 'catalog_missing'})
            if path == '/api/careditor_car':     # the part words of one car of the list as it comes {id}
                return self._send(200, (neon_vehicles.car_editor.car(body.get('id')) if neon_vehicles else None) or {'ok': False})
            if path == '/api/inspect':           # 2026-12-10: Inspect save, what a save holds (read only; {slot} or {source}; no PS5 needed
                                                 # for a save of the Save Swap list)
                return self._send(200, inspect_api(body))
            if path == '/api/libedit_open':      # library editor (owner build; no PS5 or user needed): open a Save Swap list save for editing
                src_id = str(body.get('source') or '')
                return self._send(200, {'job': start_job('patch', lambda: job_libedit_open(src_id))})
            if path == '/api/libedit_hide':      # library editor: hide/show saves in its list only (no file is deleted)
                libedit_hide(body.get('ids'), body.get('hide') is not False)
                return self._send(200, public_state())
            if path == '/api/libedit_close':
                libedit_close()
                return self._send(200, public_state())
            if path == '/api/patch' and body.get('slot') == LIBEDIT_FILE:     # library editor: no PS5 user needed
                lib = STATE.get('libedit')
                if lib and OWNER_BUILD:
                    lib['library']['name'] = str(body.get('libName') or '')[:60]
                    lib['library']['mode'] = 'new' if body.get('libMode') == 'new' else 'overwrite'   # owner's ask: Save overwrites by default
                changes, oe, pk = body['changes'], body.get('outfitEditor') or None, body.get('pocket') or None
                cp, tr = body.get('completion') or None, body.get('trophies') or None      # job_patch refuses all five here
                tt = body.get('tattoos') or None
                return self._send(200, {'job': start_job('patch', lambda: job_patch(LIBEDIT_FILE, changes, oe, pk, cp, tr, tt))})
            if path == '/api/xbox_open':          # 2026-12-14 Trial: read the Xbox (VODKA) saves of this PC (a new session)
                return self._send(200, {'job': start_job('xbox_open', job_xbox_open)})
            if not STATE['console']:
                raise Fail('no_console')
            if xbox_mode() and path in XBOX_PS5_ONLY:
                raise Fail('xbox_mode', XBOX_ONLY_PS5)
            if path == '/api/choose_account':    # answer "Choose a console user" during a download
                answer_account(str(body.get('owner') or ''))
                return self._send(200, public_state())
            if path == '/api/ps5pro':        # PS5 Pro compatibility mode for this console (GarlicTransfer 0.4.5, opt-in)
                with LOCK:
                    STATE['console']['ps5Pro'] = bool(body.get('on'))
                    save_console_settings(STATE['console']['hostId'], ps5Pro=STATE['console']['ps5Pro'])
                return self._send(200, public_state())
            if path == '/api/ipv6_on':       # 0.9.1: turn IPv6 on for the PS5's network adapter (Windows asks the user first)
                ipv6_on()
                return self._send(200, public_state())
            if path == '/api/pair':
                return self._send(200, {'job': start_job('pair', job_pair)})
            if path == '/api/download':
                return self._send(200, {'job': start_job('download', job_download)})
            if path == '/api/refresh_users':     # read the PS5's user list again: deleted users leave, new ones join
                return self._send(200, {'job': start_job('refresh_users', job_refresh_users)})
            if path == '/api/open_export':       # show the dated copies of the last download
                d = STATE.get('exportDir')
                if not d or not Path(d).is_dir():
                    raise Fail('no_export')
                open_folder(d)
                return self._send(200, public_state())
            if path == '/api/swap_folder':       # Save Swap: take the saves out of a folder, ZIP or file on this PC
                text = str(body.get('path') or '')
                return self._send(200, {'job': start_job('swap_folder', lambda: job_swap_folder(text))})
            if path == '/api/pick_folder':       # the system's folder dialog: the page cannot see this PC's folders itself
                return self._send(200, {'path': pick_folder()})
            if path == '/api/outfit_name':       # the user's own name for a whole outfit (Diver, Lingerie ...), kept on this PC
                set_outfit_name(body.get('item'), body.get('name'))
                return self._send(200, public_state())
            if path == '/api/wardrobe_list':     # Unlocks panel: every catalog wardrobe piece of a character, with category and owned
                slot = _find_slot(body.get('slot'))
                if not slot:
                    raise Fail('bad_slot')
                nth = 1 if int(body.get('inv') or 0) == 1 else 0
                try:                             # 0.4.0: with garments.json names, groups and trials (neon_outfits)
                    items = wardrobe_items(slot, nth)
                except (money.SaveError, OSError, ValueError, KeyError, IndexError) as e:
                    raise Fail('save_' + str(e)[:40])
                return self._send(200, {'slot': slot['file'], 'inv': nth, 'items': items})
            if path == '/api/wardrobe_lookup':   # 2026-12-04 Trial: a clothing code typed into Clothing's search (neon_outfits.lookup)
                slot = _find_slot(body.get('slot'))
                if not slot or neon_outfits is None:
                    raise Fail('bad_slot')
                nth = 1 if int(body.get('inv') or 0) == 1 else 0
                if not policy_now()['release']['garments']:
                    return self._send(200, {'inv': nth, 'result': None})
                try:
                    r = neon_outfits.lookup(_slot_bytes(slot), nth, str(body.get('q') or '')[:20])
                except (money.SaveError, OSError, ValueError, KeyError, IndexError) as e:
                    raise Fail('save_' + str(e)[:40])
                return self._send(200, {'inv': nth, 'result': r})
            if path == '/api/catalog':           # 0.4.0 lists for one save: vehicles, weapons (per character), saved outfits
                return self._send(200, catalog_answer(body))
            if path == '/api/swap_sources':      # Save Swap: decrypted saves of any user on this PC, newest first
                return self._send(200, {'items': [{k: v for k, v in s.items() if k != 'path'} for s in swap_sources()],
                                        'labels': swap_labels()})     # 0.5.0: the user's stars, names and deletes
            if path == '/api/swap_label':        # 0.5.0: star, name, delete or restore saves in Save Swap's list (no file deleted)
                return self._send(200, {'labels': set_swap_label(body)})
            if path == '/api/comm_signin':       # 2026-12-06: the free edition signs in to Community saves (no Astra XO loader)
                return self._send(200, comm_signin(body))
            if path == '/api/comm_signout':
                return self._send(200, comm_signout())
            if path == '/api/backups':           # 0.8.8 Trial: the user's own saves kept before a swap (Community, My backups)
                return self._send(200, safe_backups())
            if path == '/api/comm_list':         # 2026-12-05 Trial: Community saves, the list from the Astra XO server
                return self._send(200, comm_list(body))
            if path == '/api/comm_photo':        # Community saves: one photo the page made small (WebP), kept until the share
                return self._send(200, comm_photo_put(body))
            if path == '/api/comm_card':         # Community saves: what sharing one Save Swap save would send (read only)
                return self._send(200, comm_card(body.get('source')))
            if path == '/api/comm_share':        # Community saves: share one game file (never sce_sys), with its card and photos
                return self._send(200, comm_share(body))
            if path in ('/api/comm_vote', '/api/comm_votes', '/api/comm_comments', '/api/comm_comment', '/api/comm_comment_del',
                        '/api/comm_report', '/api/comm_delete', '/api/comm_moderate'):
                return self._send(200, comm_action(path[10:], body))
            if path == '/api/car_looks':         # 2026-12-07 Trial: saved car looks
                return self._send(200, car_looks())
            if path == '/api/car_look_import':  # 2026-12-08 Trial: a XenoKing .xkcar car file
                return self._send(200, car_look_import(body.get('text')))
            if path == '/api/share_read':        # 0.8.9 Trial: what a pasted share code holds (nothing written)
                return self._send(200, share_read(body.get('text')))
            if path == '/api/share_outfit_code':  # 0.8.9 Trial: an outfit of the open save as an SG1 code
                return self._send(200, share_outfit_code(body.get('slot'), body.get('who'), body.get('outfit')))
            if path == '/api/share_look_code':   # 2026-12-11 Trial: an outfit of our own lists as an SG1 code (no save read)
                return self._send(200, share_look_code(body.get('who'), body.get('look')))
            if path == '/api/share_kits_code':   # 2026-12-11 Trial: the outfit on the page as an SG1 code (no save read)
                return self._send(200, share_kits_code(body.get('who'), body.get('kits'), body.get('label'), body.get('flag')))
            if path == '/api/share_apply':       # 2026-12-11 Trial: a pasted code for one outfit slot, nothing written
                return self._send(200, share_apply(body.get('slot'), body.get('who'), body.get('outfit'), body.get('text'), body.get('pick')))
            if path == '/api/share_car_code':    # 0.8.9 Trial: a car of the open save as an SGV1 code
                return self._send(200, share_car_code(body.get('slot'), body.get('key')))
            if path == '/api/share_picks':       # 0.8.9 Trial: the ready shared builds
                return self._send(200, share_picks())
            if path == '/api/share_parts_fit':   # 2026-12-11 Trial: a car parts code (SGP) on the cars of the open save
                return self._send(200, share_parts_fit(body.get('slot'), body.get('code'), body.get('id')))
            if path == '/api/share_parts_code':  # 2026-12-11 Trial: the changed parts of a car as an SGP3 code
                return self._send(200, share_parts_code(body.get('slot'), body.get('key')))
            if path == '/api/share_build_code':  # 2026-12-13 Trial: a build of the Car Studio, saved or not, as an SGP3 code
                return self._send(200, share_build_code(body.get('slot'), body.get('pick')))
            if path == '/api/share_file':        # 2026-12-11 Trial: a share file with several outfits or cars
                return self._send(200, share_file(body.get('text')))
            if path == '/api/car_look_save':
                return self._send(200, car_look_save(body.get('source'), body.get('k'), body.get('name')))
            if path == '/api/car_look_delete':
                return self._send(200, car_look_delete(str(body.get('id') or '')))
            if path == '/api/swap_cars':         # Save Swap: the cars in one source save, with their pictures (read only)
                return self._send(200, swap_cars(body.get('id')))
            if path == '/api/forget_account':    # take a user off the list now (deleted on the PS5)
                forget_account(body.get('owner'))
                return self._send(200, public_state())
            if path == '/api/account':
                need_key()                       # 0.3.2: a switch downloads that account, or unlocks its saves (409 no_key)
                acc = next((a for a in STATE['accounts'] if a['entryId'] == body.get('entryId') and not a.get('noSave')), None)
                if not acc:
                    raise Fail('bad_account')
                if not acc.get('downloaded', True) or not STATE['session']:     # not on this PC yet: download just that account
                    return self._send(200, {'job': start_job('download', lambda: job_download(owner=acc['owner']))})
                sess = Path(STATE['session'])
                return self._send(200, {'job': start_job('account', lambda: load_account(sess, acc))})
            if path in ('/api/lab', '/api/lab_send', '/api/lab_delete'):     # 0.6.0 Claude Lab, owner build only
                return self._send(200, lab_api(path, body if isinstance(body, dict) else {}))
            if not STATE['session']:
                raise Fail('no_session')
            if path == '/api/test_mode':         # 0.4.0, owner build: Test mode for the PS5 user of this session
                set_test_mode(isinstance(body, dict) and body.get('on') is True)
                return self._send(200, public_state())
            if path == '/api/patch':
                slot, changes, oe, pk = body['slot'], body['changes'], body.get('outfitEditor') or None, body.get('pocket') or None
                cp = body.get('completion') or None
                tr = body.get('trophies') or None    # 2026-12-10 Trial: trophies by name (engine/trophies.py)
                tt = body.get('tattoos') or None     # 2026-12-13 Trial: tattoos by name (Save Garage's tattoos.py)
                return self._send(200, {'job': start_job('patch', lambda: job_patch(slot, changes, oe, pk, cp, tr, tt))})
            if path == '/api/completion':        # 2026-12-10 Trial: Save Garage's Completion tab reads a save (read only)
                return self._send(200, completion_tab.read(_completion_raw(body.get('slot'))))
            if path == '/api/completion_again':  # the finished lines that would still change (read only)
                return self._send(200, {'lines': completion_tab.reapply(_completion_raw(body.get('slot')))})
            if path == '/api/completion_preview':   # the checklist after the picks, nothing written
                return self._send(200, completion_tab.preview(_completion_raw(body.get('slot')), body.get('pick')))
            if path == '/api/trophies':          # 2026-12-10 Trial: the 55 trophies by name and their state, read only
                return self._send(200, trophies_read(body.get('slot')))
            if path == '/api/pocket':            # 2026-12-08 Trial: Save Garage's pocket items (Adrenaline, Zombix ...), read only
                return self._send(200, pocket_read(body.get('slot')))
            if path == '/api/tattoos':           # 2026-12-13 Trial: Save Garage's tattoos, each character's by name, read only
                return self._send(200, tattoos_read(body.get('slot')))
            if path == '/api/outfit_editor':     # 0.7.6 Trial: Save Garage's Outfit editor reads the outfit slots (read only)
                return self._send(200, outfit_editor_read(body.get('slot')))
            if path == '/api/outfit_editor_check':   # 0.7.6 Trial: checks an outfit edit, nothing written
                return self._send(200, outfit_editor_check(body.get('slot'), body.get('edit'), body.get('soft') is True))
            if path == '/api/outfit_studio':     # 2026-12-10 Trial: the Outfit studio's data for one character (read only)
                return self._send(200, raw=json.dumps(outfit_studio_read(body.get('slot'), body.get('who')), ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
            if path == '/api/swap':              # Save Swap into the slot on the page; then Upload as after any edit
                source, slot = str(body['source']), str(body['slot'])
                return self._send(200, {'job': start_job('patch', lambda: job_swap(source, slot))})
            if path == '/api/swap_many':         # 2026-12-04: several Save Swaps at once (pick 2 or 3 saves)
                pairs = body['pairs']
                return self._send(200, {'job': start_job('patch', lambda: job_swap_many(pairs))})
            if path == '/api/friend_send':       # 2026-12-06 Share with Friends: send one save privately -> a 24-hour code
                return self._send(200, friend_send(body))
            if path == '/api/friend_sent':       # Share with Friends: this PC's codes that still work
                return self._send(200, friend_sent())
            if path == '/api/friend_delete':     # Share with Friends: take a code back
                return self._send(200, friend_take_back(body))
            if path == '/api/friend_get':        # Share with Friends: a friend's code -> into the slot on the page (then Upload)
                code, slot = str(body.get('code') or ''), str(body.get('slot') or '')
                return self._send(200, {'job': start_job('friend', lambda: job_friend_get(code, slot))})
            if path == '/api/comm_get':          # 2026-12-05 Trial: get a community save into the slot on the page, then Upload
                item, slot = body['item'], str(body['slot'])
                if not isinstance(item, dict):
                    raise ValueError('item')
                return self._send(200, {'job': start_job('patch', lambda: job_comm_get(item, slot))})
            if path == '/api/backup_restore':    # 0.8.8 Trial: put a kept save back into the slot on the page, then Upload
                bid, slot = str(body['id']), str(body['slot'])
                return self._send(200, {'job': start_job('patch', lambda: job_backup_restore(bid, slot))})
            if path == '/api/doctor':            # 2026-12-05 Trial: Save Doctor scans one save (read only)
                return self._send(200, doctor_scan(body.get('slot')))
            if path == '/api/doctor_fix':        # 2026-12-05 Trial: Save Doctor fixes what the user picked, then Upload
                slot, ids = str(body.get('slot') or ''), body.get('ids')
                _doctor_slot(slot)
                return self._send(200, {'job': start_job('patch', lambda: job_doctor(slot, ids))})
            if path == '/api/restore':
                if xbox_mode():                  # Xbox: Put back my original (written back to VODKA when it was written)
                    return self._send(200, {'job': start_job('xbox_restore', job_xbox_restore)})
                return self._send(200, {'job': start_job('restore', job_restore)})
            if path == '/api/xbox_write':        # 2026-12-14 Trial: Write to Xbox, the Upload of an Xbox session
                if not xbox_mode():
                    raise Fail('no_session', 'Read your saves from Xbox first.')
                if not STATE['readyToUpload']:
                    raise Fail('nothing_to_upload')
                return self._send(200, {'job': start_job('xbox_write', job_xbox_write)})
            if path == '/api/upload_only':     # 2026-12-07 Trial, owner copy: send only the changed saves
                return self._send(200, set_upload_only(body.get('on')))
            if path == '/api/upload':
                if not STATE['readyToUpload']:
                    raise Fail('nothing_to_upload')
                return self._send(200, {'job': start_job('upload', job_upload)})
            self._send(404, {'error': 'not_found'})
        except Fail as e:
            self._send(409, {'error': e.code, 'detail': str(e.detail)})
        except (KeyError, ValueError) as e:
            self._send(400, {'error': 'bad_request', 'detail': repr(e)})
        except Exception as e:
            self._send(500, {'error': 'internal', 'detail': repr(e)})


# ---------------- Use on phone (owner's ask 2026-12-02; owner build first) ----------------
# The page on the PC answers only on 127.0.0.1 and with Astra XO's key (H._local_only, H._authorized), and that does not
# change. "Use on phone" opens a SECOND door, only while it is on: a server on this PC's home-network address and its own
# port (PHONE_PORTS: never 46606 or 1004-1006), for a phone that opened the QR code's link. The link carries a fresh
# random key; opening it once sets it as a cookie (HttpOnly, SameSite=Lax: the phone opens the link from its camera app, a
# navigation from outside, and a Strict cookie is not sent on the redirect that follows it; 2026-12-02 phone test) and every
# later request must carry it. A POST from another site is refused by the Origin check (and Lax does not send it there).
# Only private (home network) addresses are answered, the Host must be this exact address, and the PC-window actions
# (Quit, the folder dialog, opening pages or folders on the PC, phone on/off) are refused from the phone. Stop, or
# closing the editor, ends it; the next start makes a new key (an old QR then opens nothing).
import ipaddress, secrets
PHONE_PORTS = range(47200, 47300)
PHONE_COOKIE = 'gse_phone'
PHONE_ONLY_PC = {'/api/quit', '/api/pick_folder', '/api/xbox_paths', '/api/garlic_site', '/api/garlic_login', '/api/garlic_login_cancel', '/api/open_credit',
                 '/api/open_export', '/api/phone_start', '/api/phone_stop', '/api/phone_info', '/api/ipv6_on'}     # ipv6_on: Windows asks on the PC
PHONE_UPLOAD_MAX = 256 << 20
PHONE_INBOX = DATA / 'phone_inbox'
PHONE = {'srv': None, 'key': None, 'ip': None, 'port': None, 'since': 0, 'seen': 0, 'phones': 0}
PHONE_LOCK = threading.Lock()
PHONE_TEST_LOOPBACK = False       # engine	est_phone.py only: the tests use 127.0.0.1, never the home network
PHONE_LOCKED_PAGE = ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                     '<title>GTA VI Save Editor</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;'
                     'background:#0d0820;color:#f4efff;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px">'
                     '<div><h1 style="font-size:22px">Scan the QR code again</h1><p>Open the GTA VI Save Editor on your PC, '
                     'Tools &rarr; Use on phone, and scan its QR code with this phone.</p></div>').encode('utf-8')


NEWS_IDS = ('phone', 'discord')        # notices the page shows once: Use on phone; 0.6.3 the Join our Discord welcome
NEWS_FILE = DATA / 'news_seen.json'


def news_seen():
    try:
        v = json.loads(NEWS_FILE.read_text('utf-8'))
        return [x for x in v if x in NEWS_IDS] if isinstance(v, list) else []
    except (OSError, ValueError):
        return []


# What's new: a popup after each update, once. Owner's rule: every update gets notes here; keep them short and organised,
# only what users notice (no technical details). Newest version first; the popup shows the versions since the last one seen.
WHATS_NEW = {
    '1.2.1': [   # 2026-12-14: in the built program 1.2.0's Car Editor could not read its parts ("catalog_missing")
        ('Fixed', 'The Car Editor (Trial) opens now. In 1.2.0 it said "The car parts could not be read".'),
        ('Fixed', 'The GarlicSaves login works on PCs that have another curl program (Cygwin, MSYS2).')],
    '1.2.0': [   # 2026-12-14, the owner: "i want same a section only for car editor"
        ('New', 'Car Editor (Trial): its own page, in 3D. Every part, parts of other cars, one-click looks like police, paint finishes, presets, codes.'),
        ('Improved', 'The 3D cars load smoother and show more parts.'),
        ('Fixed', 'The Car Studio could leave an old part under a new one.')],
    '1.1.1': [   # 2026-12-14, Whiteshark: the 1010 post can be brought back, "but NOT if you already unlocked all scans"
        ('Fixed', 'The 1010 mission (Trial): bringing it back now also puts its 5 murals back, so you can photograph them again. With Whiteshark.'),
        ('Improved', 'The 1010 garage now waits until you finish its mission.')],
    '1.1.0': [   # 2026-12-14, the owner about the Tattoo editor lm3dptfy sent (pull request 10): "we need it", "Yes add it"
        ('New', 'Tattoo editor (Trial): add or take off tattoos by name, with pictures, for Lucia and Jason.'),
        # the same day: "add this from save garage the bulletproof for the cars!", and a user's blue LAZER ("also fix this")
        ('New', 'Bulletproof cars (Trial): in the Car Studio, for a new car or one you have. With Save Garage by NotHGM.'),
        ('Fixed', 'The tattoo set: your character now wears the tattoos too, up to 17 at once.'),
        ('Fixed', 'A jet with colors or parts of another vehicle may not be delivered. Save Doctor now finds it and puts it right.')],
    '1.0.9': [   # 2026-12-14, the owner: "paint and finish ... ride height not working ... plate number are not working ... fix it"
        ('Fixed', 'Short plates, like ABCDE, are now saved the way the game shows them. Type your plate again.'),
        ('Improved', 'Car Studio (Trial): finishes and ride height now show in 3D.')],
    '1.0.8': [   # 2026-12-13, the owner: "yes build it and make it work!" (the 3D Car Studio), then "Yes, build mine"
        ('New', 'Car Studio (Trial): see your car in 3D, change its parts live, and copy or paste the code of a build.')],
    '1.0.7': [   # 2026-12-13, the owner: "add the missing pieces to the studio outfit" and "do from 1 to 5 start"
        ('New', 'Outfit editor (Trial): costume pieces, like the police duty belt, are now marked and have their own filter. The game may hide some.')],
    '1.0.6': [   # 2026-12-13, the owner: "Push it now" (the final check of 1.0.3: the guide's Download dropped
        # changes not uploaded yet without the question Download from my PS5 asks)
        ('Fixed', 'Restore my saves: Download now asks first if you have changes that are not uploaded yet.')],
    '1.0.5': [   # 2026-12-12, the owner: "Yes, open it" and "do push!" (the Characters category, until now in his build only)
        ('New', 'Characters (Trial): give Lucia or Jason the look of another character, like Mandy or Vicki, and get their own look back.')],
    '1.0.4': [   # 2026-12-12, the owner: "Yes, put it in" (the safety lock) and "Yes, publish" (Mac and Linux with the next update)
        ('Improved', 'Safer on shared PCs: the editor now answers only programs of your own user account, and no other program can take its port.'),
        ('New', 'Mac and Linux (Trial): ready-made apps on the GitHub release page, and guides to run the editor from source.')],
    '1.0.3': [   # 2026-12-12, the owner: "we need to make something so people are able to add there saves back", "incase they
        # got curropted or whatever", and "restore my saves have to work and yes build it!" (no Trial: it only guides through
        # Download, Save Swap and Upload)
        ('New', 'Restore my saves: saves gone or broken on the PS5? A guide puts back a save this PC kept, with Download, Save Swap and Upload.'),
        ('New', 'Community: 25 new outfits (22 for Lucia, 3 for Jason), each with its picture.')],
    '1.0.2': [   # 2026-12-12, the owner: "why we have prepare changes here and there! and why what lucia is wearing shows soo tiny",
        # and "cant we just make it tik all of them when we choose the outfit?!" (costume pieces can't be owned: Add anyway, Trial)
        ('Improved', 'Outfit studio: what Lucia or Jason wears now sits next to the 3D model, bigger and easy to scroll. One Prepare changes, at the bottom.'),
        ('New', 'Outfits (Trial): Add to wardrobe anyway, for a greyed game outfit whose only problem is costume pieces. The game may hide it.')],
    '1.0.1': [   # 2026-12-12, GarlicSaves' own server was down for a few minutes ("502 Bad Gateway") and the page said "Check your
        # network or proxy"; the owner: "add the GarlicSaves is down when server are down"
        ('Improved', 'When GarlicSaves itself is down, Astra XO now says so (“GarlicSaves is down right now”) instead of asking you to check your network.')],
    '1.0.0': [   # 2026-12-12, the owner sent three more cars and an outfit as Save Garage codes with photos, then the photos of the
        # Schutzen and the Gauntlet Hellfire ("these are the missing photo of add them"); 1.0.0 because the numbers go x.y.9 -> x.y+1.0
        ('New', 'Community: 3 new cars (a green race Comet S2, a Vice Beach police Buffalo, an off-road Dubsta) and a camo tactical outfit for Jason.'),
        ('Improved', 'Community: the Schutzen and the Gauntlet Hellfire now have their photos.')],
    '0.9.9': [   # 2026-12-12, the owner: "the game save and in tool should show the same timing! and recent saves etc", "dont switch
        # images", a bigger 3D dummy, "remove this no need to always show it here" (the In the game box), his community cars and outfits
        ('Improved', 'Save times now match your PS5’s Load menu: the same time, in the PS5’s clock, and the newest saves come first.'),
        ('Improved', 'Outfit studio: a bigger 3D model, and a Big view button that shows it in the whole window.'),
        ('Improved', 'Category tiles show one still photo each, and the Upload pages no longer show the “In the game” box.'),
        ('New', 'Community: 5 new cars and 3 new outfits you can add to your save.')],
    '0.9.8': [   # 2026-12-12, the owner's PS5 test: "i dont have both of them in the app" (3 cars out, 2 in, only the 3 out arrived)
        ('Fixed', 'Vehicles: cars you add to a full phone list after taking others out now really go in. Before, only the cars taken out did.')],
    '0.9.7': [   # 2026-12-12, the owner: "why save garage is mention there and why it says refused"
        ('Improved', 'Outfits: a greyed ready outfit now says in plain words why: every piece Lucia or Jason does not own or can not wear.')],
    '0.9.6': [   # 2026-12-12, the owner's asks (colours, tiles, X, stars, 3D, garage, trophies) and the outfit audit's fixes
        ('Fixed', 'After an Upload, the editor asks you to download again before new changes. A second Upload from the old download took the first one off.'),
        ('Improved', 'Outfits: the page says how to wear a saved outfit (pick it at a wardrobe) and which save to load. Save numbers match the game.'),
        ('Fixed', 'Outfits: the colour dots work again. With no free place, a change of what is worn shows the places. No more holes in the 3D skin.'),
        ('New', 'Garage: a Remove tracker button by each car (Trial), green upgrade icons you can click, and Share shows the car’s code in place.'),
        ('Fixed', 'Trophies (Trial): a trophy the save only marks as given no longer counts as done. It keeps its button, so you can finish it.'),
        ('Improved', 'Smaller category tiles in one line, Lucia and Jason on the Character & Skills tile, one star per save, a sturdier decryption check.')],
    '0.9.5': [   # 2026-12-12, the owner: "why everyone is getting this!" (GarlicSaves' front page behind Cloudflare's check)
        ('Fixed', '"Cannot reach the decryption service" showed for everyone, even though GarlicSaves was working. Downloads work again.')],
    '0.9.4': [   # 2026-12-11, the owner: "push it when make monbey spendable session is complete, then push all to users!"
        ('New', 'Outfits (Trial): hundreds of ready outfits by story chapter and more. One that would not show in the game is greyed, with the reason.'),
        ('New', 'My wardrobe and Create (Trial): change an outfit piece by piece, copy or remove it. Outfits follow Save Garage 1.57.0’s rules.'),
        ('Improved', 'Share codes (Trial): paste a code from a friend or Save Garage, or copy one. It now says when a code is old or not everyone can add it.'),
        ('Improved', 'New category tiles, a wider page and a new Clothes page. Cars: versions open under the card, the Car Studio has an Interior tab.'),
        ('New', 'Money page (Trial): Max fills only what shops can spend; stuck money can be fixed. Garage page: move, swap, tune, share or upgrade a car.'),
        ('Fixed', 'When GarlicSaves sends no transfer key, a download now says so, instead of telling you to go to the PS5 home screen.')],
    '0.9.3': [   # 2026-12-11, the owner: "fix them all"
        ('Improved', 'Edit save: a warning when this save still has prepared changes that the next Prepare would replace.'),
        ('Fixed', 'Outfit studio: "Check and add to changes" now says so when nothing is on yet.'),
        ('Fixed', 'Cars: 12 cars have their real name now, like the Firebug Dominator and the Charred Toros.')],
    '0.9.2': [   # 2026-12-11, the owner: "let it be automation"
        ('Fixed', 'Upload: IPv6 is automatic now. If your PS5 needs it, the editor turns it on. Choose Yes when Windows asks.'),
        ('Fixed', 'Upload: if the PS5 does not come for the save, start again on the PS5. The editor takes another way by itself.')],
    '0.9.1': [   # 2026-12-11, on top of 0.9.0 (users who missed it see both)
        ('Fixed', 'Upload: the editor can turn IPv6 on for the PS5s that need it (automatic since 0.9.2).'),
        ('Fixed', 'Upload to a PS5 Pro that never came for the save: the next try gives it another address of this PC.')],
    '0.9.0': [   # 2026-12-11 the big update. Users come from the small 0.8.7 (the key button) and see 0.9.0, 0.8.9 and 0.8.8
        ('New', 'Completion (Trial): finish stunts, robberies, activities, collectibles and more toward 100%.'),
        ('New', 'Trophies by name (Trial): see all 55 trophies and set the save progress behind 11 of them, one by one.'),
        ('New', 'Share codes (Trial): paste a Save Garage code for a car or an outfit, or make your own code for a friend.'),
        ('New', 'Exploration pack by Whiteshark (Trial) in Trophies & Map: unique cars, stunts, WAiNK scans, races, fishing.'),
        ('Improved', 'Cars: one card per car with its versions, parts, plates and low suspension. Unproven ones say Trial.'),
        ('Improved', 'Weapons, Clothing and Outfits have a new look.')],
    '0.8.9': [   # 2026-12-10: Max everything was refused whole on clothes (the last PS5-kept pieces of the list; 0.8.6-0.8.8)
        ('New', 'Outfit studio (Trial): dress the real 3D Lucia or Jason piece by piece or from a full outfit, then save the look as an outfit.'),
        ('New', 'Inspect save: see what a save holds (money, cars, clothes, weapons, cheats, progress) before it goes on your PS5.'),
        ('New', 'Choose a save: every save has a star now. Starred saves also show under Favorites in Save Swap.'),
        ('Improved', 'Clothing: about 940 more pieces show a picture, and Jason gets 2 new Trial pieces (bath towel, safety shades).'),
        ('Fixed', 'Max everything and Select all clothes no longer stop with "A pick is not in the editor\'s list".'),
        ('Fixed', 'All collectibles leaves Wyman\'s 15 car wrecks, 8 hideout watches and locked scans to the game, so missions keep working.')],
    '0.8.8': [   # 2026-12-10 the owner: Community as a big feature, the own save always kept first; Whiteshark's report of the
                 # Mud Club softlock (44 clothes; the owner's builds 0.8.7 and 0.8.8, never a users' build before 0.9.0)
        ('New', 'Community (Trial): pick which save to replace. Your own is copied first, and My backups puts it back any time.'),
        ('Improved', 'Community has a new look: see money, cars and progress before you open a save.'),
        ('New', 'Three Lucia outfits with photos: Checkered Racer, What\'s in the Bag? and Black Cat.'),
        ('Fixed', 'All clothing no longer adds the Mud Club shop clothes. Owning them stopped the mission Thrillbillies.'),
        ('New', 'Save Doctor finds Mud Club shop clothes added too early and takes them out, so the mission goes on. Trial.'),
        ('Fixed', 'Cars: Swap no longer takes out the wrong car when you pick two versions of the same car.')],
    '0.8.7': [   # 2026-12-11 small update: 0.8.6 plus the new GarlicSaves key for a PC that has one, nothing else
        ('New', 'Changed to priority on GarlicSaves? Press Get a new key under GarlicSaves: it opens the site and saves your new key.'),
    ],
    '0.8.6': [   # 2026-12-09 Mikey (Discord): Hide IP; a user's Prepare stopped on a car tuned and also removed
        ('New', 'Hide IP button at the bottom left: your IP addresses show as x.x, for screenshots and streams.'),
        ('Fixed', 'Prepare no longer stops when a car with a new plate is also removed. The car is removed.'),
    ],
    '0.8.5': [   # 2026-12-08 owner: no tiers, no packages, no Save look; bright categories; Vehicles straight to the point
        ('New', 'Edit save now has 7 bright categories at the top. Press one and only that part opens.'),
        ('New', 'Vehicles: your Scooter Bros app cars first, then your garages. Swap shows every car by class, with search.'),
        ('New', 'Modify any of your cars in the Car Studio, or use Modify first to change a car before you swap it in.'),
        ('Improved', 'Get all, or pick one by one, in every category. Tier packages and Save a car’s look are gone.'),
    ],
    '0.8.4': [   # 2026-12-08 owner: Save Garage standouts with their photos; the Save Garage data now ships in the build
        ('New', '20 standout cars from Save Garage on the phone list (Unique), with photos by DKSus17. Trial.'),
        ('Fixed', 'The police cars, outfit names and clothes lists from Save Garage were missing in the app. They are back.'),
    ],
    '0.8.3': [   # 2026-12-08 car audit (Save Garage 1.55 findings): plate word, bits 32, serial/number, Swap tracking
        ('Fixed', 'Your own plate now shows in game on every added car (some cars showed another plate).'),
        ('Fixed', 'Added cars are written the way the game writes its own cars, to stop the red tag at shops.'),
        ('Fixed', 'Swap keeps one car Jason or Lucia drives, so no ghost car is left behind.'),
    ],
    '0.8.2': [   # 2026-12-08 owner: Share a save simpler; Browse picks and glows; download comes back to Share; editor tile goes home
        ('Improved', 'Share a save: Browse a folder or Download from my PS5. Only those saves show, the one you add glows.'),
        ('Improved', 'Download from my PS5 in Share a save brings you right back to Share a save.'),
        ('Improved', 'The GTA VI Save Editor button in Astra XO takes you back to the editor’s main screen.'),
    ],
    '0.8.1': [   # 2026-12-08 owner: "add it to logs update notes for users"
        ('New', 'My Scooter Bros App Cars (Trial): every car in your Scooter Bros app, N/40. Edit save > Unlocks > Vehicles.'),
        ('New', 'Add car: pick new cars from the full list, sorted by class, with search.'),
        ('New', 'Swap: trade a car for another, with both pictures. On a full app (40/40), Swap brings new cars in.'),
    ],
    '0.8.0': [   # 2026-12-08: My Scooter Bros App Cars (swap/add, Trial); full list keeps one street car
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.9': [   # 2026-12-08: Saved car looks can come from a XenoKing .xkcar car file (Trial)
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.8': [   # 2026-12-08: Pocket items (Trial), PS5 shows "AstraXO", Community cards keep their photo, Coil Shocker ammo, Send-only-changed removed
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.7': [   # 2026-12-07: police / unique versions no longer "Owned" when only the normal car is; can be added as a second car (Trial)
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.6': [   # 2026-12-07: Outfits page reworked, Save Swap only my PS5 accounts + folders, Save Doctor variants crash fixed
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.5': [   # 2026-12-07: Share list = your account + folders, Save Doctor Download button, neater side cards
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.4': [   # 2026-12-07: weapon variants in no unlock list are added (shop featured); Save Doctor checks variants
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.3': [   # 2026-12-07: GPL fix for Save Garage (NotHGM): its copyright, NOTICE and credit line in the files, README, footer and About
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.2': [   # 2026-12-06: Share with Friends (Trial): a private 24-hour code to send a save to a friend's PS5
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.1': [   # 2026-12-06: the owner: "Yes, add it" - Community saves in the free GTA app, with an optional sign-in
        ('Fixed', 'General bug fixes.'),
    ],
    '0.7.0': [   # 2026-12-06: the owner: warn when the picked save is the Autosave, one click to a normal save; normal save picked first
        ('Fixed', 'General bug fixes.'),
    ],
    '0.6.9': [   # 2026-12-06: a Discord user's list: Armory variants now shown in game; criminal profile +4 (PS5-seen Professional), frees Irredeemable
        ('Fixed', 'General bug fixes.'),   # owner: users' notes just say bug fixes (details: handoff item 89)
    ],
    '0.6.8': [   # 2026-12-06: Save Doctor finds bought clothes the wardrobe hides (a user on Discord, after "unlock all clothes")
        ('Fixed', 'General bug fixes.'),   # owner: users' notes just say bug fixes (details: handoff items 81-82)
    ],
    '0.6.7': [   # 2026-12-06: the free edition (GitHub, the GTA app): no Astra XO account; the users' copy is unchanged
        ('New', 'Free edition: the GTA app on GitHub opens the editor with no Astra XO account and no save limits.'),
        ('Fixed', 'General bug fixes.'),
    ],
    '0.6.6': [   # 2026-12-06: Astra XO 1.6.43 shows the editor bigger (its column in the Astra XO sidebar); users' notes: bug fixes
        ('New', 'Inside Astra XO 1.6.44 the editor shows the new live rainy-night background behind it.'),
        ('Fixed', 'General bug fixes.'),
    ],
    '0.6.5': [   # owner 2026-12-06: users' notes just say bug fixes (details: handoff item 66)
        ('Fixed', 'General bug fixes.'),
    ],
    '0.6.4': [   # owner 2026-12-06: "just say bug fixes, that's all" (details: handoff item 64)
        ('Fixed', 'General bug fixes.'),
    ],
    '0.6.3': [
        ('New', 'Join our Discord: get help fast, report bugs and see new features first. A welcome card shows it once.'),
    ],
    '0.6.2': [
        ("Fixed", "A picked car the save already has is left out and the rest still goes in; Upload names the cars left out."),
        ("New", "Community: share a save straight from a folder, ZIP or save file on this PC (Browse…)."),
    ],
    '0.6.1': [
        ("Fixed", "Save Doctor: the wheel fix now gives the car its full factory build, so the tyres come back too (Trial)."),
        ("New", "An edited save gets the current time, and Upload shows which save to open in the game (Trial)."),
    ],
    '0.6.0': [
        ("New", "Save Doctor: save health score, what was checked, Details on every problem and Copy report."),
        ("New", "Save Doctor finds broken save data from other tools and fixes what is safe to fix (Trial)."),
    ],
    '0.5.9': [
        ("Fixed", "Fixed some bugs."),
    ],
    '0.5.8': [
        ("Fixed", "Fixed some bugs."),
    ],
    '0.5.7': [
        ("Fixed", "Fixed some bugs."),
    ],
    '0.5.5': [
        ("New", "Community saves (Trial): share saves with photos, get saves from other players, rate them with thumbs and talk in each save's thread."),
        ("New", "Save Doctor (Trial): fixes what can stop your game or block a mission. Open it under Join the Discord."),
        ("New", "Wear it now (Trial): put on any outfit, or a single piece of clothing, in one click. New outfit: Jason Police."),
        ("Fixed", "Cars from the Cars list no longer come without wheels. Save Doctor puts missing wheels back."),
        ("Improved", "Save Doctor removes trackers from every car you own, also the one you drive."),
        ("Improved", "Brighter Outfits tab, glowing boxes, Lucia and Jason faces, and the save list shows how complete each save is and when it was saved."),
    ],
    '0.5.4': [
        ("New", "Gold medals (Trial): get gold on all 42 shooting-range challenges."),
        ("Improved", "Added pictures for almost every weapon."),
        ("Improved", "Clothing now shows real in-game names."),
        ("Fixed", "Cars you add no longer come with a tracker."),
    ],
    '0.5.3': [
        ("Fixed", "\"All clothing\" no longer adds story outfits early. Owning them before their mission (like Bird in the Hand) could block it."),
        ("Improved", "Weapon variants (Trial): each of your other saves is now checked to make sure it still fits on your PS5."),
    ],
    '0.5.2': [
        ("Improved", "Weapon variants (Trial): fixing one save now also fixes your other saves on the same account, including the autosave."),
    ],
    '0.5.1': [
        ("New", "Cheats (Trial): unlock all 62 cheats without finishing the story first."),
        ("Improved", "The \"New features\" section now starts closed when you load a save. Click Open to see it."),
        ("Improved", "Phone list: \"See your cars\" now shows every car in your save, each with a Replace button."),
        ("Fixed", "Weapons: a long list of variants no longer squeezes Lucia's panel."),
        ("Fixed", "Clothing: the small shirt icon no longer shows behind clothing pictures."),
    ],
    '0.5.0': [
        ("New", "Gold plating and camos (Trial): unlocks gold plating, as if you won all 42 shooting-range golds, plus 3 camos."),
        ("Improved", "Clothing (Trial): clothes you add are now unlocked too, so they show up in the game."),
        ("New", "Save Swap: star, rename or delete any save (deleted saves can be restored), and see what each save contains."),
    ],
    '0.4.9': [
        ("New", "Weapon variants shown in game (Trial): variants you own that the game hides become visible and ready to equip."),
        ("Fixed", "The Weapons tab no longer says all variants are in your save when the game hides some."),
        ("New", "Garages & properties (Trial): add the garages and properties you don't own yet, by name and area."),
        ("New", "Car upgrades: Turbo, Transmission and Nitrous for your parked cars, or upgrade all at once (Trial)."),
        ("New", "Clothing: pictures for most clothes, and 39 more clothes (Trial)."),
        ("New", "Clothing: type any clothing code in the search to add it (Trial)."),
    ],
    '0.4.8': [
        ("Improved", "Join the Discord is now at the top of the menu: chat, help and updates."),
    ],
    '0.4.7': [
        ("New", "Join Discord: Tools > Join Discord opens our Discord in your browser, for help and news."),
    ],
    '0.4.6': [
        ("New", "Locked relationship: Hot Together (Trial): set it even when the story has locked the relationship."),
        ("Improved", "Upload shows every save you prepared. Change another save too and send them all in one upload, no new pairing."),
        ("New", "Save Swap: Pick several saves. Tick up to 3, choose which of your saves each one goes into, and swap them all at once."),
        ("Improved", "The save list marks the saves you already prepared."),
    ],
    '0.4.5': [
        ("New", "Advanced trackers removable (Trial): mod shops and Pay 'n' Spray take cars with a red tracker before Randy's mission."),
        ("New", "Criminal profile: Professional (Trial): set Lucia's and Jason's Criminal Profile in one click."),
    ],
    '0.4.4': [
        ('Fixed', 'After a PS5 system update, the editor tells you so and gives a "Change PS5" button to pair again.'),
        ('Fixed', '"Change PS5" now works even while an error is on screen.'),
        ('New', "A What's new window after each update, so you always see what changed."),
        ('Improved', 'Save Swap: shows only the saves you just opened, and what the save holds in clear numbers.'),
        ('Improved', 'Edit balances: neater groups with animated banners; Weapons shows what Lucia and Jason own.'),
        ('Fixed', 'If GarlicSaves fails during an upload, the editor stops and tells you to retry, instead of waiting forever.'),
    ],
    '0.4.2': [
        ('New', 'Garage planner (Trial): move, swap, replace or remove cars between your garages.'),
        ('New', 'Put a Garage copy car in the exact spot you pick.'),
    ],
}
WHATS_NEW_FILE = DATA / 'whats_new_seen.json'   # {"v": the last version whose notes were closed}


def _vkey(v):
    try:
        return tuple(int(x) for x in str(v).split('.'))
    except ValueError:
        return (0,)


def _whats_new_start():
    """At startup: a new install (no data yet) never sees old notes; an older install that never had this file sees this
    version's notes once."""
    if WHATS_NEW_FILE.exists():
        return
    try:
        used = DATA.is_dir() and any(DATA.iterdir())
        if not used:
            DATA.mkdir(parents=True, exist_ok=True)
            WHATS_NEW_FILE.write_text(json.dumps({'v': VERSION}), 'utf-8')
    except OSError:
        pass


def whats_new():
    try:
        seen = json.loads(WHATS_NEW_FILE.read_text('utf-8')).get('v', '')
    except (OSError, ValueError, AttributeError):
        seen = None                       # older install updating: show this version only
    vs = [v for v in sorted(WHATS_NEW, key=_vkey, reverse=True) if _vkey(v) <= _vkey(VERSION)]
    vs = [v for v in vs if (seen is None and v == VERSION) or (seen is not None and _vkey(v) > _vkey(seen))][:3]
    if not vs:
        return None
    return {'version': VERSION, 'notes': [{'v': v, 'items': [{'tag': a, 'text': b} for a, b in WHATS_NEW[v]]} for v in vs]}


def news_mark(nid):
    if nid == 'whatsnew':
        WHATS_NEW_FILE.parent.mkdir(parents=True, exist_ok=True)
        WHATS_NEW_FILE.write_text(json.dumps({'v': VERSION}), 'utf-8')
        return
    if nid not in NEWS_IDS:
        raise Fail('bad_request', 'unknown notice')
    seen = sorted(set(news_seen()) | {nid})
    NEWS_FILE.parent.mkdir(parents=True, exist_ok=True)
    NEWS_FILE.write_text(json.dumps(seen), 'utf-8')


def phone_ip():
    """This PC's home-network IPv4: the one on the PS5's subnet when a PS5 is known, else the first private one."""
    ips = []
    try:
        ips = [ip for ip, _ in local_ipv4s()]
    except Exception:
        pass
    ok = [ip for ip in ips if ipaddress.ip_address(ip).is_private and not ip.startswith(('127.', '169.254.', '198.18.'))]
    ps5 = (STATE.get('console') or {}).get('host') or ''
    same = [ip for ip in ok if ps5 and ip.rsplit('.', 1)[0] == ps5.rsplit('.', 1)[0]]
    pick = (same or sorted(ok, key=lambda ip: (not ip.startswith('192.168.'), ip)) or [None])[0]
    return pick


def phone_info():
    """For the PC page only: on, the link (with its key), the QR rows, the address, when a phone was last seen."""
    with PHONE_LOCK:
        on = PHONE['srv'] is not None
        if not on:
            return {'on': False, 'available': bool(OWNER_BUILD)}
        url = 'http://%s:%d/p/%s' % (PHONE['ip'], PHONE['port'], PHONE['key'])
        out = {'on': True, 'available': True, 'url': url, 'address': '%s:%d' % (PHONE['ip'], PHONE['port']),
               'since': PHONE['since'], 'seen': PHONE['seen'], 'phones': PHONE['phones']}
    import qr
    out['qr'] = qr.matrix(url, 'M')
    return out


def phone_start():
    if not OWNER_BUILD:
        raise Fail('not_found')
    with PHONE_LOCK:
        if PHONE['srv'] is None:
            ip = phone_ip()
            if not ip:
                raise Fail('phone_no_network', 'This PC has no home-network address. Connect it to your router (Wi-Fi or cable).')
            srv = None
            for port in PHONE_PORTS:
                try:
                    srv = same_user.Server((ip, port), PH)      # 2026-12-12: no other program shares it
                    break
                except OSError:
                    continue
            if srv is None:
                raise Fail('phone_no_port', 'No free port for the phone (47200-47299).')
            srv.daemon_threads = True
            PHONE.update(srv=srv, key=secrets.token_urlsafe(24), ip=ip, port=srv.server_address[1], since=round(time.time()),
                         seen=0, phones=0)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            log('Use on phone: on at %s:%d (only a phone with the QR code gets in)' % (ip, PHONE['port']))
    return phone_info()


def phone_stop():
    with PHONE_LOCK:
        srv = PHONE['srv']
        PHONE.update(srv=None, key=None, ip=None, port=None, since=0, seen=0, phones=0)
    if srv is not None:
        threading.Thread(target=lambda: (srv.shutdown(), srv.server_close()), daemon=True).start()
        log('Use on phone: off')
    return phone_info()


def _hidden(p):
    if p.name.startswith('.') or p.name.lower() in ('.secrets', '$recycle.bin', 'system volume information', 'appdata'):
        return True
    try:
        return bool(getattr(p.stat(), 'st_file_attributes', 0) & 0x6)      # FILE_ATTRIBUTE_HIDDEN | SYSTEM
    except OSError:
        return True


SAVE_NAME = re.compile(r'(?i)^(memory\.dat|sarc\d{4}|sdimg_.+|.+\.zip)$')


def fs_list(text):
    """The phone's folder browser: the places to start (no path), or one folder's subfolders and the files Save Swap
    can take (saves, save images, ZIPs). Read only: names, sizes and times; nothing is opened or changed."""
    home = Path.home()
    if not str(text or '').strip():
        places = [('Desktop', home / 'Desktop'), ('Documents', home / 'Documents'), ('Downloads', home / 'Downloads'),
                  ('GTA VI Saves', documents_dir() / 'GTA VI Saves'), ('This PC user', home)]
        if os.name == 'nt':
            places += [('%s: drive' % d, Path('%s:\\' % d)) for d in 'CDEFGHIJ' if Path('%s:\\' % d).exists()]
        return {'path': '', 'parent': None, 'places': [{'name': n, 'path': str(p)} for n, p in places if p.is_dir()],
                'dirs': [], 'files': []}
    path = _clean_path(text)
    if not path or not path.is_absolute() or not path.is_dir() or any(x.lower() == '.secrets' for x in path.parts):
        raise Fail('phone_no_folder', 'That folder is not there any more.')
    dirs, files = [], []
    try:
        entries = sorted(path.iterdir(), key=lambda x: x.name.lower())
    except OSError:
        raise Fail('phone_no_folder', 'Windows does not let the editor read that folder.')
    for e in entries[:2000]:
        if _hidden(e):
            continue
        try:
            if e.is_dir():
                dirs.append({'name': e.name, 'path': str(e)})
            elif SAVE_NAME.match(e.name):
                st = e.stat()
                files.append({'name': e.name, 'path': str(e), 'size': st.st_size, 'time': round(st.st_mtime),
                              'kind': 'zip' if e.suffix.lower() == '.zip' else 'save'})
        except OSError:
            continue
    parent = str(path.parent) if path.parent != path else ''
    return {'path': str(path), 'name': path.name or str(path), 'parent': parent, 'places': [], 'dirs': dirs[:500],
            'files': files[:500]}


def phone_upload_save(name, data):
    """A save file sent from the phone: kept as data in DATA\\phone_inbox\\<time>\\, then Save Swap's own folder job reads
    it (never run, only read)."""
    safe = re.sub(r'[^A-Za-z0-9._ -]', '_', os.path.basename(str(name or '')))[:80].strip(' .') or 'phone-save'
    if not data:
        raise Fail('phone_empty', 'The file was empty.')
    d = PHONE_INBOX / time.strftime('%Y-%m-%d %H-%M-%S')
    d.mkdir(parents=True, exist_ok=True)
    (d / safe).write_bytes(data)
    target = d if not safe.lower().endswith('.zip') else d / safe
    return start_job('swap_folder', lambda: job_swap_folder(str(target)))


class PH(H):
    """The phone's door (Use on phone): the same page and API as H, for a paired phone on the home network only."""

    def _local_only(self):
        with PHONE_LOCK:
            ip, port, key = PHONE['ip'], PHONE['port'], PHONE['key']
        if not key:
            return False
        try:
            client = ipaddress.ip_address(self.client_address[0])
        except ValueError:
            return False
        if not client.is_private or (client.is_loopback and not PHONE_TEST_LOOPBACK):
            return False
        if (self.headers.get('Host') or '') != '%s:%d' % (ip, port):
            return False
        o = self.headers.get('Origin')
        return not o or o == 'http://%s:%d' % (ip, port)

    def _cookie_key(self):
        for part in (self.headers.get('Cookie') or '').split(';'):
            k, _, v = part.strip().partition('=')
            if k == PHONE_COOKIE:
                return v
        return ''

    def _authorized(self):
        with PHONE_LOCK:
            key = PHONE['key']
        ok = bool(key) and hmac.compare_digest(self._cookie_key().encode('utf-8'), key.encode('utf-8'))
        if ok:
            with PHONE_LOCK:
                PHONE['seen'] = round(time.time())
        return ok

    def do_GET(self):
        path = self.path.split('?')[0]
        if path.startswith('/p/') and self._local_only():
            with PHONE_LOCK:
                key = PHONE['key']
            if key and hmac.compare_digest(path[3:].encode('utf-8'), key.encode('utf-8')):
                with PHONE_LOCK:
                    PHONE['phones'] += 1
                    PHONE['seen'] = round(time.time())
                log('Use on phone: a phone joined (%s)' % self.client_address[0])
                self.send_response(302)
                self.send_header('Set-Cookie', '%s=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200' % (PHONE_COOKIE, key))
                self.send_header('Location', '/')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            return self._send(403, raw=PHONE_LOCKED_PAGE, ctype='text/html; charset=utf-8')
        if not self._local_only():
            return self._send(403, {'error': 'forbidden'})
        if not self._authorized():                # nothing without the key, not even /api/ping
            if path.startswith('/api/'):
                return self._send(401, {'error': 'phone_not_paired'})
            return self._send(403, raw=PHONE_LOCKED_PAGE, ctype='text/html; charset=utf-8')
        return super().do_GET()

    def do_POST(self):
        path = self.path.split('?')[0]
        if not self._local_only():
            return self._send(403, {'error': 'forbidden'})
        if not self._authorized():
            return self._send(401, {'error': 'phone_not_paired'})
        if path in PHONE_ONLY_PC:
            return self._send(409, {'error': 'phone_pc_only', 'detail': 'Do this on the PC.'})
        if path == '/api/phone_upload':          # a save file from the phone (raw bytes, X-File-Name)
            try:
                n = int(self.headers.get('Content-Length') or 0)
                if n <= 0 or n > PHONE_UPLOAD_MAX:
                    raise Fail('phone_too_big', 'Send one save file or ZIP, up to 256 MB.')
                data = self.rfile.read(n)
                from urllib.parse import unquote
                return self._send(200, {'job': phone_upload_save(unquote(self.headers.get('X-File-Name') or ''), data)})
            except Fail as e:
                return self._send(409, {'error': e.code, 'detail': str(e.detail)})
        return super().do_POST()


def already_running():
    import http.client
    c = http.client.HTTPConnection('127.0.0.1', PORT, timeout=2)
    try:
        c.connect()
        # 2026-12-12: is the program on this port this user's (same_user.py)? A program of another user account may
        # listen here before the editor starts, and answer like it: its page is never opened; this copy says why, ends.
        if not same_user.server_ok(c.sock):
            port_of_other_user()
        c.request('GET', '/api/ping')
        r = c.getresponse()
        j = json.loads(r.read().decode('utf-8'))
        if r.status == 200:
            RUNNING_PING.clear(); RUNNING_PING.update(j if isinstance(j, dict) else {})
            return j.get('app') == 'gta6-save-editor'
        # 2026-12-12: the editor of another user account of this PC holds the port (with GSE_ANY_USER=1 here, nothing
        # above could tell). This copy cannot take it anyway: the page opened next says why, and a terminal too.
        if r.status == 403 and j.get('error') == 'other_user':
            try:
                sys.stderr.write(OTHER_USER + '\n')
            except Exception:
                pass
            return True
        return False
    except Exception:
        return False
    finally:
        c.close()


def port_of_other_user():
    """2026-12-12: a program of another user account of this PC has the editor's port (already_running): say why (in a
    window too: the built editor has no console; none when a script started it) and end this copy."""
    text = OTHER_PORT % {'port': PORT, 'next': PORT + 1}
    try:
        sys.stderr.write(text + '\n')
    except Exception:
        pass
    if FROZEN and os.name == 'nt' and not os.environ.get('GSE_NO_OPEN'):
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, text, 'GTA VI Save Editor', 0x30)     # MB_ICONWARNING
        except Exception:
            pass
    raise SystemExit(1)


RUNNING_PING = {}           # already_running: what the editor already on the port said (its edition: main)


def ping_info():
    with LOCK:
        return {'app': 'gta6-save-editor', 'version': VERSION, 'mode': 'astraxo' if AXO_TOKEN else 'standalone',
                'edition': 'xbox' if XBOX_ONLY else 'ps5',      # 2026-12-15: an old PS5 editor on the port is not reopened (main)
                'kind': 'owner' if OWNER_BUILD else 'free' if FREE_BUILD else 'user',     # which build this is (tools\build_editor.ps1 -Kind)
                'session': AXO_SESSION, 'busy': JOB['status'] == 'running', 'readyToUpload': bool(STATE.get('readyToUpload')),
                'job': {'kind': JOB['kind'], 'status': JOB['status']}, 'pid': os.getpid()}


def _loader_alive(pid, born):
    try:
        import psutil
        p = psutil.Process(pid)
        return p.is_running() and (born is None or abs(p.create_time() - born) < 1)   # a reused process id is not Astra XO
    except ImportError:
        import ctypes
        h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)     # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return False
        code = ctypes.c_ulong()
        ok = ctypes.windll.kernel32.GetExitCodeProcess(h, ctypes.byref(code))
        ctypes.windll.kernel32.CloseHandle(h)
        return bool(ok) and code.value == 259                           # STILL_ACTIVE
    except Exception:
        return False


def loader_watch():
    """Astra XO closed, crashed or asked us to stop: stand down once no job runs (a PS5 transfer always finishes first)."""
    born = None
    if AXO_PID:
        try:
            import psutil
            born = psutil.Process(AXO_PID).create_time()
        except Exception:
            pass
    while True:
        time.sleep(3)
        gone = bool(AXO_PID) and not _loader_alive(AXO_PID, born)
        if (gone or QUIT_WHEN_IDLE['on']) and JOB['status'] != 'running' and not _key_waits():   # an approved key is written first
            kill_proc(); os._exit(0)


def open_astraxo():
    """A packaged copy started by itself (the old desktop icon): the editor lives in Astra XO now, so open that instead."""
    exe = None
    try:
        exe = json.loads((DATA / 'astraxo.json').read_text('utf-8')).get('exe')
    except Exception:
        pass
    if exe and Path(exe).is_file() and Path(exe).name.lower() == 'astra xo.exe':
        subprocess.Popen([exe, '--ps5'], cwd=str(Path(exe).parent), close_fds=True, creationflags=0x00000008 | 0x00000200)
        return
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, 'The GTA VI Save Editor now opens inside Astra XO.\n\nOpen Astra XO, sign in, then '
                                         'choose PS5 Save Mods > GTA VI Save Editor.', 'GTA VI Save Editor', 0x40)
    except Exception:
        pass


def startup_cleanup():
    """At start: helpers left by an earlier engine (Astra XO restarted the editor after a crash or close) are ended, so
    the PS5 is free again before the user clicks anything."""
    try:
        end_orphans()
    except Exception as e:
        note('cleanup at start skipped: %r' % e)


def idle_watch():
    """页面关掉 10 分钟且没有任务在跑，就自己退出，免得后台一直留着进程。"""
    while True:
        time.sleep(30)
        if JOB['status'] != 'running' and time.time() - LAST_SEEN['t'] > 600 and not _key_waits():
            kill_proc(); os._exit(0)


def main():
    import webbrowser
    global XBOX_ONLY
    XBOX_ONLY = xbox_only_wanted()              # 2026-12-14: the Xbox (VODKA) edition unless GSE_PS5=1
    url = 'http://127.0.0.1:%d' % PORT
    open_ui = (FROZEN or '--open' in sys.argv) and not os.environ.get('GSE_NO_OPEN') and not AXO_TOKEN
    if ASTRAXO_ONLY and not AXO_TOKEN:          # only Astra XO starts the editor (see AXO_TOKEN above)
        open_astraxo()
        return
    if already_running():                       # 已经开着：只把页面再打开一次
        # 2026-12-15 (the owner still saw the GarlicSaves login: an older editor held the port and its page was opened):
        # another edition there (an editor from before the Xbox edition names none) is not opened; this copy says why
        if RUNNING_PING.get('edition', 'ps5') != ('xbox' if XBOX_ONLY else 'ps5'):
            sys.stderr.write('Another GTA VI Save Editor (%s, pid %s) already runs on port %d. Press Quit in its page (or set '
                             'GSE_PORT to another port), then start this one again.\n'
                             % ({'xbox': 'the Xbox edition', 'ps5': 'the PS5 edition'}.get(RUNNING_PING.get('edition'), 'an older version'),
                                RUNNING_PING.get('pid', '?'), PORT))
            sys.exit(1)
        if open_ui:
            webbrowser.open(url)
        return
    _whats_new_start()                          # before anything writes to DATA: tells a new install from an update
    DATA.mkdir(parents=True, exist_ok=True)
    keep_private(DATA, 0o700)                   # Mac and Linux: the key, the pairing and the saves are this user's only
    keep_private(DATA / 'config.json', 0o600)
    srv = same_user.Server(('127.0.0.1', PORT), H)      # 2026-12-12: on Windows the port is the editor's alone
    if FROZEN and not FREE_BUILD:               # tells Astra XO where this copy lives (0.7.7b: not the GTA app's free copy,
                                                # or Astra XO starts that one: the owner got the free sign-in and old Browse)
        try:
            (DATA / 'app.json').write_text(json.dumps({'exe': sys.executable, 'version': VERSION, 'port': PORT}), 'utf-8')
        except OSError:
            pass
    try:                                        # which port this copy answers on (Astra XO, update_app.ps1)
        (DATA / 'running.json').write_text(json.dumps({'pid': os.getpid(), 'port': PORT,
                                                       'mode': 'astraxo' if AXO_TOKEN else 'standalone'}), 'utf-8')
    except OSError:
        pass
    if os.name == 'nt':                         # the helpers' job now; leftovers of an engine that died end before any click
        helper_job()
        note('engine %s started (pid %d, in a job: %s)' % (VERSION, os.getpid(), engine_in_job()))
        threading.Thread(target=startup_cleanup, daemon=True).start()
    if AXO_PID or AXO_TOKEN:
        threading.Thread(target=loader_watch, daemon=True).start()
    if OWNER_BUILD and community is not None and members is not None and not XBOX_ONLY:   # 0.6.3: ring when someone makes an account (asks the server every minute)
        members.start(_members_fetch, DATA / 'members_seen.json')
    print('GTA6 Save Editor running: ' + url, flush=True)
    if XBOX_ONLY:               # 2026-12-14 Xbox-only edition: no GarlicSaves check, no PS5 search: VODKA's saves at once
        with LOCK:
            STATE['network'] = {'ok': True, 'proxy': False}
        threading.Thread(target=xbox_autostart, daemon=True).start()
    else:
        def check_network():    # the page blocks every button until this is known, so do it right away
            ok = G.reachable()
            with LOCK:
                if STATE['network'] is None:
                    STATE['network'] = net_state(ok)
        threading.Thread(target=check_network, daemon=True).start()
        threading.Thread(target=auto_connect, daemon=True).start()
    if FROZEN:
        threading.Thread(target=idle_watch, daemon=True).start()
    if open_ui:
        webbrowser.open(url)
    srv.serve_forever()


if __name__ == '__main__':
    main()
