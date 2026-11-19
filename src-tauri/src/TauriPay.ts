import { WebPayment } from '@/payment/WebPayment'
import { closeOwnedPopup } from './closeAppPopups'

export class TauriPay extends WebPayment {
  protected override closePayWindow(payWindow?: Window | null) {
    closeOwnedPopup(payWindow)
  }
}
