package com.keepcape.plugin.capacitor.fileserver;

import com.getcapacitor.PluginCall;

public interface IHttpFileServer {
    void startServer(PluginCall call);

    void stopServer(PluginCall call);

    void readFileChunk(PluginCall call);
    void isServerRunning(PluginCall call);
}
