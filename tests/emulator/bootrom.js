const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BOOTROM_URL =
  'https://github.com/raspberrypi/pico-bootrom-rp2040/releases/download/b1/b1.elf';
const BOOTROM_SHA256 = '53b2723b590207c678c5a52c095e9150d2afa60e7f66a1c26d188ff59d29c778';
const BOOTROM_PATH = path.join(__dirname, 'bootrom.elf');

async function download() {
  if (fs.existsSync(BOOTROM_PATH)) {
    return;
  }

  const response = await fetch(BOOTROM_URL);
  if (!response.ok) {
    throw new Error(`boot ROM download failed: HTTP ${response.status}`);
  }

  const data = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(data).digest('hex');
  if (sha256 !== BOOTROM_SHA256) {
    throw new Error(`unexpected boot ROM checksum: ${sha256}`);
  }
  fs.writeFileSync(BOOTROM_PATH, data);
}

if (require.main === module) {
  download();
}

module.exports = { BOOTROM_PATH };
