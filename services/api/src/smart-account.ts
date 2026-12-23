// Testnet settings for OpenZeppelin smart accounts through Smart Account Kit
// (github.com/kalepail/smart-account-kit, demo/.env.example and README).
// These point at contracts and a relayer proxy run by others: they are inputs you
// can override with environment variables, not part of this project.
// The relayer proxy is a public testnet service; it can go away or rate-limit.

export interface SmartAccountConfig {
  account_wasm_hash: string;
  webauthn_verifier: string;
  relayer_url: string;
}

export const SMART_ACCOUNT_TESTNET: SmartAccountConfig = {
  account_wasm_hash: process.env.SMART_ACCOUNT_WASM_HASH ?? "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthn_verifier: process.env.SMART_ACCOUNT_WEBAUTHN_VERIFIER ?? "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayer_url: process.env.SMART_ACCOUNT_RELAYER_URL ?? "https://smart-account-relayer-proxy.sdf-ecosystem.workers.dev",
};
