import { BaseApp } from '@zeppos/zml/base-app'

App(
  BaseApp({
    // Shared between pages. Each page is bundled separately, so module-level
    // variables are NOT shared; see lib/state/app-state.js.
    globalData: { cache: {} },
    onCreate() {},
    onDestroy() {},
  }),
)
