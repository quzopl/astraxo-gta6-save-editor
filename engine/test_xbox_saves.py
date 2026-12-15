r"""Offline test of Xbox (VODKA) saves (Trial, engine/xbox_saves.py and its parts in app.py), with no game, no save and
no VODKA: synthetic headers and blobs in a temporary folder, and a FAKE codec helper.

  python -I engine/test_xbox_saves.py

  J  xbox_crypt.joaat_s and header_sum: the known one-at-a-time vectors and a plain copy written here (signed chars, seed)
  L  xbox_crypt's LZ4 block: compress then decompress gives the bytes back (empty, under 13 bytes, long runs, long literals,
     a match exactly 0xffff back, one just too far), and a broken block is refused
  H  header_info on a synthetic ASAV header: title, slot, time, %, story or not, too short refused
  D  the layout: the newest COMPLETE version folder (a missing blob, a wrong blob count, a manifest of another save and a
     torn manifest are passed over), Player~ / settings containers left out, the user who saved last, VODKA's settings and
     the GSE_XBOX_* overrides
  W  write_one with a fake helper: the edit becomes the next version folder (staged as v<N+1>.new, one rename) and the one
     before is never changed; the backup is made (never overwritten, no empty set for a refused write), a stale import is
     refused with nothing written, a failure (helper, read-back, a refused rename, a commit that does not read back) leaves
     the save as it was; VODKA started meanwhile or a process check that cannot run: refused; a stopped helper runs again,
     a refusal not; the newest 30 backup sets with files stay
  E  the engine (app.py): Read from Xbox makes a session with no full path in the page's state, PS5 routes are refused,
     Write to Xbox refuses while VODKA runs (or cannot be checked) and for a save grown too big, writes, notes the new
     version so a second write works, and Put back my original writes the first files back

No PS5, no LAN, no internet, no real save. Printed: counts and checks only.
"""
import hashlib, json, os, shutil, struct, sys, tempfile, time
from pathlib import Path

sys.dont_write_bytecode = True
sys.stdout.reconfigure(errors='replace')
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import xbox_crypt, xbox_saves

PASSED, FAILED = [], []


def check(ok, name, detail=''):
    (PASSED if ok else FAILED).append(name)
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok or detail == '' else '  --  ' + str(detail)[:300]), flush=True)
    return ok


def raises(fn, code=None):
    try:
        fn()
    except xbox_saves.XboxError as e:
        return code is None or e.code == code
    except xbox_crypt.FormatError as e:
        return code is None or str(e) == code
    return False


# ---- J: joaat ----
def joaat_plain(data, h=0):
    for c in data:
        h = (h + (c - 256 if c > 127 else c)) % 2 ** 32
        h = (h + h * 1024) % 2 ** 32
        h ^= h >> 6
    h = (h + h * 8) % 2 ** 32
    h ^= h >> 11
    return (h + h * 32768) % 2 ** 32


check(xbox_crypt.joaat_s(b'a') == 0xca2e9442, 'J joaat("a") is the known 0xca2e9442')
check(xbox_crypt.joaat_s(b'The quick brown fox jumps over the lazy dog') == 0x519e91f5, 'J joaat of the fox sentence is the known 0x519e91f5')
check(xbox_crypt.joaat_s(b'') == 0, 'J joaat of nothing is 0')
blobs = [bytes(range(256)), b'\xff\x80\x7f' * 50, os.urandom(1000)]
check(all(xbox_crypt.joaat_s(b, s) == joaat_plain(b, s) for b in blobs for s in (0, 0x4bf672ed, 12345)),
      'J joaat_s over signed chars with a seed is the plain copy (bytes 0x80-0xff count as negative)')
check(xbox_crypt.joaat_s(b'\x80') != joaat_plain(b'\x80'.replace(b'\x80', b'\x00')) and xbox_crypt.joaat_s(b'\x80') == joaat_plain(b'\x80'),
      'J a byte 0x80 is -128, not 128')


def asav(title='Moses', slot='SARC0001', when=1797000000, pct=31.5, kind=(2, 1, 3, 0x180), body=b'payload'):
    h = bytearray(xbox_crypt.HDR)
    h[:4] = b'ASAV'
    struct.pack_into('<4I', h, 4, *kind)
    struct.pack_into('<Q', h, 0x20, when)
    t = title.encode('utf-16-le')[:0x100]
    h[0x28:0x28 + len(t)] = t
    s = slot.encode('ascii')
    h[0x128:0x128 + len(s)] = s
    struct.pack_into('<f', h, 0x158, pct)
    struct.pack_into('<Q', h, 0x168, len(h) + len(body))
    struct.pack_into('<I', h, 0x160, xbox_crypt.header_sum(h))
    return bytes(h) + body


hd = asav()
ref = bytearray(hd[:xbox_crypt.HDR]); ref[0x160:0x164] = bytes(4)
check(xbox_crypt.header_sum(hd) == joaat_plain(bytes(ref), 0x4bf672ed), 'J header_sum: joaat over the header with its own field 0, seed 0x4bf672ed')
other = bytearray(hd); other[0x160:0x164] = b'\x12\x34\x56\x78'
check(xbox_crypt.header_sum(bytes(other)) == xbox_crypt.header_sum(hd), 'J header_sum does not depend on the field it is written to')
other = bytearray(hd); other[0x40] ^= 1
check(xbox_crypt.header_sum(bytes(other)) != xbox_crypt.header_sum(hd), 'J header_sum changes with the title')

# ---- L: LZ4 ----
rnd = os.urandom(70000)
block = os.urandom(16)
cases = {
    'empty': b'', 'one byte': b'a', '12 bytes': b'abcdabcdabcd', '13 bytes': b'aaaaaaaaaaaaa', '5 bytes': b'JSAV!',
    'long run': b'\0' * 100000, 'run then text': b'x' * 300 + b'JSAV tail 123456',
    'random (no match)': rnd[:5000], 'long literal then match': rnd[:300] + rnd[:300],
    'match 0xffff back': block + rnd[:0xffff - 16] + block + b'0123456789abcdef',
    'match 0x10000 back': block + rnd[:0x10000 - 16] + block + b'0123456789abcdef',
    'match length 19 and 274': (b'Q' * 4 + rnd[:40]) * 2 + rnd[40:80] + b'z' * 274 + rnd[80:120],
    'save-like': (b'JSAV' + b'{"cash":123,"bank":4567890}' * 2000 + bytes(3000)),
}
for name, data in cases.items():
    c = xbox_crypt.lz4_compress(data)
    try:
        back = xbox_crypt.lz4_decompress(c, len(data))
    except xbox_crypt.FormatError as e:
        back = e
    check(back == data, 'L round trip: %s (%d -> %d bytes)' % (name, len(data), len(c)))
