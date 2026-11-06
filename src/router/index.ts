import { createRouter, createWebHistory } from 'vue-router'
import { getViteAssetBaseUrl } from '@/config/assetBase'

export const router = createRouter({
  history: createWebHistory(getViteAssetBaseUrl() ? '/' : import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@/pages/HomePage.vue'),
    },
    {
      path: '/index.html',
      name: 'index',
      component: () => import('@/pages/HomePage.vue'),
    },
    {
      path: '/google-drive-picker',
      name: 'google-drive-picker',
      component: () => import('@/pages/GoogleDrivePickerPage.vue'),
    },
  ],
})
