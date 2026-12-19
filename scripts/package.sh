#!/bin/sh
# Builds plugin.tar.gz with the single top-level folder Home Screens expects.
set -eu
ID=opentodo-tasks
rm -rf pkg plugin.tar.gz
mkdir -p "pkg/$ID/dist"
cp manifest.json "pkg/$ID/"
cp -r translations "pkg/$ID/"
cp dist/bundle.js dist/bundle.js.map "pkg/$ID/dist/"
tar -czf plugin.tar.gz -C pkg "$ID"
rm -rf pkg
if command -v sha256sum >/dev/null 2>&1; then sha256sum plugin.tar.gz; else shasum -a 256 plugin.tar.gz; fi
