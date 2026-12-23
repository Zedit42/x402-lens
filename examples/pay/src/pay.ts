/**
 * Makes one real x402 payment on Stellar testnet and prints what came back.
 *
 * Prints only the public keys and the transaction hash. The seed is generated
 * in memory with `Keypair.random()` and is never written, printed or stored.
 *
 * Run: `pnpm -C examples/pay pay`
 */

import { pay, readTransaction, decodeReceipt } from "./payment.js";

const result = await pay({ log: (line) => process.stdout.write(`${line}\n`) });

process.stdout.write(`\nsettled hash: ${result.hash}\n`);
process.stdout.write(`asset:        ${result.asset}\n`);
process.stdout.write(`amount:       ${result.amount} stroops\n`);
process.stdout.write(`status:       ${String(result.status)}\n`);

const receipt = decodeReceipt(result.responseHeader);
process.stdout.write(`receipt:      success=${String(receipt["success"])}\n`);

const tx = await readTransaction(result.hash);
process.stdout.write(
  `horizon:      successful=${String(tx.successful)} ledger=${String(tx.ledger)} source=${tx.sourceAccount}\n`,
);
