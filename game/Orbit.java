import javax.microedition.midlet.MIDlet;
import javax.microedition.lcdui.*;
import javax.microedition.rms.RecordStore;
public class Orbit extends MIDlet {
 public void startApp(){Display.getDisplay(this).setCurrent(new Grid());}
 public void pauseApp(){} public void destroyApp(boolean unconditional){}
 static class Grid extends Canvas {
 int x=2,y=2,score=0; RecordStore store;
 Grid(){try{store=RecordStore.openRecordStore("orbit",true);if(store.getNumRecords()>0)score=store.getRecord(1)[0]&255;else store.addRecord(new byte[]{0},0,1);}catch(Exception e){e.printStackTrace();}}
 protected void paint(Graphics g){int w=getWidth(),h=getHeight(),s=Math.min(w,h-90)/5;g.setColor(0x10112b);g.fillRect(0,0,w,h);g.setColor(0xffffff);g.drawString("ORBIT   /   "+score,w/2,10,Graphics.TOP|Graphics.HCENTER);g.drawString("Move + OK",w/2,h-28,Graphics.TOP|Graphics.HCENTER);g.translate((w-5*s)/2,(h-5*s)/2);for(int i=0;i<25;i++){g.setColor(i==y*5+x?0x7162ff:0x232953);g.fillRect(i%5*s,i/5*s,s-2,s-2);}g.setColor(0xffbe48);int t=(score*7+12)%25;g.fillArc(t%5*s+s/4,t/5*s+s/4,s/2,s/2,0,360);}
 public void keyPressed(int k){int a=getGameAction(k);if(a==UP||k=='2')y=(y+4)%5;if(a==DOWN||k=='8')y=(y+1)%5;if(a==LEFT||k=='4')x=(x+4)%5;if(a==RIGHT||k=='6')x=(x+1)%5;if((a==FIRE||k=='5')&&y*5+x==(score*7+12)%25){score=(score+1)%256;try{store.setRecord(1,new byte[]{(byte)score},0,1);}catch(Exception e){e.printStackTrace();}}repaint();}
 }
}
