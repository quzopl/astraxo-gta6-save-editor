"""Xbox (GDK) GTA VI story saves, as the VODKA emulator keeps them: blob 0 (ASAV) <-> the JSAV file the editor edits.

A story slot is a folder SARCnnnn~<hash>\\v<N>\\ with blob 0 (the save), blob 1 (its 0x128-byte "Save Game Header") and
manifest. Measured on a v1.0.2.1 game (2026-12-14), checked against every story save of the test PC:

  blob 0: ASAV header (0x170 bytes) | ciphertext of (LZ4 block of the JSAV + PKCS#7 padding to 16) | 32-byte MAC
    +0x04 2 (version)  +0x08 1 (story)  +0x0C 3  +0x10 0x180 (flags: packed + encrypted)
    +0x18 0x170 + LZ4 size   +0x1C 0x170 + JSAV size   +0x20 u64 save time (UTC)   +0x28 title, UTF-16, 0x100 bytes
    +0x128 slot name   +0x158 float %   +0x160 header sum: joaat over the header with this field 0, seed 0x4bf672ed,
    signed chars (the game's 0x28d0410)   +0x168 u64 file size
    The MAC covers everything before it.
  blob 1: +0x04 size of blob 0, +0x08 joaat(blob 0), +0x0C joaat chained over its own fields (the game's 0x28d1930),
    +0x1C / +0x20 the same two sizes as ASAV +0x18 / +0x1C.

The cipher (CTR mode on a white-box AES-like block cipher) and the MAC are the game's own code with key tables built into
the game's executable. Nothing of them is copied here: this module maps the player's own game_scarlett_master.exe into
this process and calls those functions (Windows x64 only). That is native code, so the engine runs this file as a helper
process (python xbox_crypt.py unpack|pack ...): a crash ends the helper, never the editor.
"""
import ctypes, json, struct, sys

HDR = 0x170
MAC_SIZE = 32
# The game's functions and tables (RVAs in game_scarlett_master.exe v1.0.2.1). check() refuses any other build.
RVA = {
    'selftest': 0x5643e40,          # the crypto library's own self-test, 0x3f1ba1a4 when fine
    'ctr_init': 0x5644bd0,          # (key tables, iv, 16, &ctx)
    'ctr_run': 0x5644da0,           # (ctx, in, n, out)
    'mac_init': 0x5603f60,          # (key, &ctx)
    'mac_add': 0x5604100,           # (ctx, data, n)
    'mac_end': 0x5604180,           # (ctx, out32)
    'key_table': 0x66e5900,         # {u64 id, ptr, len} x 24; the save cipher is id 0xc3 << 32 | 2 << 24
    'ctr_iv': 0x62fda90,            # the 16 bytes the save cipher wrapper (0x28d42f0) passes
    'mac_key': 0x66fd190,           # 0x17a bytes, registry id 0x400000000 (sign)
}
SAVE_KEY_ID, SAVE_KEY_LEN, SAVE_KEY_MAGIC = 0xc302000000, 4340, 0x3ff44bfb
MAC_KEY_LEN = 0x17a
CRYPT_OK, MAC_OK = 0x3f1ba1a4, 0x21a4eec3
# the game's allocator (malloc-like, size in rcx) and free: the copy in this process uses the C runtime's malloc and never frees
ALLOCS, FREES = (0x90830, 0x4d9c160, 0x4f97130), (0x4d9c130,)


class FormatError(ValueError):
    pass


def joaat_s(b, h=0):
    """The game's joaat (0x4dd1900): seeded, over signed chars, with the final mix."""
    for c in b:
        c = c - 256 if c >= 128 else c
        h = (h + c) & 0xffffffff; h = (h + (h << 10)) & 0xffffffff; h ^= h >> 6
    h = (h + (h << 3)) & 0xffffffff; h ^= h >> 11
    return (h + (h << 15)) & 0xffffffff


def header_sum(b):
    h = bytearray(b[:HDR]); h[0x160:0x164] = bytes(4)
    return joaat_s(h, 0x4bf672ed)


def header_info(b):
    """The Load menu's details from blob 0's header (readable without the game)."""
    if len(b) < HDR or b[:4] != b'ASAV':
        raise FormatError('not_asav')
    ver, kind, mode, flags = struct.unpack_from('<4I', b, 4)
    return {'version': ver, 'kind': kind, 'mode': mode, 'flags': flags, 'time': struct.unpack_from('<Q', b, 0x20)[0],
            'title': b[0x28:0x128].decode('utf-16-le', 'replace').split('\0', 1)[0].strip(),
            'slot': b[0x128:0x160].split(b'\0', 1)[0].decode('ascii', 'replace'),
            'percent': round(struct.unpack_from('<f', b, 0x158)[0], 2), 'story': (ver, kind, mode, flags) == (2, 1, 3, 0x180)}


