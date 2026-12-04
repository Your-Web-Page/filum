# Filum in a container: the browser version, served with the folder that keeps
# your designs and settings (server/main.mjs).
#
#   docker build -t filum .
#   docker run --rm -p 8080:80 -v "$PWD/data:/data" filum   → http://localhost:8080
#
# docker-compose.yml runs it with that folder mounted (on Dokploy, the same
# image as a Docker Image service, with a volume for the folder); every push to
# main publishes it to GitHub Container Registry (.github/workflows/deploy.yml).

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

# One Node process serves the editor and the folder: no database, no other service.
FROM node:22-alpine

WORKDIR /app
COPY --from=build /app/ui/dist ./ui/dist
COPY server ./server

ENV NODE_ENV=production \
    PORT=80 \
    DATA_DIR=/data

# mount a volume or a folder here (docker-compose.yml does): everything in it outlives
# this image, and nothing else does
VOLUME ["/data"]
EXPOSE 80

CMD ["node", "server/main.mjs"]
