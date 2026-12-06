#!/usr/bin/env python3
"""Upload bounded SSH commands without forwarding stdin; verify remote integrity."""
import base64
import hashlib
import os
from pathlib import Path
import shlex
import subprocess
import sys

local_file, remote_file, *ssh_command = sys.argv[1:]
if not ssh_command:
    raise SystemExit('Supply the SSH command after the local and remote paths')
data = Path(local_file).read_bytes()
# Keep the encoded command comfortably below 8 KiB, including its shell wrapper.
# PULSE_UPLOAD_CHUNK (bytes, 256-4096) shrinks pieces for networks that drop larger packets.
size = min(4096, max(256, int(os.environ.get('PULSE_UPLOAD_CHUNK', '4096'))))
chunks = [data[i:i + size] for i in range(0, len(data), size)] or [b'']
for index, chunk in enumerate(chunks):
    encoded = base64.b64encode(chunk).decode('ascii')
    redirect = '>' if index == 0 else '>>'
    command = f"printf '%s' {shlex.quote(encoded)} | base64 -d {redirect} {shlex.quote(remote_file)}"
    result = subprocess.run([*ssh_command, command], stdin=subprocess.DEVNULL, capture_output=True)
    if result.returncode:
        detail = result.stderr.decode(errors='replace').strip()[:500]
        print(f'Upload failed: {Path(local_file).name}, chunk {index + 1}/{len(chunks)}, SSH exit {result.returncode}. {detail}', file=sys.stderr)
        raise SystemExit(1)
result = subprocess.run([*ssh_command, f'sha256sum -- {shlex.quote(remote_file)}'], stdin=subprocess.DEVNULL, capture_output=True)
expected = hashlib.sha256(data).hexdigest().encode()
if result.returncode or result.stdout.split()[:1] != [expected]:
    print(f'Upload integrity check failed: {Path(local_file).name}; deployment must not continue.', file=sys.stderr)
    raise SystemExit(1)
print(f'Uploaded and verified {Path(local_file).name} ({len(data)} bytes)')