check(len(xbox_crypt.lz4_compress(b'\0' * 100000)) < 1000, 'L a long run packs small')
good = xbox_crypt.lz4_compress(b'abcdefgh' * 20)
check(raises(lambda: xbox_crypt.lz4_decompress(good, 161), 'lz4'), 'L a block that gives another size is refused')
check(raises(lambda: xbox_crypt.lz4_decompress(b'\x10a\x05\x00', 8), 'lz4'), 'L a match before the start is refused')

# ---- H: header_info ----
i = xbox_crypt.header_info(asav('Punkt dla Dunka', 'SARC0002', 1797000123, 34.65))
check(i['title'] == 'Punkt dla Dunka' and i['slot'] == 'SARC0002' and i['time'] == 1797000123 and i['story'] is True
      and abs(i['percent'] - 34.65) < 0.01, 'H header_info reads title, slot, time and % of a story header', i)
check(xbox_crypt.header_info(asav('Przerwa na kawę'))['title'] == 'Przerwa na kawę', 'H a title with a non-ASCII letter')
check(xbox_crypt.header_info(asav('Player', 'Player', kind=(2, 3, 1, 0)))['story'] is False, 'H a Player header is not a story save')
check(raises(lambda: xbox_crypt.header_info(b'ASAV' + bytes(10)), 'not_asav'), 'H a short header is refused')
check(raises(lambda: xbox_crypt.header_info(b'JSAV' + bytes(0x200)), 'not_asav'), 'H another magic is refused')

# ---- D: layout ----
TMP = Path(tempfile.mkdtemp(prefix='gse-xbox-test-'))
DATA = TMP / 'vodka-data'
CONT = '00000000-0000-0000-0000-0000000000aa'


def version(user, name, n, blob0, blob1=None, man=None, count=True, skip=()):
    v = xbox_saves.saves_root(DATA) / user / CONT / xbox_saves.container_dir_name(name) / ('v%d' % n)
    v.mkdir(parents=True, exist_ok=True)
    parts = {'0': blob0, '1': blob1 if blob1 is not None else bytes(0x128)}
    names = ['Save Game Data', 'Save Game Header']
    for k, b in parts.items():
        if k not in skip:
            (v / k).write_bytes(b)
    (v / 'manifest').write_bytes(man if man is not None else xbox_saves.make_manifest(name, name, names))
    if count is True:
        (v / 'blobs').write_bytes(struct.pack('<I', 2))
    elif count:
        (v / 'blobs').write_bytes(count)
    return v


check(xbox_saves.container_dir_name('SARC0001') == 'SARC0001~%016x' % xbox_saves.fnv1a64(b'SARC0001'), 'D a save folder is its name ~ its FNV-1a hash')
check(xbox_saves.fnv1a64(b'') == 0xcbf29ce484222325 and xbox_saves.fnv1a64(b'a') == 0xaf63dc4c8601ec8c, 'D FNV-1a 64 known vectors')
check(xbox_saves.file_name('a b.c') == 'a%20b%2Ec', 'D other bytes of a name become %XX')
U1, U2 = 'user-a', 'user-b'          # VODKA user folders: any name, the layout does not depend on it
version(U1, 'SARC0001', 1, asav('Old', 'SARC0001', 1797000000))
version(U1, 'SARC0001', 3, asav('Newest complete', 'SARC0001', 1797000300))
version(U1, 'SARC0001', 4, asav('No blob 1', 'SARC0001', 1797000400), skip=('1',))
version(U1, 'SARC0001', 5, asav('Wrong count', 'SARC0001', 1797000500), count=struct.pack('<I', 3))
version(U1, 'SARC0001', 6, asav('Other save', 'SARC0001', 1797000600), man=xbox_saves.make_manifest('SARC0009', 'x', ['a', 'b']))
version(U1, 'SARC0001', 7, asav('Torn', 'SARC0001', 1797000700), man=b'\x08\x00\x00\x00SARC00')
(xbox_saves.saves_root(DATA) / U1 / CONT / xbox_saves.container_dir_name('SARC0001') / 'v8.new').mkdir()
version(U1, 'SARC0002', 2, asav('Old format, no count', 'SARC0002', 1797000200), count=False)
version(U1, 'SARC0003', 1, asav('Only broken', 'SARC0003', 1797000100), skip=('0',))
version(U1, 'Player', 9, asav('Player', 'Player', 1797009999, kind=(2, 3, 1, 0)))
version(U1, 'SettingsProfileSettings', 2, asav('Profile Settings', 'SettingsProfileSettings', 1797009999, kind=(2, 2, 1, 0)))
version(U1, 'SARC0004', 1, b'not a header')
version(U2, 'SARC0001', 1, asav('Other user, older', 'SARC0001', 1796000000))
got = xbox_saves.newest_complete(xbox_saves.saves_root(DATA) / U1 / CONT / xbox_saves.container_dir_name('SARC0001'))
check(got and got[0] == 3 and got[2]['name'] == 'SARC0001', 'D newest complete version: v3 (v4 no blob, v5 wrong count, v6 another save, v7 torn, v8.new staging)', got and got[0])
slots = xbox_saves.story_slots(DATA, U1)
check([s['name'] for s in slots] == ['SARC0001', 'SARC0002'], 'D story saves: SARC0001 and SARC0002 (no complete SARC0003, Player, settings, a bad header)', [s['name'] for s in slots])
check(slots[0]['version'] == 3 and slots[0]['info']['title'] == 'Newest complete' and slots[1]['version'] == 2, 'D each save from its newest complete version')
check(all(not Path(s['rel']).is_absolute() and s['rel'].startswith('7952987A/saves/') for s in slots), 'D the noted place is relative to the data folder')
check(set(slots[0]['shas']) == {'0', '1', 'manifest', 'blobs'}, 'D every file of the version folder is fingerprinted', slots[0]['shas'])
user, picked = xbox_saves.pick_user(DATA)
check(user == U1 and len(picked) == 2, 'D the user who saved last is picked')
check(xbox_saves.story_slots(DATA, 'nobody') == [] and xbox_saves.pick_user(TMP / 'none') == (None, []), 'D no user, no data folder: nothing, no error')

