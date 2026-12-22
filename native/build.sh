#!/bin/sh
set -eu
if [ "${1:-}" = test ]; then
  out=$(mktemp -d)
  trap 'rm -f "$out/filter-test"; rmdir "$out"' EXIT
  xcrun clang++ -std=c++17 native/input-filter.test.cc -o "$out/filter-test"
  "$out/filter-test"
  echo 'Native input filter tests passed'
else
  headers=$(node -p "require('path').resolve(process.execPath, '../../include/node')")
  xcrun clang++ -std=c++17 -O2 -bundle -undefined dynamic_lookup -I"$headers" \
    -framework ApplicationServices -framework CoreFoundation \
    native/input-lock.cc -o native/input-lock.node
fi
