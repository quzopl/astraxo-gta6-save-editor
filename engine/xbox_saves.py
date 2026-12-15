r"""Xbox story saves of GTA VI kept by the VODKA emulator on this PC (Trial, 2026-12-14): where they are, which version
folder of each save the emulator loads, and an edited save written back into it, with a backup first and a read-back after.

Where (find_paths; the data folder and the game each on their own, the first that names one):
1. GSE_XBOX_DATA (the data folder) and GSE_XBOX_GAME (the game's folder or its exe), for tests and unusual setups;
2. the user's own choice in the editor (Choose save folder / Choose game folder), kept in the file CHOICE['file'] names
   (app.py: DATA\xbox_paths.json);
3. VODKA's own settings (%APPDATA%\app.skuza.vodka\launcher-config.json): its data folder (paths.dataDir) and the game's
   folder (paths.gameDir, which holds game_scarlett_master.exe);
4. VODKA's default data folder when it exists (VODKA's larp-core config.rs: a `data` folder beside vodka.exe, the
   launcher's paths.larpExe, else %LOCALAPPDATA%\larp\data). The game has no default.
A chosen path that is not there any more (a drive letter changed) is passed over for 3 and 4; the page says so.
GSE_XBOX_NO_AUTODETECT=1 leaves out 3 and 4 (tests). A folder the user chooses may be the data folder, its 7952987A
folder, the saves folder, a user's or a container's folder or a save's own: normalise_data finds the data folder from it.
A chosen game may be its folder or the exe (normalise_game).

The saves: <data>\7952987A\saves\<user>\<container>\<save name>~<hash>\v<N>\ holding blob 0 (the save), blob 1 (its
header), manifest (u32-length-prefixed strings: the save's name, its display name, the blob names) and, in newer versions,
`blobs` (the blob count, u32). The emulator loads the newest COMPLETE version of each save (VODKA's xgamesave layout.rs,
complete_manifest): the manifest reads, the blob count (when there) matches it, the save's folder name is the one its name
gives (the readable name, ~, its 64-bit FNV-1a hash) and every blob file is there. A story save is named SARCnnnn and its
blob 0 has a story ASAV header (xbox_crypt.header_info); Player~ and SettingsProfileSettings~ are not story saves.

The save's cipher is the game's own code (xbox_crypt.py). It maps the player's game executable and runs native code, so it
always runs in a helper process of its own (xbox_crypt.py unpack|pack, one JSON line back), never inside the editor: only
the plain header reader of that file is used here.

Writing (write_one) adds a new version of the save, the way VODKA itself commits one (xgamesave.rs, commit): the version
folder the emulator loads now is never changed.
- only when the save's newest complete version and every file in it are still the ones the editor read (else the game
  saved since: xbox_stale), and only while no VODKA program runs (checked before and again right before the commit;
  when it cannot be checked, nothing is written);
- that version folder is copied to the backups first (a new folder each time, never overwritten, read back);
- v<N+1>.new is made beside it (N: the highest version number there, as VODKA counts): the new blobs 0 and 1 and copies of
  every other file (manifest, blob count), each flushed to disk; then read back (the files' sha256, a complete manifest,
  and the helper must unpack blob 0 to the very JSAV that was meant);
- one folder rename makes it v<N+1>, the version VODKA loads from then on (it removes the older one itself). A stop
  before the rename leaves only a v<N+1>.new, which VODKA removes on sight; any failure removes it and the save is as it
  was. A rename that went through but does not read back is taken back the same way.
"""
import hashlib, json, os, re, shutil, struct, subprocess, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import xbox_crypt                      # header_info and the plain helpers only; its Game class runs in the helper process

TITLE_ID = '7952987A'                  # GTA VI's title id (the folder name under the data folder)
GAME_EXE = 'game_scarlett_master.exe'
VODKA_PROGRAMS = ('vodka.exe', 'vodka-official.exe', 'vodka-launcher.exe')
SLOT_NAME = re.compile(r'SARC\d{4}')
BLOB_COUNT, MANIFEST = 'blobs', 'manifest'
READABLE = 100                         # the readable part of a save's folder name, at most (layout.rs)
BACKUP_KEEP = 30                       # write sets kept in the backups folder; the newest stay
BACKUP_SET = re.compile(r'(\d{8}-\d{6})(?:-(\d+))?')
HELPER_TIMEOUT = 300
NOWIN = 0x08000000 if os.name == 'nt' else 0
GAME_REFUSED = ('game_version', 'game_selftest', 'not_exe')


