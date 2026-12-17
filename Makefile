.PHONY: all build setup check test fmt flash uf2 clean

all: build

build:
	cargo build --release

ELF = target/thumbv6m-none-eabi/release/gc-adapter-rp2040

setup:
	cargo install --locked elf2uf2-rs

check:
	cargo fmt --check
	cargo clippy --release -- -D warnings

test: build
	npm --prefix tests/emulator ci --ignore-scripts --no-audit --no-fund
	npm --prefix tests/emulator test

fmt:
	cargo fmt

flash: setup
	cargo run --release

uf2: setup build
	elf2uf2-rs $(ELF) gc-adapter-rp2040.uf2

clean:
	cargo clean
