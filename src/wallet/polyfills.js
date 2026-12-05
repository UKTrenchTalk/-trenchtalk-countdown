// Solana libraries expect Node's Buffer/global in the browser. Imported first by
// the wallet page so it runs before @solana/web3.js and @solana/spl-token.
import { Buffer } from "buffer";

if (typeof globalThis.Buffer === "undefined") globalThis.Buffer = Buffer;
if (typeof globalThis.global === "undefined") globalThis.global = globalThis;
if (typeof globalThis.process === "undefined") globalThis.process = { env: {}, browser: true, version: "" };
