#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export CLANG_MODULE_CACHE_PATH="${CLANG_MODULE_CACHE_PATH:-$PWD/.build/module-cache}"
swift tests/run-editor.swift "$PWD/Resources/editor.html" "$PWD/tests/editor-fixture.js"
swift tests/run-editor.swift "$PWD/Resources/editor.html" "$PWD/tests/find.js"
swift tests/run-editor.swift "$PWD/Resources/editor.html" "$PWD/tests/checkbox-hierarchy.js"
swift tests/checkbox-caret.swift "$PWD/Resources/editor.html"
