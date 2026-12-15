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
    private static final Pattern KEY = Pattern.compile("\\{\"key\":(4[89]|5[0-7]|-[1-5])\\}");
    private static final Pattern SAMPLE = Pattern.compile("\\{\"sample\":\"(\\d{1,3}),(\\d{1,3}),([0-9a-fA-F]{6}),(revive|disconnect|login)\"\\}");
    // Ring of classifications only: never keep arbitrary game strings or credentials.
    private static final String[] recent = new String[16];
    private static final long[] timestamps = new long[16];
    private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final Pattern GHOST = Pattern.compile("\\b(hantu|ghost|kode|kodekan|delapan[ -]*angka|8[ -]*(angka|digit))\\b", FLAGS);
    private static final Pattern EMPTY = Pattern.compile("(item|potion|ramuan|obat).{0,12}(habis|kosong)|out of (items|potions)", FLAGS);
    private static final Pattern STAT = Pattern.compile("\\b(HP|MP)\\s*[:=]?\\s*(\\d{1,9})\\s*/\\s*(\\d{1,9})(?!\\d)", FLAGS);
    private static final Pattern ZONE = Pattern.compile("\\{\"zone\":\"([A-Za-z0-9+/=]{0,256})\"\\}");
    private static final Pattern BAR = Pattern.compile("\\{\"bar\":\"(hp|mp),(\\d{1,3}),(\\d{1,3}),(\\d{1,3}),([0-9a-fA-F]{6})\"\\}");
    private static final int[][] bars=new int[2][];
    private static int percent(int i,java.awt.image.BufferedImage image){
        if(fresh(seen[i]))return values[i];
        int[] bar=bars[i];
        if(bar==null||bar[2]<10||bar[0]+bar[2]>image.getWidth()||bar[1]>=image.getHeight())return -1;
        int count=0;
        for(int x=0;x<bar[2];x++)if((image.getRGB(bar[0]+x,bar[1])&0xffffff)==bar[3])count++;
        // No matching color may be another screen. Never consume on a guess.
        return count==0?-1:100*count/bar[2];
    }
    private static String zone="";
    private static long ghostAt, drawnAt, emptyAt, zoneAt;
    private static boolean blocked;
    private static final int[] values={-1,-1};
    private static final long[] seen=new long[2];
    private static final long SECOND=1000000000L;
    static synchronized void monitor(String text) {
        long now=System.nanoTime();
        if(GHOST.matcher(text).find()){blocked=true;ghostAt=now;return;}
        if(!text.isBlank()) drawnAt=now;
        if(EMPTY.matcher(text).find())emptyAt=now;
        if(!zone.isEmpty() && text.trim().equalsIgnoreCase(zone))zoneAt=now;
        Matcher m=STAT.matcher(text);
        while(m.find()) {
            int i=m.group(1).equalsIgnoreCase("HP")?0:1;
            int value=Integer.parseInt(m.group(2)),max=Integer.parseInt(m.group(3));
            if(max>0 && value<=max){values[i]=(int)(100L*value/max);seen[i]=now;}
        }
    }
    private static boolean fresh(long time){return time!=0 && System.nanoTime()-time<2*SECOND;}
    private static synchronized boolean clearScreen(){return blocked && !fresh(ghostAt) && drawnAt>ghostAt+SECOND && !TextInput.focused();}
    private static synchronized String readings(java.awt.image.BufferedImage image){
        return ",\"ghost\":"+blocked+",\"clear\":"+clearScreen()+",\"empty\":"+fresh(emptyAt)+",\"arrived\":"+fresh(zoneAt)+
            ",\"hp\":"+percent(0,image)+",\"mp\":"+percent(1,image);
    }
    private static synchronized boolean guarded(){return blocked;}
    private static synchronized String resumeInputs(){
        if(blocked && !clearScreen())return "{\"ok\":false}";
        blocked=false;return "{\"ok\":true}";
    }
    private static synchronized String target(String raw){
        zone=new String(Base64.getDecoder().decode(raw),StandardCharsets.UTF_8);zoneAt=0;
        return "{\"ok\":true}";
    }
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
        monitor(s);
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
                        if(guarded()){out.println("{\"ghost\":true}");continue;}
                        out.println("{\"restarting\":true}");
                        System.exit(75);
                    }
                    out.println(command(line.toString()));
                }
            } catch(Exception ignored) { if (!(ignored instanceof IOException)) System.err.println("Agent: "+ignored.getClass().getSimpleName()+" "+(ignored.getCause()==null?"":ignored.getCause().getClass().getSimpleName())); }
        } catch(IOException e) { System.err.println("Agent unavailable"); }
    }
    static String command(String json) throws Exception {
        if(json.equals("{\"resume\":true}"))return resumeInputs();
        Matcher bar=BAR.matcher(json);
        if(bar.matches()){
            bars[bar.group(1).equals("hp")?0:1]=new int[]{Integer.parseInt(bar.group(2)),Integer.parseInt(bar.group(3)),Integer.parseInt(bar.group(4)),Integer.parseInt(bar.group(5),16)};
            return "{\"ok\":true}";
        }
        Matcher targetZone=ZONE.matcher(json);
        if(targetZone.matches())return target(targetZone.group(1));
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
            return "{\"focus\":"+TextInput.focused()+",\"frame\":"+hash+",\"signal\":\""+detected+"\""+readings(image)+"}";
        }
        Matcher key=KEY.matcher(json), type=TYPE.matcher(json);
        if(key.matches()) {
            int k=Integer.parseInt(key.group(1));
            boolean[] sent={false};
            queue(()->{if(!guarded()&&!TextInput.focused()){press(k);sent[0]=true;}});
            if(!sent[0])return guarded()?"{\"ghost\":true}":"{\"ok\":false}";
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
