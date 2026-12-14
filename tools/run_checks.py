"""The checks GitHub runs on every pull request, on your own PC (Windows, Python 3.13, Node.js LTS).

    python tools/run_checks.py                 compile every .py, the page self-test, the engine tests in CI_TESTS
    python tools/run_checks.py --smoke         also start the editor from source once and check that it answers
    python tools/run_checks.py --list          print the tests it runs, and stop
    python tools/run_checks.py --only test_whats_new test_bank   run only these tests (and the compile and self-test)
    python tools/run_checks.py --jobs 2        how many tests run at the same time (default 4)

None of it needs a PS5, a save file or an account. The tests in CI_TESTS run without private files; the other
engine/test_*.py files need real saves, which cannot be shared, so the maintainer runs them before each release.
Each test runs with an empty home folder of its own (a temporary one), as on GitHub: it never sees this PC's saves or
the editor's settings, so the result here is the result there. Compiled files go to a temporary folder.
Only --smoke goes online (the editor checks its own network at start, as it always does): it runs the editor from a
temporary copy of the project on a free port, with an empty home folder, so it starts like a fresh install (no saves,
no settings, no console to connect to), then asks it to quit (and stops that one process if not). Like every start of
the editor, it also ends helper processes left over by an editor that is gone."""
import argparse, json, os, py_compile, re, shutil, site, socket, subprocess, sys, tempfile, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable

# The engine tests that need no private file (no real save, no PS5, no network): each one passed on a fresh clone with
# an empty home folder (no Documents\GTA VI Saves, no editor data), as on GitHub, and checks something there. A test
# that only says SKIP without private files does not belong here. The longest come first, so they start first. A new
# test that passes that way belongs here too. Each one runs as:  python -I -X utf8 engine/<name>.py
# Not here yet, each back once the editor's test is fixed (with a coming version of the editor):
# - test_page_types: its first check expects this PC's Windows registry to give .js the type text/javascript, and
#   GitHub's Windows machines give another one (its other 68 checks pass there).
CI_TESTS = [
    'test_share_files', 'test_derive', 'test_neon_catalog', 'test_compare_build', 'test_ipv6', 'test_parts_codes', 'test_lookcodes',
    'test_clothes_pics', 'test_tattoo_pics', 'test_whats_new', 'test_swap_labels',
    'test_garlic_reach', 'test_upload_only', 'test_stamp_saved', 'test_save_doctor', 'test_account_twins', 'test_xbox_saves',
]

# Folders that are not the project's code: Python environments, builds, the app and the editor's data
SKIP_DIRS = {'.git', '.venv', 'venv', 'env', 'build_out', 'node_modules', 'data', 'app', 'app.part', '__pycache__'}


def say(text=''):
    print(text, flush=True)


def tail(text, lines=40):
    rows = (text or '').rstrip().splitlines()
    return '\n'.join(('    ' + r) for r in rows[-lines:])


def fail_lines(text, below=40, most=30):
    """The FAIL lines of a failed test above its last `below` lines (tail shows those): the checks that failed, by name."""
    rows = [r for r in (text or '').rstrip().splitlines()[:-below] if re.match(r'\s*FAIL\b', r)]
    return ''.join('    ' + r[:400] + '\n' for r in rows[:most]) + ('    ...\n' if rows else '')


def empty_home(folder):
    """The environment for a run with an empty home folder, as on GitHub: Windows programs find the user's Documents
    and the editor's data through these variables. Astra XO's own variables (AXO_*) are left out too."""
    folder = Path(folder)
    for sub in ('Documents', 'AppData/Roaming', 'AppData/Local'):
        (folder / sub).mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith('AXO_')}
    env.setdefault('PYTHONUSERBASE', site.getuserbase())    # packages installed with --user stay importable
    env.update(USERPROFILE=str(folder), HOME=str(folder), APPDATA=str(folder / 'AppData' / 'Roaming'),
               LOCALAPPDATA=str(folder / 'AppData' / 'Local'))
    return env


def remove(folder, tries=20):
    """Deletes a temporary folder. Windows may hold a file of a process that just ended for a few seconds."""
    for _ in range(tries):
        shutil.rmtree(folder, ignore_errors=True)
        if not Path(folder).exists():
            return
        time.sleep(1)


