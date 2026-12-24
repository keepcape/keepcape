import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import OrdersPage from '@/components/user-center/OrdersPage.vue'
import { setHostContext } from '@/hostContext'

const get = vi.fn()

const mountOrders = () => {
  const pinia = createPinia()
  return mount(OrdersPage, {
    global: {
      plugins: [pinia],
    },
  })
}

const setOrdersHost = () => {
  setHostContext({
    apiClient: { get },
    settings: { appearance: { language: 'en-US' } },
  } as never)
}

describe('OrdersPage', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    get.mockReset()
  })

  it('shows an empty state when there is no host context', async () => {
    setHostContext(undefined as never)
    const wrapper = mountOrders()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-orders"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-orders-empty"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('No orders yet.')
  })

  it('renders order cards from the search API', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        itemList: [
          {
            title: 'Annual VIP',
            payStatus: 1,
            goodsType: 3,
            purchasetype: 2,
            paymentPlatform: 'alipay',
            currency: 'CNY',
            currencySymbol: '¥',
            totalMoney: 99,
            id: 'order-1',
            payOrderId: 'pay-1',
            createTime: '2026-01-02T03:04:05Z',
            payTime: '2026-01-02T03:05:05Z',
          },
          {
            title: 'Storage pack',
            payStatus: 1,
            id: 10086,
          },
        ],
      },
    })
    setOrdersHost()
    const wrapper = mountOrders()
    await flushPromises()
    expect(get).toHaveBeenCalledWith('/reader/order/search', { ps: 100, cp: 1 }, true)
    const card = wrapper.get('[data-id="user-center-order-order-1"]')
    expect(card.text()).toContain('Annual VIP')
    expect(card.text()).toContain('Finished')
    expect(card.text()).toContain('Membership')
    expect(card.text()).toContain('Subscription')
    expect(card.text()).toContain('Alipay')
    expect(card.text()).toContain('CNY')
    expect(card.text()).toContain('¥99.00')
    expect(card.text()).toContain('order-1')
    expect(card.text()).not.toContain('pay-1')
    expect(wrapper.get('[data-id="user-center-order-10086"]').text()).toContain('10086')
    expect(wrapper.find('[data-id="user-center-orders-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-orders-pager"]').exists()).toBe(false)
  })

  it('shows the pager only when there is more than one page', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        totalPage: 2,
        itemList: [{ title: 'Annual VIP', payStatus: 1, id: 'order-1' }],
      },
    })
    setOrdersHost()
    const wrapper = mountOrders()
    await flushPromises()
    const pager = wrapper.get('[data-id="user-center-orders-pager"]')
    expect(pager.text()).toContain('1 / 2')
    expect(pager.text()).toContain('Previous')
    expect(pager.text()).toContain('Next')
    const buttons = pager.findAll('button')
    expect(buttons).toHaveLength(2)
    await buttons[1].trigger('click')
    await flushPromises()
    expect(get).toHaveBeenLastCalledWith('/reader/order/search', { ps: 100, cp: 2 }, true)
  })

  it('shows an empty state when the API returns no orders', async () => {
    get.mockResolvedValue({ success: true, data: { itemList: [] } })
    setOrdersHost()
    const wrapper = mountOrders()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-orders-empty"]').exists()).toBe(true)
  })

  it('shows an error when the search API fails', async () => {
    get.mockResolvedValue({ success: false, description: 'denied' })
    setOrdersHost()
    const wrapper = mountOrders()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-orders-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Could not load orders.')
  })
})
