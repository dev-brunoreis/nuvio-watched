#!/bin/sh
set -e

HTML=/usr/share/nginx/html
KEY="${TMDB_API_KEY:-${IMDB_API_KEY:-}}"
GEMINI_KEY="${GEMINI_API_KEY:-}"
GEMINI_MODEL="${GEMINI_MODEL:-gemini-2.0-flash-lite}"
HF_API_KEY="${HF_API_KEY:-${HUGGINGFACE_API_KEY:-}}"
HF_MODEL="${HF_MODEL:-Qwen/Qwen2.5-7B-Instruct}"
SUGGEST_PROVIDER="${SUGGEST_PROVIDER:-auto}"
BUILD=$(cat /etc/nuvio-build-id 2>/dev/null | tr -d '\n' || echo "")
case "$BUILD" in
  ""|dev|unknown) BUILD_SHORT=$(date -u +%Y%m%d%H%M%S) ;;
  *) BUILD_SHORT=$(printf '%s' "$BUILD" | cut -c1-12) ;;
esac

sed -i "s/__ASSET_V__/${BUILD_SHORT}/g" "$HTML/index.html"

build_esc=$(printf '%s' "$BUILD_SHORT" | sed 's/\\/\\\\/g; s/"/\\"/g')
parts=""
if [ -n "$KEY" ]; then
  escaped=$(printf '%s' "$KEY" | sed 's/\\/\\\\/g; s/"/\\"/g')
  parts="tmdbApiKey: \"${escaped}\""
fi
if [ -n "$GEMINI_KEY" ]; then
  gesc=$(printf '%s' "$GEMINI_KEY" | sed 's/\\/\\\\/g; s/"/\\"/g')
  if [ -n "$parts" ]; then parts="${parts}, "; fi
  parts="${parts}geminiApiKey: \"${gesc}\""
fi
model_esc=$(printf '%s' "$GEMINI_MODEL" | sed 's/\\/\\\\/g; s/"/\\"/g')
if [ -n "$parts" ]; then parts="${parts}, "; fi
parts="${parts}geminiModel: \"${model_esc}\""
if [ -n "$HF_API_KEY" ]; then
  hfesc=$(printf '%s' "$HF_API_KEY" | sed 's/\\/\\\\/g; s/"/\\"/g')
  if [ -n "$parts" ]; then parts="${parts}, "; fi
  parts="${parts}hfApiKey: \"${hfesc}\""
fi
hf_model_esc=$(printf '%s' "$HF_MODEL" | sed 's/\\/\\\\/g; s/"/\\"/g')
if [ -n "$parts" ]; then parts="${parts}, "; fi
parts="${parts}hfModel: \"${hf_model_esc}\""
prov_esc=$(printf '%s' "$SUGGEST_PROVIDER" | sed 's/\\/\\\\/g; s/"/\\"/g')
if [ -n "$parts" ]; then parts="${parts}, "; fi
parts="${parts}suggestProvider: \"${prov_esc}\""
if [ -n "$parts" ]; then
  printf 'window.__NUVIO_CONFIG__ = { %s, build: "%s" };\n' "$parts" "$build_esc" >"$HTML/runtime-config.js"
else
  printf 'window.__NUVIO_CONFIG__ = { build: "%s" };\n' "$build_esc" >"$HTML/runtime-config.js"
fi

exec nginx -g 'daemon off;'