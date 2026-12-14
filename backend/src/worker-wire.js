export const workerPath = "/api/region-worker";
export const maxPayload = 96 * 1024;

export function send(socket, msg) {
  if (socket.readyState !== 1) return;
  // Bound queues when a viewer, worker or network stops reading.
  if (socket.bufferedAmount > 8 * 1024 ** 2) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify(msg), (err) => {
    if (err) socket.terminate();
  });
}

export function sendBytes(socket, type, id, bytes) {
  for (let i = 0; i < bytes.length; i += 32768)
    send(socket, [type, id, bytes.subarray(i, i + 32768).toString("base64")]);
}