class XboxError(Exception):
    def __init__(self, code, detail=''):
        super().__init__(code)
        self.code, self.detail = code, detail


# ---- where VODKA keeps things ----

def launcher_config():
    """VODKA launcher's settings as a dict, {} when there are none (VODKA not set up on this PC)."""
    base = os.environ.get('APPDATA')
    if not base:
        return {}
    try:
        v = json.loads((Path(base) / 'app.skuza.vodka' / 'launcher-config.json').read_text('utf-8'))
    except (OSError, ValueError):
        return {}
    return v if isinstance(v, dict) else {}


def _cfg_path(cfg, key):
    paths = cfg.get('paths') if isinstance(cfg.get('paths'), dict) else {}
    v = paths.get(key) or cfg.get(key)
    return Path(v) if isinstance(v, str) and v.strip() else None


CHOICE = {'file': None}         # app.py: DATA\xbox_paths.json, {"data": folder, "game": exe}: the user's own choice


def read_choice():
    """{'data': str, 'game': str} the user chose in the editor ({} when none)."""
    f = CHOICE['file']
    if not f:
        return {}
    try:
        v = json.loads(Path(f).read_text('utf-8'))
    except (OSError, ValueError):
        return {}
    return {k: v[k] for k in ('data', 'game') if isinstance(v, dict) and isinstance(v.get(k), str) and v[k].strip()}


def write_choice(**paths):
    """Keep the user's choice (data= and/or game=, a str; None forgets that one), written whole then renamed."""
    f = CHOICE['file']
    if not f:
        raise OSError('no place to keep the choice')
    v = read_choice()
    for k, p in paths.items():
        if k in ('data', 'game'):
            if p:
                v[k] = str(p)
            else:
                v.pop(k, None)
    f = Path(f)
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + '.tmp')
    tmp.write_text(json.dumps(v), 'utf-8')
    os.replace(tmp, f)


def default_data(cfg=None):
    """VODKA's own default data folder, when it exists (larp-core config.rs default_dir): `data` beside vodka.exe (the
    launcher's paths.larpExe; a portable install), else %LOCALAPPDATA%\\larp\\data. None when neither is there."""
    cfg = launcher_config() if cfg is None else cfg
    exe = _cfg_path(cfg, 'larpExe')
    tries = [exe.parent / 'data'] if exe is not None else []
    if os.environ.get('LOCALAPPDATA'):
        tries.append(Path(os.environ['LOCALAPPDATA']) / 'larp' / 'data')
    for p in tries:
        try:
            if p.is_dir():
                return p
        except OSError:
            pass
    return None


def _game_exe(game):
    return None if game is None else game if game.suffix.lower() == '.exe' else game / GAME_EXE


def _there(key, p):
    """Is a chosen path still there (a drive letter changed, the folder moved): VODKA's saves in it, the game's exe."""
    try:
        return saves_root(p).is_dir() if key == 'data' else _game_exe(Path(p)).is_file()
    except (OSError, ValueError):
        return False


def find_where():
    """{'data', 'game' (the exe), 'dataFrom', 'gameFrom', 'dataGone', 'gameGone'}: each path a Path (that may not exist)
    or None when nothing names it; From says what named it: env, chosen, vodka (VODKA's settings), default (VODKA's
    default folder) or None. A chosen path that is not there any more is passed over (Gone: True) for what comes after it;
    the GSE_XBOX_* ones are always used as they are."""
    auto = os.environ.get('GSE_XBOX_NO_AUTODETECT', '').strip() != '1'
    cfg = launcher_config() if auto else {}
    mine = read_choice()
    out = {'data': None, 'game': None, 'dataFrom': None, 'gameFrom': None, 'dataGone': False, 'gameGone': False}
    for key, env, cfg_key in (('data', 'GSE_XBOX_DATA', 'dataDir'), ('game', 'GSE_XBOX_GAME', 'gameDir')):
        for src, p in (('env', os.environ.get(env)), ('chosen', mine.get(key)), ('vodka', _cfg_path(cfg, cfg_key) if auto else None),
                       ('default', (default_data(cfg) if auto else None) if key == 'data' else None)):
            if p and src == 'chosen' and not _there(key, p):
                out[key + 'Gone'] = True
                continue
            if p:
                out[key], out[key + 'From'] = Path(p), src
                break
    out['game'] = _game_exe(out['game'])
    return out


