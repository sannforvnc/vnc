package javax.microedition.lcdui;
import java.io.IOException;
public class AgentTest {
    public static void main(String[] args) throws Exception {
        for (String text : new String[]{"Reconnecting", "Disconnect", "Mau revive langsung", "Hồi sinh"}) {
            AfkAgent.classify(text);
            if (!AfkAgent.currentSignal().equals(text.startsWith("R")||text.startsWith("D") ? "disconnect":"revive")) throw new AssertionError();
        }
        for (String json : new String[]{"{}", "{\"key\":999}", "{\"key\":53,\"extra\":true}", "{\"type\":\"AA==\",\"enter\":true}"}) {
            try { AfkAgent.command(json); throw new AssertionError(); } catch(IOException expected) {}
        }
    }
}
