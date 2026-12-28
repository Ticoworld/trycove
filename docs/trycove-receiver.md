# Embedded Trycove wallet receiver

[QuotaCell's receiver module](../../QuotaCell/frontend/src/trycove-receiver.ts) is a TypeScript implementation of the browser side of Trycove's single-tab wallet flow. Copy it into a CCC application with `@ckb-ccc/core` installed. Use QuotaCell's small `trycove-wallet.ts` wrapper as an example of app-specific argument validation.

```ts
import {readTrycoveHandoff, TrycoveWallet} from './trycove-receiver';

const handoff = readTrycoveHandoff('my-app.trycove-wallet');
const trialWallet = handoff && new TrycoveWallet(handoff, {
  issuer: 'https://trycove.netlify.app',
  endpoint: '/api/quota-cell/wallet',
});
```

Pass the resulting wallet to the app's connection and transaction review flow. When there is no handoff, use the app's normal CCC connector. The example endpoint supports the current QuotaCell policy. A Trycove operator must configure each new app's origin, launch URL, funding and signer policy before enabling it. An unmodified CCC application uses the standard Khie flow outside the frame.

The launch fragment carries the session capability and the module removes it from the address bar. Keep the storage scope unique to your application route or workspace. Do not log it or send it to analytics. The receiver sends no cookies and cannot approve on the user's behalf. Serve the embedded route with `frame-ancestors 'self' https://trycove.netlify.app` and retain normal framing restrictions elsewhere. Use HTTPS and test within the frame, since its storage is partitioned by the browser.

Use `canResumePayment` only with the exact transaction already sent for review. Keep that transaction in the app's existing journal and clear the resume marker after it records the signature. The parent must still collect the user's explicit approval. The app is responsible for validating and broadcasting the signed transaction and checking its result on Pudge.
