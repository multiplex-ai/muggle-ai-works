/** The step that hands a wallet change to the owner: a request with the billing link, never a checkout the agent opens. */
export const OWNER_WALLET_REQUEST_STEP =
  "raise an owner `wallet` request with the billing link (a refused call's `dashboardUrl`; for a stopped run, the `dashboardUrl` `muggle-remote-wallet-payment-method-list` returns), never a checkout, then run again once the owner answers.";

/** Next step on an empty wallet: the top-up is the owner's. */
export const OWNER_TOP_UP_NEXT_STEP = `The top-up is the owner's step: ${OWNER_WALLET_REQUEST_STEP}`;

/** Next step on a declined auto top-up card: the payment-method change is the owner's. */
export const OWNER_PAYMENT_METHOD_NEXT_STEP = `Updating the payment method is the owner's step: ${OWNER_WALLET_REQUEST_STEP}`;
