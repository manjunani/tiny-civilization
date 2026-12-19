FROM rust:1-slim-bookworm AS builder
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release -p civ-server --locked \
 && cp target/release/civ-server /civ-server

FROM gcr.io/distroless/cc-debian12:nonroot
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
