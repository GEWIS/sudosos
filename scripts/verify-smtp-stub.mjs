import net from 'node:net';
import http from 'node:http';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function decodeQuotedPrintable(raw) {
  return raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export async function startSmtpStub() {
  const messages = [];
  const sockets = new Set();

  const smtp = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setEncoding('latin1');
    let buffer = '';
    let data = null;
    let recipients = [];
    socket.write('220 sudosos-verify\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let end = buffer.indexOf('\r\n');
      while (end !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf('\r\n');
        if (data !== null) {
          if (line === '.') {
            messages.push({ to: recipients, raw: decodeQuotedPrintable(data.join('\n')) });
            data = null;
            recipients = [];
            socket.write('250 queued\r\n');
          } else {
            data.push(line.startsWith('..') ? line.slice(1) : line);
          }
          continue;
        }
        const command = line.slice(0, 4).toUpperCase();
        if (command === 'RCPT') recipients.push(line.replace(/^.*<([^>]*)>.*$/, '$1'));
        if (command === 'DATA') {
          data = [];
          socket.write('354 go ahead\r\n');
        } else if (command === 'QUIT') {
          socket.end('221 bye\r\n');
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });

  const api = http.createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(messages));
  });

  const [port, apiPort] = await Promise.all([listen(smtp), listen(api)]);

  return {
    port,
    url: `http://127.0.0.1:${apiPort}`,
    async close() {
      for (const socket of sockets) socket.destroy();
      api.closeAllConnections();
      await Promise.all([
        new Promise((resolve) => smtp.close(resolve)),
        new Promise((resolve) => api.close(resolve)),
      ]);
    },
  };
}