old_env = {k: os.environ.get(k) for k in ('APPDATA', 'LOCALAPPDATA', 'GSE_XBOX_DATA', 'GSE_XBOX_GAME', 'GSE_XBOX_NO_AUTODETECT')}
for k in old_env:
    os.environ.pop(k, None)
os.environ['APPDATA'] = str(TMP / 'appdata')
os.environ['LOCALAPPDATA'] = str(TMP / 'local')          # VODKA's default data folder would be here: none yet
check(xbox_saves.find_paths() == (None, None), 'D no VODKA settings: no folders')
cfgdir = TMP / 'appdata' / 'app.skuza.vodka'; cfgdir.mkdir(parents=True)
(cfgdir / 'launcher-config.json').write_text(json.dumps({'paths': {'dataDir': str(DATA), 'gameDir': str(TMP / 'game')}}), 'utf-8')
check(xbox_saves.find_paths() == (DATA, TMP / 'game' / xbox_saves.GAME_EXE), "D VODKA's settings: paths.dataDir and the exe in paths.gameDir")
os.environ['GSE_XBOX_DATA'] = str(TMP / 'elsewhere'); os.environ['GSE_XBOX_GAME'] = str(TMP / 'g' / 'game.exe')
check(xbox_saves.find_paths() == (TMP / 'elsewhere', TMP / 'g' / 'game.exe'), 'D GSE_XBOX_DATA and GSE_XBOX_GAME (an exe) override them')
os.environ['GSE_XBOX_GAME'] = str(TMP / 'g')
check(xbox_saves.find_paths()[1] == TMP / 'g' / xbox_saves.GAME_EXE, 'D GSE_XBOX_GAME as the game folder')

# ---- P: where the saves and the game are: the order (env > the user's choice > VODKA's settings > VODKA's default
# folder), a chosen folder made the data folder, a chosen game the exe, the Autosave's flag ----
os.environ.pop('GSE_XBOX_DATA'); os.environ.pop('GSE_XBOX_GAME')
xbox_saves.CHOICE['file'] = TMP / 'editor-choice' / 'xbox_paths.json'
w = xbox_saves.find_where()
check((w['data'], w['dataFrom'], w['gameFrom']) == (DATA, 'vodka', 'vodka'), "P nothing chosen: VODKA's settings", w)
xbox_saves.write_choice(data=TMP / 'mine', game=TMP / 'mygame')
w = xbox_saves.find_where()
check((w['data'], w['game'], w['dataFrom'], w['gameFrom'], w['dataGone'], w['gameGone']) == (DATA, TMP / 'game' / xbox_saves.GAME_EXE, 'vodka', 'vodka', True, True),
      "P a chosen folder and game that are not there (a drive letter changed): passed over for VODKA's settings, and said", w)
xbox_saves.saves_root(TMP / 'mine').mkdir(parents=True); (TMP / 'mygame').mkdir(); (TMP / 'mygame' / xbox_saves.GAME_EXE).write_bytes(b'MZ')
w = xbox_saves.find_where()
check((w['data'], w['game'], w['dataFrom'], w['gameFrom'], w['dataGone']) == (TMP / 'mine', TMP / 'mygame' / xbox_saves.GAME_EXE, 'chosen', 'chosen', False),
      "P the user's choice comes before VODKA's settings (a game folder gives its exe)", w)
os.environ['GSE_XBOX_DATA'] = str(TMP / 'elsewhere')
w = xbox_saves.find_where()
check((w['data'], w['dataFrom'], w['gameFrom']) == (TMP / 'elsewhere', 'env', 'chosen'), 'P GSE_XBOX_DATA comes before the choice; each path on its own', w)
os.environ.pop('GSE_XBOX_DATA')
xbox_saves.write_choice(data=None)
w = xbox_saves.find_where()
check((w['data'], w['dataFrom'], w['gameFrom']) == (DATA, 'vodka', 'chosen') and json.loads(xbox_saves.CHOICE['file'].read_text('utf-8')) == {'game': str(TMP / 'mygame')},
      'P a choice taken back: that path comes from VODKA again, the other stays chosen', w)
xbox_saves.write_choice(game=None)
shutil.rmtree(TMP / 'mine'); shutil.rmtree(TMP / 'mygame')      # (the folder that holds the data folder is chosen below)
os.environ['GSE_XBOX_NO_AUTODETECT'] = '1'
check(xbox_saves.find_paths() == (None, None), "P GSE_XBOX_NO_AUTODETECT: VODKA's settings and default folder are not read")
os.environ.pop('GSE_XBOX_NO_AUTODETECT')
(cfgdir / 'launcher-config.json').unlink()
check(xbox_saves.find_paths() == (None, None), "P no settings, no default folder: nothing")
(TMP / 'local' / 'larp' / 'data').mkdir(parents=True)
w = xbox_saves.find_where()
check((w['data'], w['dataFrom'], w['game']) == (TMP / 'local' / 'larp' / 'data', 'default', None), "P VODKA's default data folder (%LOCALAPPDATA%\\larp\\data) when it is there; the game has none", w)
(TMP / 'vodka-app' / 'data').mkdir(parents=True)
(cfgdir / 'launcher-config.json').write_text(json.dumps({'paths': {'larpExe': str(TMP / 'vodka-app' / 'vodka.exe')}}), 'utf-8')
w = xbox_saves.find_where()
check((w['data'], w['dataFrom']) == (TMP / 'vodka-app' / 'data', 'default'), 'P a data folder beside vodka.exe (a portable VODKA) comes first', w)
(cfgdir / 'launcher-config.json').write_text(json.dumps({'paths': {'dataDir': str(DATA), 'gameDir': str(TMP / 'game')}}), 'utf-8')
check(xbox_saves.read_choice() == {} and not xbox_saves.CHOICE['file'].with_name('xbox_paths.json.tmp').exists(), 'P the choice file is written whole (no .tmp left)')
CONT_DIR = xbox_saves.saves_root(DATA) / U1 / CONT
SAVE_DIR = CONT_DIR / xbox_saves.container_dir_name('SARC0001')
picks = {'the data folder': DATA, 'its 7952987A folder': DATA / '7952987A', 'the saves folder': xbox_saves.saves_root(DATA),
         "a user's folder": xbox_saves.saves_root(DATA) / U1, 'a container': CONT_DIR, "a save's folder": SAVE_DIR,
         'a version folder': SAVE_DIR / 'v3', 'a file in it': SAVE_DIR / 'v3' / '0', 'the folder that holds the data folder': TMP}
