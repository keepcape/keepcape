package com.keepcape.plugin.capacitor.tts;

import java.util.concurrent.CompletableFuture;

/**
 * 可销毁接口
 */
public interface IDispose {
    /**
     * 销毁对象
     */
    CompletableFuture<Void> dispose();
}






