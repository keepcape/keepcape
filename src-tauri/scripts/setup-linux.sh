#!/usr/bin/env bash
# Debian/Ubuntu packages required to compile and bundle this Tauri 2 shell.
# Rust is installed per-user; system libraries need sudo.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "This script only runs on Linux." >&2
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "apt-get was not found. Install the Tauri 2 Linux packages for this distro, then re-run." >&2
  exit 1
fi

if [[ "${EUID}" -eq 0 ]]; then
  as_root=()
else
  as_root=(sudo)
fi

# aarch64 AppImage is cross-compiled from x64. The arm64 dev packages and
# qemu-user-static let pkg-config and linuxdeploy run for that target.
# archive.ubuntu.com often has no arm64 index, so foreign packages come from
# ports.ubuntu.com and the host mirror stays amd64-only. This must happen
# before apt-get update once arm64 is a foreign architecture.
"${as_root[@]}" dpkg --add-architecture arm64
codename="$(. /etc/os-release && printf '%s' "${VERSION_CODENAME:-}")"
if [[ -z "${codename}" ]]; then
  echo "Could not determine the Ubuntu suite for arm64 packages." >&2
  exit 1
fi
host_sources="/etc/apt/sources.list.d/ubuntu.sources"
if [[ -f "${host_sources}" ]] && ! grep -q '^Architectures:' "${host_sources}"; then
  "${as_root[@]}" sed -i '/^Types: deb$/a Architectures: amd64' "${host_sources}"
fi
ports_sources="/etc/apt/sources.list.d/ubuntu-ports-arm64.sources"
if [[ ! -f "${ports_sources}" ]]; then
  "${as_root[@]}" tee "${ports_sources}" >/dev/null <<EOF
Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports
Suites: ${codename} ${codename}-updates ${codename}-backports
Components: main universe restricted multiverse
Architectures: arm64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg

Types: deb
URIs: http://ports.ubuntu.com/ubuntu-ports
Suites: ${codename}-security
Components: main universe restricted multiverse
Architectures: arm64
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
fi

"${as_root[@]}" apt-get update
"${as_root[@]}" apt-get install -y \
  build-essential \
  pkg-config \
  curl \
  wget \
  file \
  libssl-dev \
  libdbus-1-dev \
  libgtk-3-dev \
  libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libxdo-dev \
  patchelf \
  rpm

# Some -dev packages ship the same /usr/share/gir-1.0 file for every
# architecture, and the arm64 copy is not byte-identical. The libraries
# themselves stay under /usr/lib/aarch64-linux-gnu.
"${as_root[@]}" apt-get install -y -o Dpkg::Options::=--force-overwrite \
  gcc-aarch64-linux-gnu \
  g++-aarch64-linux-gnu \
  libc6-dev-arm64-cross \
  qemu-user-static \
  libwebkit2gtk-4.1-dev:arm64 \
  libgtk-3-dev:arm64 \
  libayatana-appindicator3-dev:arm64 \
  librsvg2-dev:arm64 \
  libxdo-dev:arm64 \
  libdbus-1-dev:arm64 \
  libssl-dev:arm64

# The arm64 -dev packages replace a few host -dev packages that share files
# under /usr/share. Put the host copies back so x64 builds still find them.
"${as_root[@]}" apt-get install -y -o Dpkg::Options::=--force-overwrite \
  libwebkit2gtk-4.1-dev:amd64 \
  libgtk-3-dev:amd64 \
  libayatana-appindicator3-dev:amd64 \
  librsvg2-dev:amd64 \
  libxdo-dev:amd64 \
  libdbus-1-dev:amd64 \
  libssl-dev:amd64

# Those three -dev packages cannot stay installed for both architectures.
# Keep the host packages registered with dpkg, and copy only the aarch64
# library directory from the arm64 packages so cross builds can still link.
arm64_extract="$(mktemp -d)"
(
  cd "${arm64_extract}"
  apt-get download \
    libwebkit2gtk-4.1-dev:arm64 \
    libayatana-appindicator3-dev:arm64 \
    libayatana-appindicator3-1:arm64 \
    libayatana-indicator3-dev:arm64 \
    libayatana-indicator3-7:arm64 \
    libayatana-ido3-dev:arm64 \
    libayatana-ido3-0.4-0:arm64 \
    libxdo-dev:arm64 \
    libxdo3:arm64
  mkdir -p root
  for deb in ./*.deb; do
    dpkg-deb -x "${deb}" root
  done
)
"${as_root[@]}" cp -a "${arm64_extract}/root/usr/lib/aarch64-linux-gnu/." /usr/lib/aarch64-linux-gnu/
rm -rf "${arm64_extract}"

# WSL does not start systemd-binfmt, so register qemu-aarch64 directly.
# linuxdeploy's aarch64 AppImage has to run on this x64 host.
binfmt_conf="/usr/lib/binfmt.d/qemu-aarch64.conf"
if [[ -f "${binfmt_conf}" && -e /proc/sys/fs/binfmt_misc/register && ! -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ]]; then
  "${as_root[@]}" bash -c 'cat /usr/lib/binfmt.d/qemu-aarch64.conf > /proc/sys/fs/binfmt_misc/register'
fi

if [[ "${EUID}" -eq 0 ]]; then
  echo "System packages are installed. Rust targets stay on the user account."
  echo "As your user, run: rustup target add aarch64-unknown-linux-gnu"
  exit 0
fi

if ! command -v rustup >/dev/null 2>&1 && [[ ! -x "${HOME}/.cargo/bin/rustup" ]]; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable
fi

if [[ -f "${HOME}/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "${HOME}/.cargo/env"
fi

rustup toolchain install stable
rustup default stable
rustup target add aarch64-unknown-linux-gnu

echo "Linux Tauri prerequisites are installed."
rustc --version
cargo --version
