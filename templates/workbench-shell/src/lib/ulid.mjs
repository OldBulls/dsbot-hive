import crypto from 'node:crypto';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 单调可排序的 26 字符 ID（时间 10 位 + 随机 16 位）。 */
export function ulid(tsMs = Date.now()) {
  let time = BigInt(tsMs);
  const timeChars = new Array(10);
  for (let i = 9; i >= 0; i -= 1) {
    timeChars[i] = CROCKFORD[Number(time & 31n)];
    time >>= 5n;
  }
  let randVal = 0n;
  for (const b of crypto.randomBytes(10)) randVal = (randVal << 8n) | BigInt(b);
  const randChars = new Array(16);
  for (let i = 15; i >= 0; i -= 1) {
    randChars[i] = CROCKFORD[Number(randVal & 31n)];
    randVal >>= 5n;
  }
  return timeChars.join('') + randChars.join('');
}

export function shortId(len = 8) {
  return ulid().slice(-len).toLowerCase();
}
