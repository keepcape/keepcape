import { createPinia } from 'pinia'
import { createApp } from 'vue'
import '@/style.css'
import BookshelfCoverPerfApp from './BookshelfCoverPerfApp.vue'

const app = createApp(BookshelfCoverPerfApp)
app.use(createPinia())
app.mount('#app')
