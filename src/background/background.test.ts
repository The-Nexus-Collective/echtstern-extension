import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS_STORAGE_KEY } from '../shared/settings'

let syncStore: Record<string, unknown>
let fetchMock: ReturnType<typeof vi.fn>
let handleRuntimeMessage: typeof import('./background').handleRuntimeMessage

const createBrowserMock = () => ({
  runtime: {
    id: 'test-extension-id',
    onMessage: {
      addListener: vi.fn(),
    },
  },
  action: {
    openPopup: vi.fn(),
  },
  storage: {
    sync: {
      get: vi.fn(async (key: string) => (key in syncStore ? { [key]: syncStore[key] } : {})),
    },
  },
})

beforeEach(async () => {
  vi.resetModules()
  syncStore = {}
  fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({ matches: [] }),
  }))
  vi.stubGlobal('chrome', createBrowserMock())
  vi.stubGlobal('fetch', fetchMock)
  ;({ handleRuntimeMessage } = await import('./background'))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const senderForThisExtension = { id: 'test-extension-id' } as chrome.runtime.MessageSender

describe('handleRuntimeMessage', () => {
  it('blocks FETCH_ECHTSTERN_MATCHES without calling fetch when shareAnonymousStats is false', async () => {
    syncStore[SETTINGS_STORAGE_KEY] = { shareAnonymousStats: false }

    const response = await new Promise<unknown>((resolve) => {
      const keepOpen = handleRuntimeMessage(
        {
          type: 'FETCH_ECHTSTERN_MATCHES',
          candidates: [{ name: 'Test', displayedRating: 4.5, reviewCount: 10, cid: '1' }],
        },
        senderForThisExtension,
        resolve,
      )
      expect(keepOpen).toBe(true)
    })

    expect(response).toEqual({ ok: false, matches: [] })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('blocks SEND_ECHTSTERN_OBSERVATION without calling fetch when shareAnonymousStats is false', async () => {
    syncStore[SETTINGS_STORAGE_KEY] = { shareAnonymousStats: false }

    const response = await new Promise<unknown>((resolve) => {
      const keepOpen = handleRuntimeMessage(
        {
          type: 'SEND_ECHTSTERN_OBSERVATION',
          payload: {
            placeKey: 'google-cid:1',
            sourceUrl: 'https://www.google.com/maps?cid=1',
            rating: 4.5,
            displayedRating: 4.5,
            reviewCount: 10,
            locale: 'de',
            installId: 'install-1',
            schemaVersion: 1,
          },
        },
        senderForThisExtension,
        resolve,
      )
      expect(keepOpen).toBe(true)
    })

    expect(response).toEqual({
      ok: false,
      retryable: false,
      error: 'Anonymous observation sharing is disabled.',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ignores malformed messages and mismatched sender IDs', () => {
    const sendResponse = vi.fn()

    expect(handleRuntimeMessage(null, senderForThisExtension, sendResponse)).toBe(false)
    expect(handleRuntimeMessage('invalid', senderForThisExtension, sendResponse)).toBe(false)
    expect(
      handleRuntimeMessage(
        { type: 'FETCH_ECHTSTERN_MATCHES', candidates: [] },
        { id: 'other-extension-id' } as chrome.runtime.MessageSender,
        sendResponse,
      ),
    ).toBe(false)
    expect(sendResponse).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
