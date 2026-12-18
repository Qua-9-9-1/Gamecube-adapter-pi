# Firmware architecture

## Active modules

- `main.rs` initializes clocks, GPIO, USB, and the polling schedule.
- `joybus.rs` contains the PIO program that sends the Joybus command and reads the eight-byte response.
- `usb_switch.rs` exposes the WUP-028 descriptor, endpoints, and 37-byte report.

## Main loop

The USB report is updated every 1 ms. Each cycle starts the four Joybus transactions together, services USB while they run, then queues a WUP report. Ports that have not answered after 500 microseconds count as a failed poll.

A port keeps its last valid data after a failed poll. It is marked as disconnected after more than 10 consecutive failures.

## Joybus timing

Each port uses one PIO0 state machine running at 8 MHz, which gives 125 ns of resolution. Bits are sampled 2 microseconds after the falling edge and the stop bit is checked. Interrupts stay enabled during transactions.

A state machine that did not receive a full response is restarted before the next poll.

## Known limitations

- The report read by the host can be as old as the host polling interval.
- The controller initialization sequence (`0x00`, `0x41`) is not sent, so WaveBird receivers may not answer.
- Rumble commands are not forwarded to controllers.
- The USB descriptors are locked by the tests. Change them only after testing on a Nintendo Switch and on Windows with Dolphin.
