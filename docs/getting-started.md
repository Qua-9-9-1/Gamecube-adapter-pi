# Getting started

## Prerequisites

- Rust and Cargo
- GNU Make (optional)
- Node.js 20 or later, only to run the tests
- `elf2uf2-rs` for automatic flashing
- An RP2040 board in USB device mode

The `thumbv6m-none-eabi` target is installed automatically from `rust-toolchain.toml`. `make flash` installs the UF2 runner when it is missing.

## Build

```bash
make
make check
make test
```

The release binary is written to `target/thumbv6m-none-eabi/release/`.

## Flash

1. Hold BOOTSEL while connecting the board.
2. Run:

```bash
make flash
```

3. Reconnect the board without holding BOOTSEL.

The Cargo configuration uses `elf2uf2-rs -d` as its runner. If the board is not found, run `make uf2` and copy `gc-adapter-rp2040.uf2` to the `RPI-RP2` drive.

## Hardware checks

Before the first test, verify:

- common ground between the RP2040 and controllers;
- each controller DATA line is connected to the expected GPIO;
- logic power is 3.3 V;
- every DATA line has an external pull-up resistor;
- the rumble power line is not connected directly to a GPIO output.

## Switch verification

Open the controller-order screen. The firmware uses USB identity `057e:0337` and the WUP-028 protocol.

## PC verification

On Windows, the adapter uses the standard HID driver, without Zadig or WinUSB. In Dolphin or Slippi, set the ports to "GameCube Adapter for Wii U". The report data is vendor-defined, so `joy.cpl` and `jstest` are not expected to show its axes and buttons.
