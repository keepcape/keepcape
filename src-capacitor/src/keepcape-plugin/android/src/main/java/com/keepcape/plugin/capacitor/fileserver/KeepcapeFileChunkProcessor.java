package com.keepcape.plugin.capacitor.fileserver;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;

import io.qrclip.plugins.capfilechunk.FileChunkProcessor;

public class KeepcapeFileChunkProcessor extends FileChunkProcessor {

    private final int mReadingChunkSize = 512 * 1024;
    private ContentResolver contentResolver;

    public KeepcapeFileChunkProcessor(ContentResolver contentResolver) {
        this.contentResolver = contentResolver;
    }

    /// ////////////////////////////////////////////////////////////
    // ENCRYPT BUFFER
//    @Override
    public byte[] getFileChunk(String tFilePath, int tOffset, int tSize) {
        byte[] tBuffer = new byte[tSize];
        if(tFilePath.startsWith("/")){
            tFilePath = tFilePath.substring(1);
        }
        if (tFilePath.startsWith("content://")) {
            Uri uri = Uri.parse(tFilePath);
            try (InputStream inputStream = contentResolver.openInputStream(uri)) {
                if (inputStream == null) {
                    return new byte[0];
                }

                long skippedBytes = inputStream.skip(tOffset);
                if (skippedBytes < tOffset) {
                    return new byte[0];
                }
                int read = inputStream.read(tBuffer, 0, tSize);
                return copyReadBytes(tBuffer, read);
            } catch (Exception e) {
                e.printStackTrace();
                return new byte[0];
            }
        } else {
            if(tFilePath.startsWith("file://")){
                tFilePath = tFilePath.substring(7);
            }
            byte[] fromFile = readRandomAccess(tFilePath, tOffset, tSize);
            if (fromFile.length > 0 || !tFilePath.contains("%")) {
                return fromFile;
            }
            String decoded = Uri.decode(tFilePath);
            if (decoded == null || decoded.equals(tFilePath)) {
                return fromFile;
            }
            return readRandomAccess(decoded, tOffset, tSize);
        }
    }

    private byte[] readRandomAccess(String filePath, int offset, int size) {
        byte[] buffer = new byte[size];
        try (RandomAccessFile randomAccessFile = new RandomAccessFile(filePath, "r")) {
            randomAccessFile.seek(offset);
            int read = randomAccessFile.read(buffer, 0, size);
            return copyReadBytes(buffer, read);
        } catch (IOException e) {
            return new byte[0];
        }
    }

    private byte[] copyReadBytes(byte[] buffer, int read) {
        if (read <= 0) {
            return new byte[0];
        }
        if (read == buffer.length) {
            return buffer;
        }
        byte[] actual = new byte[read];
        System.arraycopy(buffer, 0, actual, 0, read);
        return actual;
    }
}
