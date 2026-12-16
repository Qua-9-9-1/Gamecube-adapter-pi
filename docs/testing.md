# Testing

## Emulator tests

```bash
make test
```

This builds the release firmware and runs it in [rp2040js](https://github.com/wokwi/rp2040js), connected to four simulated controllers and a simulated USB host. Node.js 20 or later is required. The first run needs network access to install `rp2040js` and download the official RP2040 boot ROM, whose checksum is verified.

The tests are in `tests/emulator`:

- `firmware.test.js` contains the tests;
- `emulator.js` loads the firmware and simulates the USB host;
- `controller.js` simulates a GameCube controller;
- `bootrom.js` downloads the boot ROM.

They cover the USB descriptors, HID requests, OUT endpoint, button and axis conversion, Joybus timings, bad replies, hot-plugging, and LEDs.

To test another build, set `FIRMWARE` to the path of its ELF file and run `npm test` from `tests/emulator`.

## Limits

The emulator does not reproduce electrical behavior, real controller variations, or the behavior of a console. The following checks require hardware:

1. Each port reads its controller and lights the matching LED.
2. The Nintendo Switch detects the adapter on the controller-order screen.
3. Controllers stay connected during a long session.
4. With a logic analyzer, Joybus pulses last about 1 or 3 microseconds.
