import { Capacitor } from '@capacitor/core'
import { FileChunkManager } from './file-chunk.manager'

export class FileChunkManagerHelper {
  private static mFileChunkManager: FileChunkManager
  static async getFileChunkManager(): Promise<FileChunkManager> {
    if (!this.mFileChunkManager || !this.mFileChunkManager.getFileChunkServerInfo().ready) {
      await this.startServer()
    }
    return this.mFileChunkManager
  }
  private static async startServer() {
    if (!this.mFileChunkManager) {
      this.mFileChunkManager = new FileChunkManager(Capacitor.getPlatform() === 'android')
    }
    await this.mFileChunkManager.startServer({
      encryption: false,
      chunkSize: 8 * 1024 * 1024,
    });
  }

  static dispose() {
    if (this.mFileChunkManager) {
      this.mFileChunkManager.stopServer();
    }
  }
}