# Renderer image (SPEC §2, §6.4, §13). Build from the repo root:
#   docker buildx build --platform linux/amd64 -f renderer/Dockerfile .
# Nothing is installed at boot: Chromium, fonts, ffmpeg (NVENC + x264), styles and the Kokoro TTS weights
# are all baked in. Runs as a non-root user.

# -base (not -runtime): nothing here links CUDA libraries. ffmpeg's NVENC dlopens libcuda/libnvidia-encode, which
# the NVIDIA container toolkit mounts from the host driver; onnxruntime runs on CPU. -runtime added ~3 GB of
# cuBLAS/cuFFT/NPP. The base image still sets NVIDIA_VISIBLE_DEVICES/NVIDIA_REQUIRE_CUDA like -runtime did.
ARG CUDA_IMAGE=nvidia/cuda:12.6.3-base-ubuntu22.04
ARG NODE_VERSION=22.20.0
# BtbN static GPL build: has both h264_nvenc and libx264. Pinned to a month-end autobuild (BtbN keeps those;
# daily ones get pruned). To bump: gh release list -R BtbN/FFmpeg-Builds, pick an autobuild-YYYY-MM-last-day tag.
ARG FFMPEG_URL=https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-10-31-12-59/ffmpeg-n8.1.3-27-g8dca1586f4-linux64-gpl-8.1.tar.xz

# ---- stage: ffmpeg
FROM ubuntu:22.04 AS ffmpeg
# apt through a mirror with retries: archive.ubuntu.com outages (2026-12-01) must not block image builds
ARG UBUNTU_MIRROR=http://azure.archive.ubuntu.com/ubuntu
RUN sed -i -E "s#https?://(archive|security)\.ubuntu\.com/ubuntu/?#${UBUNTU_MIRROR}/#g" /etc/apt/sources.list \
 && printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
ARG FFMPEG_URL
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL "$FFMPEG_URL" -o /tmp/ff.tar.xz && mkdir /ff && tar -xJf /tmp/ff.tar.xz -C /ff --strip-components=1 \
 && /ff/bin/ffmpeg -hide_banner -encoders > /tmp/enc.txt \
 && grep -q ' h264_nvenc ' /tmp/enc.txt && grep -q ' libx264 ' /tmp/enc.txt \
 || (echo "ffmpeg build lacks h264_nvenc or libx264" && exit 1)

# ---- stage: whisper.cpp whisper-cli for voice timing and take cleaning on pods (`vf stage voice|clean`), owner
# pref #196: GPU work runs on the GPU. Same release as the Macs (Homebrew whisper-cpp 1.8.4, Metal) so word timings
# match. Built with the CUDA backend AND the CPU backends loaded at run time (GGML_BACKEND_DL): on a GPU pod whisper
# runs on the GPU (a 27-min voiceover in ~1-2 min instead of 30+ min on ~7 vCPUs), on a CPU pod the same binary
# falls back to the best CPU variant (AVX2/AVX-512) for that host. CUDA archs: Turing..Hopper real code plus
# compute_90 PTX so newer GPUs JIT. The CUDA runtime + cuBLAS it needs ship next to it in /opt/whisper (the
# final image stays -base: only whisper links them).
FROM nvidia/cuda:12.6.3-devel-ubuntu22.04 AS whisper
# apt through a mirror with retries: archive.ubuntu.com outages (2026-12-01) must not block image builds
ARG UBUNTU_MIRROR=http://azure.archive.ubuntu.com/ubuntu
RUN sed -i -E "s#https?://(archive|security)\.ubuntu\.com/ubuntu/?#${UBUNTU_MIRROR}/#g" /etc/apt/sources.list \
 && printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
ARG WHISPER_TAG=v1.8.4
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git build-essential cmake && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "$WHISPER_TAG" https://github.com/ggml-org/whisper.cpp /w \
 && cmake -S /w -B /w/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
      -DGGML_CUDA=ON -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON \
      -DCMAKE_CUDA_ARCHITECTURES="75-real;80-real;86-real;89-real;90" \
      -DCMAKE_INSTALL_RPATH='$ORIGIN' -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON \
      -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
 && cmake --build /w/build -j"$(nproc)" --target whisper-cli \
 && mkdir -p /opt/whisper \
 && cp /w/build/bin/whisper-cli /opt/whisper/ \
 && find /w/build -name '*.so*' -exec cp -P {} /opt/whisper/ ';' \
 && cp -P /usr/local/cuda/lib64/libcudart.so.12* /usr/local/cuda/lib64/libcublas.so.12* /usr/local/cuda/lib64/libcublasLt.so.12* /opt/whisper/ \
 && ls /opt/whisper | grep -q 'ggml-cuda' && ls /opt/whisper | grep -q 'ggml-cpu' \
 && /opt/whisper/whisper-cli --help 2>&1 | grep -q -- '--dtw'

