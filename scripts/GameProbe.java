// Run with the actual FreeJ2ME Connector inside the restricted game bridge.
import javax.microedition.io.Connector;
import javax.microedition.io.HttpConnection;
import javax.microedition.io.SocketConnection;
public final class GameProbe {
    public static void main(String[] args) throws Exception {
        SocketConnection socket = (SocketConnection)Connector.open("socket://example.com:443", Connector.READ_WRITE, true);
        socket.close();
        HttpConnection http = (HttpConnection)Connector.open("http://example.com/");
        try {
            int status = http.getResponseCode();
            if (status < 200 || status >= 400) throw new java.io.IOException("HTTP status");
        } finally {
            http.close();
        }
        System.out.println("OK");
    }
}
