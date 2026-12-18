const assert = require('node:assert/strict');
const { before, beforeEach, test } = require('node:test');
const { Emulator } = require('./emulator.js');

const NEUTRAL = [0x00, 0x80, 128, 128, 128, 128, 0, 0];
const EMPTY_PORT = [0x00, 0x00, 0x00, 128, 128, 128, 128, 0, 0];
const INPUT_REPORT_ID = 0x21;
const INPUT_REPORT_SIZE = 37;

const DEVICE_DESCRIPTOR = '12010002000000407e053703000101020001';
const CONFIGURATION_DESCRIPTOR =
  '09022900010100e0fa' +
  '090400000203000000' +
  '092110010001224600' +
  '07058103250001' +
  '07050203050001';
const HID_DESCRIPTOR = '092110010001224600';
const REPORT_DESCRIPTOR =
  '05010905a101' +
  'a10385111900' + '2aff00150026ff00750895049100c0' +
  'a103852106' + '00ff0901150026ff00750895248102c0' +
  'a10385131900' + '2aff00150026ff00750895019100c0' +
  'c0';
const REPORT_DESCRIPTOR_SIZE = 70;
const MAIN_INPUT = 0x80;
const MAIN_OUTPUT = 0x90;
const MAIN_COLLECTION = 0xa0;
const MAIN_END_COLLECTION = 0xc0;
const GLOBAL_REPORT_SIZE = 0x74;
const GLOBAL_REPORT_ID = 0x84;
const GLOBAL_REPORT_COUNT = 0x94;
const LOCAL_USAGE = 0x08;
const LOCAL_USAGE_MINIMUM = 0x18;

const BUTTONS = [
  { name: 'A', input: [0x01, 0x00], report: [0x01, 0x00] },
  { name: 'B', input: [0x02, 0x00], report: [0x02, 0x00] },
  { name: 'X', input: [0x04, 0x00], report: [0x04, 0x00] },
  { name: 'Y', input: [0x08, 0x00], report: [0x08, 0x00] },
  { name: 'Start', input: [0x10, 0x00], report: [0x00, 0x01] },
  { name: 'Left', input: [0x00, 0x01], report: [0x10, 0x00] },
  { name: 'Right', input: [0x00, 0x02], report: [0x20, 0x00] },
  { name: 'Down', input: [0x00, 0x04], report: [0x40, 0x00] },
  { name: 'Up', input: [0x00, 0x08], report: [0x80, 0x00] },
  { name: 'Z', input: [0x00, 0x10], report: [0x00, 0x02] },
  { name: 'R', input: [0x00, 0x20], report: [0x00, 0x04] },
  { name: 'L', input: [0x00, 0x40], report: [0x00, 0x08] },
];

const emulator = new Emulator();
const { controllers } = emulator;

function enumerate() {
  emulator.controlTransfer(0x80, 0x06, 0x0100, 0, 18);
  emulator.controlTransfer(0x00, 0x05, 1, 0, 0);
  emulator.controlTransfer(0x00, 0x09, 1, 0, 0);
}

function stringDescriptor(index) {
  const descriptor = emulator.controlTransfer(0x80, 0x06, 0x0300 | index, 0x0409, 255);
  return descriptor.subarray(2).toString('utf16le');
}

function parseReportDescriptor(descriptor) {
  const reports = new Map();
  const topLevelCollections = [];
  let depth = 0;
  let reportId = 0;
  let reportSize = 0;
  let reportCount = 0;
  let localUsages = 0;

  for (let i = 0; i < descriptor.length; ) {
    const prefix = descriptor[i];
    const size = [0, 1, 2, 4][prefix & 0x03];
    const tag = prefix & 0xfc;
    const value = size ? descriptor.readUIntLE(i + 1, size) : 0;
    i += 1 + size;

    if (tag === GLOBAL_REPORT_ID) reportId = value;
    if (tag === GLOBAL_REPORT_SIZE) reportSize = value;
    if (tag === GLOBAL_REPORT_COUNT) reportCount = value;
    if (tag === LOCAL_USAGE || tag === LOCAL_USAGE_MINIMUM) localUsages++;

    if (tag === MAIN_INPUT || tag === MAIN_OUTPUT) {
      const key = `${tag === MAIN_INPUT ? 'input' : 'output'}:${reportId}`;
      reports.set(key, (reports.get(key) ?? 0) + (reportSize * reportCount) / 8);
    }
    if (tag === MAIN_COLLECTION) {
      if (depth === 0) topLevelCollections.push({ usages: localUsages });
      depth++;
    }
    if (tag === MAIN_END_COLLECTION) depth--;
    if ((tag & 0x0c) === 0x00) localUsages = 0;
  }

  return { reports, topLevelCollections, depth };
}

