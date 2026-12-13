# Stage 1: Build Web Studio assets (embedded into binary by rust-embed)
FROM node:22-alpine AS web-builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Stage 2: Build single static-linked Rust binary
FROM rust:1.83-bookworm AS rust-builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY examples ./examples
COPY --from=web-builder /app/web/dist ./web/dist
RUN cargo build --release -p veriknot-cli

# Stage 3: Minimal runtime image
FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system veriknot \
    && useradd --system --gid veriknot --home-dir /data --shell /usr/sbin/nologin veriknot \
    && mkdir -p /data \
    && chown -R veriknot:veriknot /data

COPY --from=rust-builder /app/target/release/veriknot /usr/local/bin/veriknot

USER veriknot
VOLUME ["/data"]
EXPOSE 8080

ENTRYPOINT ["veriknot"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8080", "--db", "sqlite:///data/veriknot.db"]