# ---- stage: node
FROM ubuntu:22.04 AS node
# apt through a mirror with retries: archive.ubuntu.com outages (2026-12-01) must not block image builds
ARG UBUNTU_MIRROR=http://azure.archive.ubuntu.com/ubuntu
RUN sed -i -E "s#https?://(archive|security)\.ubuntu\.com/ubuntu/?#${UBUNTU_MIRROR}/#g" /etc/apt/sources.list \
 && printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
ARG NODE_VERSION
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" | tar -xJ -C /opt \
 && mv /opt/node-v${NODE_VERSION}-linux-x64 /opt/node

# ---- final
FROM ${CUDA_IMAGE}
# apt through a mirror with retries: archive.ubuntu.com outages (2026-12-01) must not block image builds
ARG UBUNTU_MIRROR=http://azure.archive.ubuntu.com/ubuntu
RUN sed -i -E "s#https?://(archive|security)\.ubuntu\.com/ubuntu/?#${UBUNTU_MIRROR}/#g" /etc/apt/sources.list \
 && printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\n' > /etc/apt/apt.conf.d/80-retries
ENV DEBIAN_FRONTEND=noninteractive \
    PATH=/opt/node/bin:$PATH \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility,video \
    NVIDIA_VISIBLE_DEVICES=all \
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    TTS_CACHE=/opt/tts \
    WORK_DIR=/tmp \
    NODE_ENV=production
COPY --from=node /opt/node /opt/node
COPY --from=ffmpeg /ff/bin/ffmpeg /ff/bin/ffprobe /usr/local/bin/
# One folder: ggml loads its backends (libggml-cuda.so, libggml-cpu-*.so) from the real executable's directory
COPY --from=whisper /opt/whisper /opt/whisper
RUN ln -s /opt/whisper/whisper-cli /usr/local/bin/whisper-cli

# ---- stage marker: skill-stage tools (`vf stage`, docs/KIT_WORKFLOW.md "Pod stages"): yt-dlp (standalone build; node is
# its JavaScript runtime for YouTube), uv (makes the demucs venv on first --separate; UV_TORCH_BACKEND=auto picks the
# CPU or CUDA torch wheel for the pod it runs on). The whisper model ships in each stage bundle (content-addressed, so
# it is uploaded once).
ARG YTDLP_VERSION=2026.11.23
ARG UV_VERSION=0.13.10
ENV UV_TORCH_BACKEND=auto \
    CHROME=/usr/local/bin/chromium
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl tini \
 && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_linux" -o /usr/local/bin/yt-dlp \
 && chmod 755 /usr/local/bin/yt-dlp && printf -- '--js-runtimes node\n' > /etc/yt-dlp.conf \
 && curl -fsSL "https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz" | tar -xz --strip-components=1 -C /usr/local/bin \
 && yt-dlp --version && uv --version && whisper-cli --help > /dev/null 2>&1 \
 && rm -rf /var/lib/apt/lists/*