def check_compile():
    """Every .py file of the project compiles (engine/neon is data, never code, as in tools/build_editor.ps1)."""
    files = []
    for p in ROOT.rglob('*.py'):
        rel = p.relative_to(ROOT)
        if SKIP_DIRS.intersection(rel.parts) or rel.parts[0].startswith('app.old-') or rel.parts[:2] == ('engine', 'neon'):
            continue
        files.append(p)
    bad = []
    with tempfile.TemporaryDirectory(prefix='gse-checks-') as out:
        for p in sorted(files):
            rel = p.relative_to(ROOT)
            try:
                py_compile.compile(str(p), cfile=os.path.join(out, str(rel) + 'c'), doraise=True)
            except py_compile.PyCompileError as e:
                bad.append('%s\n%s' % (rel, tail(str(e.msg), 8)))
    if bad:
        return False, 'compile: %d of %d files fail:\n%s' % (len(bad), len(files), '\n'.join(bad))
    return True, 'compile: %d Python files compile' % len(files)


def check_selftest():
    """The page's own self-test (ui/selftest.cjs): every demo scene in every language."""
    node = shutil.which('node')
    if not node:
        return False, 'page self-test: Node.js is missing. Install the LTS version from https://nodejs.org, then open a new window.'
    t = time.time()
    try:
        r = subprocess.run([node, 'ui/selftest.cjs'], cwd=ROOT, capture_output=True, text=True, encoding='utf-8',
                           errors='replace', timeout=1800)
    except subprocess.TimeoutExpired as e:
        out = e.stdout.decode('utf-8', 'replace') if isinstance(e.stdout, bytes) else (e.stdout or '')
        return False, 'page self-test: FAILED: not finished after %ds:\n%s' % (time.time() - t, tail(out, 30))
    out = (r.stdout or '') + (r.stderr or '')
    if r.returncode:
        return False, 'page self-test: FAILED (node ui/selftest.cjs, exit %d):\n%s' % (r.returncode, tail(out, 30))
    line = next((l for l in out.splitlines() if 'assertions' in l), '').strip()
    return True, 'page self-test: passed in %ds%s' % (time.time() - t, (' (' + line + ')') if line else '')


def run_test(name, timeout):
    t = time.time()
    home = tempfile.mkdtemp(prefix='gse-home-')
    try:
        r = subprocess.run([PY, '-I', '-X', 'utf8', str(ROOT / 'engine' / (name + '.py'))], cwd=ROOT,
                           env=empty_home(home), capture_output=True, text=True, encoding='utf-8', errors='replace',
                           timeout=timeout)
        return name, r.returncode, (r.stdout or '') + (r.stderr or ''), time.time() - t
    except subprocess.TimeoutExpired as e:
        out = e.stdout.decode('utf-8', 'replace') if isinstance(e.stdout, bytes) else (e.stdout or '')
        return name, 'timeout', out + '\n(stopped after %ds)' % timeout, time.time() - t
    finally:
        remove(home)


