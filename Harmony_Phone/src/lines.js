// Joins Bluetooth notifications back into whole lines. The band sends each 1 Hz JSON line in pieces
// (as big as the link allows) and ends it with '\n'; a piece never holds half a character because
// the JSON is plain ASCII, but decoding is streamed anyway so any UTF-8 survives a split.
export class LineJoiner {
  constructor(onLine, max = 4000) {
    this.onLine = onLine; this.max = max; this.buf = '';
    this.dec = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
  }
  push(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
    this.buf += this.dec ? this.dec.decode(u8, { stream: true }) : String.fromCharCode.apply(null, u8);
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
      if (line.trim()) this.onLine(line);
    }
    if (this.buf.length > this.max) this.buf = ''; // garbage without line ends: drop it
  }
  reset() { this.buf = ''; if (this.dec) this.dec = new TextDecoder(); }
}
