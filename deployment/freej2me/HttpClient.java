// SPDX-License-Identifier: GPL-3.0-or-later
package javax.microedition.io;

import java.io.*;
import java.net.*;

final class HttpClient extends Client implements HttpConnection {
    private final URL url;
    private final HttpURLConnection http;

    HttpClient(URL url, int mode) throws IOException {
        super(mode);
        if (!"http".equals(url.getProtocol()) || url.getUserInfo() != null || url.getHost().isEmpty())
            throw new ConnectionNotFoundException("Invalid HTTP URL");
        this.url = url;
        http = (HttpURLConnection)url.openConnection(Proxy.NO_PROXY);
        http.setInstanceFollowRedirects(false);
        http.setUseCaches(false);
        http.setConnectTimeout(Connector.CONNECT_MS);
        http.setReadTimeout(Connector.READ_MS);
    }
    private boolean started;
    private void prepare() throws IOException {
        checkOpen();
        if (!started) {
            Connector.resolve(url.getHost());
            started = true;
        }
    }
    InputStream input() throws IOException {
        prepare();
        if (http.getResponseCode() >= 400 && http.getErrorStream() != null) return http.getErrorStream();
        return http.getInputStream();
    }
    OutputStream output() throws IOException {
        prepare();
        http.setDoOutput(true);
        return http.getOutputStream();
    }
    void disconnect() { http.disconnect(); }
    public String getURL() { return url.toExternalForm(); }
    public String getHost() { return url.getHost(); }
    public String getProtocol() { return url.getProtocol(); }
    public int getPort() { return url.getPort() < 0 ? url.getDefaultPort() : url.getPort(); }
    public String getFile() { return url.getPath(); }
    public String getQuery() { return url.getQuery(); }
    public String getRef() { return url.getRef(); }
    public String getRequestMethod() { return http.getRequestMethod(); }
    public String getRequestProperty(String key) { return http.getRequestProperty(key); }
    public void setRequestMethod(String method) throws IOException {
        checkOpen();
        if (!GET.equals(method) && !HEAD.equals(method) && !POST.equals(method)) throw new ProtocolException("method");
        http.setRequestMethod(method);
    }
    public void setRequestProperty(String key, String value) throws IOException {
        checkOpen();
        http.setRequestProperty(key, value);
    }
    public int getResponseCode() throws IOException {
        try { prepare(); return http.getResponseCode(); } catch (IOException e) { throw Connector.report(e); }
    }
    public String getResponseMessage() throws IOException { getResponseCode(); return http.getResponseMessage(); }
    public String getHeaderField(String name) throws IOException { getResponseCode(); return http.getHeaderField(name); }
    public String getHeaderField(int n) throws IOException { getResponseCode(); return http.getHeaderField(n); }
    public String getHeaderFieldKey(int n) throws IOException { getResponseCode(); return http.getHeaderFieldKey(n); }
    public int getHeaderFieldInt(String name, int def) throws IOException { getResponseCode(); return http.getHeaderFieldInt(name, def); }
    public long getHeaderFieldDate(String name, long def) throws IOException { getResponseCode(); return http.getHeaderFieldDate(name, def); }
    public long getDate() throws IOException { getResponseCode(); return http.getDate(); }
    public long getExpiration() throws IOException { getResponseCode(); return http.getExpiration(); }
    public long getLastModified() throws IOException { getResponseCode(); return http.getLastModified(); }
    public long getLength() { try { getResponseCode(); return http.getContentLengthLong(); } catch (IOException e) { return -1; } }
    public String getType() { try { getResponseCode(); return http.getContentType(); } catch (IOException e) { return null; } }
    public String getEncoding() { try { getResponseCode(); return http.getContentEncoding(); } catch (IOException e) { return null; } }
}
