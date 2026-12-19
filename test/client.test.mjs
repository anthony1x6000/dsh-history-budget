import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'

let loaded
let client

before(async () => {
  globalThis.window = {
    __ModuleLoader__: { load: (entry) => { loaded = entry } },
  }
  await import('../client/client.js')
  client = loaded.factory(() => { throw new Error('unexpected require') })
})

const ordinary = () => ({
  maxMessages: 500,
  turnWindow: { minMessages: 50, minTurns: 2 },
})

describe('client entry', () => {
  it('registers under the package id and injects the session namespace', () => {
    assert.equal(loaded.id, 'dsh-history-budget')
    assert.equal(client.name, 'dsh-history-budget-client')
    assert.deepEqual(client.inject, ['remote', 'remote.session'])
    assert.equal(typeof client.apply, 'function')
    assert.equal(typeof client.budgetRequest, 'function')
  })
})

describe('budgetRequest', () => {
  it('clamps an ordinary history request to 50 messages', () => {
    const request = ordinary()
    const next = client.budgetRequest(request)
    assert.notEqual(next, request)
    assert.deepEqual(next, { maxMessages: 50, turnWindow: { minMessages: 50, minTurns: 2 } })
  })

  it('preserves every unrelated field and the turn window', () => {
    const address = { kind: 'session', sessionId: 'abc' }
    const turnWindow = { minMessages: 50, minTurns: 2 }
    const request = {
      address,
      beforeSeq: 45907,
      throughSeq: 47489,
      activate: true,
      assistantStream: true,
      maxMessages: 500,
      turnWindow,
      extra: { nested: 1 },
    }
    const next = client.budgetRequest(request)
    assert.deepEqual(next, { ...request, maxMessages: 50 })
    assert.equal(next.address, address)
    assert.equal(next.turnWindow, turnWindow)
    assert.equal(next.extra, request.extra)
  })

  it('never mutates the input or a frozen request', () => {
    const request = Object.freeze({ maxMessages: 500, turnWindow: Object.freeze({ minMessages: 50, minTurns: 2 }) })
    assert.deepEqual(client.budgetRequest(request), { maxMessages: 50, turnWindow: { minMessages: 50, minTurns: 2 } })
    assert.equal(request.maxMessages, 500)
  })

  it('leaves requests at or below the budget, and missing budgets, unchanged', () => {
    const cases = [
      undefined,
      null,
      'session/page',
      42,
      {},
      { address: { kind: 'session', sessionId: 'abc' } },
      { maxMessages: 50, turnWindow: { minMessages: 50, minTurns: 2 } },
      { maxMessages: 12 },
    ]
    for (const request of cases) {
      assert.equal(client.budgetRequest(request), request, JSON.stringify(request))
    }
  })

  it('clamps a plain 500-message request without a turn window', () => {
    const request = { maxMessages: 500 }
    assert.deepEqual(client.budgetRequest(request), { maxMessages: 50 })
  })

  it('does not mask invalid budgets or invalid turn windows', () => {
    const invalidBudgets = [0, -1, 1.5, NaN, Infinity, '500']
    for (const maxMessages of invalidBudgets) {
      const request = { maxMessages, turnWindow: { minMessages: 50, minTurns: 2 } }
      assert.equal(client.budgetRequest(request), request, String(maxMessages))
    }
    const invalidWindows = [
      { minMessages: 0, minTurns: 2 },
      { minMessages: 50, minTurns: 0 },
      { minMessages: 1.5, minTurns: 2 },
      { minMessages: 50, minTurns: '2' },
      { minMessages: 500, minTurns: 2 },
    ]
    for (const turnWindow of invalidWindows) {
      const request = { maxMessages: 500, turnWindow }
      assert.equal(client.budgetRequest(request), request, JSON.stringify(turnWindow))
    }
  })

  it('keeps the larger turn-jump window', () => {
    const request = { maxMessages: 500, turnWindow: { minMessages: 200, minTurns: 2 } }
    assert.equal(client.budgetRequest(request), request)
  })
})

