"""Pull the wrist (Empatica E4) signals and labels out of WESAD's SX.pkl files.

Usage: python3 wesad_extract.py <WESAD.zip> <out_dir> <tmp_dir>

Runs with only numpy (no scipy). Each SX.pkl is unzipped on its own, read with a
restricted unpickler that only allows numpy arrays (pickles from the internet
can run code, so nothing else is allowed), reduced to the wrist signals, and
deleted. Output: one small SX_wrist.npz per subject:
    bvp (64 Hz), eda (4 Hz, uS), temp (4 Hz, C), acc (32 Hz, 3 axes, 1/64 g)
    label_4hz (WESAD label of the 700 Hz chest stream, sampled at 4 Hz)
"""
import io
import os
import pickle
import struct
import sys
import zipfile
import zlib

import numpy as np

ALLOWED = {("numpy.core.multiarray", "_reconstruct"), ("numpy._core.multiarray", "_reconstruct"),
           ("numpy", "ndarray"), ("numpy", "dtype"), ("numpy.core.multiarray", "scalar"),
           ("numpy._core.multiarray", "scalar"), ("_codecs", "encode")}


class SafeUnpickler(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) in ALLOWED:
            return super().find_class(module, name)
        raise pickle.UnpicklingError(f"blocked {module}.{name}")


class InflateStream(io.RawIOBase):
    """Read one deflated zip member straight from its local header.

    Used instead of zipfile because a partly-transferred WESAD.zip can have a
    hole in the middle that shifts zipfile's offsets; the local headers are
    still where the central directory says (or shifted by the hole size).
    """
    def __init__(self, fp, offset, compress_size, method=8):
        fp.seek(offset); h = fp.read(30)
        if h[:4] != b"PK\x03\x04":
            raise ValueError("no local header")
        nl, el = struct.unpack("<HH", h[26:30]); fp.read(nl + el)
        self.fp, self.left, self.buf = fp, compress_size, b""
        self.d = zlib.decompressobj(-15) if method == 8 else None

    def readable(self):
        return True

    def readinto(self, b):
        while len(self.buf) < len(b) and (self.left > 0 or (self.d is not None and self.d.unconsumed_tail)):
            chunk = self.fp.read(min(1 << 20, self.left)) if self.left > 0 else b""
            self.left -= len(chunk)
            if self.left > 0 and not chunk:
                raise IOError("truncated")
            self.buf += self.d.decompress(chunk) if self.d else chunk
        n = min(len(b), len(self.buf)); b[:n] = self.buf[:n]; self.buf = self.buf[n:]
        return n


def main(zip_path, out_dir, tmp_dir):
    os.makedirs(out_dir, exist_ok=True)
    z = zipfile.ZipFile(zip_path)
    # zipfile shifts offsets when the archive is shorter than its directory says
    fp = open(zip_path, "rb"); fp.seek(0, 2); size = fp.tell()
    cd_end = z.start_dir
    infos = sorted((i for i in z.infolist() if i.filename.endswith(".pkl")), key=lambda i: i.filename)
    with open(zip_path, "rb") as f:
        f.seek(-22, 2); eocd = f.read(22)
    stored_cd = struct.unpack("<I", eocd[16:20])[0]
    shift = stored_cd - z.start_dir  # bytes missing from the archive (0 if complete)
    print(len(infos), "pkl files; bytes missing from archive:", shift)
    for info in infos:
        subj = os.path.basename(info.filename)[:-4]
        dst = os.path.join(out_dir, f"{subj}_wrist.npz")
        if os.path.exists(dst):
            print("skip", subj); continue
        data = None
        for off in (info.header_offset, info.header_offset + shift):
            if not 0 <= off < size:
                continue
            try:
                with open(zip_path, "rb") as fz:
                    stream = io.BufferedReader(InflateStream(fz, off, info.compress_size, info.compress_type), 1 << 20)
                    data = SafeUnpickler(stream, encoding="latin1").load()
                break
            except Exception as e:  # noqa: BLE001
                print(subj, "offset", off, "failed:", str(e)[:60])
        if data is None:
            print(subj, "UNREADABLE (damaged in this copy of WESAD.zip)"); continue
        w = data["signal"]["wrist"]; lab = np.asarray(data["label"]).astype(np.int8)
        n4 = len(w["EDA"])
        idx = np.minimum((np.arange(n4) * 700 / 4).astype(np.int64), len(lab) - 1)
        np.savez_compressed(dst, bvp=np.asarray(w["BVP"], np.float32).ravel(),
                            eda=np.asarray(w["EDA"], np.float32).ravel(),
                            temp=np.asarray(w["TEMP"], np.float32).ravel(),
                            acc=np.asarray(w["ACC"], np.float32), label_4hz=lab[idx], subject=subj)
        print(subj, "bvp", len(w["BVP"]), "eda", n4, "labels", dict(zip(*[x.tolist() for x in np.unique(lab[idx], return_counts=True)])), flush=True)
        del data


if __name__ == "__main__":
    main(*sys.argv[1:4])