def find_paths():
    """(the data folder, the game's exe): each a Path (that may not exist) or None when nothing names it."""
    w = find_where()
    return w['data'], w['game']


def saves_root(data):
    return Path(data) / TITLE_ID / 'saves'


def normalise_data(p):
    """The data folder of a folder the user chose: that folder itself, or the one above it (its 7952987A, saves, user,
    container or save folder was chosen), or a folder in it (VODKA's own folder, with `data` in it). None when there is
    no 7952987A\\saves there."""
    try:
        p = Path(str(p).strip().strip('"')).expanduser()
        if p.is_file():
            p = p.parent
        if not p.is_dir():
            return None
        p = p.absolute()
        for c in [p, *p.parents]:
            if saves_root(c).is_dir():
                return c
        for c in sorted(x for x in p.iterdir() if x.is_dir()):
            if saves_root(c).is_dir():
                return c
    except (OSError, ValueError, RuntimeError):
        return None
    return None


def normalise_game(p):
    """The game's exe of what the user chose: the exe, or the folder that holds game_scarlett_master.exe (or a folder
    one level down that does). None when it is not there."""
    try:
        p = Path(str(p).strip().strip('"')).expanduser()
        if p.is_file():
            return p.absolute() if p.suffix.lower() == '.exe' else None
        if not p.is_dir():
            return None
        if (p / GAME_EXE).is_file():
            return (p / GAME_EXE).absolute()
        for c in sorted(x for x in p.iterdir() if x.is_dir()):
            if (c / GAME_EXE).is_file():
                return (c / GAME_EXE).absolute()
    except (OSError, ValueError, RuntimeError):
        return None
    return None


def short_path(p, parts=2):
    """The last `parts` names of a path, for the page ('…\\games\\GTA VI'): never the whole path."""
    if p is None:
        return None
    names = [n for n in Path(p).parts if n not in ('\\', '/')]
    tail = names[-parts:]
    sep = '\\' if os.name == 'nt' else '/'
    return ('…' + sep if len(names) > parts else '') + sep.join(n.rstrip('\\/') for n in tail)


# ---- VODKA's layout (layout.rs) ----

def fnv1a64(b):
    h = 0xcbf29ce484222325
    for c in b:
        h = ((h ^ c) * 0x100000001b3) & 0xffffffffffffffff
    return h


def file_name(name):
    """A save's name as a file name: letters, digits, - and _ stay, every other byte becomes %XX."""
    return ''.join(chr(b) if chr(b).isascii() and (chr(b).isalnum() or chr(b) in '-_') else '%%%02X' % b
                   for b in name.encode('utf-8'))


def container_dir_name(name):
    return '%s~%016x' % (file_name(name)[:READABLE], fnv1a64(name.encode('utf-8')))


def make_manifest(name, display, blobs):
    return b''.join(struct.pack('<I', len(s.encode('utf-8'))) + s.encode('utf-8') for s in [name, display, *blobs])


def parse_manifest(b):
    """{'name', 'display', 'blobs'} of a manifest, or None when it does not read."""
    out, at = [], 0
    try:
        while at < len(b):
            n = struct.unpack_from('<I', b, at)[0]
            at += 4
            if at + n > len(b):
                return None
            out.append(b[at:at + n].decode('utf-8'))
            at += n
    except (struct.error, UnicodeDecodeError):
        return None
    if len(out) < 2:
        return None
    return {'name': out[0], 'display': out[1], 'blobs': out[2:]}


def version_number(name):
    d = name[1:] if name.startswith('v') else ''
    if not d or d[0] == '0' or not d.isdigit() or not d.isascii():
        return None
    return int(d)