got = {k: xbox_saves.normalise_data(p) for k, p in picks.items()}
check(all(v == DATA for v in got.values()), 'P a chosen folder becomes the data folder: ' + ', '.join(picks), {k: str(v) for k, v in got.items() if v != DATA})
(TMP / 'empty').mkdir()
check(xbox_saves.normalise_data(TMP / 'empty') is None and xbox_saves.normalise_data(TMP / 'not-there') is None,
      'P a folder with no VODKA saves in it or above it: none')
(TMP / 'games' / 'GTA VI').mkdir(parents=True)
gexe = TMP / 'games' / 'GTA VI' / xbox_saves.GAME_EXE; gexe.write_bytes(b'MZ')
check(xbox_saves.normalise_game(gexe.parent) == gexe and xbox_saves.normalise_game(gexe) == gexe and xbox_saves.normalise_game(TMP / 'games') == gexe,
      'P a chosen game: its folder, the exe itself, or the folder one up')
(TMP / 'games' / 'notes.txt').write_text('x', 'utf-8')
check(xbox_saves.normalise_game(TMP / 'empty') is None and xbox_saves.normalise_game(TMP / 'games' / 'notes.txt') is None,
      'P a folder without the game, or a file that is no exe: none')
sp = xbox_saves.short_path(gexe.parent)
check(sp.endswith(os.sep.join(['games', 'GTA VI'])) and str(TMP) not in sp and sp.startswith('…'), 'P the page sees the last two names of a folder only', sp)
check(xbox_saves.count_story(DATA) == 3 and xbox_saves.count_story(TMP / 'empty') == 0 and xbox_saves.count_story(None) == 0,
      'P count_story: the story saves of every user (no hashing), 0 when none')
auto_h = bytearray(asav('(Autosave) Moses', 'SARC0015', 1796500000, 31.68)); auto_h[0x152] = 1
version(U1, 'SARC0015', 1, bytes(auto_h))
infos = {s['name']: s['info'] for s in xbox_saves.story_slots(DATA, U1)}
check(infos['SARC0015']['autosave'] is True and infos['SARC0001']['autosave'] is False and infos['SARC0002']['autosave'] is False,
      'P the Autosave is known by its header flag (+0x150), a save made by hand has none', {k: v['autosave'] for k, v in infos.items()})

# ---- W: write_one with a fake helper ----
CALLS = []
FAKE = {'unpack': 'ok', 'stop_first': 0}


def toy_jsav(b0):
    return b'JSAV' + b0[xbox_crypt.HDR:]


def fake_runner(args, timeout):
    """A stand-in for xbox_crypt.py: 'unpack' gives JSAV + the bytes after the header; 'pack' the other way round."""
    CALLS.append(args[0])
    if FAKE['stop_first']:
        FAKE['stop_first'] -= 1
        return 3, '', 'Traceback: access violation'
    if args[0] == 'unpack':
        b0 = Path(args[2]).read_bytes()
        if FAKE['unpack'] == 'mac':
            return 1, json.dumps({'ok': False, 'error': 'mac'}), ''
        if FAKE['unpack'] == 'game':
            return 1, json.dumps({'ok': False, 'error': 'game_version'}), ''
        Path(args[3]).write_bytes(toy_jsav(b0) + (b'!' if FAKE['unpack'] == 'other' else b''))
        return 0, json.dumps({'ok': True}), ''
    if args[0] == 'pack':
        j, old0, old1 = (Path(a).read_bytes() for a in args[2:5])
        Path(args[5]).write_bytes(old0[:xbox_crypt.HDR] + j[4:])
        Path(args[6]).write_bytes(old1[:0x100] + hashlib.sha256(j).digest()[:0x28])
        return 0, json.dumps({'ok': True}), ''
    if args[0] == 'check':                     # the game build: FAKE['check'] 'game' refuses it as another version
        return (1, json.dumps({'ok': False, 'error': 'game_version'}), '') if FAKE.get('check') == 'game' else (0, json.dumps({'ok': True}), '')
    return 1, json.dumps({'ok': False, 'error': 'usage'}), ''


xbox_saves.RUNNER['fn'] = fake_runner
WORK = TMP / 'work'; WORK.mkdir()
BK = TMP / 'backups'
EXE = TMP / 'game.exe'; EXE.write_bytes(b'MZ')
running = []                                   # the VODKA programs the fake process list shows
RUN_SEQ = []                                   # answers for the next checks, then `running`
real_running = xbox_saves.running_vodka


def fake_running():
    if RUN_SEQ:
        v = RUN_SEQ.pop(0)
        if isinstance(v, Exception):
            raise v
        return list(v)
    return list(running)


xbox_saves.running_vodka = fake_running


def fresh(name='SARC0005', n=2):
    v = version(U1, name, n, asav('Write me', name, 1797000000, body=b'old body ' * 50), blob1=b'\x01' * 0x128)
    return [s for s in xbox_saves.story_slots(DATA, U1) if s['name'] == name][0], v


def versions(save_dir):
    return sorted(p.name for p in Path(save_dir).iterdir())


check(xbox_saves.next_version(xbox_saves.saves_root(DATA) / U1 / CONT / xbox_saves.container_dir_name('SARC0001')) == 8,
      'W the next version number counts broken versions too, not a .new folder (as VODKA: v7 torn there -> v8)')

rec, vdir = fresh()
orig = xbox_saves.file_shas(vdir)
new0 = asav('Write me', 'SARC0005', 1797000000, body=b'NEW body ' * 60)
new1 = b'\x02' * 0x128
(vdir.parent / 'v3.new').mkdir(); (vdir.parent / 'v3.new' / '0').write_bytes(b'left by a stopped write')
lazy = xbox_saves.lazy_backup_set(BK)
new, dest = xbox_saves.write_one(EXE, DATA, rec, new0, new1, toy_jsav(new0), lazy, WORK)
v3 = vdir.parent / 'v3'
check(new['version'] == 3 and new['rel'] == rec['rel'][:-2] + 'v3' and (v3 / '0').read_bytes() == new0 and (v3 / '1').read_bytes() == new1,
      'W write: a new version folder v3 holds the new blobs 0 and 1', new)
