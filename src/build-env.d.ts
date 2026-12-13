/// <reference types="vite/client" />
declare const __CAMPAIGN_PREVIEW__: boolean
declare const __BUILD_INFO__: { version: string; hash: string; date: string }

declare module '*.webp' {
  const url: string
  export default url
}

declare module '*.svg' {
  const url: string
  export default url
}

declare module "*.png" { const url: string; export default url }
