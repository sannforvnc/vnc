import java.io.*;
import javax.microedition.io.*;
import javax.microedition.midlet.MIDlet;

// Runs in FreeJ2ME, not as a Java SE main class. See connector-test.sh.
public class NetworkProbe extends MIDlet {
    private static void expect(boolean ok) throws IOException {
        if (!ok) throw new IOException("Unexpected response");
    }
    public void startApp() {
        try {
            String base = "http://192.0.2.1:18080";
            HttpConnection http = (HttpConnection)Connector.open(base + "/servers", Connector.READ);
            expect(http.getResponseCode() == 200 && http.getHeaderFieldInt("X-Test", 0) == 7);
            DataInputStream list = http.openDataInputStream();
            http.close();
            String address = list.readUTF();
            list.close();
            SocketConnection tcp = (SocketConnection)Connector.open(address, Connector.READ_WRITE, true);
            tcp.setSocketOption(SocketConnection.DELAY, 0);
            expect(tcp.getSocketOption(SocketConnection.DELAY) == 0);
            DataOutputStream send = tcp.openDataOutputStream();
            DataInputStream recv = tcp.openDataInputStream();
            send.writeInt(123456);
            send.flush();
            expect(recv.readInt() == 123457);
            send.close(); recv.close(); tcp.close();
            HttpConnection post = (HttpConnection)Connector.open(base + "/reply");
            post.setRequestMethod(HttpConnection.POST);
            post.setRequestProperty("X-Test", "yes");
            DataOutputStream body = post.openDataOutputStream();
            body.writeInt(17); body.close();
            expect(post.getResponseCode() == 204); post.close();
            DataInputStream quick = Connector.openDataInputStream(base + "/servers");
            expect(quick.readUTF().equals(address)); quick.close();
            try {
                Connector.open("socket://127.0.0.1:5900");
                throw new IOException("Loopback accepted");
            } catch (java.net.ConnectException expected) { expect("Non-public address".equals(expected.getMessage())); }
            System.out.println("ZETA_PROBE_OK");
            System.exit(0);
        } catch (Throwable t) { t.printStackTrace(); System.exit(1); }
    }
    public void pauseApp() {}
    public void destroyApp(boolean unconditional) {}
}
