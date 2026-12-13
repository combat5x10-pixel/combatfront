// Public entry point for the @core module.
// Consumers (the web shell, future sandbox app) should import from here
// rather than reaching into internal files.

export * from './types'
export { mechanic1 } from './mechanics/mechanic1/index'
