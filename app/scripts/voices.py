"""Holt die freien Stimmen (Supertonic 3) und verkleinert sie für die App.

Gewichte werden als 8 Bit je Kanal gespeichert und beim Laden wieder zu 32 Bit.
Gerechnet wird also mit voller Genauigkeit, nur der Download schrumpft von 398 auf rund 100 MB.
Fertige dynamische INT8-Fassungen aus dem Netz liefern auf manchen Prozessoren nur Rauschen.

Aufruf: python3 scripts/voices.py   (braucht: pip install onnx numpy)
"""
import hashlib
import json
import pathlib
import sys
import urllib.request

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

OUT = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'voices'
CACHE = pathlib.Path(__file__).resolve().parent.parent / '.voices-cache'
# Feste Fassung, das Projekt des Herstellers ist seit September 2026 archiviert.
SOURCES = [
    'https://huggingface.co/Supertone/supertonic-3/resolve/{rev}/',
    'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/main/',
]
REVISION = '3cadd1ee6394adea1bd021217a0e650ede09a323'
SHA256 = json.loads('''{
"onnx/duration_predictor.onnx": "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db",
"onnx/text_encoder.onnx": "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff",
"onnx/vector_estimator.onnx": "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c",
"onnx/vocoder.onnx": "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba",
"onnx/tts.json": "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09",
"onnx/unicode_indexer.json": "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f",
"voice_styles/F1.json": "bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2",
"voice_styles/F2.json": "7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6",
"voice_styles/F3.json": "12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab",
"voice_styles/F4.json": "c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b",
"voice_styles/F5.json": "45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d",
"voice_styles/M1.json": "e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b",
"voice_styles/M2.json": "b76cbf62bac707c710cf0ae5aba5e31eea1a6339a9734bfae33ab98499534a50",
"voice_styles/M3.json": "ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b",
"voice_styles/M4.json": "ca8eefad4fcd989c9379032ff3e50738adc547eeb5e221b82593a6d7b3bac303",
"voice_styles/M5.json": "dd22b92740314321f8ae11c5e87f8dd60d060f15dd3a632b5adf77f471f77af2",
"LICENSE": "0d944a9110fed9a9602d60e0423a272903e7bd21ab060490774efc77c2275e9f"
}''')
GRAPHS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder']
VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5']
# Kleine Stücke: Die Vorschau nimmt höchstens 32 MB je Datei, Android lädt sie so in Etappen.
PART = 16 * 1024 * 1024
SMALLEST = 1024


def fetch(name: str) -> bytes:
    path = CACHE / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        for source in SOURCES:
            try:
                with urllib.request.urlopen(source.format(rev=REVISION) + name, timeout=300) as r:
                    path.write_bytes(r.read())
                break
            except OSError as e:
                print(f'{name}: {e}, nächste Quelle', file=sys.stderr)
        else:
            sys.exit(f'{name} ist nirgends erreichbar')
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256[name]:
        path.unlink()
        sys.exit(f'{name}: Prüfsumme stimmt nicht')
    return data


def module(data: bytes) -> bytes:
    """Gültiges WebAssembly-Modul, das nur Daten trägt. Diesen Typ liefern alle Umgebungen aus, „.bin“ nicht."""
    def number(n: int) -> bytes:
        out = bytearray()
        while True:
            n, low = n >> 7, n & 127
            out.append(low | (128 if n else 0))
            if not n:
                return bytes(out)
    section = bytes([7]) + b'weights' + data
    return b'\0asm\1\0\0\0' + b'\0' + number(len(section)) + section


def shrink(data: bytes) -> bytes:
    model = onnx.load_from_string(data)
    graph = model.graph
    axis = {}
    for node in graph.node:
        for i, name in enumerate(node.input):
            # Conv und Gemm: je Ausgangskanal. MatMul: je Spalte. ConvTranspose: Achse 1.
            axis.setdefault(name, 1 if node.op_type == 'ConvTranspose' else -1 if node.op_type == 'MatMul' else 0)
    nodes, keep = [], []
    for init in graph.initializer:
        w = numpy_helper.to_array(init)
        if w.dtype != np.float32 or w.size < SMALLEST:
            keep.append(init)
            continue
        flat = w.ndim < 2
        ax = None if flat else axis.get(init.name, 0) % w.ndim
        peak = np.abs(w).max() if flat else np.abs(w).max(axis=tuple(i for i in range(w.ndim) if i != ax), keepdims=True)
        scale = np.maximum(peak / 127.0, 1e-12).astype(np.float32)
        q = np.clip(np.rint(w / scale), -127, 127).astype(np.int8)
        keep += [
            numpy_helper.from_array(q, init.name + '_q'),
            numpy_helper.from_array(np.float32(scale) if flat else scale.reshape(-1), init.name + '_s'),
        ]
        attrs = {} if flat else {'axis': int(ax)}
        nodes.append(helper.make_node('DequantizeLinear', [init.name + '_q', init.name + '_s'], [init.name], name=init.name + '_dq', **attrs))
    del graph.initializer[:]
    graph.initializer.extend(keep)
    rest = list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes + rest)
    onnx.checker.check_model(model)
    return model.SerializeToString()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('*'):
        old.unlink()
    manifest = {'parts': {}, 'bytes': 0}
    for g in GRAPHS:
        small = shrink(fetch(f'onnx/{g}.onnx'))
        names = []
        for n, at in enumerate(range(0, len(small), PART)):
            names.append(f'{g}.{n}.wasm')
            (OUT / names[-1]).write_bytes(module(small[at:at + PART]))
        manifest['parts'][g] = names
        manifest['bytes'] += len(small)
        print(g, round(len(small) / 1e6, 1), 'MB')
    config = json.loads(fetch('onnx/tts.json'))
    manifest |= {'rate': config['ae']['sample_rate'], 'chunk': config['ae']['base_chunk_size'] * config['ttl']['chunk_compress_factor'],
                 'dim': config['ttl']['latent_dim'] * config['ttl']['chunk_compress_factor']}
    (OUT / 'indexer.json').write_bytes(fetch('onnx/unicode_indexer.json'))
    for v in VOICES:
        (OUT / f'{v}.json').write_bytes(fetch(f'voice_styles/{v}.json'))
    (OUT / 'LICENSE.txt').write_bytes(fetch('LICENSE'))
    (OUT / 'manifest.json').write_text(json.dumps(manifest))
    print('gesamt', round(sum(f.stat().st_size for f in OUT.glob('*')) / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
