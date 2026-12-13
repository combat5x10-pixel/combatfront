// Tests must use an explicit fake fetcher for remote behavior. No test may
// spend the owner's model budget or transmit fixtures to an external service.
globalThis.fetch=async()=>{throw new Error('Network disabled in tests: inject a fake fetcher')}