# ---- LZ4 block format (no frame, no size prefix): what the game's LZ4_decompress_safe (0x2220a50) reads ----

def lz4_decompress(src, size):
    out, i, n = bytearray(), 0, len(src)
    while i < n:
        t = src[i]; i += 1
        ll = t >> 4
        if ll == 15:
            while True:
                x = src[i]; i += 1; ll += x
                if x != 255:
                    break
        out += src[i:i + ll]; i += ll
        if i >= n:
            break
        off = src[i] | src[i + 1] << 8; i += 2
        if not 0 < off <= len(out):
            raise FormatError('lz4')
        ml = (t & 15) + 4
        if ml == 19:
            while True:
                x = src[i]; i += 1; ml += x
                if x != 255:
                    break
        s = len(out) - off
        if off >= ml:
            out += out[s:s + ml]
        else:
            for k in range(ml):
                out.append(out[s + k])
        if len(out) > size:
            raise FormatError('lz4')
    if len(out) != size:
        raise FormatError('lz4')
    return bytes(out)


def _lz4_len(out, n):
    while n >= 255:
        out.append(255); n -= 255
    out.append(n)


def lz4_compress(src):
    """A plain greedy LZ4 block: any valid block is accepted by the game (it only needs it to decode within the slot)."""
    n, out, table, anchor, i = len(src), bytearray(), {}, 0, 0
    limit = n - 12                              # MFLIMIT: the last match starts 12 bytes before the end at the latest
    while i < limit:
        key = src[i:i + 4]
        ref = table.get(key)
        table[key] = i
        if ref is None or i - ref > 0xffff:
            i += 1
            continue
        m = 4                                   # extend the match, in blocks, never into the last 5 bytes
        end = n - 5
        while i + m < end:
            step = min(64, end - i - m)
            if src[ref + m:ref + m + step] == src[i + m:i + m + step]:
                m += step
                continue
            while i + m < end and src[ref + m] == src[i + m]:
                m += 1
            break
        lit = i - anchor
        tok = len(out); out.append(0)
        out[tok] = (min(lit, 15) << 4) | min(m - 4, 15)
        if lit >= 15:
            _lz4_len(out, lit - 15)
        out += src[anchor:i]
        out += struct.pack('<H', i - ref)
        if m - 4 >= 15:
            _lz4_len(out, m - 19)
        for k in range(i + 1, min(i + m, limit), 7):   # a few positions inside the match for later matches
            table[src[k:k + 4]] = k
        i += m
        anchor = i
    lit = n - anchor
    out.append(min(lit, 15) << 4)
    if lit >= 15:
        _lz4_len(out, lit - 15)
    out += src[anchor:]
    return bytes(out)


# ---- the player's game executable, mapped into this process ----

