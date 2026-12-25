import { MAIN_SHELF_ID } from '@/bookshelf/types'

export class VaultSession {
  private masterKey: CryptoKey | null = null
  private masterBytes: Uint8Array | null = null
  private shelfId = MAIN_SHELF_ID
  private shelfPattern = ''
  private screenUnlocked = false

  setMaster = (key: CryptoKey | null, masterBytes?: Uint8Array | null) => {
    this.masterKey = key
    this.masterBytes = key ? (masterBytes ?? null) : null
  }

  getMaster = () => this.masterKey

  getMasterBytes = () => this.masterBytes

  setShelf = (shelfId: string, pattern = '') => {
    this.shelfId = shelfId
    this.shelfPattern = pattern
  }

  getShelfId = () => this.shelfId

  getShelfPattern = () => this.shelfPattern

  isScreenUnlocked = () => this.screenUnlocked

  unlockScreen = (shelfId: string, pattern = '') => {
    this.shelfId = shelfId
    this.shelfPattern = pattern
    this.screenUnlocked = true
  }

  lockScreen = () => {
    this.screenUnlocked = false
    this.masterBytes?.fill(0)
    this.masterKey = null
    this.masterBytes = null
    this.shelfId = MAIN_SHELF_ID
    this.shelfPattern = ''
  }
}

export const vaultSession = new VaultSession()
