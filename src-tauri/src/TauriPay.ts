import { getAllWindows } from '@tauri-apps/api/window'
import { WebPayment } from '@/payment/WebPayment'

const POPUP_LABEL_PREFIX = 'app-popup-'

export class TauriPay extends WebPayment {
  protected override closePayWindow(payWindow?: Window | null) {
    try {
      super.closePayWindow(payWindow)
    } catch {
      // The opener handle can already be gone after the pay page navigates.
    }
    void this.closeOwnedPopups()
  }

  private closeOwnedPopups = async () => {
    const windows = await getAllWindows()
    await Promise.all(
      windows
        .filter((item) => item.label.startsWith(POPUP_LABEL_PREFIX))
        .map((item) => item.close().catch(() => undefined)),
    )
  }
}
