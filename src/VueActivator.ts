import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { router } from "./router";

export class VueActivator {
    static initializeVue(rootContainer: string | Element = "#app") {
        const vue = createApp(App);
        vue.use(createPinia());
        vue.use(router);
        vue.mount(rootContainer);
        this.vueInstance = vue;
        return vue;
    }

    private static vueInstance: ReturnType<typeof createApp>;

    static get Vue() {
        return this.vueInstance;
    }
}
