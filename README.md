# GameCube Adapter RP2040

Bare-metal Rust firmware for using up to four Nintendo GameCube controllers with an RP2040.

The firmware exposes the device as a WUP-028-compatible adapter for Wii U and Nintendo Switch. Controllers are read over Joybus and converted into a 37-byte USB report.

## Project status

- Four Joybus ports on GPIO 6, 4, 2, and 0
- Four-port WUP-028 USB report
- Earlier versions tested with Windows, Linux, Dolphin, Ryujinx, and Nintendo Switch
- Joybus acquisition with PIO, all four ports in parallel
- One connection LED per port
- Rumble and the controller initialization sequence remain future work

The firmware currently uses `usb-device` and `rp2040-hal`. Embassy is not required for the current implementation.

## Hardware

- RP2040 board with USB device support, such as a Raspberry Pi Pico
- One Joybus data line per controller on GPIO 6, 4, 2, and 0 (ports 1 to 4)
- Optional connection LEDs on GPIO 7, 5, 3, and 1 (ports 1 to 4)
- Common ground between the board and the controllers
- 3.3 V logic power
- One external pull-up resistor per DATA line, typically 2.0 kOhm to 3.3 V

Rumble motors require an appropriate power supply. Do not connect their power line to the 3.3 V logic rail without checking the wiring and current requirements.

## Build and flash

The Rust target is installed automatically by `rustup` from `rust-toolchain.toml`.

```bash
make         # build the firmware
make check   # formatting and lints
make test    # run the firmware in an emulator, requires Node.js
```

Without `make`, run the matching `cargo` commands from the `Makefile`.

To flash with `elf2uf2-rs`:

1. Hold the BOOTSEL button while connecting the board.
2. Run `make flash`. The first run also installs `elf2uf2-rs`.
3. Disconnect and reconnect the board normally.

If `make flash` cannot find the board, run `make uf2` and copy `gc-adapter-rp2040.uf2` to the `RPI-RP2` drive.

## Testing

`make test` runs the firmware in an RP2040 emulator with simulated controllers and USB host. See [Testing](docs/testing.md).

On Nintendo Switch, open the controller-order screen. The device should be detected as a GameCube controller adapter.

On Windows, the adapter uses the standard HID driver, without Zadig or WinUSB. In Dolphin or Slippi, set the ports to "GameCube Adapter for Wii U". The report data is vendor-defined, so `joy.cpl` and `jstest` are not expected to show its axes and buttons.

## Documentation

- [Getting started](docs/getting-started.md)
- [Firmware architecture](docs/firmware.md)
- [Protocols](docs/protocol.md)
- [Hardware and wiring](docs/hardware.md)
- [Testing](docs/testing.md)
- [Technical history](docs/development-journey.md)

## License

No license has been defined for this repository yet.