def _linked(p):
    """A symbolic link or another reparse point (junction): the emulator stops at those."""
    try:
        st = os.lstat(p)
    except OSError:
        return False
    return os.path.islink(p) or bool(getattr(st, 'st_file_attributes', 0) & 0x400)


def complete_manifest(vdir):
    """The manifest of a complete version folder, None when the emulator would not load it (complete_manifest)."""
    vdir = Path(vdir)
    if _linked(vdir) or not vdir.is_dir():
        return None
    m = vdir / MANIFEST
    if _linked(m) or not m.is_file():
        return None
    try:
        man = parse_manifest(m.read_bytes())
    except OSError:
        return None
    if man is None:
        return None
    c = vdir / BLOB_COUNT
    if c.exists():
        try:
            if _linked(c) or c.read_bytes() != struct.pack('<I', len(man['blobs'])):
                return None
        except OSError:
            return None
    if vdir.parent.name.lower() != container_dir_name(man['name']).lower():
        return None
    for i in range(len(man['blobs'])):
        b = vdir / str(i)
        if _linked(b) or not b.is_file():
            return None
    return man


def newest_complete(save_dir):
    """(N, version folder, manifest) of the newest complete version of one save, or None."""
    try:
        vs = sorted(((version_number(p.name), p) for p in Path(save_dir).iterdir() if version_number(p.name)), reverse=True)
    except OSError:
        return None
    for n, p in vs:
        man = complete_manifest(p)
        if man is not None:
            return n, p, man
    return None


def file_shas(vdir):
    """{file name: sha256} of every file in a version folder (a .tmp left by a stopped write is not one of them)."""
    return {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(Path(vdir).iterdir())
            if f.is_file() and not f.name.endswith('.tmp')}


AUTOSAVE_FLAG = slice(0x150, 0x154)     # ASAV header: the autosave flag (0 in a save made by hand; the test PC's Autosave: 0x10000)


def _header(blob0):
    """header_info of blob 0, plus 'autosave': the game's Autosave (its flag in the header)."""
    try:
        with open(blob0, 'rb') as fh:
            b = fh.read(xbox_crypt.HDR)
        info = xbox_crypt.header_info(b)
    except (OSError, ValueError, struct.error):
        return None
    info['autosave'] = any(b[AUTOSAVE_FLAG])
    return info


def users(data):
    root = saves_root(data)
    try:
        return sorted(p.name for p in root.iterdir() if p.is_dir())
    except OSError:
        return []


def story_slots(data, user, quick=False):
    """The story saves of one VODKA user, by name: [{user, container, dir, name, version, path, rel, shas, info}].
    rel is the version folder relative to the data folder (what the session notes; no full path). quick: no sha256 of
    the files (shas None), for a look whether there are any."""
    data, found = Path(data), {}
    root = saves_root(data) / user
    try:
        conts = sorted(p for p in root.iterdir() if p.is_dir())
    except OSError:
        return []
    for cont in conts:
        try:
            dirs = sorted(p for p in cont.iterdir() if p.is_dir())
        except OSError:
            continue
        for sdir in dirs:
            got = newest_complete(sdir)
            if not got:
                continue
            n, vdir, man = got
            if not SLOT_NAME.fullmatch(man['name']) or len(man['blobs']) < 2:
                continue
            info = _header(vdir / '0')
            if not info or not info['story']:
                continue
            rec = {'user': user, 'container': cont.name, 'dir': sdir.name, 'name': man['name'], 'version': n, 'path': vdir,
                   'rel': vdir.relative_to(data).as_posix(), 'shas': None if quick else file_shas(vdir), 'info': info}
            had = found.get(man['name'])
            if had is None or info['time'] > had['info']['time']:     # the same save name twice: the newest one
                found[man['name']] = rec
    return [found[k] for k in sorted(found)]


def pick_user(data):
    """(user, story saves) of the VODKA user with story saves; with several, the one that saved last. (None, [])."""
    best = (None, [])
    for u in users(data):
        slots = story_slots(data, u)
        if slots and (not best[1] or max(s['info']['time'] for s in slots) > max(s['info']['time'] for s in best[1])):
            best = (u, slots)
    return best


