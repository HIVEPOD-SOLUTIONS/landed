import { StrKey } from "@stellar/stellar-sdk";
export { NETWORK_PASSPHRASE, ONE } from "@fallbackpay/shared";
export const StrKeyHelpers = { contract: (n: number): string => StrKey.encodeContract(Buffer.alloc(32, n)) };
