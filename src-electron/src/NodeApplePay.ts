import { inAppPurchase, ipcMain, WebContents } from 'electron'
import { ApiBridgeKeys } from './ApiBridgeKeys'

type AppleQueueTransaction = Electron.Transaction & {
    originalTransactionIdentifier?: string
}

const toReceiptPayload = (transaction: AppleQueueTransaction) => {
    const payment = transaction.payment
    return {
        productId: payment?.productIdentifier,
        transaction: {
            transactionIdentifier: transaction.transactionIdentifier,
            originalTransactionIdentifier: transaction.originalTransactionIdentifier,
            transactionDate: transaction.transactionDate,
            payment: {
                productIdentifier: payment?.productIdentifier,
            },
        },
    }
}

export class NodeApplePay {
    constructor(public readonly webContents: WebContents) {

        ipcMain.on(ApiBridgeKeys.VerifyReceiptResultKey, (e, argv) => {
            const result = argv;
            if (result?.success) {
                inAppPurchase.finishTransactionByDate(result.data.transaction.transactionDate)
            }
        })

        inAppPurchase.on('transactions-updated', (event: any, transactions: Electron.Transaction[]) => {
            if (!Array.isArray(transactions)) {
                return
            }

            for (const transaction of transactions) {
                const payment = transaction.payment

                switch (transaction.transactionState) {
                    case 'purchasing':
                        console.log(`Purchasing ${payment.productIdentifier}...`)
                        break

                    case 'purchased':
                        console.log(`${payment.productIdentifier} purchased.`)
                        this.webContents.send(ApiBridgeKeys.VerifyReceiptKey, toReceiptPayload(transaction))
                        break

                    case 'failed':
                        console.log(`Failed to purchase ${payment.productIdentifier}.`)
                        this.webContents.send(ApiBridgeKeys.PurchaseFailedKey, {
                            productId: payment.productIdentifier,
                            errorCode: transaction.errorCode,
                            errorMessage: transaction.errorMessage,
                        })
                        inAppPurchase.finishTransactionByDate(transaction.transactionDate)
                        break

                    case 'restored':
                        console.log(`The purchase of ${payment.productIdentifier} has been restored.`)
                        this.webContents.send(ApiBridgeKeys.VerifyReceiptKey, toReceiptPayload(transaction))
                        break

                    case 'deferred':
                        console.log(`The purchase of ${payment.productIdentifier} has been deferred.`)
                        break

                    default:
                        break
                }
            }
        })
    }

    async canMakePayments() {
        return inAppPurchase.canMakePayments()
    }

    async purchaseProduct(productId: string, options: { quantity: number, userId: string }) {
        const success = await inAppPurchase.purchaseProduct(productId, {
            quantity: options?.quantity,
            username: options?.userId?.toString()
        })
        return success
    }

    async restoreCompletedTransactions() {
        inAppPurchase.restoreCompletedTransactions();
    }

    async getProducts(productIds: string[]) {
        const ids = [...new Set(productIds.map((id) => id.trim()).filter(Boolean))]
        if (!ids.length) {
            return []
        }
        const products = await inAppPurchase.getProducts(ids)
        return products.map((product) => ({
            productId: product.productIdentifier,
            formattedPrice: product.formattedPrice,
            amount: typeof product.price === 'number' ? product.price : undefined,
            currencyCode: product.currencyCode,
        }))
    }
}
