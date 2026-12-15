// FreeJ2ME extension, GPL-3.0-or-later. Never retain drawn or typed text.
package javax.microedition.lcdui;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.*;
import java.util.regex.*;
import org.recompile.mobile.Mobile;

public final class AfkAgent extends Thread {
    private static final Pattern SIGNAL = Pattern.compile("revive|hồi sinh|reconnecting|disconnect|login|log in|đăng nhập",Pattern.CASE_INSENSITIVE|Pattern.UNICODE_CASE);
    private static final Pattern TYPE = Pattern.compile("\\{\"type\":\"([A-Za-z0-9+/=]{1,1068})\",\"enter\":(true|false)\\}");
    private static final Pattern KEY = Pattern.compile("\\{\"key\":(4[89]|5[0-7]|-5|-2|-1)\\}");
    private static final Pattern SAMPLE = Pattern.compile("\\{\"sample\":\"(\\d{1,3}),(\\d{1,3}),([0-9a-fA-F]{6}),(revive|disconnect|login)\"\\}");
    // Ring of classifications only: never keep arbitrary game strings or credentials.
    private static final String[] recent = new String[16];
    private static final long[] timestamps = new long[16];
    private static int cursor;
    static synchronized String currentSignal() {
        long now = System.nanoTime();
        String result = "";
        for (int i=0;i<recent.length;i++) {
            int index = (cursor-1-i)&15;
            if (recent[index]==null || now-timestamps[index]>1500000000L) break;
            if (recent[index].equals("revive")) return recent[index];
            if (result.isEmpty()) result=recent[index];
        }
        return result;
    }

    public static void observe(String s) {
        if (s == null || s.length()>160 || !(TextInput.screen() instanceof Canvas)) return;
        classify(s);
    }
    static synchronized void classify(String s) {
        Matcher m=SIGNAL.matcher(s);
        if (!m.find()) return;
        String word=m.group().toLowerCase(java.util.Locale.ROOT);
        recent[cursor]=word.equals("revive") || word.equals("hồi sinh") ? "revive" : word.contains("connect") ? "disconnect" : "login";
        timestamps[cursor]=System.nanoTime();
        cursor=(cursor+1)&15;
    }
    public static void startAgent() {
        AfkAgent a=new AfkAgent(); a.setDaemon(true); a.start();
    }
    public void run() {
        try (ServerSocket server=new ServerSocket(5901,4,InetAddress.getByName("127.0.0.1"))) {
            while(true) try(Socket s=server.accept()) {
                s.setSoTimeout(15000);
                BufferedInputStream in=new BufferedInputStream(s.getInputStream());
                PrintWriter out=new PrintWriter(s.getOutputStream(),true);
                while(true) {
                    StringBuilder line=new StringBuilder(); int b;
                    while((b=in.read())!='\n') {
                        if(b<0 || b>127 || line.length()>=4096) throw new IOException();
                        line.append((char)b);
                    }
                    if (line.toString().equals("{\"restart\":true}")) {
                        out.println("{\"restarting\":true}");
                        System.exit(75);
                    }
                    out.println(command(line.toString()));
                }
            } catch(Exception ignored) { if (!(ignored instanceof IOException)) System.err.println("Agent: "+ignored.getClass().getSimpleName()+" "+(ignored.getCause()==null?"":ignored.getCause().getClass().getSimpleName())); }
        } catch(IOException e) { System.err.println("Agent unavailable"); }
    }
    static String command(String json) throws Exception {
        Matcher sample=SAMPLE.matcher(json);
        if (json.equals("{\"status\":true}") || sample.matches()) {
            java.awt.image.BufferedImage image=Mobile.getPlatform().getLCD();
            String detected=currentSignal();
            if (detected.isEmpty() && sample.matches() && TextInput.screen() instanceof Canvas) {
                int x=Integer.parseInt(sample.group(1)), y=Integer.parseInt(sample.group(2));
                int expected=Integer.parseInt(sample.group(3),16), matches=0;
                for(int a=x;a<Math.min(image.getWidth(),x+3);a++)
                    for(int b=y;b<Math.min(image.getHeight(),y+3);b++)
                        if((image.getRGB(a,b)&0xffffff)==expected) matches++;
                if(matches>=5) detected=sample.group(4);
            }
            int hash=1;
            for(int y=0;y<image.getHeight();y+=8) for(int x=0;x<image.getWidth();x+=8) hash=31*hash+image.getRGB(x,y);
            return "{\"focus\":"+TextInput.focused()+",\"frame\":"+hash+",\"signal\":\""+detected+"\"}";
        }
        Matcher key=KEY.matcher(json), type=TYPE.matcher(json);
        if(key.matches()) {
            int k=Integer.parseInt(key.group(1));
            queue(()->{if(!TextInput.focused()) press(k);});
        } else if(type.matches()) {
            String text=new String(Base64.getDecoder().decode(type.group(1)),StandardCharsets.UTF_8);
            if(text.isEmpty() || text.length()>200 || text.codePoints().anyMatch(Character::isISOControl)) throw new IOException();
            Displayable target=TextInput.screen();
            for(int cp:text.codePoints().toArray()) queue(()->{
                if(target!=TextInput.screen()) throw new IllegalStateException();
                if(TextInput.focused()) TextInput.edit(Character.toString(cp)); else press(cp);
            });
            if(type.group(2).equals("true")) queue(()->{
                if(target==TextInput.screen()) { if(TextInput.focused()) TextInput.edit("\n"); else press(53); }
            });
        } else throw new IOException();
        return "{\"ok\":true}";
    }
    private static void press(int key) {
        try { Mobile.getPlatform().keyPressed(key); } finally { Mobile.getPlatform().keyReleased(key); }
    }
    private static void queue(Runnable r) throws Exception {
        FutureTask<Void> task=new FutureTask<>(r,null);
        Mobile.getDisplay().callSerially(task);
        try { task.get(1,TimeUnit.SECONDS); } finally { task.cancel(false); }
    }
}
