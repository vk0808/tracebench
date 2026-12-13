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
BUILD_ROOT="$PROJECT_ROOT/dist-installer/deb-build/${PACKAGE_NAME}_${VERSION}_${ARCH}"
OUTPUT_DIR="$PROJECT_ROOT/dist-installer"

echo "=========================================================="
echo "  Building TraceBench Debian Package (.deb)"
echo "  Version: $VERSION | Architecture: $ARCH"
echo "=========================================================="

mkdir -p "$OUTPUT_DIR"
rm -rf "$BUILD_ROOT"
mkdir -p "$BUILD_ROOT/DEBIAN"
mkdir -p "$BUILD_ROOT/usr/bin"
mkdir -p "$BUILD_ROOT/usr/lib/tracebench"
mkdir -p "$BUILD_ROOT/usr/share/applications"
mkdir -p "$BUILD_ROOT/usr/share/icons/hicolor/scalable/apps"

# Ensure cargo and node are in PATH if installed in user profile
if ! command -v cargo >/dev/null 2>&1 && [ -f "$HOME/.cargo/bin/cargo" ]; then
    export PATH="$HOME/.cargo/bin:$PATH"
fi

# 1. Build frontend assets if not already built
echo "[1/4] Ensuring frontend assets are compiled..."
cd "$PROJECT_ROOT/frontend"
npm run build

# 2. Build or verify backend binary
echo "[2/4] Ensuring Rust backend is compiled for $ARCH..."
cd "$PROJECT_ROOT/backend"
cargo build --release

# 3. Copy application files to build directory
echo "[3/4] Assembling Debian package layout..."
cp "$PROJECT_ROOT/backend/target/release/tracebench_backend" "$BUILD_ROOT/usr/lib/tracebench/"
chmod 755 "$BUILD_ROOT/usr/lib/tracebench/tracebench_backend"

cp -r "$PROJECT_ROOT/frontend/dist" "$BUILD_ROOT/usr/lib/tracebench/dist"

# Launcher wrapper in /usr/bin/tracebench
cat << 'EOF' > "$BUILD_ROOT/usr/bin/tracebench"
#!/bin/bash
exec /usr/lib/tracebench/tracebench_backend --open "$@"
EOF
chmod 755 "$BUILD_ROOT/usr/bin/tracebench"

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
chmod 644 "$BUILD_ROOT/usr/share/applications/tracebench.desktop"

# Icon
cp "$PROJECT_ROOT/frontend/public/vite.svg" "$BUILD_ROOT/usr/share/icons/hicolor/scalable/apps/tracebench.svg"
chmod 644 "$BUILD_ROOT/usr/share/icons/hicolor/scalable/apps/tracebench.svg"

# Debian control file
INSTALLED_SIZE=$(du -sk "$BUILD_ROOT" | cut -f1)
cat << EOF > "$BUILD_ROOT/DEBIAN/control"
Package: ${PACKAGE_NAME}
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${ARCH}
Installed-Size: ${INSTALLED_SIZE}
Maintainer: TraceBench Systems <maintainers@tracebench.org>
Description: Ultra-Low Overhead Process & Benchmark Profiler
 Real-time 100ms multi-process telemetry observer and relative performance
 benchmark recorder with enterprise visual analytics and forensic inspection.
EOF

# 4. Build .deb package using dpkg-deb
echo "[4/4] Packing Debian package..."
if command -v dpkg-deb >/dev/null 2>&1; then
    dpkg-deb --build "$BUILD_ROOT" "$OUTPUT_DIR/${PACKAGE_NAME}_${VERSION}_${ARCH}.deb"
    echo "[SUCCESS] Debian package created: $OUTPUT_DIR/${PACKAGE_NAME}_${VERSION}_${ARCH}.deb"
else
    echo "[INFO] dpkg-deb not present in current environment. Package structure staged at: $BUILD_ROOT"
fi

