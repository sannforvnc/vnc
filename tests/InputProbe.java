import javax.microedition.midlet.MIDlet;
import javax.microedition.lcdui.*;

// Only a boolean result is reported; never print entered text.
public class InputProbe extends MIDlet implements CommandListener {
    private Display display;
    private Canvas canvas;
    private int key;
    public void startApp() {
        display = Display.getDisplay(this);
        canvas = new Canvas() {
            protected void paint(Graphics g) {
                g.setColor(0x2956ab);
                g.fillRect(0,0,getWidth(),getHeight());
                g.setColor(0xffffff);
                g.drawString("Tap to edit",10,70,0);
                if (key == 51) g.drawString("HP 12/100 MP: 25/50",10,110,0);
                if (key == 52) g.drawString("Item habis",10,110,0);
                if (key == 54) g.drawString("Hantu! Masukkan kode delapan angka",10,110,0);
                if (key == 55) g.drawString("Zona 3",10,110,0);
                if (key == 49) g.drawString("Mau revive langsung",10,110,0);
                if (key == 50) g.drawChars("Reconnecting".toCharArray(),0,12,10,110,0);
            }
            public void pointerPressed(int x,int y) {
                System.out.println("TAP "+x+","+y);
                TextBox t=new TextBox("Test", "",200,TextField.ANY);
                t.addCommand(new Command("OK",Command.OK,1));
                t.setCommandListener(InputProbe.this);
                display.setCurrent(t);
            }
            public void keyPressed(int k) {
                key=k;
                if (k==50 || k==53) System.out.println("KEY "+k);
                repaint();
            }
        };
        display.setCurrent(canvas);
    }
    public void commandAction(Command cmd, Displayable screen) {
        System.out.println("MATCH="+((TextBox)screen).getString().equals("Test@12"));
        display.setCurrent(canvas);
    }
    public void pauseApp() {}
    public void destroyApp(boolean b) {}
}
