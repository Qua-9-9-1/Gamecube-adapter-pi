# Technical history

## Current design choices

The project started as a PC HID adapter and later added WUP-028 compatibility for Wii U and Nintendo Switch. The current binary uses the WUP-028 path by default.

Switch compatibility depends on several details being correct at the same time:

- USB identity `057e:0337`;
- HID interface and report descriptor;
- endpoints and polling intervals;
- control requests;
- 37-byte reports.

These parts should remain stable during Joybus performance work.

## Implemented changes

- four GPIO controller ports;
- multi-port WUP report;
- parallel Joybus acquisition with PIO;
- USB servicing during transactions;
- USB descriptors and HID requests aligned with the WUP-028;
- conversion of GameCube buttons and axes to WUP-028 format.

## Remaining work

- validate the PIO timing with a logic analyzer;
- synchronize Joybus polling with host reads;
- send the controller initialization sequence;
- implement rumble;
- add host-side tests for report conversion.

Compatibility claims should be backed by hardware testing or a USB capture from the target adapter.
