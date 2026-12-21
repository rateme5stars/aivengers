import type { Api, ApiEvents, ApiLocal } from '../shared/api'

declare global {
  interface Window {
    api: Api & ApiEvents & ApiLocal
  }
}