function portOf(report, index) {
  return [...report.subarray(1 + 9 * index, 10 + 9 * index)];
}

before(enumerate);

beforeEach(() => {
  for (const controller of controllers) {
    controller.connected = true;
    controller.data = [...NEUTRAL];
    controller.bitScale = 1;
    controller.stopBitUs = 1;
  }
  emulator.run(3);
});

test('device descriptor matches the console-validated values', () => {
  const descriptor = emulator.controlTransfer(0x80, 0x06, 0x0100, 0, 18);
  assert.equal(descriptor.toString('hex'), DEVICE_DESCRIPTOR);
});

test('configuration descriptor matches the console-validated values', () => {
  const header = emulator.controlTransfer(0x80, 0x06, 0x0200, 0, 9);
  assert.equal(header.toString('hex'), CONFIGURATION_DESCRIPTOR.slice(0, 18));

  const descriptor = emulator.controlTransfer(0x80, 0x06, 0x0200, 0, 255);
  assert.equal(descriptor.toString('hex'), CONFIGURATION_DESCRIPTOR);
});

test('string descriptors match the console-validated values', () => {
  const languages = emulator.controlTransfer(0x80, 0x06, 0x0300, 0, 255);
  assert.equal(languages.toString('hex'), '04030904');
  assert.equal(stringDescriptor(1), 'Nintendo');
  assert.equal(stringDescriptor(2), 'GameCube For Switch');
});

test('HID descriptor matches the WUP-028', () => {
  const descriptor = emulator.controlTransfer(0x81, 0x06, 0x2100, 0, 9);
  assert.equal(descriptor.toString('hex'), HID_DESCRIPTOR);
});

test('HID report descriptor matches the expected bytes', () => {
  const descriptor = emulator.controlTransfer(0x81, 0x06, 0x2200, 0, REPORT_DESCRIPTOR_SIZE);
  assert.equal(descriptor.length, REPORT_DESCRIPTOR_SIZE);
  assert.equal(descriptor.toString('hex'), REPORT_DESCRIPTOR);
});

test('HID report descriptor is accepted by the Windows HID driver', () => {
  const descriptor = emulator.controlTransfer(0x81, 0x06, 0x2200, 0, REPORT_DESCRIPTOR_SIZE);
  const { reports, topLevelCollections, depth } = parseReportDescriptor(descriptor);

  assert.equal(depth, 0);
  assert.equal(topLevelCollections.length, 1);
  assert.equal(topLevelCollections[0].usages, 1);
  assert.deepEqual(Object.fromEntries(reports), {
    'output:17': 4,
    'input:33': INPUT_REPORT_SIZE - 1,
    'output:19': 1,
  });
});

test('HID class requests are handled', () => {
  assert.notEqual(emulator.controlTransfer(0x21, 0x0a, 0x0400, 0, 0), null);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x02, 0, 0, 1)], [4]);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x03, 0, 0, 1)], [1]);
  assert.notEqual(emulator.controlTransfer(0x21, 0x0b, 0, 0, 0), null);
  assert.deepEqual([...emulator.controlTransfer(0xa1, 0x03, 0, 0, 1)], [0]);
  assert.notEqual(emulator.controlTransfer(0x21, 0x0b, 1, 0, 0), null);
  assert.notEqual(emulator.controlTransfer(0x21, 0x0a, 0, 0, 0), null);
});