def count_story(data):
    """How many story saves the data folder holds (all its VODKA users; the files are not hashed). 0 when none."""
    try:
        return sum(len(story_slots(data, u, quick=True)) for u in users(data)) if data and saves_root(data).is_dir() else 0
    except OSError:
        return 0


# ---- the helper (xbox_crypt.py in its own process) ----

RUNNER = {'fn': None}       # app.py sets its own (the helper joins the editor's job); tests set a fake one


def _default_runner(args, timeout):
    p = subprocess.run([sys.executable, '-I', str(HERE / 'xbox_crypt.py'), *args], capture_output=True, text=True,
                       encoding='utf-8', errors='replace', timeout=timeout, creationflags=NOWIN)
    return p.returncode, p.stdout, p.stderr


_PATHLIKE = re.compile(r'[A-Za-z]:[\\/][^\s\'"]*|\\\\[^\s\'"]+|/(?:home|Users)/[^\s\'"]*')


def _no_paths(text):
    return _PATHLIKE.sub('<path>', str(text or ''))[-300:]


HELPER_TRIES = 3          # a helper that stopped (native code: once in about a hundred runs it hit an access violation) runs again


def helper(*args, timeout=HELPER_TIMEOUT):
    """Runs xbox_crypt.py with these arguments; its JSON answer when ok, else XboxError (xbox_game_version when the game
    build is not the one the codec knows, else xbox_helper_failed). A run that stopped (no answer, or the codec's own
    'failed': an OSError in the native code) is tried again, up to HELPER_TRIES runs; a refusal (a bad save, another
    game build) is not."""
    for left in range(HELPER_TRIES - 1, -1, -1):
        try:
            return _helper_once(args, timeout)
        except XboxError as e:
            if not left or not getattr(e, 'again', False):
                raise


def _helper_once(args, timeout):
    run = RUNNER['fn'] or _default_runner
    try:
        rc, out, err = run([str(a) for a in args], timeout)
    except subprocess.TimeoutExpired:
        raise XboxError('xbox_helper_failed', 'the save helper did not finish in %d s' % timeout)
    except OSError as e:
        raise XboxError('xbox_helper_failed', 'the save helper did not start (%s)' % type(e).__name__)
    res = None
    for line in reversed((out or '').splitlines()):
        line = line.strip()
        if line.startswith('{'):
            try:
                res = json.loads(line)
                break
            except ValueError:
                pass
    if not isinstance(res, dict):
        e = XboxError('xbox_helper_failed', 'the save helper stopped (exit %s): %s' % (rc, _no_paths((err or out or '').strip()[-200:])))
        e.again = True
        raise e
    if res.get('ok') is not True:
        code = str(res.get('error') or 'failed')
        if code in GAME_REFUSED:
            raise XboxError('xbox_game_version', code)
        e = XboxError('xbox_helper_failed', code + (': ' + _no_paths(res['detail']) if res.get('detail') else ''))
        e.again = code == 'failed'
        raise e
    return res


def unpack(exe, blob0, out):
    return helper('unpack', exe, blob0, out)


def pack(exe, jsav, old0, old1, out0, out1):
    return helper('pack', exe, jsav, old0, old1, out0, out1)


def check_game(exe):
    """The helper maps the game's exe and checks it is the build the codec knows (else XboxError xbox_game_version)."""
    return helper('check', exe)


# ---- is VODKA running ----

RUNNING_UNKNOWN = ('The editor could not check whether VODKA is running, so nothing was written. Quit the game and '
                   'VODKA, then try again.')


def running_vodka():
    """The names of the VODKA programs running now ([] when none): a write waits until the game is closed.
    XboxError('xbox_running_unknown') when the processes could not be listed: a check that did not run is no 'none'."""
    want, names = set(VODKA_PROGRAMS), set()
    try:
        import psutil
    except ImportError:
        psutil = None
    if psutil is not None:
        try:
            for p in psutil.process_iter(['name']):
                n = str(p.info.get('name') or '').lower()
                if n in want:
                    names.add(n)
            return sorted(names)
        except Exception:               # psutil.Error, OSError: fall back to tasklist below
            names.clear()
    if os.name != 'nt':
        return sorted(names)
    try:
        p = subprocess.run(['tasklist', '/fo', 'csv', '/nh'], capture_output=True, text=True, timeout=30,
                           creationflags=NOWIN)
    except (OSError, subprocess.SubprocessError, ValueError):
        raise XboxError('xbox_running_unknown', RUNNING_UNKNOWN)
    if p.returncode != 0 or not (p.stdout or '').strip():
        raise XboxError('xbox_running_unknown', RUNNING_UNKNOWN)
    for line in p.stdout.splitlines():
        n = line.split(',', 1)[0].strip('"').lower()
        if n in want:
            names.add(n)
    return sorted(names)


