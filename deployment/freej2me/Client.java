// SPDX-License-Identifier: GPL-3.0-or-later
package javax.microedition.io;

import java.io.*;

// In GCF an open stream retains the transport after Connection.close().
abstract class Client implements StreamConnection {
    private final int mode;
    private boolean closed, usedInput, usedOutput;
    private int references = 1;

    Client(int mode) { this.mode = mode; }
    abstract InputStream input() throws IOException;
    abstract OutputStream output() throws IOException;
    abstract void disconnect() throws IOException;

    final void checkOpen() throws IOException {
        if (closed) throw new IOException("Connection closed");
    }
    private synchronized void release() throws IOException {
        if (--references == 0) disconnect();
    }
    public synchronized void close() throws IOException {
        if (!closed) { closed = true; release(); }
    }
    public synchronized InputStream openInputStream() throws IOException {
        checkOpen();
        if (usedInput || (mode & Connector.READ) == 0) throw new IOException("Input unavailable");
        InputStream stream;
        try { stream = input(); } catch (IOException e) { throw Connector.report(e); }
        references++;
        usedInput = true;
        return new FilterInputStream(stream) {
            private boolean done;
            public synchronized void close() throws IOException {
                if (done) return;
                done = true;
                try { super.close(); } finally { release(); }
            }
        };
    }
    public synchronized OutputStream openOutputStream() throws IOException {
        checkOpen();
        if (usedOutput || (mode & Connector.WRITE) == 0) throw new IOException("Output unavailable");
        OutputStream stream;
        try { stream = output(); } catch (IOException e) { throw Connector.report(e); }
        references++;
        usedOutput = true;
        return new FilterOutputStream(stream) {
            private boolean done;
            public void write(byte[] b, int off, int len) throws IOException { out.write(b, off, len); }
            public synchronized void close() throws IOException {
                if (done) return;
                done = true;
                try { super.close(); } finally { release(); }
            }
        };
    }
    public DataInputStream openDataInputStream() throws IOException { return new DataInputStream(openInputStream()); }
    public DataOutputStream openDataOutputStream() throws IOException { return new DataOutputStream(openOutputStream()); }
}
