# Filum in a container: the browser version, served as static files.
#
#   docker build -t filum .
#   docker run --rm -p 8080:80 filum      → http://localhost:8080
#
# The image is published to GitHub Container Registry by
# .github/workflows/release.yml (ghcr.io/<owner>/filum).

# The stitch engine is compiled to WebAssembly before the editor can be built,
# so this stage needs Rust and wasm-bindgen as well as Node.
FROM node:22-bookworm AS build

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl libssl-dev pkg-config \
 && rm -rf /var/lib/apt/lists/*

# Rust (stable, with the WebAssembly target)
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
  | sh -s -- -y --profile minimal --default-toolchain stable --target wasm32-unknown-unknown
ENV PATH="/root/.cargo/bin:${PATH}"

# the version must match wasm-bindgen in Cargo.lock
RUN cargo install wasm-bindgen-cli --version 0.2.130 --locked

WORKDIR /app

# dependencies first, so editing the code does not reinstall them
COPY package.json package-lock.json ./
COPY ui/package.json ui/package-lock.json ui/
RUN npm ci && npm --prefix ui ci

COPY . .

# engine → WebAssembly, then the editor and the files it bundles (fonts, thread
# charts, and the on-device AI models, which are downloaded here) → ui/dist
RUN npm run build:web

# A plain web server: the app is static files and needs no backend.
FROM nginx:1.27-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/ui/dist /usr/share/nginx/html

EXPOSE 80
