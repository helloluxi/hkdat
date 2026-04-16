'use strict';

const aesjs = require('aes-js');

const C_SHARP_HEADER = Buffer.from([0, 1, 0, 0, 0, 255, 255, 255, 255, 1, 0, 0, 0, 0, 0, 0, 0, 6, 1, 0, 0, 0]);
const AES_KEY = Buffer.from('UKu52ePUBwetZ9wNX88o54dnfKRu0T1l', 'utf8');

// --- custom base64 (port of bloodorca/hollow src/base64.js) ---

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
const BASE64_ARRAY = BASE64_CHARS.split('').map(c => c.charCodeAt(0));
const ENCODE_TABLE = new Map(BASE64_ARRAY.map((ord, i) => [i, ord]));
const DECODE_TABLE = new Map(BASE64_ARRAY.map((ord, i) => [ord, i]));

function b64encode(buf) {
  const input = Uint8Array.from(buf);
  const outLen = Math.ceil(Math.ceil(input.length * 4 / 3) / 4) * 4;
  const output = new Uint8Array(outLen);
  const cont = Math.floor(input.length / 3) * 3;

  for (let i = 0; i < cont; i += 3) {
    const k = 4 * i / 3;
    output[k]   = ENCODE_TABLE.get(input[i] >> 2);
    output[k+1] = ENCODE_TABLE.get((input[i] & 0x03) << 4 | input[i+1] >> 4);
    output[k+2] = ENCODE_TABLE.get((input[i+1] & 0x0F) << 2 | input[i+2] >> 6);
    output[k+3] = ENCODE_TABLE.get(input[i+2] & 0x3F);
  }

  if (input[cont] !== undefined) {
    const k = 4 * cont / 3;
    output[k] = ENCODE_TABLE.get(input[cont] >> 2);
    if (input[cont+1] === undefined) {
      output[k+1] = ENCODE_TABLE.get((input[cont] & 0x03) << 4);
      output[k+2] = ENCODE_TABLE.get(64);
    } else {
      output[k+1] = ENCODE_TABLE.get((input[cont] & 0x03) << 4 | input[cont+1] >> 4);
      output[k+2] = ENCODE_TABLE.get((input[cont+1] & 0x0F) << 2);
    }
    output[k+3] = ENCODE_TABLE.get(64);
  }

  return Buffer.from(output);
}

function b64decode(buf) {
  let input = Uint8Array.from(buf).map(v => DECODE_TABLE.get(v));
  const padIdx = Array.from(input).indexOf(64);
  input = input.subarray(0, padIdx !== -1 ? padIdx : input.length);
  const output = new Uint8Array(3 * input.length / 4);
  const cont = Math.floor(input.length / 4) * 4;

  for (let i = 0; i < cont; i += 4) {
    const k = 3 * i / 4;
    output[k]   = input[i] << 2 | input[i+1] >> 4;
    output[k+1] = (input[i+1] & 0x0F) << 4 | input[i+2] >> 2;
    output[k+2] = (input[i+2] & 0x03) << 6 | input[i+3];
  }

  if (input[cont] !== undefined) {
    const k = 3 * cont / 4;
    output[k] = input[cont] << 2 | input[cont+1] >> 4;
    if (input[cont+2] !== undefined) {
      output[k+1] = (input[cont+1] & 0x0F) << 4 | input[cont+2] >> 2;
    }
  }

  return Buffer.from(output);
}

// --- AES-ECB ---

function aesDecrypt(buf) {
  const ecb = new aesjs.ModeOfOperation.ecb(AES_KEY);
  const dec = Buffer.from(ecb.decrypt(Uint8Array.from(buf)));
  const padVal = dec[dec.length - 1];
  return dec.slice(0, dec.length - padVal);
}

function aesEncrypt(buf) {
  const ecb = new aesjs.ModeOfOperation.ecb(AES_KEY);
  const padValue = 16 - buf.length % 16;
  const padded = Buffer.alloc(buf.length + padValue, padValue);
  buf.copy(padded);
  return Buffer.from(ecb.encrypt(Uint8Array.from(padded)));
}

// --- header encode/decode ---

function makeLengthPrefix(length) {
  length = Math.min(0x7FFFFFFF, length);
  const bytes = [];
  for (let i = 0; i < 4; i++) {
    if (length >> 7 !== 0) {
      bytes.push(length & 0x7F | 0x80);
      length >>= 7;
    } else {
      bytes.push(length & 0x7F);
      length >>= 7;
      break;
    }
  }
  if (length !== 0) bytes.push(length);
  return Buffer.from(bytes);
}

function addHeader(buf) {
  const lenPrefix = makeLengthPrefix(buf.length);
  const out = Buffer.alloc(C_SHARP_HEADER.length + lenPrefix.length + buf.length + 1);
  C_SHARP_HEADER.copy(out, 0);
  lenPrefix.copy(out, C_SHARP_HEADER.length);
  buf.copy(out, C_SHARP_HEADER.length + lenPrefix.length);
  out[out.length - 1] = 11;
  return out;
}

function removeHeader(buf) {
  buf = buf.slice(C_SHARP_HEADER.length, buf.length - 1);
  let lenCount = 0;
  for (let i = 0; i < 5; i++) {
    lenCount++;
    if ((buf[i] & 0x80) === 0) break;
  }
  return buf.slice(lenCount);
}

// --- public API ---

/**
 * Decrypt a .dat file Buffer → JSON string
 * @param {Buffer} datBuf
 * @returns {string}
 */
function decrypt(datBuf) {
  const stripped = removeHeader(datBuf);
  const decoded = b64decode(stripped);
  const decrypted = aesDecrypt(decoded);
  return decrypted.toString('utf8');
}

/**
 * Encrypt a JSON string → .dat file Buffer
 * @param {string} jsonString
 * @returns {Buffer}
 */
function encrypt(jsonString) {
  const bytes = Buffer.from(jsonString, 'utf8');
  const encrypted = aesEncrypt(bytes);
  const encoded = b64encode(encrypted);
  return addHeader(encoded);
}

module.exports = { encrypt, decrypt };

if (require.main === module) {
  const testObj = { playerName: 'TestKnight', geo: 9999, health: 5 };
  const json = JSON.stringify(testObj);
  const enc = encrypt(json);
  const dec = decrypt(enc);
  const result = JSON.parse(dec);
  console.assert(result.geo === 9999, 'geo mismatch');
  console.assert(result.playerName === 'TestKnight', 'name mismatch');
  console.log('round-trip OK:', dec);
}
