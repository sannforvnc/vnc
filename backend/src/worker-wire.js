export const workerPath = "/api/region-worker";
export const maxPayload = 96 * 1024;

export const binaryVersion = 1;
const chunkSize = 32768;
const headerSize = 9;
const kinds = ["stdin", "stdout", "stderr"];

export function decodeBytes(frame) {
  if (frame.length <= headerSize || frame.length > headerSize + chunkSize)
    return;
  const type = kinds[frame[0]],
    id = Number(frame.readBigUInt64BE(1));
  if (type && Number.isSafeInteger(id) && id > 0)
    return { type, id, data: frame.subarray(headerSize) };
}

export function send(socket, msg) {
  transmit(socket, JSON.stringify(msg));
}

function transmit(socket, data) {
  if (socket.readyState !== 1) return;
  // Bound queues when a viewer, worker or network stops reading.
  if (socket.bufferedAmount > 8 * 1024 ** 2) {
    socket.terminate();
    return;
  }
  socket.send(data, (err) => {
    if (err) socket.terminate();
  });
}

export function sendBytes(socket, type, id, bytes, binary = false) {
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    if (!binary) send(socket, [type, id, chunk.toString("base64")]);
    else {
      const frame = Buffer.allocUnsafe(headerSize + chunk.length);
      frame[0] = kinds.indexOf(type);
      frame.writeBigUInt64BE(BigInt(id), 1);
      chunk.copy(frame, headerSize);
      transmit(socket, frame);
    }
  }
}