def ensure_closed():
    """XboxError('xbox_running', the program names) while a VODKA program runs (or xbox_running_unknown)."""
    names = running_vodka()
    if names:
        raise XboxError('xbox_running', ', '.join(names))


# ---- write back ----

def check_same(data, rec):
    """The version folder of `rec` (rel, shas), when it is still the newest complete one and holds the same files; else
    XboxError('xbox_stale'): the game saved (or something changed the save) since the editor read it."""
    vdir = Path(data) / rec['rel']
    got = newest_complete(vdir.parent)
    try:
        same = bool(got) and got[1].name == vdir.name and file_shas(vdir) == rec['shas']
    except OSError:
        same = False
    if not same:
        raise XboxError('xbox_stale', 'The game saved %s since the editor read it, so nothing was written. Read the saves '
                                      'from Xbox again, then make the change again.' % rec.get('name', 'this save'))
    return vdir


def new_backup_set(root):
    """A new folder <root>/<YYYYmmdd-HHMMSS>[-n] for one write (never one that exists)."""
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    base, n = time.strftime('%Y%m%d-%H%M%S'), 1
    while True:
        p = root / (base if n == 1 else '%s-%d' % (base, n))
        try:
            p.mkdir()
            return p
        except FileExistsError:
            n += 1


def trim_backups(root, keep=BACKUP_KEEP):
    """Only the newest `keep` write sets stay. Runs after a write has finished, never before. A set with no file in it
    (a write refused before its copy) is removed and never counts, so it cannot push a real backup out."""
    root = Path(root)
    try:
        sets = [(m.group(1), int(m.group(2) or 1), p) for p in root.iterdir()
                if p.is_dir() and (m := BACKUP_SET.fullmatch(p.name))]
    except OSError:
        return
    full = []
    for s in sets:
        try:
            has = any(f.is_file() for f in s[2].rglob('*'))
        except OSError:
            has = True
        if has:
            full.append(s)
        else:
            shutil.rmtree(s[2], ignore_errors=True)
    for _b, _n, p in sorted(full)[:-keep] if keep > 0 else []:
        shutil.rmtree(p, ignore_errors=True)


def lazy_backup_set(root):
    """A function that makes this write's backup set on its first call (none for a write refused before any copy)."""
    made = []

    def get():
        if not made:
            made.append(new_backup_set(root))
        return made[0]
    get.made = made
    return get


def backup_version(vdir, dest):
    """Copy every file of a version folder into `dest` (a new folder): real copies, read back and compared."""
    dest = Path(dest)
    if dest.exists():
        raise XboxError('xbox_backup_failed', 'that backup folder exists already')
    try:
        dest.mkdir(parents=True)
        for f in sorted(Path(vdir).iterdir()):
            if f.is_file() and not f.name.endswith('.tmp'):
                shutil.copyfile(f, dest / f.name)          # a copy, never a link: blobs may be hard links of older versions
        ok = file_shas(dest) == file_shas(vdir)
    except OSError as e:
        raise XboxError('xbox_backup_failed', 'the save could not be copied first, so nothing was written (%s)' % type(e).__name__)
    if not ok:
        raise XboxError('xbox_backup_failed', 'the copy of the save does not match it, so nothing was written')
    return dest


def _write_flushed(path, data):
    with open(path, 'xb') as fh:                       # a new file, never one that is there (or a link of an older version)
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def next_version(save_dir):
    """The number VODKA gives the next version of a save: one more than the highest v<N> there, a broken one too."""
    ns = [version_number(p.name) for p in Path(save_dir).iterdir()]
    return max([n for n in ns if n] or [0]) + 1


