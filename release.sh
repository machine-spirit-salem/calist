#!/bin/sh
# Raises the version number everywhere, so all devices pick up the change.
set -e
cd "$(dirname "$0")"
old=$(sed 's/[^0-9]//g' version.json)
new=$((old + 1))
sed -i "s/?v=$old/?v=$new/g" index.html app.js
sed -i "s/VERSION = $old;/VERSION = $new;/" update.js
echo "{ \"version\": $new }" > version.json
echo "Version $new"
