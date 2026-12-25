import { webcrypto } from 'node:crypto'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VaultGate from '@/components/vault/VaultGate.vue'
import { patternLockPoints } from '@/components/lock/patternLockGeometry'
import { testArgonParams } from '@/crypto/types'
import { VaultRepository } from '@/vault/VaultRepository'
import { getHostContext, setHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'
import type { IKVStorage } from '@/storage/IKVStorage'
import { useVaultStore } from '@/stores/useVaultStore'
import { vaultSession } from '@/vault/VaultSession'

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
})

const PATTERN = [0, 1, 2, 5]
const PASSWORD = 'correct-horse'

const createMemoryKv = (): IKVStorage => {
  const tables = new Map<string, Map<string, unknown>>()
  const tableOf = (tableName: string) => {
    const existing = tables.get(tableName)
    if (existing) {
      return existing
    }
    const created = new Map<string, unknown>()
    tables.set(tableName, created)
    return created
  }
  return {
    get: async <T>(tableName: string, key: string) => (tableOf(tableName).get(key) as T) ?? (null as T),
    find: async () => null as never,
    filter: async () => [],
    getAll: async <T>(tableName: string) => tableOf(tableName) as Map<string, T>,
    set: async (tableName, key, content) => {
      tableOf(tableName).set(key, content)
    },
    count: async (tableName) => tableOf(tableName).size,
    delete: async (tableName, key) => {
      tableOf(tableName).delete(key)
    },
    dropTable: async (tableName) => {
      tables.delete(tableName)
    },
    getTableNames: async () => [...tables.keys()],
  }
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))

const drawPattern = async (wrapper: ReturnType<typeof mount>, dots: number[]) => {
  const lock = wrapper.get('[data-id="pattern-lock"]').element as HTMLElement
  lock.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 300,
      height: 300,
      right: 300,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  lock.setPointerCapture = () => undefined
  lock.releasePointerCapture = () => undefined
  lock.hasPointerCapture = () => true
  const points = patternLockPoints()
  const fire = (type: string, index: number) => {
    const point = points[index]
    lock.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: point?.x ?? 0,
        clientY: point?.y ?? 0,
        pointerId: 1,
      }),
    )
  }
  fire('pointerdown', dots[0] ?? 0)
  for (const dot of dots.slice(1)) {
    fire('pointermove', dot)
  }
  fire('pointerup', dots[dots.length - 1] ?? 0)
  await flushPromises()
}

