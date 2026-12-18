const fs = require('node:fs');
const path = require('node:path');
const { RP2040 } = require('rp2040js');
const { SimulationClock } = require(
  path.join(path.dirname(require.resolve('rp2040js')), 'clock/simulation-clock.js'),
);
const { BOOTROM_PATH } = require('./bootrom.js');
const { Controller } = require('./controller.js');

const FIRMWARE_PATH =
  process.env.FIRMWARE ??
  path.join(__dirname, '../../target/thumbv6m-none-eabi/release/gc-adapter-rp2040');

const FLASH_START = 0x10000000;
const VECTOR_TABLE = 0x10000100;
const CYCLE_NS = 8;
const CONTROL_TIMEOUT_NS = 1_500_000;
const PT_LOAD = 1;

const DATA_PINS = [6, 4, 2, 0];
const LED_PINS = [7, 5, 3, 1];

function loadElf(file, base, memory) {
  const elf = fs.readFileSync(file);
  const headers = elf.readUInt32LE(28);
  const headerSize = elf.readUInt16LE(42);
  const count = elf.readUInt16LE(44);

  for (let i = 0; i < count; i++) {
    const header = headers + i * headerSize;
    const offset = elf.readUInt32LE(header + 4);
    const address = elf.readUInt32LE(header + 12);
    const size = elf.readUInt32LE(header + 16);
    if (elf.readUInt32LE(header) === PT_LOAD && size > 0) {
      memory.set(elf.subarray(offset, offset + size), address - base);
    }
  }
}

function stepMachineAccurately(machine) {
  const checkWait = machine.checkWait.bind(machine);
  const restart = machine.restart.bind(machine);
  let delay = 0;
  let elapsed = 0;
  let stepping = false;

  machine.checkWait = () => stepping && checkWait();
  machine.restart = () => {
    restart();
    delay = 0;
  };

  const step = () => {
    if (delay > 0) {
      delay--;
      return;
    }
    stepping = true;
    const before = machine.cycles;
    if (machine.waiting) {
      checkWait();
      delay = machine.waiting ? 0 : machine.cycles - before;
    } else {
      machine.step();
      delay = Math.max(0, machine.cycles - before - 1);
    }
    stepping = false;
  };

  return (cycles) => {
    if (!machine.enabled) {
      return;
    }
    elapsed += cycles;
    const divisor = machine.clockDivInt + machine.clockDivFrac / 256;
    while (elapsed >= divisor) {
      elapsed -= divisor;
      step();
    }
  };
}

class Emulator {
  constructor() {
    this.now = 0;
    this.reports = [];
    this.outEndpointArmed = 0;
    this.usbReset = false;
    this.control = null;

    const clock = new SimulationClock();
    this.clock = clock;
    this.mcu = new RP2040(clock);

    const rom = new Uint8Array(this.mcu.bootrom.byteLength);
    loadElf(BOOTROM_PATH, 0, rom);
    this.mcu.loadBootrom(new Uint32Array(rom.buffer));
    loadElf(FIRMWARE_PATH, FLASH_START, this.mcu.flash);
    this.mcu.core.VTOR = VECTOR_TABLE;
    this.mcu.core.reset();

    this.machines = [];
    for (const pio of this.mcu.pio) {
      pio.run = () => {};
      this.machines.push(...pio.machines.map(stepMachineAccurately));
    }

    this.controllers = DATA_PINS.map((pin) => new Controller(this.mcu.gpio[pin]));
    this.connectUsb();
  }

  connectUsb() {
    const usb = this.mcu.usbCtrl;
    usb.onUSBEnabled = () => usb.resetDevice();
    usb.onResetReceived = () => {
      this.usbReset = true;
    };
    usb.onEndpointWrite = (endpoint, buffer) => {
      if (endpoint === 0 && this.control) {
        this.control.answered = true;
        this.control.lastActivity = this.now;
        this.control.data.push(...buffer);
      } else if (endpoint === 1) {
        this.reports.push(Buffer.from(buffer));
      }
    };
    usb.onEndpointRead = (endpoint) => {
      if (endpoint === 2) {
        this.outEndpointArmed++;
      }
    };
  }

  step() {
    const cycles = this.mcu.core.waiting ? 10 : this.mcu.core.executeInstruction();
    this.clock.tick(cycles * CYCLE_NS);
    this.now += cycles * CYCLE_NS;

    for (const advance of this.machines) {
      advance(cycles);
    }
    for (const controller of this.controllers) {
      controller.step(this.now);
    }
  }

  run(ms) {
    const end = this.now + ms * 1e6;
    while (this.now < end) {
      this.step();
    }
  }

  controlTransfer(requestType, request, value, index, length) {
    while (!this.usbReset) {
      this.step();
    }
    this.control = { answered: false, lastActivity: this.now, data: [] };
    const setup = Buffer.alloc(8);
    setup.writeUInt8(requestType, 0);
    setup.writeUInt8(request, 1);
    setup.writeUInt16LE(value, 2);
    setup.writeUInt16LE(index, 4);
    setup.writeUInt16LE(length, 6);
    this.mcu.usbCtrl.sendSetupPacket(new Uint8Array(setup));

    while (this.now - this.control.lastActivity < CONTROL_TIMEOUT_NS) {
      this.step();
    }
    const { answered, data } = this.control;
    this.control = null;
    return answered ? Buffer.from(data) : null;
  }

  busReset() {
    this.usbReset = false;
    this.mcu.usbCtrl.resetDevice();
    while (!this.usbReset) {
      this.step();
    }
  }

  reportsDuring(ms) {
    const first = this.reports.length;
    this.run(ms);
    return this.reports.slice(first);
  }

  sendCommand(bytes) {
    this.mcu.usbCtrl.endpointReadDone(2, Uint8Array.from(bytes));
  }

  port(index) {
    return [...this.reports.at(-1).subarray(1 + 9 * index, 10 + 9 * index)];
  }

  leds() {
    return LED_PINS.map((pin) => this.mcu.gpio[pin].outputEnable && this.mcu.gpio[pin].outputValue);
  }
}

module.exports = { Emulator };
