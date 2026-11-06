import './style.css'

const startApp = async () => {
  const { WebAppHost } = await import('./WebAppHost')
  await new WebAppHost().start()
  const { VueActivator } = await import('./VueActivator')
  VueActivator.initializeVue('#app')
}

void startApp()