# ---- stage marker: fonts (Inter, Noto Serif, Noto Sans CJK, Noto Color Emoji, Bebas Neue)
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl fontconfig \
      fonts-inter fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji fonts-dejavu-core \
 && mkdir -p /usr/share/fonts/truetype/bebas \
 && curl -fsSL https://raw.githubusercontent.com/google/fonts/main/ofl/bebasneue/BebasNeue-Regular.ttf -o /usr/share/fonts/truetype/bebas/BebasNeue-Regular.ttf \
 && fc-cache -f && rm -rf /var/lib/apt/lists/*

WORKDIR /app/renderer
COPY renderer/package.json renderer/package-lock.json ./
# CUDA EP skipped (TTS is device:'cpu'); the onnxruntime binaries for other OSes/arches are dropped.
RUN ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci --omit=dev --no-audit --no-fund \
 && rm -rf node_modules/onnxruntime-node/bin/napi-v3/darwin node_modules/onnxruntime-node/bin/napi-v3/win32 \
      node_modules/onnxruntime-node/bin/napi-v3/linux/arm64 \
 && npm cache clean --force

# ---- stage marker: Chromium (+ its system libraries), version pinned by the playwright package
# --only-shell: chromium.launch() is headless, which uses chromium-headless-shell; the full browser was unused.
RUN npx playwright install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb /root/.npm /usr/share/doc/*
# `chromium` on PATH for skill scripts run by footage jobs (doomsday render_edit.py draws text PNGs with it):
# Playwright's headless shell, --no-sandbox because the container runs as a non-root user without user namespaces.
RUN shell="$(find /opt/ms-playwright -type f \( -name chrome-headless-shell -o -name headless_shell \) | head -1)" \
 && test -x "$shell" && printf '#!/bin/sh\nexec "%s" --no-sandbox "$@"\n' "$shell" > /usr/local/bin/chromium \
 && chmod 755 /usr/local/bin/chromium

# ---- stage marker: npm cache for skill engines. Every skill's engine/package.json needs @napi-rs/canvas (paper-style:
# puppeteer-core) and its run.sh runs `npm install` on each new pod: up to ~2 min from the registry (2026-12-08). With
# this cache and prefer-offline the install resolves locally; a version newer than the cached one still downloads.
ENV npm_config_cache=/opt/npm-cache \
    npm_config_prefer_offline=true
RUN mkdir /tmp/warm && cd /tmp/warm && npm init -y > /dev/null \
 && npm install --no-audit --no-fund --loglevel=error @napi-rs/canvas@^1.1.1 puppeteer-core@^25.17.0 \
 && node -e "require('@napi-rs/canvas')" && cd / && rm -rf /tmp/warm && chmod -R a+rwX /opt/npm-cache

# ---- stage marker: code, styles, bench plan
COPY packages/contract /app/packages/contract
COPY bench /app/bench
COPY renderer/agent ./agent
COPY renderer/engine ./engine
COPY renderer/styles ./styles

# ---- stage marker: blockworld score (kit audio.py: python3 + numpy/scipy, bundled instrument samples)
# Also the libraries skill stage scripts import (pip is purged below, so a stage cannot add them): PIL, cv2 and librosa
# failed 6 stage jobs with ModuleNotFoundError (steve-talks-food, toyautopsy, meidastouch, fathom; 2026-12-02..07).
# numba pinned to a release that supports numpy 2.2 (librosa needs it).
# Samples (CC BY 3.0 Salamander/FluidR3, CC0 VSCO2; renderer/audio/blockworld/CREDITS.txt) are the private repo's
# release asset blockworld-samples-v1, which CI downloads into the build context as
# renderer/audio/blockworld/samples.tar.gz (gitignored). Checked here against the committed samples.sha256.
# Local build: gh release download blockworld-samples-v1 -O renderer/audio/blockworld/samples.tar.gz
# librosa's numba functions cache to disk; site-packages is root-owned and the agent runs as vf, so the cache goes to /tmp
ENV NUMBA_CACHE_DIR=/tmp/numba-cache
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-pip \
 && pip3 install --no-cache-dir numpy==2.2.6 scipy==1.15.3 soundfile==0.13.1 \
      pillow==11.2.1 opencv-python-headless==4.11.0.86 librosa==0.11.0 numba==0.61.2 \
 && python3 -c "import numpy, scipy, soundfile, PIL, cv2, librosa" \
 && apt-get purge -y python3-pip && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* /root/.cache
COPY renderer/audio ./audio
RUN cd audio/blockworld && sha256sum -c samples.sha256 \
 && rm -rf assets && mkdir assets && tar -xzf samples.tar.gz -C assets && rm samples.tar.gz \
 && test -f assets/samples/CREDITS.txt && python3 -c "import numpy, scipy, soundfile, PIL, cv2, librosa"

# ---- stage marker: TTS model (Kokoro-82M, downloaded once at build, offline at run time)
# --input-type=module: plain `node -e` defines a global __dirname (".") that makes kokoro-js look for its
# bundled voices relative to the cwd instead of its own package.
RUN TTS_ALLOW_DOWNLOAD=1 node --input-type=module -e "const m = await import('./engine/voice.ts'); await m.tts('Video Factory is ready.', '/tmp/tts-warmup.wav')" \
 && rm -f /tmp/tts-warmup*.wav

RUN useradd --create-home --uid 10001 vf && chown -R vf /app /opt/tts
USER vf
# tini as PID 1: reaps orphaned Chromium/ffmpeg children (zombies count toward pids.max) and forwards SIGTERM.
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/app/renderer/agent/main.ts"]
