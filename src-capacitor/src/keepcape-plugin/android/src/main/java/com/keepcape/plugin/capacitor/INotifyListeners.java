package com.keepcape.plugin.capacitor;

import com.getcapacitor.JSObject;

public interface INotifyListeners {
    void notifyListeners(String eventName, JSObject data);
}