function makeService() {
  const calls = []
  const service = {
    ctx: { id: 'service' },
    calls,
  }
  for (const method of ['follow', 'page']) {
    Object.defineProperty(service, method, {
      configurable: true,
      enumerable: true,
      get() {
        const callerCtx = this.ctx
        return (...args) => {
          calls.push({ method, callerCtx, args })
          return `${method}:${args[0]?.maxMessages}:${args.length}`
        }
      },
    })
  }
  return service
}

function makeCtx(service) {
  const cleanups = []
  return {
    remote: { session: service },
    effect(factory) {
      cleanups.push(factory())
    },
    cleanups,
  }
}

describe('apply', () => {
  it('wraps follow and page so the first argument is budgeted and extra arguments survive', () => {
    const service = makeService()
    const ctx = makeCtx(service)
    client.apply(ctx)
    const signal = new AbortController().signal
    const followRequest = { activate: true, assistantStream: true, ...ordinary() }
    assert.equal(service.follow(followRequest, signal), 'follow:50:2')
    assert.equal(service.page({ beforeSeq: 10, ...ordinary() }, signal), 'page:50:2')
    assert.equal(service.calls[0].args[0].maxMessages, 50)
    assert.equal(service.calls[0].args[0].activate, true)
    assert.equal(service.calls[0].args[1], signal)
    assert.equal(service.calls[1].args[0].beforeSeq, 10)
    assert.equal(service.calls[1].args[0].maxMessages, 50)
    assert.equal(ctx.cleanups.length, 1)
  })

  it('keeps the caller context and returns a fresh function on each access', () => {
    const service = makeService()
    const ctx = makeCtx(service)
    client.apply(ctx)
    const descriptor = Object.getOwnPropertyDescriptor(service, 'page')
    const shadow = { ctx: { id: 'caller' } }
    const first = descriptor.get.call(shadow)
    const second = descriptor.get.call(shadow)
    assert.notEqual(first, second)
    first({ maxMessages: 500, turnWindow: { minMessages: 50, minTurns: 2 } })
    assert.equal(service.calls.at(-1).callerCtx, shadow.ctx)
  })

  it('leaves turn jumps and unexpected requests untouched through the wrapper', () => {
    const service = makeService()
    const ctx = makeCtx(service)
    client.apply(ctx)
    const jump = { maxMessages: 500, turnWindow: { minMessages: 200, minTurns: 2 } }
    assert.equal(service.page(jump), 'page:500:1')
    assert.equal(service.calls.at(-1).args[0], jump)
    assert.equal(service.follow(), 'follow:undefined:0')
    assert.equal(service.calls.at(-1).args.length, 0)
  })

  it('restores the original accessors on cleanup', () => {
    const service = makeService()
    const original = ['follow', 'page'].map((method) => Object.getOwnPropertyDescriptor(service, method))
    const ctx = makeCtx(service)
    client.apply(ctx)
    const cleanup = ctx.cleanups[0]
    cleanup()
    assert.deepEqual(Object.getOwnPropertyDescriptor(service, 'follow'), original[0])
    assert.deepEqual(Object.getOwnPropertyDescriptor(service, 'page'), original[1])
    assert.equal(service.page({ maxMessages: 500, turnWindow: { minMessages: 50, minTurns: 2 } }), 'page:500:1')
  })

  it('does not resurrect a method removed while wrapped and leaves a foreign replacement alone', () => {
    const service = makeService()
    const ctx = makeCtx(service)
    client.apply(ctx)
    delete service.follow
    const foreignGet = () => 'foreign'
    Object.defineProperty(service, 'page', { configurable: true, enumerable: true, get: foreignGet })
    const foreignDescriptor = Object.getOwnPropertyDescriptor(service, 'page')
    ctx.cleanups[0]()
    assert.equal(Object.hasOwn(service, 'follow'), false)
    assert.deepEqual(Object.getOwnPropertyDescriptor(service, 'page'), foreignDescriptor)
  })

  it('is a no-op for a missing or non-accessor method', () => {
    const service = { page: () => 'direct' }
    const ctx = makeCtx(service)
    client.apply(ctx)
    assert.equal(service.page({ maxMessages: 500 }), 'direct')
    assert.equal(Object.getOwnPropertyDescriptor(service, 'page').value instanceof Function, true)
    ctx.cleanups[0]()
    assert.equal(service.page({ maxMessages: 500 }), 'direct')
  })
})
