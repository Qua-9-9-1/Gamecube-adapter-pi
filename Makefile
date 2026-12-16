.PHONY: all build setup check fmt flash clean

all: build

build:
	cargo build --release

setup:
	cargo install elf2uf2-rs

check:
	cargo fmt --check
	cargo clippy --release -- -D warnings

fmt:
	cargo fmt

flash:
	cargo run --release

clean:
	cargo clean
