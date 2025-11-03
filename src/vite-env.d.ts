/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AUTH_INVITE_REDIRECT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
