#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

failures=0

fail() {
  echo "SEALED CHECK FAILED: $1" >&2
  failures=$((failures + 1))
}

crate_names() {
  cargo tree "$@" --prefix none --edges normal,build 2>/dev/null | awk '{print $1}' | sort -u
}

core_forbidden="reqwest hyper hyper-util ureq tokio curl curl-sys isahc surf attohttpc mio socket2"
core_crates="$(crate_names -p civ-core -p civ-wasm)"
if [ -z "$core_crates" ]; then
  fail "cargo tree returned nothing for civ-core and civ-wasm"
fi
for name in $core_forbidden; do
  if printf '%s\n' "$core_crates" | grep -qx "$name"; then
    fail "civ-core or civ-wasm depends on $name"
  fi
done

grouped_std_imports() {
  find "$1" -name '*.rs' -exec perl -0777 -ne '
    while (/std::(\x7b(?:[^\x7b\x7d]++|(?1))*\x7d)/g) {
      my $group = $1;
      if ($group =~ /\b(net|fs|process|env)\b/) {
        (my $flat = $group) =~ s/\s+/ /g;
        print "$ARGV: use std::$flat\n";
      }
    }
  ' {} +
}

for source_dir in crates/civ-core/src crates/civ-wasm/src; do
  grouped="$(grouped_std_imports "$source_dir")"
  if [ -n "$grouped" ]; then
    printf '%s\n' "$grouped" >&2
    fail "$source_dir imports std::net, fs, process or env through a grouped use"
  fi
  if grep -rnE 'std::(net|fs|process|env)|TcpStream|UdpSocket|File::open|SystemTime|Instant::now|thread::spawn' "$source_dir" >/dev/null; then
    grep -rnE 'std::(net|fs|process|env)|TcpStream|UdpSocket|File::open|SystemTime|Instant::now|thread::spawn' "$source_dir" >&2
    fail "$source_dir uses I/O, network, clock or threads"
  fi
done

cosmos_float_math='\.(log10|log2|ln|ln_1p|powf|powi|exp|exp2|exp_m1|sqrt|cbrt|sin|cos|tan|atan2|hypot)\('
if grep -rnE "$cosmos_float_math" crates/civ-core/src/cosmos >/dev/null; then
  grep -rnE "$cosmos_float_math" crates/civ-core/src/cosmos >&2
  fail "crates/civ-core/src/cosmos uses float log, power, root or trig calls; use the integer tables in cosmos/energy.rs"
fi

if [ -f crates/civ-server/Cargo.toml ]; then
  server_forbidden="reqwest ureq isahc surf curl curl-sys attohttpc awc hyper-tls hyper-rustls native-tls openssl openssl-sys rustls tokio-rustls tokio-native-tls hickory-resolver trust-dns-resolver"
  server_crates="$(crate_names -p civ-server)"
  if [ -z "$server_crates" ]; then
    fail "cargo tree returned nothing for civ-server"
  fi
  for name in $server_forbidden; do
    if printf '%s\n' "$server_crates" | grep -qx "$name"; then
      fail "civ-server depends on HTTP client crate $name"
    fi
  done
  if cargo tree -p civ-server --edges features --prefix none 2>/dev/null | grep -qE '^hyper-util feature "client'; then
    fail "civ-server enables hyper-util client features"
  fi
  if cargo tree -p civ-server --edges features --prefix none 2>/dev/null | grep -qE '^hyper feature "client"'; then
    fail "civ-server enables hyper client feature"
  fi
  if grep -rnE 'TcpStream::connect|UdpSocket|tokio::net::TcpStream|lookup_host|ToSocketAddrs' crates/civ-server/src >/dev/null; then
    grep -rnE 'TcpStream::connect|UdpSocket|tokio::net::TcpStream|lookup_host|ToSocketAddrs' crates/civ-server/src >&2
    fail "civ-server opens outbound connections"
  fi
else
  echo "civ-server not present; skipped its checks"
fi

if [ -f web/public/civ.wasm ]; then
  imports="$(python3 - web/public/civ.wasm <<'PY'
import sys
data = open(sys.argv[1], "rb").read()
def leb(pos):
    result = shift = 0
    while True:
        byte = data[pos]
        pos += 1
        result |= (byte & 0x7F) << shift
        shift += 7
        if byte < 0x80:
            return result, pos
if data[:4] != b"\0asm":
    print("not-wasm")
    sys.exit(0)
pos = 8
count = 0
while pos < len(data):
    section = data[pos]
    size, pos = leb(pos + 1)
    if section == 2:
        count, _ = leb(pos)
    pos += size
print(count)
PY
)"
  if [ "$imports" != "0" ]; then
    fail "web/public/civ.wasm has imports ($imports)"
  else
    echo "web/public/civ.wasm has zero imports"
  fi
else
  echo "web/public/civ.wasm not built; skipped the import check"
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures sealed-box check(s) failed" >&2
  exit 1
fi
echo "Box sealed: civ-core and civ-wasm have no I/O or network crates; civ-server has no HTTP client and makes no outbound calls"
