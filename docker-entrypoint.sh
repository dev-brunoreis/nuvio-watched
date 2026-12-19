#!/bin/sh
set -e

HTML=/usr/share/nginx/html
KEY="${TMDB_API_KEY:-${IMDB_API_KEY:-}}"

if [ -n "$KEY" ]; then
  escaped=$(printf '%s' "$KEY" | sed 's/\\/\\\\/g; s/"/\\"/g')
  printf 'window.__NUVIO_CONFIG__ = { tmdbApiKey: "%s" };\n' "$escaped" >"$HTML/runtime-config.js"
else
  printf 'window.__NUVIO_CONFIG__ = {};\n' >"$HTML/runtime-config.js"
fi

exec nginx -g 'daemon off;'