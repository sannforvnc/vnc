// FreeJ2ME extension, GPL-3.0-or-later
package javax.microedition.lcdui;

import java.awt.event.KeyEvent;
import org.recompile.mobile.Mobile;

public final class TextInput {
    static Displayable screen() {
        Display d = Mobile.getDisplay();
        return d == null ? null : d.getCurrent();
    }
    static TextField field(Displayable d) {
        if (d instanceof Form && d.currentItem >= 0 && d.currentItem < d.items.size()
                && d.items.get(d.currentItem) instanceof TextField)
            return (TextField)d.items.get(d.currentItem);
        return null;
    }
    static boolean focused() {
        Displayable d = screen();
        return d != null && !d.listCommands && (d instanceof TextBox || field(d) != null);
    }
    static String label(Item item) {
        if (!(item instanceof TextField)) return item.getLabel();
        TextField f = (TextField)item;
        return item.getLabel() + ": " + visible(f.getString(), f.getConstraints());
    }
    static String visible(String value, int flags) {
        if (value == null) return "";
        return (flags & TextField.PASSWORD) == 0 ? value : "*".repeat(value.length());
    }
    public static boolean handle(KeyEvent e) {
        if (!focused()) return false;
        int k = e.getKeyCode();
        if (k == KeyEvent.VK_F1 || k == KeyEvent.VK_F2) {
            if (k == KeyEvent.VK_F1) screen().doLeftCommand(); else screen().doRightCommand();
        } else if (k == KeyEvent.VK_ESCAPE) screen().doRightCommand();
        else if (k == KeyEvent.VK_DOWN || k == KeyEvent.VK_UP || k == KeyEvent.VK_TAB)
            screen().keyPressed(k == KeyEvent.VK_UP ? Mobile.NOKIA_UP : Mobile.NOKIA_DOWN);
        else if (k == KeyEvent.VK_LEFT || k == KeyEvent.VK_RIGHT) move(k == KeyEvent.VK_LEFT ? -1 : 1);
        else if (k == KeyEvent.VK_ENTER) edit("\n");
        else if (k == KeyEvent.VK_BACK_SPACE) edit("\b");
        else if (k == KeyEvent.VK_DELETE) edit("\177");
        else if (e.getKeyChar() != KeyEvent.CHAR_UNDEFINED && !Character.isISOControl(e.getKeyChar()))
            edit(String.valueOf(e.getKeyChar()));
        return true;
    }
    private static Object previous;
    private static int caret;
    static void move(int direction) { update(null, direction); }
    static void edit(String ch) { update(ch, 0); }
    private static synchronized void update(String ch, int direction) {
        Displayable d = screen();
        TextBox box = d instanceof TextBox ? (TextBox)d : null;
        TextField f = field(d);
        if (box == null && f == null) return;
        if ("\n".equals(ch)) { d.doDefaultCommand(); return; }
        int flags = box != null ? box.getConstraints() : f.getConstraints();
        if ((flags & TextField.UNEDITABLE) != 0) return;
        String s = box != null ? box.getString() : f.getString();
        if (s == null) s = "";
        Object owner = box != null ? box : f;
        if (previous != owner || caret > s.length()) caret = s.length();
        previous = owner;
        int end = caret;
        if (direction != 0) {
            if (caret + direction >= 0 && caret + direction <= s.length()) caret = s.offsetByCodePoints(caret, direction);
            return;
        }
        if (ch.equals("\b")) { if (caret == 0) return; caret = s.offsetByCodePoints(caret,-1); ch = ""; }
        if (ch.equals("\177")) { if (end == s.length()) return; end = s.offsetByCodePoints(end,1); ch = ""; }
        String next = s.substring(0,caret) + ch + s.substring(end);
        if (next.length() > (box != null ? box.getMaxSize() : f.getMaxSize())) return;
        if ((flags & TextField.CONSTRAINT_MASK) == TextField.NUMERIC && !next.matches("-?[0-9]*")) return;
        caret += ch.length();
        if (box != null) box.setString(next);
        else {
            f.setString(next);
            if (((Form)d).listener != null) ((Form)d).listener.itemStateChanged(f);
        }
        if (screen() == d) d.render();
    }
}
