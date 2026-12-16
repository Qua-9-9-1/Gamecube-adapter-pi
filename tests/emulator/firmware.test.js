const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const { Emulator } = require('./emulator.js');

const NEUTRAL = [0x00, 0x80, 128, 128, 128, 128, 0, 0];
const EMPTY_PORT = [0x00, 0x00, 0x00, 128, 128, 128, 128, 0, 0];

// [button, controller byte 0, controller byte 1, report byte 1, report byte 2]
const BUTTONS = [
  ['A', 0x01, 0x00, 0x01, 0x00],
  ['B', 0x02, 0x00, 0x02, 0x00],
  ['X', 0x04, 0x00, 0x04, 0x00],
  ['Y', 0x08, 0x00, 0x08, 0x00],
  ['Start', 0x10, 0x00, 0x00, 0x01],
  ['Left', 0x00, 0x01, 0x10, 0x00],
  ['Right', 0x00, 0x02, 0x20, 0x00],
  ['Down', 0x00, 0x04, 0x40, 0x00],
  ['Up', 0x00, 0x08, 0x80, 0x00],
  ['Z', 0x00, 0x10, 0x00, 0x02],
  ['R', 0x00, 0x20, 0x00, 0x04],
  ['L', 0x00, 0x40, 0x00, 0x08],
];

const emulator = new Emulator();
const { controllers } = emulator;

before(() => {
  emulator.controlTransfer(0x00, 0x05, 1, 0, 0);
  emulator.controlTransfer(0x00, 0x09, 1, 0, 0);
});

beforeEach(() => {
  for (const controller of controllers) {
    controller.connected = true;
    controller.data = [...NEUTRAL];
    controller.bitScale = 1;
    controller.stopBitUs = 1;
  }
  emulator.run(3);
});

test('device descriptor matches the WUP-028', () => {
  const descriptor = emulator.controlTransfer(0x80, 0x06, 0x0100, 0, 18);
  assert.equal(descriptor.toString('hex'), '12010002000000407e053703000101020001');
});

test('configuration descriptor exposes one HID interface with two endpoints', () => {
  const descriptor = emulator.controlTransfer(0x80, 0x06, 0x0200, 0, 41);
  assert.equal(
    descriptor.toString('hex'),
    '09022900010100e0fa' +
      '090400000203000000' +
      '09211001000122d600' +
      '07058103250001' +
      '07050203050001',
  );
});

test('HID descriptors are served on request', () => {
  const hid = emulator.controlTransfer(0x81, 0x06, 0x2100, 0, 9);
  assert.equal(hid.toString('hex'), '09211001000122d600');

  const report = emulator.controlTransfer(0x81, 0x06, 0x2200, 0, 214);
  assert.equal(report.length, 214);
  const ids = [...report].filter((_, i) => i > 0 && report[i - 1] === 0x85);
  assert.deepEqual(ids, [0x11, 0x21, 0x12, 0x22, 0x13, 0x23, 0x14, 0x24, 0x15, 0x25]);
});

test('HID class requests are handled', () => {
  assert.notEqual(emulator.controlTransfer(0x21, 0x0a, 0x0400, 0, 0), null);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x02, 0, 0, 1)], [4]);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x03, 0, 0, 1)], [1]);
  assert.notEqual(emulator.controlTransfer(0x21, 0x0b, 0, 0, 0), null);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x03, 0, 0, 1)], [0]);

  const report = emulator.controlTransfer(0xa1, 0x01, 0x0121, 0, 37);
  assert.equal(report.length, 37);
  assert.equal(report[0], 0x21);
});

test('HID class requests for another interface are refused', () => {
  assert.equal(emulator.controlTransfer(0xa1, 0x03, 0, 5, 1), null);
});

test('OUT endpoint keeps accepting commands', () => {
  for (const command of [[0x13], [0x11, 1, 0, 0, 0], [0x11, 0, 0, 0, 0]]) {
    const armed = emulator.outEndpointArmed;
    emulator.sendCommand(command);
    emulator.run(2);
    assert.equal(emulator.outEndpointArmed, armed + 1);
  }
});

test('every button maps to its report bit', () => {
  for (const [name, input1, input2, output1, output2] of BUTTONS) {
    controllers[0].data = [input1, 0x80 | input2, 128, 128, 128, 128, 0, 0];
    emulator.run(3);
    assert.deepEqual(emulator.port(0).slice(0, 3), [0x10, output1, output2], name);
  }
});

test('axes of the four ports are reported independently', () => {
  controllers.forEach((controller, i) => {
    controller.data = [0x00, 0x80, ...[0, 1, 127, 128, 254, 255].map((v) => v ^ (i * 0x55))];
  });
  emulator.run(3);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(emulator.port(i), [0x10, 0, 0, ...controllers[i].data.slice(2)]);
  }
});

test('controllers with imprecise bit timings are read correctly', () => {
  controllers[0].bitScale = 0.9;
  controllers[1].bitScale = 1.1;
  controllers[2].stopBitUs = 2;
  for (const controller of controllers) {
    controller.data = [0x15, 0xaa, 0x55, 0xaa, 0x00, 0xff, 0x0f, 0xf0];
  }
  emulator.run(3);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(emulator.port(i), [0x10, 0xa5, 0x05, 0x55, 0xaa, 0x00, 0xff, 0x0f, 0xf0]);
  }
});

test('Joybus commands have accurate timings and start in parallel', () => {
  for (const controller of controllers) {
    controller.lowPulses = [];
    controller.pollTimes = [];
  }
  emulator.run(5);
  for (const { lowPulses, invalidCommands } of controllers) {
    assert.equal(invalidCommands, 0);
    assert.ok(lowPulses.length > 0);
    for (const pulse of lowPulses) {
      const error = Math.min(Math.abs(pulse - 1_000), Math.abs(pulse - 3_000));
      assert.ok(error < 150, `low pulse of ${pulse} ns`);
    }
  }
  const starts = controllers.map(({ pollTimes }) => pollTimes[0]);
  assert.ok(Math.max(...starts) - Math.min(...starts) < 5_000);
});

test('isolated bad replies keep the last valid state', () => {
  controllers.forEach((controller) => {
    controller.data = [0x01, 0x80, 10, 20, 30, 40, 50, 60];
  });
  emulator.run(3);
  const expected = emulator.port(0);
  const first = emulator.reports.length;

  controllers.forEach((controller) => {
    controller.data = [0x1f, 0xff, 255, 255, 255, 255, 255, 255];
  });
  controllers[0].repliesToDrop = 8;
  controllers[1].repliesToTruncate = 8;
  controllers[2].repliesWithoutStop = 8;
  emulator.run(6);

  const reports = emulator.reports.slice(first + 2);
  assert.ok(reports.length > 0);
  for (const report of reports) {
    for (let i = 0; i < 3; i++) {
      assert.deepEqual([...report.subarray(1 + 9 * i, 10 + 9 * i)], expected);
    }
  }

  emulator.run(6);
  for (let i = 0; i < 3; i++) {
    assert.equal(emulator.port(i)[3], 255);
  }
});

test('unplugged controllers are reported and can be plugged back', () => {
  assert.deepEqual(emulator.leds(), [true, true, true, true]);

  for (let i = 0; i < 4; i++) {
    controllers[i].connected = false;
    emulator.run(15);
    assert.deepEqual(emulator.port(i), EMPTY_PORT);
    assert.deepEqual(emulator.leds(), [0, 1, 2, 3].map((port) => port !== i));

    controllers[i].connected = true;
    emulator.run(3);
    assert.equal(emulator.port(i)[0], 0x10);
  }
});
