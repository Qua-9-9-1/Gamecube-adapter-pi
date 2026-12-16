.PHONY: all build setup check test fmt flash clean

all: build

build:
	cargo build --release

setup:
	cargo install elf2uf2-rs

check:
	cargo fmt --check
	cargo clippy --release -- -D warnings

test: build
	npm --prefix tests/emulator ci --ignore-scripts --no-audit --no-fund
	npm --prefix tests/emulator test

fmt:
	cargo fmt

flash:
	cargo run --release

clean:
	cargo clean