describe('VaultGate', () => {
  let kv: IKVStorage

  beforeEach(() => {
    vaultSession.lockScreen()
    kv = createMemoryKv()
    const host = getHostContext()
    setHostContext({
      ...host,
      storage: {
        ...host.storage,
        kv,
      },
    } as IHostContext)
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.useRealTimers()
    vaultSession.lockScreen()
  })

  const mountGate = async () => {
    const vault = useVaultStore()
    vault.bindKv(kv, testArgonParams)
    const wrapper = mount(VaultGate, {
      slots: {
        default: '<div data-id="vault-slot">shelf</div>',
      },
    })
    await flushPromises()
    return wrapper
  }

  const waitForSlot = async (wrapper: ReturnType<typeof mount>) => {
    await vi.waitFor(() => {
      expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(true)
    })
  }

  it('starts on the intro page and keeps the slot hidden until setup finishes', async () => {
    const wrapper = await mountGate()

    expect(wrapper.find('[data-id="vault-intro"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-intro-logo"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-intro-slogan"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Keepcape')
    expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Privacy and security settings')
    expect(wrapper.text()).toContain('First use: please set a lock pattern and a data password first.')
    expect(wrapper.find('[data-id="vault-intro-pattern-icon"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Lock pattern')
    expect(wrapper.text()).toContain('Used for daily unlock, to prevent others from viewing the app directly.')
    expect(wrapper.find('[data-id="vault-intro-password-icon"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Data password')
    expect(wrapper.text()).toContain('Used to encrypt all data in the app. Set it once and store it securely.')

    await wrapper.get('[data-id="vault-intro-start"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-id="vault-setup-pattern"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-setup-pattern-back"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Set a lock pattern')
    expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(false)

    await drawPattern(wrapper, PATTERN)
    await wait(320)
    await drawPattern(wrapper, PATTERN)
    await flushPromises()
    expect(wrapper.find('[data-id="vault-setup-password"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-setup-password-back"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Set a data password')
    expect(wrapper.get('[data-id="vault-setup-password-lead"]').text()).toBe(
      'Set a password of at least 8 characters.',
    )
    expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-setup-password-confirm"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-password-help"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-password-tip"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="vault-setup-password-input"]').attributes('type')).toBe('text')

    await wrapper.get('[data-id="vault-setup-password-input"]').setValue(PASSWORD)
    await flushPromises()
    expect(wrapper.get('[data-id="vault-setup-password-lead"]').text()).toBe(
      'The password meets the length requirement.',
    )

    await wrapper.get('[data-id="vault-setup-password-input"]').setValue('short')
    await flushPromises()
    expect(wrapper.get('[data-id="vault-setup-password-lead"]').text()).toBe(
      'Set a password of at least 8 characters.',
    )

    await wrapper.get('[data-id="vault-setup-password"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-id="vault-setup-password-error"]').text()).toBe('Enter at least 8 characters')
    expect(wrapper.find('[data-id="vault-setup-password-lead"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="vault-setup-password-input"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('[data-id="vault-setup-password-input"]').classes()).toContain('bg-destructive/5')
    expect(wrapper.find('[data-id="vault-setup-password"]').exists()).toBe(true)

    await wrapper.get('[data-id="vault-generate-password"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-id="vault-setup-password-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="vault-setup-password-lead"]').text()).toBe(
      'The password meets the length requirement.',
    )
    expect(wrapper.get('[data-id="vault-setup-password-input"]').attributes('aria-invalid')).toBe('false')
    expect(wrapper.get('[data-id="vault-setup-password-input"]').classes()).not.toContain('bg-destructive/5')

    const generatedPassword = (wrapper.get('[data-id="vault-setup-password-input"]').element as HTMLInputElement).value
    expect(generatedPassword.length).toBeGreaterThanOrEqual(8)
    expect(wrapper.find('[data-id="vault-generated-password"]').exists()).toBe(false)

    await wrapper.get('[data-id="vault-setup-password-input"]').setValue(PASSWORD)
    await wrapper.get('[data-id="vault-setup-password"]').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-id="vault-setup-password"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-password-confirm"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-password-confirm-back"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="vault-password-confirm-value"]').text()).toContain(PASSWORD)
    expect(wrapper.get('[data-id="vault-password-confirm-warning"]').text()).toContain(
      'Store this password securely. If it is lost, nobody can recover the data.',
    )
    expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-copy-password-icon"]').exists()).toBe(true)

    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    vi.useFakeTimers()
    await wrapper.get('[data-id="vault-copy-password"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(PASSWORD)
    expect(wrapper.find('[data-id="vault-copy-password-copied"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="vault-copy-password"]').classes()).toContain('text-brand-primary')
    await vi.advanceTimersByTimeAsync(3000)
    expect(wrapper.find('[data-id="vault-copy-password-copied"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-copy-password-icon"]').exists()).toBe(true)
    vi.useRealTimers()

    await wrapper.get('[data-id="vault-password-confirm-back"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-id="vault-setup-password"]').exists()).toBe(true)
    expect((wrapper.get('[data-id="vault-setup-password-input"]').element as HTMLInputElement).value).toBe(PASSWORD)

    await wrapper.get('[data-id="vault-setup-password"]').trigger('submit')
    await flushPromises()
    await wrapper.get('[data-id="vault-password-confirm-start"]').trigger('click')
    await waitForSlot(wrapper)

    expect(wrapper.find('[data-id="vault-gate"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-slot"]').exists()).toBe(true)
  })

  it('shows the restyled unlock pages after a vault already exists', async () => {
    const repository = new VaultRepository(kv, testArgonParams)
    const created = await repository.createVault(PASSWORD)
    await repository.saveDailyPattern('0-1-2-5', created.dekBytes)

    const wrapper = await mountGate()
    await vi.waitFor(() => {
      expect(wrapper.find('[data-id="vault-unlock"]').exists()).toBe(true)
    })
    expect(wrapper.find('[data-id="vault-intro-logo"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-intro-slogan"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="vault-unlock-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="vault-setup-panel"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="vault-unlock-panel"]').classes()).not.toContain('bg-white')
    expect(wrapper.get('[data-id="vault-unlock-panel"]').classes()).toContain('mt-auto')
    expect(wrapper.get('[data-id="vault-unlock-panel"]').classes()).toContain('md:mt-0')
    expect(wrapper.text()).toContain('Unlock')
    expect(wrapper.find('[data-id="vault-use-password"]').exists()).toBe(false)
  })
})
