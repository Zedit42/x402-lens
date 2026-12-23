/**
 * The two native Stellar Asset Contracts this page knows by name.
 *
 * A SEP-41 `transfer` call names its asset by contract id, and a native XLM
 * payment names the network's own "stellar asset contract". Those two ids are
 * fixed constants of the protocol — they are the same on every deployment of a
 * network — so they can be recognised without a network call:
 *
 *   testnet  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
 *   public   CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA
 *
 * `Asset.native().contractId(Networks.TESTNET)` and
 * `Asset.native().contractId(Networks.PUBLIC)` from @stellar/stellar-sdk
 * produce exactly these two strings (checked offline; see the web tests).
 *
 * Nothing else is recognised. An unknown contract is shown with no unit rather
 * than guessed at: labelling someone's token "XLM" because its id was unfamiliar
 * would be a claim this page cannot support.
 */

/** One asset this page can name from its contract id alone. */
export interface KnownAsset {
  /** The ticker. */
  code: string;
  /** How the asset row reads: the ticker and the fact that it is native. */
  label: string;
}

/** The native asset contract of each network, by contract id. */
const NATIVE: Readonly<Record<string, KnownAsset>> = {
  CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC: {
    code: "XLM",
    label: "XLM (native)",
  },
  CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA: {
    code: "XLM",
    label: "XLM (native)",
  },
};

/**
 * Names a contract, when its id is one of the two native asset contracts.
 *
 * @param contract - The contract id the decoder read out of the transfer call.
 * @returns The asset, or null for a contract this page does not know.
 */
export function knownAsset(contract: string): KnownAsset | null {
  return NATIVE[contract] ?? null;
}
