import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { MAIN_SHELF_ID } from '@/bookshelf/types'
import { defaultArgonParams, type ArgonParams } from '@/crypto/types'
import { MIN_ENCRYPTION_PASSWORD_LENGTH } from '@/lock'
import type { IKVStorage } from '@/storage/IKVStorage'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import { VaultRepository } from '@/vault/VaultRepository'
import { vaultSession } from '@/vault/VaultSession'

export const useVaultStore = defineStore('vault', () => {
  const isReady = ref(false)
  const isBound = ref(false)
  const needsSetup = ref(true)
  const needsPatternSetup = ref(false)
  const isLocked = ref(true)
  const isBusy = ref(false)
  const errorMessage = ref('')
  const hasMaster = ref(false)
  const isHiddenShelf = computed(() => vaultSession.getShelfId() !== MAIN_SHELF_ID)

  const syncMasterFlag = () => {
    hasMaster.value = Boolean(vaultSession.getMasterBytes())
  }
  let repository: VaultRepository | null = null
  let boundKv: IKVStorage | null = null

  const bindKv = (kv: IKVStorage, argonParams: ArgonParams = defaultArgonParams) => {
    boundKv = kv
    repository = new VaultRepository(kv, argonParams)
    isBound.value = true
  }

  const repo = () => {
    if (!repository || !boundKv) {
      throw new Error('Vault storage is not bound')
    }
    return repository
  }

  const hydrate = async () => {
    const state = await repo().load()
    needsSetup.value = !state.meta
    needsPatternSetup.value = Boolean(state.meta) && !state.dailyWrap
    isLocked.value = true
    hasMaster.value = false
    isReady.value = true
  }

  const enterShelf = (shelfId: string, pattern: string) => {
    vaultSession.unlockScreen(shelfId, pattern)
    isLocked.value = false
    needsSetup.value = false
    needsPatternSetup.value = false
    errorMessage.value = ''
  }

  const setupVault = async (password: string, pattern: string) => {
    if (password.length < MIN_ENCRYPTION_PASSWORD_LENGTH) {
      throw new Error('PASSWORD_TOO_SHORT')
    }
    isBusy.value = true
    errorMessage.value = ''
    try {
      const created = await repo().createVault(password)
      vaultSession.setMaster(created.dek, created.dekBytes)
      syncMasterFlag()
      await repo().saveDailyPattern(pattern, created.dekBytes)
      enterShelf(MAIN_SHELF_ID, pattern)
    } catch (error) {
      vaultSession.lockScreen()
      syncMasterFlag()
      throw error
    } finally {
      isBusy.value = false
    }
  }

  const unlockWithPassword = async (password: string) => {
    isBusy.value = true
    errorMessage.value = ''
    try {
      const unlocked = await repo().unlockWithPassword(password)
      vaultSession.setMaster(unlocked.dek, unlocked.dekBytes)
      syncMasterFlag()
      const state = await repo().load()
      if (!state.dailyWrap) {
        needsPatternSetup.value = true
        isLocked.value = true
        return
      }
      enterShelf(await repo().getDailyShelfId(), '')
    } catch {
      errorMessage.value = 'Wrong data password'
      throw new Error('INVALID_PASSWORD')
    } finally {
      isBusy.value = false
    }
  }

  const unlockWithPattern = async (pattern: string) => {
    isBusy.value = true
    errorMessage.value = ''
    try {
      try {
        const unlocked = await repo().unlockWithDailyPattern(pattern)
        vaultSession.setMaster(unlocked.dek, unlocked.dekBytes)
        syncMasterFlag()
        enterShelf(await repo().getDailyShelfId(), pattern)
        return
      } catch {
        // Hidden shelves use their own local wrap when that step lands.
      }
      const hidden = await repo().matchHiddenShelf(pattern)
      if (!hidden) {
        errorMessage.value = 'Wrong pattern'
        throw new Error('INVALID_PASSWORD')
      }
      const unlocked = await repo().unlockHiddenShelf(pattern, hidden)
      vaultSession.setMaster(unlocked.dek, unlocked.dekBytes)
      syncMasterFlag()
      enterShelf(hidden.id, pattern)
    } finally {
      isBusy.value = false
    }
  }

  const saveDailyPattern = async (pattern: string) => {
    const master = vaultSession.getMasterBytes()
    if (!master) {
      throw new Error('VAULT_LOCKED')
    }
    isBusy.value = true
    errorMessage.value = ''
    try {
      await repo().saveDailyPattern(pattern, master)
      enterShelf(MAIN_SHELF_ID, pattern)
    } finally {
      isBusy.value = false
    }
  }

  const lock = async () => {
    vaultSession.lockScreen()
    syncMasterFlag()
    isLocked.value = true
    errorMessage.value = ''
    try {
      useWorkspaceStore().exitWorkspace()
    } catch {
      // Workspace may not be ready.
    }
    try {
      const bookshelf = useBookshelfStore()
      bookshelf.resources = []
      bookshelf.folders = []
    } catch {
      // Bookshelf may not be ready.
    }
  }

  return {
    isReady,
    isBound,
    needsSetup,
    needsPatternSetup,
    isLocked,
    isBusy,
    errorMessage,
    hasMaster,
    isHiddenShelf,
    bindKv,
    hydrate,
    setupVault,
    unlockWithPassword,
    unlockWithPattern,
    saveDailyPattern,
    lock,
  }
})
