"""Repack the published Apache-2.0 Vosk English model in the format required by vosk-browser."""
from pathlib import Path
import gzip
import hashlib
import tarfile
import tempfile
import urllib.request
import zipfile

root = Path(__file__).resolve().parent.parent
out = root / 'public/remaining-media-models/vosk-en-us-0.15.tar.gz'
out.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    original = Path(tmp) / 'model.zip'
    urllib.request.urlretrieve('https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip', original)
    with zipfile.ZipFile(original) as archive:
        entries = sorted((e for e in archive.infolist() if not e.is_dir()), key=lambda e: e.filename)
        digest = hashlib.sha256()
        with gzip.GzipFile(filename=str(out.with_suffix('.partial')), mode='wb', mtime=0) as compressed, tarfile.open(fileobj=compressed,mode='w') as tar:
            # The browser archive reader requires explicit parents for nested files.
            folders = {'model'}
            for entry in entries:
                parts = Path(entry.filename).parts
                if not parts or parts[0] != 'vosk-model-small-en-us-0.15' or '..' in parts:
                    raise ValueError('Unexpected model archive structure')
                for count in range(1, len(parts) - 1):
                    folders.add('model/' + '/'.join(parts[1:count + 1]))
            for name in sorted(folders):
                directory = tarfile.TarInfo(name)
                directory.type = tarfile.DIRTYPE
                directory.mode = 0o755
                tar.addfile(directory)
            for entry in entries:
                parts = Path(entry.filename).parts
                if len(parts) < 2 or parts[0] != 'vosk-model-small-en-us-0.15' or '..' in parts:
                    raise ValueError('Unexpected model archive structure')
                name = 'model/' + '/'.join(parts[1:])
                digest.update(name.encode() + b'\0')
                digest.update(hashlib.sha256(archive.read(entry)).digest())
                info = tarfile.TarInfo(name)
                info.size = entry.file_size
                with archive.open(entry) as data:
                    tar.addfile(info,data)
        if digest.hexdigest() != 'a5a471e7784400607681d0fa3f59dccc427eb650a4fe36636b9ef1de17ea6fa1':
            out.with_suffix('.partial').unlink()
            raise ValueError('The downloaded Vosk model did not match the expected SHA-256 manifest')
        out.with_suffix('.partial').replace(out)
print(out)
cutout = out.parent / 'u2netp.onnx'
with tempfile.TemporaryDirectory() as tmp:
    model = Path(tmp) / 'u2netp.onnx'
    urllib.request.urlretrieve('https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx', model)
    if hashlib.sha256(model.read_bytes()).hexdigest() != '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8':
        raise ValueError('Invalid U2-NetP model checksum')
    partial = cutout.with_suffix('.partial')
    partial.write_bytes(model.read_bytes())
    partial.replace(cutout)
print(cutout)