check(xbox_saves.file_shas(vdir) == orig, 'W the version folder the emulator loaded (v2) is never changed')
check(new['shas'] == xbox_saves.file_shas(v3) and new['shas']['manifest'] == orig['manifest'] and new['shas']['blobs'] == orig['blobs']
      and new['shas']['0'] != orig['0'], 'W the new fingerprints are returned; manifest and blob count are copies of v2')
check(xbox_saves.newest_complete(vdir.parent)[1] == v3, 'W v3 is complete: the emulator loads it from now on')
check(versions(vdir.parent) == ['v2', 'v3'], 'W no .new folder is left (the old leftover was replaced, the staged one renamed)', versions(vdir.parent))
check(os.stat(v3 / 'manifest').st_nlink == 1, 'W the copied manifest is a file of its own, not a link')
check(dest == lazy.made[0] / U1 / CONT / rec['dir'] / 'v2' and xbox_saves.file_shas(dest) == orig, 'W the backup holds every old file: <set>/<user>/<container>/<save>/v<N>')
check(CALLS[-1:] == ['unpack'], 'W the new blob 0 was unpacked again (read back) before the commit')
check(raises(lambda: xbox_saves.backup_version(vdir, dest), 'xbox_backup_failed') and xbox_saves.file_shas(dest) == orig,
      'W a backup folder is never overwritten')

# stale: the game made a newer version; then a file changed under the editor
n_sets = len(list(BK.iterdir()))
lazy2 = xbox_saves.lazy_backup_set(BK)
check(raises(lambda: xbox_saves.write_one(EXE, DATA, rec, new0, new1, toy_jsav(new0), lazy2, WORK), 'xbox_stale')
      and versions(vdir.parent) == ['v2', 'v3'] and xbox_saves.file_shas(v3) == new['shas'] and not lazy2.made and len(list(BK.iterdir())) == n_sets,
      'W stale import (the game made a newer version): refused, nothing written, no backup set made')
rec.update(new)
(v3 / '1').write_bytes(b'\x03' * 0x128)
check(raises(lambda: xbox_saves.write_one(EXE, DATA, rec, new0, new1, toy_jsav(new0), lazy2, WORK), 'xbox_stale')
      and versions(vdir.parent) == ['v2', 'v3'], 'W stale import (a file changed since): refused, nothing written')
(v3 / '1').write_bytes(new1)


def failing(mode, code, label):
    r, v = fresh('SARC0006', 1)
    old = xbox_saves.file_shas(v)
    FAKE['unpack'] = mode
    try:
        ok = raises(lambda: xbox_saves.write_one(EXE, DATA, r, new0, new1, toy_jsav(new0), xbox_saves.lazy_backup_set(BK), WORK), code)
    finally:
        FAKE['unpack'] = 'ok'
    check(ok and xbox_saves.file_shas(v) == old and versions(v.parent) == [v.name], label, versions(v.parent))
    shutil.rmtree(v.parent)


failing('mac', 'xbox_helper_failed', 'W the helper refuses the new save: nothing committed, the staged folder is removed')
failing('other', 'xbox_verify_failed', 'W read-back mismatch (another JSAV): refused, nothing committed')
failing('game', 'xbox_game_version', 'W another game build: refused, nothing committed')

r, v = fresh('SARC0007', 1)
old = xbox_saves.file_shas(v)
real_rename = os.rename


def failing_rename(a, b):
    raise PermissionError('held by another program')


os.rename = failing_rename
try:
    ok = raises(lambda: xbox_saves.write_one(EXE, DATA, r, new0, new1, toy_jsav(new0), xbox_saves.lazy_backup_set(BK), WORK), 'xbox_write_failed')
finally:
    os.rename = real_rename
check(ok and xbox_saves.file_shas(v) == old and versions(v.parent) == ['v1'], 'W a commit (rename) that fails: xbox_write_failed, the save as it was, nothing left')

RUN_SEQ[:] = [[], ['vodka.exe']]               # closed at the start, VODKA started while the save was staged and read back
ok = raises(lambda: xbox_saves.write_one(EXE, DATA, r, new0, new1, toy_jsav(new0), xbox_saves.lazy_backup_set(BK), WORK), 'xbox_running')
check(ok and xbox_saves.file_shas(v) == old and versions(v.parent) == ['v1'] and not RUN_SEQ,
      'W VODKA started during the write: checked again right before the commit, refused, nothing written')
RUN_SEQ[:] = [xbox_saves.XboxError('xbox_running_unknown')]
ok = raises(lambda: xbox_saves.write_one(EXE, DATA, r, new0, new1, toy_jsav(new0), xbox_saves.lazy_backup_set(BK), WORK), 'xbox_running_unknown')
check(ok and versions(v.parent) == ['v1'], 'W the process list cannot be read: refused, nothing written')

real_sub, real_psutil = xbox_saves.subprocess.run, sys.modules.get('psutil', 'none')


def no_tasklist(*a, **k):
    raise OSError('blocked')


sys.modules['psutil'] = None                    # no psutil: tasklist, and that is blocked
xbox_saves.subprocess.run = no_tasklist
try:
    ok = os.name != 'nt' or raises(real_running, 'xbox_running_unknown')
finally:
    xbox_saves.subprocess.run = real_sub
    if real_psutil == 'none':
        sys.modules.pop('psutil', None)
    else:
        sys.modules['psutil'] = real_psutil
check(ok, 'W running_vodka: a process check that could not run is never "nothing running"')

r8, v8 = fresh('SARC0008', 1)
real_shas = xbox_saves.file_shas


def late_change(vd):                             # the new version folder reads back otherwise right after the commit
    got = real_shas(vd)
    return dict(got, **{'0': 'x'}) if Path(vd).name == 'v2' else got


xbox_saves.file_shas = late_change
try:
    ok = raises(lambda: xbox_saves.write_one(EXE, DATA, r8, new0, new1, toy_jsav(new0), xbox_saves.lazy_backup_set(BK), WORK), 'xbox_verify_failed')