def _take_away(vdir):
    """Remove a version folder the editor made (renamed out of the way first, as VODKA removes a container)."""
    vdir = Path(vdir)
    gone = vdir.with_name(vdir.name + '.new')
    try:
        if vdir.exists():
            shutil.rmtree(gone, ignore_errors=True)
            os.rename(vdir, gone)
    except OSError:
        pass
    shutil.rmtree(gone, ignore_errors=True)
    return not vdir.exists() and not gone.exists()


NOTHING_CHANGED = 'Nothing was changed: the game still loads the save as it was.'


def write_one(exe, data, rec, new0, new1, jsav, backup_set, work):
    """Write blobs 0 and 1 as a new version of the save of `rec` (see the top of this file). `jsav`: what blob 0 must
    unpack to; `backup_set`: the folder of this write's backups, or a function that makes it (called once the save is
    known to be unchanged). Returns ({'version', 'rel', 'shas'} of the new version, the backup folder). XboxError on any
    refusal or failure: then the save is as it was (or xbox_restore_failed says the new version could not be removed)."""
    vdir = check_same(data, rec)
    ensure_closed()
    bset = Path(backup_set() if callable(backup_set) else backup_set)
    dest = backup_version(vdir, bset / rec['user'] / rec['container'] / rec['dir'] / vdir.name)
    save_dir = vdir.parent
    want = dict(rec['shas'], **{'0': _sha(new0), '1': _sha(new1)})
    staged = final = None
    try:
        n = next_version(save_dir)
        staged, final = save_dir / ('v%d.new' % n), save_dir / ('v%d' % n)
        if staged.exists():                              # left by a write that stopped (VODKA removes those on sight too)
            shutil.rmtree(staged)
        staged.mkdir()
        for f in sorted(vdir.iterdir()):
            if f.is_file() and f.name not in ('0', '1') and f.name in rec['shas']:
                _write_flushed(staged / f.name, f.read_bytes())       # manifest, blob count: real copies, never links
        _write_flushed(staged / '1', new1)
        _write_flushed(staged / '0', new0)
        if file_shas(staged) != want or complete_manifest(staged) is None:
            raise XboxError('xbox_verify_failed', 'the files read back are not the ones written')
        back = Path(work) / (rec['name'] + '.readback')
        back.unlink(missing_ok=True)
        unpack(exe, staged / '0', back)
        if back.read_bytes() != jsav:
            raise XboxError('xbox_verify_failed', 'the save read back is not the edited one')
        check_same(data, rec)                            # the game did not save while this was packed and read back
        ensure_closed()                                  # and VODKA did not start: checked again right before the commit
        if final.exists():
            raise XboxError('xbox_stale', 'A newer version of %s appeared while it was written.' % rec['name'])
        os.rename(staged, final)                         # the commit: one rename, as VODKA does
    except BaseException as e:
        if staged is not None and staged.exists():
            shutil.rmtree(staged, ignore_errors=True)
        if isinstance(e, XboxError):
            if e.code not in ('xbox_running', 'xbox_running_unknown'):
                e.detail = (e.detail + '. ' if e.detail else '') + NOTHING_CHANGED
            raise
        if isinstance(e, OSError):
            raise XboxError('xbox_write_failed', 'the save could not be written (%s). %s' % (type(e).__name__, NOTHING_CHANGED))
        raise
    got = newest_complete(save_dir)
    try:
        now = file_shas(final)
    except OSError:
        now = None
    if not got or got[1].name != final.name or now != want:
        if _take_away(final) and file_shas(vdir) == rec['shas'] and (newest_complete(save_dir) or (0, Path()))[1].name == vdir.name:
            raise XboxError('xbox_verify_failed', 'the new version did not read back after the commit, so it was taken away. '
                            + NOTHING_CHANGED)
        raise XboxError('xbox_restore_failed', 'The new version of %s did not read back and could not be taken away. A copy '
                                               'of the save as it was is in the editor folder xbox_backups\\%s.' % (rec['name'], bset.name))
    return {'version': n, 'rel': final.relative_to(Path(data)).as_posix(), 'shas': now}, dest
