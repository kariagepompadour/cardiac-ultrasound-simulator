#!/usr/bin/env bash
# Runs all regression tests. Source-data tests are skipped if data_src/duke/pm0008 is absent.
set -u; cd "$(dirname "$0")"
python3 -m pytest tests/test_data.py tests/test_thorax.py -q || exit 1
node --test tests/engine.test.mjs tests/structures.test.mjs tests/thorax.test.mjs tests/doppler.test.mjs || exit 1
# Browser E2E needs: python3 app/serve.py (running), playwright + Chrome (see tests/e2e_browser.mjs header)
if [ "${E2E:-0}" = "1" ]; then node tests/e2e_browser.mjs tests/_out || exit 1; fi
