#!/usr/bin/env bash
# ==============================================================================
# TraceBench Debian Package (.deb) Builder for Linux
# Supports flags: --version <ver> --arch <arch>
# Example: ./build-deb.sh --version 1.0.0 --arch amd64
# ==============================================================================

set -euo pipefail

VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' "$(dirname "${BASH_SOURCE[0]}")/../../backend/Cargo.toml" | tr -d '\r' | head -1)"
ARCH="amd64"

# Parse CLI arguments
while [[ $# -gt 0 ]]; do
    case "$1" in
        --version)
            VERSION="$2"
            shift 2
            ;;
        --arch)
            ARCH="$2"
            shift 2
            ;;
        -h|--help)
            echo "Usage: $0 [--version <version>] [--arch <amd64|arm64>]"
            exit 0
            ;;
        *)
            echo "Unknown argument: $1"
            echo "Usage: $0 [--version <version>] [--arch <amd64|arm64>]"
            exit 1
            ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
PACKAGE_NAME="tracebench"
# Build on the Linux filesystem: a checkout shared with Windows holds Windows node_modules,
# and dpkg-deb rejects the permissions of a mounted Windows drive.
WORK_DIR="${TRACEBENCH_BUILD_DIR:-$HOME/.cache/tracebench-build}"
SRC_DIR="$WORK_DIR/src"
BUILD_ROOT="$WORK_DIR/${PACKAGE_NAME}_${VERSION}_${ARCH}"
OUTPUT_DIR="$PROJECT_ROOT/dist-installer"

echo "=========================================================="
echo "  Building TraceBench Debian Package (.deb)"
echo "  Version: $VERSION | Architecture: $ARCH"
echo "=========================================================="

# Toolchains installed per user are not always on PATH
for dir in "$HOME/.cargo/bin" "$HOME/.local/node/bin"; do
    if [ -d "$dir" ]; then PATH="$dir:$PATH"; fi
done
export PATH
for tool in cargo node npm dpkg-deb; do
    path="$(command -v "$tool" || true)"
    if [[ -z "$path" || "$path" == /mnt/* ]]; then
        echo "[ERROR] A Linux install of '$tool' is required (see installer/README.md)."
        exit 1
    fi
done

rm -rf "$SRC_DIR" "$BUILD_ROOT"
mkdir -p "$SRC_DIR" "$OUTPUT_DIR"
tar -C "$PROJECT_ROOT" --exclude=node_modules --exclude=target --exclude=dist --exclude=dumps --exclude='*.db*' -cf - backend frontend | tar -C "$SRC_DIR" -xf -

mkdir -p "$BUILD_ROOT/DEBIAN" "$BUILD_ROOT/usr/bin" "$BUILD_ROOT/usr/lib/tracebench" \
    "$BUILD_ROOT/usr/share/applications" "$BUILD_ROOT/usr/share/icons/hicolor/scalable/apps"

# 1. Frontend
echo "[1/4] Building frontend..."
cd "$SRC_DIR/frontend"
npm ci --no-audit --no-fund
npm run build

# 2. Backend
echo "[2/4] Building backend for $ARCH..."
cd "$SRC_DIR/backend"
CARGO_TARGET_DIR="$WORK_DIR/target" cargo build --release

# 3. Package layout
echo "[3/4] Assembling Debian package layout..."
cp "$WORK_DIR/target/release/tracebench_backend" "$BUILD_ROOT/usr/lib/tracebench/"
cp -r "$SRC_DIR/frontend/dist" "$BUILD_ROOT/usr/lib/tracebench/dist"

# The program stores its database and dumps in the working directory
cat << 'EOF' > "$BUILD_ROOT/usr/bin/tracebench"
#!/bin/sh
data="${XDG_DATA_HOME:-$HOME/.local/share}/tracebench"
mkdir -p "$data" && cd "$data" || exit 1
exec /usr/lib/tracebench/tracebench_backend "$@"
EOF

# Desktop Entry
cat << EOF > "$BUILD_ROOT/usr/share/applications/tracebench.desktop"
[Desktop Entry]
Name=TraceBench
Comment=Cross-Platform Process & Benchmark Performance Recorder
Exec=/usr/bin/tracebench
Icon=tracebench
Terminal=false
Type=Application
Categories=Development;System;Profiling;Utility;
Keywords=benchmark;profiler;telemetry;cpu;memory;
EOF

# Icon
cp "$SRC_DIR/frontend/public/favicon.svg" "$BUILD_ROOT/usr/share/icons/hicolor/scalable/apps/tracebench.svg"
chmod -R u=rwX,go=rX "$BUILD_ROOT"
chmod 755 "$BUILD_ROOT/usr/bin/tracebench" "$BUILD_ROOT/usr/lib/tracebench/tracebench_backend"

# Debian control file
INSTALLED_SIZE=$(du -sk "$BUILD_ROOT" | cut -f1)
cat << EOF > "$BUILD_ROOT/DEBIAN/control"
Package: ${PACKAGE_NAME}
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${ARCH}
Depends: libc6
Recommends: xdg-utils
Installed-Size: ${INSTALLED_SIZE}
Maintainer: TraceBench Systems <maintainers@tracebench.org>
Description: Ultra-Low Overhead Process & Benchmark Profiler
 Real-time 100ms multi-process telemetry observer and relative performance
 benchmark recorder with enterprise visual analytics and forensic inspection.
EOF

# 4. Build .deb package using dpkg-deb
echo "[4/4] Packing Debian package..."
dpkg-deb --root-owner-group --build "$BUILD_ROOT" "$OUTPUT_DIR/${PACKAGE_NAME}_${VERSION}_${ARCH}.deb"
echo "[SUCCESS] Debian package created: $OUTPUT_DIR/${PACKAGE_NAME}_${VERSION}_${ARCH}.deb"
