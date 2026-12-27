import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type StorageState = Record<string, unknown>

type TrackingModule = typeof import('./tracking')

const PLACE_KEY = 'google-cid:123'

let store: StorageState
let tracking: TrackingModule

const createBrowserMock = () => ({
  storage: {
    local: {
      get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (items: StorageState) => {
        Object.assign(store, items)
      }),
      remove: vi.fn(async () => {}),
    },
  },
})

beforeEach(async () => {
  vi.resetModules()
  store = {}
  vi.stubGlobal('chrome', createBrowserMock())
  tracking = await import('./tracking')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('observation throttle', () => {
  it('allows the first observation for a place', async () => {
    expect(await tracking.shouldSendObservation(PLACE_KEY)).toBe(true)
  })

  it('throttles a repeated no-removals observation within the window', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    await tracking.markObservationSent(PLACE_KEY, { hasRemovedRange: false }, now)

    const soon = new Date(now.getTime() + 60_000)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: false }, soon)).toBe(false)
  })

  it('allows upgrading from a no-removals snapshot to a removed-range snapshot', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    await tracking.markObservationSent(PLACE_KEY, { hasRemovedRange: false }, now)

    const soon = new Date(now.getTime() + 60_000)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: true }, soon)).toBe(true)
  })

  it('does not re-send a removed-range snapshot within the window', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    await tracking.markObservationSent(PLACE_KEY, { hasRemovedRange: true }, now)

    const soon = new Date(now.getTime() + 60_000)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: true }, soon)).toBe(false)
  })

  it('allows any observation again once the throttle window has elapsed', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    await tracking.markObservationSent(PLACE_KEY, { hasRemovedRange: true }, now)

    const later = new Date(now.getTime() + tracking.OBSERVATION_THROTTLE_MS + 1)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: true }, later)).toBe(true)
  })

  it('treats legacy string throttle entries as no-removals for upgrades', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    // Older extension versions stored a bare ISO timestamp string.
    store[tracking.OBSERVATION_THROTTLE_STORAGE_KEY] = { [PLACE_KEY]: now.toISOString() }

    const soon = new Date(now.getTime() + 60_000)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: true }, soon)).toBe(true)
    expect(await tracking.shouldSendObservation(PLACE_KEY, { hasRemovedRange: false }, soon)).toBe(false)
  })

  it('records the removed-range flag when marking an observation as sent', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    await tracking.markObservationSent(PLACE_KEY, { hasRemovedRange: true }, now)

    const state = store[tracking.OBSERVATION_THROTTLE_STORAGE_KEY] as Record<
      string,
      { hasRemovedRange?: boolean; sentAt: string }
    >
    expect(state[PLACE_KEY].hasRemovedRange).toBe(true)
    expect(state[PLACE_KEY].sentAt).toBe(now.toISOString())
  })
})

describe('sanitizePopupMatch and fetchPlaceMatches', () => {
  it('accepts valid match payloads and rejects out-of-bounds or malformed entries', () => {
    const valid = tracking.sanitizePopupMatch({
      confidence: 'exact',
      reason: 'cid',
      place: {
        name: 'Test Place',
        sourceUrl: 'https://www.google.com/maps?cid=123',
        lastObservedAt: '2026-01-01T00:00:00Z',
        rating: 4.5,
        displayedRating: 4.5,
        reviewCount: 120,
        removedRange: { min: 10, max: 20, isOpenEnded: false },
        starBreakdown: { 1: 5, 2: 5, 3: 10, 4: 20, 5: 80 },
      },
    })
    expect(valid.confidence).toBe('exact')
    expect(valid.place?.removedRange).toEqual({ min: 10, max: 20, isOpenEnded: false })

    const hugeRange = tracking.sanitizePopupMatch({
      confidence: 'exact',
      reason: 'cid',
      place: {
        name: 'Poisoned',
        sourceUrl: 'https://www.google.com/maps?cid=1',
        lastObservedAt: null,
        rating: 4.5,
        displayedRating: 4.5,
        reviewCount: 100,
        removedRange: { min: 1_000_000, max: 1_000_000, isOpenEnded: false },
        starBreakdown: null,
      },
    })
    expect(hugeRange).toEqual({ confidence: 'none', reason: 'invalid_removed_range', place: null })

    const invertedRange = tracking.sanitizePopupMatch({
      confidence: 'high',
      reason: 'match',
      place: {
        name: 'Inverted',
        sourceUrl: 'https://www.google.com/maps?cid=2',
        lastObservedAt: null,
        rating: 4.0,
        displayedRating: 4.0,
        reviewCount: 50,
        removedRange: { min: 30, max: 10, isOpenEnded: false },
        starBreakdown: null,
      },
    })
    expect(invertedRange).toEqual({ confidence: 'none', reason: 'invalid_removed_range', place: null })

    const badRating = tracking.sanitizePopupMatch({
      confidence: 'high',
      reason: 'match',
      place: {
        name: 'Bad Rating',
        sourceUrl: 'https://www.google.com/maps?cid=3',
        lastObservedAt: null,
        rating: Number.NaN,
        displayedRating: 99,
        reviewCount: 10,
        removedRange: null,
        starBreakdown: null,
      },
    })
    expect(badRating).toEqual({ confidence: 'none', reason: 'invalid_place_metrics', place: null })

    const badBreakdown = tracking.sanitizePopupMatch({
      confidence: 'exact',
      reason: 'cid',
      place: {
        name: 'Bad Stars',
        sourceUrl: 'https://www.google.com/maps?cid=4',
        lastObservedAt: null,
        rating: 4.2,
        displayedRating: 4.2,
        reviewCount: 10,
        removedRange: null,
        starBreakdown: { 1: -5, 2: 0, 3: 0, 4: 0, 5: 10 },
      },
    })
    expect(badBreakdown.confidence).toBe('exact')
    expect(badBreakdown.place?.starBreakdown).toBeNull()
  })

  it('preserves index alignment and passes credentials: omit and referrerPolicy: no-referrer', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        matches: [
          {
            confidence: 'exact',
            reason: 'cid',
            place: {
              name: 'Valid',
              sourceUrl: 'https://www.google.com/maps?cid=1',
              lastObservedAt: null,
              rating: 4.5,
              displayedRating: 4.5,
              reviewCount: 10,
              removedRange: null,
              starBreakdown: null,
            },
          },
          {
            confidence: 'exact',
            reason: 'cid',
            place: {
              name: 'Huge',
              sourceUrl: 'https://www.google.com/maps?cid=2',
              lastObservedAt: null,
              rating: 4.5,
              displayedRating: 4.5,
              reviewCount: 10,
              removedRange: { min: 1_000_000, max: 1_000_000, isOpenEnded: false },
              starBreakdown: null,
            },
          },
        ],
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const matches = await tracking.fetchPlaceMatches([
      { name: 'Valid', displayedRating: 4.5, reviewCount: 10, cid: '1' },
      { name: 'Huge', displayedRating: 4.5, reviewCount: 10, cid: '2' },
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const fetchInit = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(fetchInit.credentials).toBe('omit')
    expect(fetchInit.referrerPolicy).toBe('no-referrer')

    expect(matches).toHaveLength(2)
    expect(matches?.[0].confidence).toBe('exact')
    expect(matches?.[0].place?.name).toBe('Valid')
    expect(matches?.[1]).toEqual({ confidence: 'none', reason: 'invalid_removed_range', place: null })
  })
})
