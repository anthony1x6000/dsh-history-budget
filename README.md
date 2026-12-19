# dsh-history-budget

DeepSeek Harness Web plugin: caps each ordinary history page at **50 messages**
so huge conversations open and load earlier faster.

## Behavior

- The Web client normally asks the Host for up to 500 messages each time a
  session opens or **Load earlier** runs. This bundle clamps that request to 50
  messages before it leaves the browser. The Host still validates and paginates
  the request and returns the newest page in the usual tail-first order.
- The newest messages appear first; **Load earlier** keeps walking backwards
  through the journal, so older history stays reachable in 50-message pages.
- Turn jumps keep their larger page budget: a request whose turn window asks
  for 200 messages (`minMessages` 200) is not changed.
- Requests already at or below 50 messages, requests without a valid
  `maxMessages`, and requests with an invalid turn window are forwarded
  unchanged, so Host validation is never masked.
- The wrapper lives in the browser's `remote.session` namespace for the life
  of the plugin fiber. Disabling the bundle restores stock paging.

## Why

A long session's opening snapshot and **Load earlier** page can each transfer
tens of megabytes of records and render thousands of DOM nodes at once, which
makes opening and scrolling feel slow. Smaller pages trade one extra click for
much less transfer, fewer rendered flows, and lower memory use.

## Install

Install the bundle through **Plugins** using a GitHub source spec such as
`github:anthony1x6000/dsh-history-budget`, or point it at a local checkout. The
bundle row appears as `history-budget` under `dsh-history-budget`.

## Limitations

- The initial window is 50 messages, so older content needs **Load earlier**
  when the Host reports more history.
- Only the Web client is wrapped. The Host still validates and paginates every
  page; server-side paging rules and stored conversation history are unchanged.
- Web reconnect and gap-repair page requests started by the browser also go
  through the wrapped namespace, so they use the 50-message budget too.
- The client asks for fewer messages; it does not delete or change stored
  conversation history or model context.
- Turn jumps (requests with `turnWindow.minMessages` above 50) are unchanged.

## Development

```sh
npm install
npm test
```

The bundle is plain ESM with no runtime dependencies; its client half uses no
React and no build step.
