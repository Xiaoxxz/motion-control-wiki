import { FolderPage } from "./.quartz/plugins"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"

// Keep chapter landing pages in the same numeric order as the Explorer.
const sectionOrder = new Intl.Collator("zh-CN", { numeric: true })
FolderPage({
  sort: (a, b) => sectionOrder.compare(a.slug ?? "", b.slug ?? ""),
})

const config = await loadQuartzConfig()
config.plugins.transformers.push({
  name: "MotionLabs",
  externalResources: () => ({
    js: [
      {
        loadTime: "afterDOMReady",
        contentType: "inline",
        spaPreserve: true,
        script: `document.addEventListener("nav", async () => {
        const lab = document.querySelector("article [data-motion-lab]")
        if (lab) {
          const lifecycle = new AbortController()
          window.addCleanup(() => lifecycle.abort())
          const { mountLab } = await import(new URL("motion-labs.js", window.quartzStaticUrl))
          if (!lifecycle.signal.aborted && lab.isConnected) mountLab(lab, lifecycle.signal)
        }
      })`,
      },
    ],
  }),
})
export default config
export const layout = await loadQuartzLayout()