def check_tests(names, jobs, timeout):
    missing = [n for n in names if not (ROOT / 'engine' / (n + '.py')).is_file()]
    if missing:
        return False, 'engine tests: not found: ' + ', '.join(missing)
    failed = []
    with ThreadPoolExecutor(max_workers=max(1, jobs)) as pool:
        for name, code, out, secs in pool.map(lambda n: run_test(n, timeout), names):
            summary = next((l.strip() for l in reversed(out.splitlines()) if l.strip()), '')
            if code == 0:
                say('  ok    %-28s %4ds  %s' % (name, secs, summary[:90]))
            else:
                say('  FAIL  %-28s %4ds  exit %s' % (name, secs, code))
                failed.append('%s (exit %s):\n%s%s' % (name, code, fail_lines(out, 40), tail(out, 40)))
    if failed:
        return False, 'engine tests: %d of %d failed:\n\n%s' % (len(failed), len(names), '\n\n'.join(failed))
    return True, 'engine tests: all %d passed' % len(names)


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def http(method, port, path, body=None, timeout=5):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request('http://127.0.0.1:%d%s' % (port, path), data=data, method=method,
                                 headers={'Content-Type': 'application/json'} if data is not None else {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def project_copy(dest):
    """A copy of the project without its environments, builds and data: the editor keeps its files in <project>/data
    when it runs from source, so a copy starts like a fresh install (no saves, no settings, no console to connect to)."""
    def ignore(folder, names):
        if Path(folder) == ROOT:
            return [n for n in names if n in SKIP_DIRS or n.startswith('app.old-') or n == 'testdata']
        return [n for n in names if n in ('__pycache__', 'testdata', 'test_data')]
    shutil.copytree(ROOT, dest, ignore=ignore)


def check_smoke():
    """Start the editor from source (python engine/main.py, as CONTRIBUTING.md says) in a temporary copy of the project
    on a free port, with an empty home folder, check that it answers (/api/ping, /api/state and the page), then ask it
    to quit. If it does not quit by itself, this script stops only that process, by its own handle."""
    m = re.search(r"(?m)^VERSION = '([^']+)'", (ROOT / 'engine' / 'app.py').read_text('utf-8'))
    version = m.group(1) if m else None
    port = free_port()
    home = Path(tempfile.mkdtemp(prefix='gse-smoke-'))
    env = dict(empty_home(home / 'user'), GSE_PORT=str(port), GSE_NO_OPEN='1', PYTHONUTF8='1')
    copy = home / 'project'
    project_copy(copy)
    log = tempfile.TemporaryFile()
    proc = subprocess.Popen([PY, '-X', 'utf8', str(copy / 'engine' / 'main.py')], cwd=copy, env=env, stdout=log,
                            stderr=subprocess.STDOUT)

    def output():
        log.seek(0)
        return log.read().decode('utf-8', 'replace')

    def failed(why):
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(10)
        return False, 'start from source: FAILED: %s\n  engine output:\n%s' % (why, tail(output(), 40))

    try:
        ping, deadline = None, time.time() + 120
        while time.time() < deadline:
            if proc.poll() is not None:
                return failed('the editor stopped by itself (exit %s)' % proc.returncode)
            try:
                st, raw = http('GET', port, '/api/ping', timeout=3)
                ping = json.loads(raw.decode('utf-8'))
                break
            except Exception:
                time.sleep(1)
        if not ping:
            return failed('no answer on port %d within 120 s' % port)
        if ping.get('app') != 'gta6-save-editor' or (version and ping.get('version') != version):
            return failed('/api/ping says %r (expected app gta6-save-editor, version %s)' % (ping, version))
        st, raw = http('GET', port, '/api/state', timeout=10)
        state = json.loads(raw.decode('utf-8'))
        if st != 200 or not isinstance(state, dict):
            return failed('/api/state gave HTTP %s' % st)
        st, page = http('GET', port, '/', timeout=10)
        if st != 200 or b'app.js' not in page or b'<html' not in page.lower():
            return failed('the page (/) gave HTTP %s without the editor page' % st)
        st, raw = http('POST', port, '/api/quit', body={}, timeout=10)
        try:
            proc.wait(30)
        except subprocess.TimeoutExpired:
            return failed('it did not quit within 30 s after /api/quit')
        return True, 'start from source: editor %s (%s) answered on port %d (/api/ping, /api/state, the page) and quit' % (
            ping.get('version'), ping.get('kind'), port)
    except Exception as e:
        return failed(repr(e))
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait(10)
        log.close()
        remove(home)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--smoke', action='store_true', help='also start the editor from source once')
    ap.add_argument('--list', action='store_true', help='print the tests and stop')
    ap.add_argument('--only', nargs='+', metavar='TEST', help='run only these engine tests')
    ap.add_argument('--jobs', type=int, default=4, help='tests at the same time (default 4)')
    ap.add_argument('--timeout', type=int, default=1800, help='seconds per test (default 1800)')
    a = ap.parse_args()
    names = [n[:-3] if n.endswith('.py') else n for n in (a.only or CI_TESTS)]
    if a.list:
        say('\n'.join(names))
        return 0
    say('Astra XO checks in %s' % ROOT)
    say('Python %s (%s)' % (sys.version.split()[0], PY))
    if sys.version_info[:2] != (3, 13):
        say('NOTE: the editor is built with Python 3.13; other versions may give other results.')
    results = []
    for title, fn in (('compile', check_compile), ('page self-test', check_selftest)):
        say('\n== %s' % title)
        ok, text = fn()
        say(text)
        results.append((ok, text.split('\n')[0]))
    say('\n== engine tests (%d, %d at a time)' % (len(names), a.jobs))
    ok, text = check_tests(names, a.jobs, a.timeout)
    say(text)
    results.append((ok, text.split('\n')[0]))
    if a.smoke:
        say('\n== start the editor from source')
        ok, text = check_smoke()
        say(text)
        results.append((ok, text.split('\n')[0]))
    say('\n== result')
    for ok, line in results:
        say('  %s  %s' % ('ok  ' if ok else 'FAIL', line))
    if all(ok for ok, _ in results):
        say('\nALL CHECKS PASSED')
        return 0
    say('\nSOME CHECKS FAILED (see above)')
    return 1


if __name__ == '__main__':
    sys.exit(main())
