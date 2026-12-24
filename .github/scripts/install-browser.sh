#!/usr/bin/env bash
# Installs a Playwright browser and its Ubuntu packages on a GitHub runner: install-browser.sh <browser>
# With CACHE_HIT=true the browser itself is already there and only the packages are missing.
set -euo pipefail

browser="$1"
playwright=node_modules/.bin/playwright

# The runner's nearest Ubuntu mirror sometimes slows down to about 100 kB/s, which apt does not treat as an error. The
# packages normally take about 25 seconds.
first_attempt_seconds=180

# As root, so that `timeout` may also end apt-get.
install_packages() { sudo env "PATH=$PATH" "$@" "$playwright" install-deps "$browser"; }

if ! install_packages timeout --kill-after=10 "$first_attempt_seconds"; then
  echo "::warning::The Ubuntu packages for $browser were not installed in the first attempt; trying another mirror."
  # apt-get runs dpkg in a session of its own, which `timeout` does not reach and which holds the package lock.
  for _ in {1..30}; do pgrep -x 'apt-get|dpkg' > /dev/null || break; sleep 1; done
  if sudo pkill -KILL -x 'apt-get|dpkg'; then sleep 1; fi
  # The nearest mirror depends on the runner, for example azure.archive.ubuntu.com or us-east-1.ec2.archive.ubuntu.com.
  { grep -rlE '//[a-z0-9.-]+\.archive\.ubuntu\.com' /etc/apt || true; } |
    xargs -r sudo sed -Ei 's#//[a-z0-9.-]+\.archive\.ubuntu\.com#//archive.ubuntu.com#g'
  # If the repair fails, the second attempt says why.
  sudo dpkg --configure -a || true
  sudo apt-get install --fix-broken -y || true
  # Packages the first attempt downloaded completely are not fetched again.
  install_packages
fi

if [ "${CACHE_HIT:-}" != true ]; then "$playwright" install "$browser"; fi