finally:
    xbox_saves.file_shas = real_shas
check(ok and versions(v8.parent) == ['v1'] and xbox_saves.newest_complete(v8.parent)[1] == v8,
      'W a committed version that does not read back is taken away: the save is as it was', versions(v8.parent))

CALLS.clear(); FAKE['stop_first'] = 2
res = xbox_saves.helper('unpack', EXE, v / '0', WORK / 'x.jsav')
check(res.get('ok') is True and CALLS == ['unpack'] * 3, 'W a helper that stopped runs again (3 runs at most)', CALLS)
CALLS.clear(); FAKE['stop_first'] = 3
check(raises(lambda: xbox_saves.helper('unpack', EXE, v / '0', WORK / 'x.jsav'), 'xbox_helper_failed') and len(CALLS) == 3, 'W ... and then it gives up')
CALLS.clear(); FAKE['stop_first'] = 0; FAKE['unpack'] = 'mac'
check(raises(lambda: xbox_saves.helper('unpack', EXE, v / '0', WORK / 'x.jsav'), 'xbox_helper_failed') and len(CALLS) == 1, 'W a refusal (MAC) is not run again')
FAKE['unpack'] = 'ok'

TR = TMP / 'trim'
for k in range(35):
    (TR / ('20261201-1200%02d' % k) / U1).mkdir(parents=True)
    (TR / ('20261201-1200%02d' % k) / U1 / '0').write_bytes(b'x')
for e in ('20261201-120034-2', '20261201-120034-10', '20261201-120040', '20261201-120041'):
    (TR / e / U1).mkdir(parents=True)
(TR / '20261201-120034-10' / U1 / '0').write_bytes(b'x'); (TR / '20261201-120034-2' / U1 / '0').write_bytes(b'x')
(TR / 'notes').mkdir()
xbox_saves.trim_backups(TR, 30)
left = sorted(p.name for p in TR.iterdir())
check(len(left) == 31 and 'notes' in left and '20261201-120034-10' in left and '20261201-120006' not in left and '20261201-120007' in left
      and '20261201-120040' not in left and '20261201-120041' not in left,
      'W only the newest 30 backup sets with files stay; empty sets go and never count (other folders are left alone)', left[:3])
a, b = xbox_saves.new_backup_set(TMP / 'sets'), xbox_saves.new_backup_set(TMP / 'sets')
check(a != b and a.is_dir() and b.is_dir(), 'W two writes in the same second get two backup sets')

# ---- E: the engine ----
os.environ['GSE_XBOX_DATA'] = str(DATA)
os.environ['GSE_XBOX_GAME'] = str(EXE)
import app
prev_ps5 = os.environ.pop('GSE_PS5', None)
check(app.XBOX_ONLY is False and app.xbox_only_wanted() is True,
      'E an imported engine is the PS5 editor; the editor’s start (main) is the Xbox edition when GSE_PS5 is not set')
os.environ['GSE_PS5'] = '1'
check(app.xbox_only_wanted() is False, 'E GSE_PS5=1: the PS5 editor')
if prev_ps5 is None:
    os.environ.pop('GSE_PS5')
else:
    os.environ['GSE_PS5'] = prev_ps5
