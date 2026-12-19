FROM rust:1-slim-bookworm@sha256:47145dcd375f5f2a29b245a79009b5a341c6001cf42e9bff5f5e5ab9f4abf16a AS builder
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release -p civ-server --locked \
 && cp target/release/civ-server /civ-server

FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
COPY --from=builder /civ-server /usr/local/bin/civ-server
ENV PORT=8787 \
    TICKS_PER_SECOND=4 \
    MAX_AGENTS=24 \
    MODE=Freedom \
    SPECTATOR_FPS=2 \
    PUBLIC_URL=""
EXPOSE 8787
USER nonroot:nonroot
ENTRYPOINT ["/usr/local/bin/civ-server"]
