// SPDX-License-Identifier: GPL-3.0-or-later
// ZetaVNC client connections for the pinned FreeJ2ME API.
package javax.microedition.io;

import java.io.*;
import java.net.*;
import org.recompile.mobile.Mobile;

public final class Connector {
    public static final int READ = 1, WRITE = 2, READ_WRITE = 3;
    static final int CONNECT_MS = 10000, READ_MS = 30000;

    public static Connection open(String name) throws IOException {
        return open(name, READ_WRITE);
    }

    public static Connection open(String name, int mode) throws IOException {
        return open(name, mode, false);
    }

    public static Connection open(String name, int mode, boolean timeouts) throws IOException {
        if (mode < READ || mode > READ_WRITE) throw new IllegalArgumentException("mode");
        try {
            if (name.startsWith("socket://")) return new TcpClient(new URI(name), mode, timeouts);
            if (name.startsWith("http://")) return new HttpClient(new URL(name), mode);
            throw new ConnectionNotFoundException("Unsupported MIDlet protocol");
        } catch (URISyntaxException e) {
            throw new IllegalArgumentException("Invalid socket address");
        } catch (IOException e) {
            throw report(e);
        }
    }

    // A MIDlet can swallow the exception. Emit only a fixed marker, never URLs or payloads.
    static IOException report(IOException error) {
        if (!(error instanceof ConnectionNotFoundException)) System.err.println("ZETA_CONNECTION_FAILED");
        return error;
    }

    static InetAddress resolve(String host) throws IOException {
        if (host == null || host.isEmpty()) throw new ConnectionNotFoundException("Client host required");
        InetAddress address = InetAddress.getByName(host);
        if (!(address instanceof Inet4Address) || address.isAnyLocalAddress() || address.isLoopbackAddress()
                || address.isLinkLocalAddress() || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            throw new ConnectException("Non-public address");
        }
        return address;
    }

    public static InputStream openInputStream(String name) throws IOException {
        if (name.startsWith("resource:"))
            return Mobile.getPlatform().loader.getMIDletResourceAsSiemensStream(name.substring(9));
        InputConnection c = (InputConnection)open(name, READ);
        try { return c.openInputStream(); } finally { c.close(); }
    }
    public static DataInputStream openDataInputStream(String name) throws IOException {
        return new DataInputStream(openInputStream(name));
    }
    public static OutputStream openOutputStream(String name) throws IOException {
        OutputConnection c = (OutputConnection)open(name, WRITE);
        try { return c.openOutputStream(); } finally { c.close(); }
    }
    public static DataOutputStream openDataOutputStream(String name) throws IOException {
        return new DataOutputStream(openOutputStream(name));
    }
}