test('GET_REPORT returns the current input report', () => {
  controllers[0].data = [0x01, 0x80, 1, 2, 3, 4, 5, 6];
  emulator.run(3);
  const report = emulator.controlTransfer(0xa1, 0x01, 0x0100 | INPUT_REPORT_ID, 0, 37);
  assert.equal(report.length, INPUT_REPORT_SIZE);
  assert.equal(report[0], INPUT_REPORT_ID);
  assert.deepEqual(portOf(report, 0), [0x10, 0x01, 0x00, 1, 2, 3, 4, 5, 6]);
});

test('SET_REPORT commands are accepted', () => {
  assert.notEqual(emulator.controlTransfer(0x21, 0x09, 0x0213, 0, 0), null);
});

test('requests for another interface are refused', () => {
  assert.equal(emulator.controlTransfer(0xa1, 0x03, 0, 5, 1), null);
  assert.equal(emulator.controlTransfer(0x81, 0x06, 0x2200, 5, REPORT_DESCRIPTOR_SIZE), null);
});

test('input reports are sent on the interrupt endpoint every millisecond', () => {
  const reports = emulator.reportsDuring(20);
  assert.ok(reports.length >= 19, `${reports.length} reports in 20 ms`);
  for (const report of reports) {
    assert.equal(report.length, INPUT_REPORT_SIZE);
    assert.equal(report[0], INPUT_REPORT_ID);
  }
});

test('OUT endpoint keeps accepting init and rumble commands', () => {
  for (const command of [[0x13], [0x11, 1, 0, 0, 0], [0x11, 0, 0, 0, 0], [0x11, 1, 1, 1, 1]]) {
    const armed = emulator.outEndpointArmed;
    emulator.sendCommand(command);
    emulator.run(2);
    assert.equal(emulator.outEndpointArmed, armed + 1);
  }
});

test('every button maps to its report bit', () => {
  for (const { name, input, report } of BUTTONS) {
    controllers[0].data = [input[0], 0x80 | input[1], 128, 128, 128, 128, 0, 0];
    emulator.run(3);
    assert.deepEqual(emulator.port(0).slice(0, 3), [0x10, ...report], name);
  }
});

test('all buttons pressed together', () => {
  controllers[0].data = [0x1f, 0xff, 128, 128, 128, 128, 0, 0];
  emulator.run(3);
  assert.deepEqual(emulator.port(0).slice(0, 3), [0x10, 0xff, 0x0f]);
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

  controllers.forEach((controller) => {
    controller.data = [0x1f, 0xff, 255, 255, 255, 255, 255, 255];
  });
  controllers[0].repliesToDrop = 8;
  controllers[1].repliesToTruncate = 8;
  controllers[2].repliesWithoutStop = 8;

  const reports = emulator.reportsDuring(6).slice(2);
  assert.ok(reports.length > 0);
  for (const report of reports) {
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(portOf(report, i), expected);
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

test('an adapter without controllers reports four empty ports', () => {
  for (const controller of controllers) {
    controller.connected = false;
  }
  emulator.run(15);
  const report = emulator.reports.at(-1);
  assert.equal(report[0], INPUT_REPORT_ID);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(portOf(report, i), EMPTY_PORT);
  }
  assert.deepEqual(emulator.leds(), [false, false, false, false]);
});

test('the adapter works again after a USB bus reset', () => {
  emulator.busReset();
  enumerate();
  controllers[3].data = [0x02, 0x80, 9, 8, 7, 6, 5, 4];

  const armed = emulator.outEndpointArmed;
  emulator.sendCommand([0x13]);
  emulator.run(3);
  assert.ok(emulator.outEndpointArmed > armed);
  assert.deepEqual(emulator.port(3), [0x10, 0x02, 0x00, 9, 8, 7, 6, 5, 4]);
  assert.equal(
    emulator.controlTransfer(0x81, 0x06, 0x2200, 0, REPORT_DESCRIPTOR_SIZE).toString('hex'),
    REPORT_DESCRIPTOR,
  );
});
