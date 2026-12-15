// SPDX-License-Identifier: GPL-3.0-or-later
package javax.microedition.io;

import java.io.*;
import java.net.*;

final class TcpClient extends Client implements SocketConnection {
    private final Socket socket = new Socket(Proxy.NO_PROXY);

    TcpClient(URI uri, int mode, boolean timeouts) throws IOException {
        super(mode);
        if (uri.getPort() < 1 || uri.getPort() > 65535 || uri.getUserInfo() != null
                || uri.getQuery() != null || uri.getFragment() != null || !uri.getPath().isEmpty())
            throw new IllegalArgumentException("Expected socket://host:port");
        try {
            socket.connect(new InetSocketAddress(Connector.resolve(uri.getHost()), uri.getPort()), Connector.CONNECT_MS);
            if (timeouts) socket.setSoTimeout(Connector.READ_MS);
        } catch (IOException e) { socket.close(); throw e; }
    }
    InputStream input() throws IOException {
        return new FilterInputStream(socket.getInputStream()) {
            public void close() throws IOException { socket.shutdownInput(); }
        };
    }
    OutputStream output() throws IOException {
        return new FilterOutputStream(socket.getOutputStream()) {
            public void write(byte[] b, int off, int len) throws IOException { out.write(b, off, len); }
            public void close() throws IOException { socket.shutdownOutput(); }
        };
    }
    void disconnect() throws IOException { socket.close(); }
    public String getAddress() { return socket.getInetAddress().getHostAddress(); }
    public String getLocalAddress() { return socket.getLocalAddress().getHostAddress(); }
    public int getLocalPort() { return socket.getLocalPort(); }
    public int getPort() { return socket.getPort(); }
    public int getSocketOption(byte key) throws IOException {
        checkOpen();
        switch (key) {
            case DELAY: return socket.getTcpNoDelay() ? 0 : 1;
            case KEEPALIVE: return socket.getKeepAlive() ? 1 : 0;
            case LINGER: return Math.max(0, socket.getSoLinger());
            case RCVBUF: return socket.getReceiveBufferSize();
            case SNDBUF: return socket.getSendBufferSize();
            default: throw new IllegalArgumentException("option");
        }
    }
    public void setSocketOption(byte key, int value) throws IOException {
        checkOpen();
        if (value < 0 || ((key == DELAY || key == KEEPALIVE) && value > 1)) throw new IllegalArgumentException("value");
        switch (key) {
            case DELAY: socket.setTcpNoDelay(value == 0); break;
            case KEEPALIVE: socket.setKeepAlive(value != 0); break;
            case LINGER: socket.setSoLinger(value != 0, value); break;
            case RCVBUF: socket.setReceiveBufferSize(value); break;
            case SNDBUF: socket.setSendBufferSize(value); break;
            default: throw new IllegalArgumentException("option");
        }
    }
}
