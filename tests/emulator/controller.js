const POLL_COMMAND = 0x400300;
const COMMAND_BITS = 25;
const REPLY_DELAY_NS = 5_000;
const IDLE_NS = 20_000;

// Simulated GameCube controller, sharing an open-drain line with the firmware
class Controller {
  constructor(gpio) {
    this.gpio = gpio;
    this.connected = true;
    this.data = [0x00, 0x80, 128, 128, 128, 128, 0, 0];
    this.bitScale = 1;
    this.stopBitUs = 1;
    this.repliesToDrop = 0;
    this.repliesToTruncate = 0;
    this.repliesWithoutStop = 0;

    this.pollTimes = [];
    this.lowPulses = [];
    this.invalidCommands = 0;

    this.bits = [];
    this.pulses = [];
    this.hostWasLow = false;
    this.fallTime = 0;
  }

  step(now) {
    while (this.pulses.length && now >= this.pulses[0].end) {
      this.pulses.shift();
    }
    const controllerLow = this.pulses.length > 0 && now >= this.pulses[0].start;

    if (this.gpio.outputEnable && this.gpio.outputValue) {
      throw new Error(`GPIO ${this.gpio.index} actively drives the DATA line high`);
    }
    const hostLow = this.gpio.outputEnable;

    const level = !hostLow && !controllerLow;
    if (level !== this.gpio.rawInputValue) {
      this.gpio.setInputValue(level);
    }

    if (hostLow && !this.hostWasLow) {
      if (now - this.fallTime > IDLE_NS) {
        this.bits = [];
      }
      this.fallTime = now;
    } else if (!hostLow && this.hostWasLow) {
      this.receiveBit(now);
    }
    this.hostWasLow = hostLow;
  }

  receiveBit(now) {
    const duration = now - this.fallTime;
    this.bits.push(duration < 2_000 ? 1 : 0);
    this.lowPulses.push(duration);
    if (this.bits.length < COMMAND_BITS) {
      return;
    }

    const command = parseInt(this.bits.slice(0, 24).join(''), 2);
    const stopBit = this.bits[24];
    this.bits = [];
    if (command !== POLL_COMMAND || stopBit !== 1) {
      this.invalidCommands++;
      return;
    }

    this.pollTimes.push(now);
    if (!this.connected) {
      return;
    }
    if (this.repliesToDrop > 0) {
      this.repliesToDrop--;
      return;
    }
    this.reply(now + REPLY_DELAY_NS);
  }

  reply(start) {
    const us = 1_000 * this.bitScale;
    let bits = this.data.flatMap((byte) =>
      Array.from({ length: 8 }, (_, i) => (byte >> (7 - i)) & 1),
    );
    let hasStop = true;

    if (this.repliesToTruncate > 0) {
      this.repliesToTruncate--;
      bits = bits.slice(0, 30);
    }
    if (this.repliesWithoutStop > 0) {
      this.repliesWithoutStop--;
      hasStop = false;
    }

    for (const bit of bits) {
      this.pulses.push({ start, end: start + (bit ? us : 3 * us) });
      start += 4 * us;
    }
    if (hasStop) {
      this.pulses.push({ start, end: start + this.stopBitUs * us });
    } else {
      // A 0 bit where the stop bit is expected
      this.pulses.push({ start, end: start + 3 * us });
    }
  }
}

module.exports = { Controller };