app.XBOX_ONLY = True                  # the Xbox (VODKA) edition, as main() makes it, for the checks below
app.DATA = TMP / 'editor'; app.DATA.mkdir()
app.XBOX_BACKUPS = app.DATA / 'xbox_backups'; app.HISTORY_FILE = app.DATA / 'history.jsonl'
xbox_saves.CHOICE['file'] = app.DATA / 'xbox_paths.json'      # never the project's own data folder
app._xbox_runner = fake_runner
if os.name == 'nt':
    app.job_xbox_open()
    sess = Path(app.STATE['session'])
    st = app.public_state()
    text = json.dumps(st)
    check(app.xbox_mode() and st['console']['platform'] == 'xbox' and st['paired'] is True and st['network']['ok'] is True,
          'E Read from Xbox: the Xbox console, paired, no GarlicSaves needed')
    check(str(TMP) not in text and str(TMP).replace('\\', '\\\\') not in text and 'vodka-data' not in text, 'E no full path in the page state')
    check(st['xbox']['on'] and st['xbox']['slots'] == len(st['slots']) >= 3 and st['xbox']['user'] == U1, 'E state.xbox: on, user, saves', st['xbox'])
    names = [s['file'] for s in st['slots']]
    check('SARC0001' in names and 'Player' not in ' '.join(names), 'E the story saves are the slots', names)
    by = {s['file']: s for s in st['slots']}
    check(by['SARC0015'].get('auto') is True and by['SARC0001'].get('auto') is False, 'E the Autosave slot is marked auto (the page names it and warns)')
    check(by['SARC0015']['progress'] == 31.7 and by['SARC0001']['progress'] == 31.5, "E a slot's progress is the header's % (the game's Load menu)",
          {k: v['progress'] for k, v in by.items()})
    check(st['xboxOnly'] is app.XBOX_ONLY and st['xbox']['ready'] is True and st['xbox']['dataFrom'] == 'env'
          and 'dataPath' not in st['xbox'], 'E state.xbox: ready, what named the folders, and no folder name in the state')
    acc = json.loads((sess / 'account.json').read_text('utf-8'))
    check(acc['platform'] == 'xbox' and all(not Path(v['rel']).is_absolute() for v in acc['src'].values()), 'E account.json: platform xbox, relative places')
    check((sess / 'xbox' / 'SARC0001' / '0').is_file() and (sess / 'dec' / 'SARC0001' / 'SARC0001').read_bytes()[:4] == b'JSAV'
          and (sess / 'decrypted').is_file(), 'E the session: untouched copies in xbox\\, the JSAV in dec\\')
    for route in ('/api/download', '/api/upload', '/api/pair', '/api/account', '/api/refresh_users'):
        check(route in app.XBOX_PS5_ONLY, 'E %s is refused in Xbox mode' % route)
    check(app._xbox_account(sess) and app.download_old() is False, 'E an Xbox session is never "too old to use" by the PS5 rule')
    app.STATE['session'] = None
    app.restore_session()                 # the PS5's restore after a restart: it never opens an Xbox session (no metadata.db)
    check(app.STATE['session'] is None, 'E restore_session leaves an Xbox session alone')
    app.STATE['session'] = str(sess)
    slot = next(s for s in app.STATE['slots'] if s['file'] == 'SARC0001')
    save_dir = (DATA / acc['src']['SARC0001']['rel']).parent

    def live():                           # the version folder VODKA loads now
        return xbox_saves.newest_complete(save_dir)[1]
    live1 = live()
    live0 = xbox_saves.file_shas(live1)
    raw = (Path(slot['dir']) / slot['inner']).read_bytes()
    app._import_slot(slot, raw + b' edited', [{'kind': 'other', 'from': 0, 'to': 1}])
    check(slot['modified'] and app.STATE['readyToUpload'] and not (sess / 'enc').exists() and not list((sess / 'mod').glob('*.zip')),
          'E Prepare: no GarlicSaves, no transfer library')
    running[:] = ['vodka.exe']
    try:
        app.job_xbox_write(); refused = None
    except app.Fail as e:
        refused = e.code
    check(refused == 'xbox_running' and live() == live1 and xbox_saves.file_shas(live1) == live0, 'E Write to Xbox while VODKA runs: refused, nothing written')
    running[:] = []
    app.job_xbox_write()
    first = xbox_saves.file_shas(live())
    check(live() != live1 and first['0'] != live0['0'] and (live() / '0').read_bytes()[xbox_crypt.HDR:] == (raw + b' edited')[4:]
          and xbox_saves.file_shas(live1) == live0, 'E Write to Xbox: the edited save is the next version folder, the one before is untouched')
    acc2 = json.loads((sess / 'account.json').read_text('utf-8'))
    check(acc2['src']['SARC0001']['rel'] == live().relative_to(DATA).as_posix() and acc2['src']['SARC0001']['shas'] == first,
          'E account.json notes the new version folder')
    check(not slot['modified'] and not app.STATE['readyToUpload'] and (Path(slot['dir']) / slot['inner']).read_bytes() == raw + b' edited',
          'E after the write the session starts from what was written')
    check(any((app.XBOX_BACKUPS).rglob('0')), 'E the old version folder was copied to xbox_backups first')
    hist = [json.loads(l) for l in app.HISTORY_FILE.read_text('utf-8').splitlines()]
    check(hist and hist[-1].get('platform') == 'xbox' and [s['file'] for s in hist[-1]['slots']] == ['SARC0001'], 'E History: one line for the write')
    app._import_slot(slot, raw + b' edited twice', [{'kind': 'other', 'from': 0, 'to': 1}])
    app.job_xbox_write()
    check((live() / '0').read_bytes()[xbox_crypt.HDR:] == (raw + b' edited twice')[4:], 'E a second write works (the new files were noted)')
    time.sleep(1.1)                       # another backup set name
    app._import_slot(slot, raw + b' prepared only', [{'kind': 'other', 'from': 0, 'to': 1}])
    app.job_xbox_restore()
    check(xbox_saves.file_shas(live()) == live0 and (Path(slot['dir']) / slot['inner']).read_bytes() == raw and not slot['modified'],
          'E Put back my original: the files read first are back, nothing prepared')
    check(app.xbox_view()['written'] is False, 'E ... and nothing counts as written any more')
    app._import_slot(slot, raw + b' grown', [{'kind': 'other', 'from': 0, 'to': 1}])
    room, app.XBOX_ROOM = app.XBOX_ROOM, 16
    try:
        app.job_xbox_write(); refused = None
    except app.Fail as e:
        refused = e.code
    finally:
        app.XBOX_ROOM = room
    check(refused == 'file_too_big' and xbox_saves.file_shas(live()) == live0, 'E a save grown past what the game wrote and the Xbox room: refused, nothing written', refused)
    RUN_SEQ[:] = [xbox_saves.XboxError('xbox_running_unknown', xbox_saves.RUNNING_UNKNOWN)]
    try:
        app.job_xbox_write(); refused = None
    except app.Fail as e:
        refused = e.code
    check(refused == 'xbox_running_unknown' and xbox_saves.file_shas(live()) == live0, 'E the editor cannot check for VODKA: refused, nothing written', refused)
    (live() / '0').write_bytes(asav('Game saved', 'SARC0001', 1797009000))      # the game saved in between
    app._import_slot(slot, raw + b' late', [{'kind': 'other', 'from': 0, 'to': 1}])
    try:
        app.job_xbox_write(); refused = None
    except app.Fail as e:
        refused = e.code
    check(refused == 'xbox_stale', 'E the game saved since it was read: Write to Xbox refuses (xbox_stale)', refused)

    # Choose save folder / Choose game folder (POST /api/xbox_paths), the Xbox-only edition's state and Health check
    def post(body):
        try:
            return app.xbox_paths_post(body)
        except app.Fail as e:
            return e.code

    def wait_job():
        for _ in range(300):
            if app.JOB['status'] != 'running':
                return app.JOB['status']
            time.sleep(0.05)
        return 'still running'
    os.environ.pop('GSE_XBOX_DATA'); os.environ.pop('GSE_XBOX_GAME')
    os.environ['GSE_XBOX_NO_AUTODETECT'] = '1'
    app.XBOX_PATHS['t'] = 0
    look = post({'look': True})
    check(look['where']['dataFound'] is False and look['where']['dataPath'] is None and app.xbox_view()['ready'] is False,
          'E nothing set: the page is told nothing was found', look)
    check(post({'saves': str(TMP / 'empty')}) == 'xbox_bad_saves' and not (app.DATA / 'xbox_paths.json').exists(),
          'E a chosen folder with no VODKA saves: refused (xbox_bad_saves), nothing kept')
    check(post({'game': str(TMP / 'empty')}) == 'xbox_bad_game', 'E a chosen game folder without the exe: refused (xbox_bad_game)')
    FAKE['check'] = 'game'
    check(post({'game': str(gexe)}) == 'xbox_game_version' and not (app.DATA / 'xbox_paths.json').exists(),
          'E a game the helper refuses: xbox_game_version, nothing kept')
    FAKE['check'] = ''
    r = post({'saves': str(xbox_saves.saves_root(DATA) / U1)})
    kept = json.loads((app.DATA / 'xbox_paths.json').read_text('utf-8'))
    check(isinstance(r, dict) and r['job'] is None and kept == {'data': str(DATA)} and r['where']['dataFrom'] == 'chosen'
          and r['where']['saves'] >= 3 and r['where']['dataPath'] == '…' + os.sep + os.path.join(TMP.name, 'vodka-data'),
          'E a user folder chosen: the data folder is kept; no game yet, so nothing is read; the page sees short names only', r)
    app.STATE['session'] = None
    r = post({'game': str(gexe.parent)})
    status = wait_job()
    check(isinstance(r, dict) and r['job'] and json.loads((app.DATA / 'xbox_paths.json').read_text('utf-8')) == {'data': str(DATA), 'game': str(gexe)}
          and status == 'done' and app.JOB['kind'] == 'xbox_open' and app.STATE['session'] and app.xbox_mode(),
          'E then the game chosen: both kept, and the saves are read at once (xbox_open)', [r, status, app.JOB.get('error')])
    check(post({'saves': str(TMP / 'not-there'), 'game': str(gexe)}) == 'xbox_bad_saves'
          and json.loads((app.DATA / 'xbox_paths.json').read_text('utf-8'))['data'] == str(DATA), 'E one of two refused: nothing kept')
    st = app.public_state()
    if app.XBOX_ONLY:
        check(st['xboxOnly'] is True and st['garlic'] is None and st['network'] == {'ok': True, 'proxy': False} and st['members'] is None
              and st['whatsNew'] is None and st['community'] is False and st['phone']['available'] is False,
              'E Xbox-only edition: no GarlicSaves key, no network wait, no members, news or community in the state')
        check({'/api/discover', '/api/console', '/api/pair', '/api/download', '/api/garlic_login', '/api/garlic_key'} <= app.XBOX_ONLY_OFF
              and '/api/xbox_paths' not in app.XBOX_ONLY_OFF and '/api/xbox_write' not in app.XBOX_ONLY_OFF,
              'E Xbox-only edition: the PS5 and GarlicSaves routes are refused, the Xbox ones are not')
        rows = {c['id']: c for c in app.diagnose()}
        check(set(rows) == {'xboxSaves', 'xboxGame', 'vodka', 'disk', 'app'} and rows['xboxSaves']['status'] == 'ok' and rows['xboxGame']['status'] == 'ok'
              and str(TMP) not in rows['xboxSaves']['detail'], 'E Xbox-only Health check: save folder, game, VODKA, disk, app (no GarlicSaves, no PS5)', rows)
        check(str(app.DATA) not in rows['app']['detail'], 'E Xbox-only Health check: no full path of the editor’s data folder', rows['app'])
        check(all(app.XBOX_ONLY and (r in app.XBOX_ONLY_OFF or r.startswith(app.XBOX_ONLY_OFF_PREFIX)) for r in
                  ('/api/comm_vote', '/api/comm_photo', '/api/swap', '/api/swap_sources', '/api/backups', '/api/friend_sent', '/api/lab_send',
                   '/api/libedit_open', '/api/phone_info', '/api/news_seen'))
              and not any(r.startswith(app.XBOX_ONLY_OFF_PREFIX) for r in ('/api/xbox_paths', '/api/xbox_open', '/api/patch', '/api/doctor', '/api/inspect')),
              'E Xbox-only edition: Community, Friends, Save Swap, backups, phone, Claude Lab and library routes are refused too; the Xbox ones are not')
        page = (Path(app.UI) / 'index.html').read_bytes()
        xi = app.xbox_index(page).decode('utf-8')
        check('data-edition="xbox"' in xi and '<title>GTA VI Save Editor</title>' in xi and 'astraxo-mark.png' not in xi and 'AstraXO' not in xi
              and app.xbox_index(page) != page, 'E Xbox-only edition: index.html is served marked Xbox, with a plain title and icon (no Astra XO name or logo)')
        check(app.ping_info()['edition'] == 'xbox', 'E /api/ping says the edition (an older editor on the port is not reopened)')
        # the last refusal of Read from Xbox stays for those folders (the start screen); the game build refused is said
        app.STATE['session'] = None
        FAKE['unpack'] = 'game'
        app.XBOX_GAME.update(key=None, ok=None)
        r = post({})
        wait_job()
        FAKE['unpack'] = 'ok'
        x = app.xbox_view()
        check(isinstance(r, dict) and r['job'] and app.JOB['status'] == 'error' and x['lastError'] and x['lastError']['code'] == 'xbox_game_version'
              and x['gameOk'] is False and x['ready'] is False, 'E a game build the helper refuses at Read: kept as lastError, gameOk false, not ready', [r, x])
        r = post({})
        check(isinstance(r, dict) and r['job'] is None, 'E Search again with that game: nothing is read again (the start screen says why)', r)
        check(app.diagnose() and {c['id']: c for c in app.diagnose()}['xboxGame']['status'] == 'fail', 'E Health check: the game row says the version is not supported')
        app.XBOX_GAME.update(key=None, ok=None)
        r = post({})
        wait_job()
        x = app.xbox_view()
        check(isinstance(r, dict) and r['job'] and app.JOB['status'] == 'done' and x['lastError'] is None and x['gameOk'] is True and x['ready'] is True,
              'E a read that works forgets the refusal', [r, x])
        # Use VODKA's settings: the choice taken back; a choice kept while GSE_XBOX_DATA is set is said to be unused
        r = post({'forget': 'game'})
        check(isinstance(r, dict) and json.loads((app.DATA / 'xbox_paths.json').read_text('utf-8')) == {'data': str(DATA)} and r['where']['gameFound'] is False,
              'E {forget:"game"}: the chosen game is taken back (with no VODKA settings here: not found)', r)
        os.environ['GSE_XBOX_DATA'] = str(TMP / 'elsewhere')
        r = post({'saves': str(DATA)})
        os.environ.pop('GSE_XBOX_DATA')
        check(isinstance(r, dict) and r['envWins'] == ['data'] and r['kept'] == ['data'], 'E a save folder chosen while GSE_XBOX_DATA is set: kept, and said to be unused (envWins)', r)
    os.environ.pop('GSE_XBOX_NO_AUTODETECT')
else:
    print('SKIP E: Xbox saves need Windows')

for k, v in old_env.items():
    if v is None:
        os.environ.pop(k, None)
    else:
        os.environ[k] = v
shutil.rmtree(TMP, ignore_errors=True)
print('%d passed, %d failed' % (len(PASSED), len(FAILED)))
sys.exit(1 if FAILED else 0)