class Game:
    def __init__(self, exe):
        if sys.platform != 'win32' or struct.calcsize('P') != 8:
            raise OSError('Xbox saves need 64-bit Windows')
        raw = open(exe, 'rb').read()
        pe = struct.unpack_from('<I', raw, 0x3c)[0]
        if raw[:2] != b'MZ' or raw[pe:pe + 4] != b'PE\0\0':
            raise FormatError('not_exe')
        nsec, optsz = struct.unpack_from('<H', raw, pe + 6)[0], struct.unpack_from('<H', raw, pe + 20)[0]
        opt = pe + 24
        if struct.unpack_from('<H', raw, opt)[0] != 0x20b:
            raise FormatError('not_exe')
        pref, size = struct.unpack_from('<Q', raw, opt + 24)[0], struct.unpack_from('<I', raw, opt + 56)[0]
        dirs = [struct.unpack_from('<II', raw, opt + 112 + 8 * i) for i in range(16)]
        secs = [struct.unpack_from('<IIII', raw, opt + optsz + 40 * i + 8) for i in range(nsec)]   # vsize, va, rawsize, rawptr
        k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        k32.VirtualAlloc.restype = ctypes.c_void_p
        k32.VirtualAlloc.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_uint32]
        k32.LoadLibraryA.restype = ctypes.c_void_p
        k32.LoadLibraryA.argtypes = [ctypes.c_char_p]
        k32.GetProcAddress.restype = ctypes.c_void_p
        k32.GetProcAddress.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
        base = k32.VirtualAlloc(pref, size, 0x3000, 0x40) or k32.VirtualAlloc(None, size, 0x3000, 0x40)
        if not base:
            raise OSError('no memory for the game image (%d)' % ctypes.get_last_error())
        self.base, self.size = base, size
        ctypes.memmove(base, raw, 0x1000)
        for vsize, va, rsize, rptr in secs:
            n = min(rsize, vsize or rsize)
            ctypes.memmove(base + va, raw[rptr:rptr + n], n)
        rva_off = {}
        if base != pref:                        # base relocations (IMAGE_REL_BASED_DIR64)
            d, (at, total) = base - pref, dirs[5]
            end = at + total
            while at < end:
                page, bsize = struct.unpack_from('<II', ctypes.string_at(base + at, 8))
                if bsize < 8:
                    break
                for e in struct.unpack_from('<%dH' % ((bsize - 8) // 2), ctypes.string_at(base + at + 8, bsize - 8)):
                    if e >> 12 == 10:
                        v = ctypes.c_uint64.from_address(base + page + (e & 0xfff))
                        v.value = (v.value + d) & 0xffffffffffffffff
                at += bsize
        # Imports: the functions used here only need the C runtime (memcpy and alike). Every import the host has is linked;
        # the Xbox-only ones point at a trap (ud2), never reached by the save code.
        traps = k32.VirtualAlloc(None, 0x10000, 0x3000, 0x40)
        ntrap, at = 0, dirs[1][0]
        while True:
            oft, _, _, name, ft = struct.unpack_from('<5I', ctypes.string_at(base + at, 20))
            if not name:
                break
            h = k32.LoadLibraryA(ctypes.string_at(base + name))
            th, slot = oft or ft, ft
            while True:
                v = ctypes.c_uint64.from_address(base + th).value
                if not v:
                    break
                a = None
                if h and not v >> 63:
                    a = k32.GetProcAddress(h, ctypes.string_at(base + (v & 0x7fffffff) + 2))
                if not a:
                    a = traps + 8 * (ntrap % 0x1000); ntrap += 1
                    ctypes.memmove(a, b'\x0f\x0b' + b'\xcc' * 6, 8)
                ctypes.c_uint64.from_address(base + slot).value = a
                th += 8; slot += 8
            at += 20
        mal = ctypes.cast(ctypes.CDLL('ucrtbase').malloc, ctypes.c_void_p).value
        for f in ALLOCS:
            ctypes.memmove(base + f, b'\xff\x25\0\0\0\0' + struct.pack('<Q', mal), 14)     # jmp [rip]: malloc
        for f in FREES:
            ctypes.memmove(base + f, b'\x31\xc0\xc3', 3)                               # xor eax, eax; ret
        self.check()

    def _fn(self, name, nargs):
        return ctypes.CFUNCTYPE(ctypes.c_uint32, *([ctypes.c_void_p] * nargs))(self.base + RVA[name])

    def _bytes(self, rva, n):
        return ctypes.string_at(self.base + rva, n)

    def check(self):
        """Refuse a game build whose tables are not where this file expects them (anything but v1.0.2.1 so far)."""
        # The tables hold pointers, already moved by the base relocations when the image could not sit at its own base
        # (that base is taken now and then, depending on the process' address layout): their RVA is pointer - base.
        k, p, n = struct.unpack_from('<QQQ', self._bytes(RVA['key_table'] + 24 * 22, 24))
        ok = k == SAVE_KEY_ID and n == SAVE_KEY_LEN and 0 < p - self.base < self.size - n
        key = ctypes.string_at(p, n) if ok else b''
        mid, mptr, mlen = struct.unpack_from('<QQQ', self._bytes(RVA['mac_key'] - 0x30, 24))     # the registry's table
        if (len(key) != SAVE_KEY_LEN or struct.unpack_from('<I', key)[0] != SAVE_KEY_MAGIC
                or (mid, mptr - self.base, mlen) != (0x400000000, RVA['mac_key'], MAC_KEY_LEN)):
            raise FormatError('game_version')
        if self._fn('selftest', 0)() != CRYPT_OK:
            raise FormatError('game_selftest')
        self.key = key

    def ctr(self, data):
        """The save cipher. CTR mode: the same call encrypts and decrypts."""
        kb, iv, ctx = ctypes.create_string_buffer(self.key), ctypes.create_string_buffer(self._bytes(RVA['ctr_iv'], 16)), ctypes.c_void_p()
        if self._fn('ctr_init', 4)(kb, iv, 16, ctypes.byref(ctx)) != CRYPT_OK:
            raise FormatError('cipher')
        src, dst = ctypes.create_string_buffer(bytes(data), len(data)), ctypes.create_string_buffer(len(data))
        if self._fn('ctr_run', 4)(ctx, src, len(data), dst) != CRYPT_OK:
            raise FormatError('cipher')
        return dst.raw[:len(data)]

    def mac(self, data):
        kb, ctx = ctypes.create_string_buffer(self._bytes(RVA['mac_key'], MAC_KEY_LEN)), ctypes.c_void_p()
        src, out = ctypes.create_string_buffer(bytes(data), len(data)), ctypes.create_string_buffer(64)
        if (self._fn('mac_init', 2)(kb, ctypes.byref(ctx)) != MAC_OK or self._fn('mac_add', 3)(ctx, src, len(data)) != MAC_OK
                or self._fn('mac_end', 2)(ctx, out) != MAC_OK):
            raise FormatError('mac')
        return out.raw[:MAC_SIZE]

    def unpack(self, b0):
        """Blob 0 -> the JSAV file. Checks the header sum, the MAC, the padding and the sizes."""
        if not header_info(b0)['story']:
            raise FormatError('not_story')
        if struct.unpack_from('<I', b0, 0x160)[0] != header_sum(b0):
            raise FormatError('header_sum')
        if struct.unpack_from('<Q', b0, 0x168)[0] != len(b0) or (len(b0) - HDR - MAC_SIZE) % 16:
            raise FormatError('size')
        if self.mac(b0[:-MAC_SIZE]) != b0[-MAC_SIZE:]:
            raise FormatError('mac')
        csz, usz = (x - HDR for x in struct.unpack_from('<II', b0, 0x18))
        p = self.ctr(b0[HDR:-MAC_SIZE])
        pad = p[-1]
        if not 1 <= pad <= 16 or p[-pad:] != bytes([pad]) * pad or len(p) - pad != csz:
            raise FormatError('padding')
        j = lz4_decompress(p[:csz], usz)
        if j[:4] != b'JSAV':
            raise FormatError('not_jsav')
        return j

    def pack(self, jsav, old0, old1):
        """The JSAV file + the slot's blobs now -> (blob 0, blob 1). The title, slot name, time and % stay as they were,
        so the game's Load menu lists the edited save as before. Read back (unpack) before it is written anywhere."""
        if jsav[:4] != b'JSAV' or not header_info(old0)['story'] or len(old1) != 0x128:
            raise FormatError('pack_input')
        c = lz4_compress(jsav)
        pad = 16 - (len(c) & 15)
        h = bytearray(old0[:HDR])
        struct.pack_into('<II', h, 0x18, HDR + len(c), HDR + len(jsav))
        struct.pack_into('<Q', h, 0x168, HDR + len(c) + pad + MAC_SIZE)
        struct.pack_into('<I', h, 0x160, header_sum(h))
        body = bytes(h) + self.ctr(c + bytes([pad]) * pad)
        b0 = body + self.mac(body)
        b1 = bytearray(old1)
        struct.pack_into('<I', b1, 4, len(b0))
        struct.pack_into('<I', b1, 8, joaat_s(b0))
        struct.pack_into('<II', b1, 0x1c, HDR + len(c), HDR + len(jsav))
        s = joaat_s(b1[0x24:0x124], joaat_s(b1[0x10:0x18]))
        for o in (0x18, 0x1c, 0x20, 0x8):
            s = joaat_s(b1[o:o + 4], s)
        struct.pack_into('<I', b1, 0xc, s)
        if self.unpack(bytes(b0)) != jsav:
            raise FormatError('read_back')
        return bytes(b0), bytes(b1)


def main(argv):
    """python xbox_crypt.py unpack EXE BLOB0 OUT_JSAV
       python xbox_crypt.py pack   EXE JSAV OLD0 OLD1 OUT0 OUT1
       python xbox_crypt.py check  EXE      (the game build is the one this file knows: Game() checks it)
    One JSON line on stdout: {"ok": true, ...} or {"ok": false, "error": code}."""
    try:
        cmd, exe = argv[1], argv[2]
        g = Game(exe)
        if cmd == 'check' and len(argv) == 3:
            out = {'ok': True}
        elif cmd == 'unpack' and len(argv) == 5:
            j = g.unpack(open(argv[3], 'rb').read())
            open(argv[4], 'wb').write(j)
            out = {'ok': True, 'size': len(j)}
        elif cmd == 'pack' and len(argv) == 8:
            b0, b1 = g.pack(open(argv[3], 'rb').read(), open(argv[4], 'rb').read(), open(argv[5], 'rb').read())
            open(argv[6], 'wb').write(b0)
            open(argv[7], 'wb').write(b1)
            out = {'ok': True, 'size': len(b0)}
        else:
            out = {'ok': False, 'error': 'usage'}
    except FormatError as e:
        out = {'ok': False, 'error': str(e)}
    except (OSError, IndexError, struct.error) as e:
        out = {'ok': False, 'error': 'failed', 'detail': '%s: %s' % (type(e).__name__, e)}
    print(json.dumps(out))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
