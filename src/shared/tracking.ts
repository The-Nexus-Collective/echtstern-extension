import { browser, hasBrowserLocalStorage } from './browserApi'
import { MAX_REMOVED_REVIEW_COUNT } from './parsing'
import type { PopupCandidate, PopupMatch, PopupMatchConfidence, PopupMatchPlace, PopupMatchResponse } from './popup'
import { STAR_VALUES } from './settings'
import type { EstimateResult, RemovedReviewRange, StarBreakdown } from './types'

const MAX_REVIEW_COUNT = 10_000_000
const MAX_MATCH_CANDIDATES = 20
const VALID_MATCH_CONFIDENCES = new Set<PopupMatchConfidence>(['exact', 'high', 'low', 'none'])

export const TRACKING_ENABLED_BY_DEFAULT = true

const DEFAULT_API_BASE_URL = 'https://echtstern.de'

/**
 * Base URL for the ECHTSTERN API. Override for local end-to-end testing by
 * building the extension with `VITE_ECHTSTERN_API_BASE_URL`, e.g.
 * `VITE_ECHTSTERN_API_BASE_URL=http://localhost:3000 pnpm build`. The dev build
 * also injects the matching host permission (see `vite.config.ts`).
 */
export const API_BASE_URL =
  (import.meta.env.VITE_ECHTSTERN_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  DEFAULT_API_BASE_URL

export const TRACKING_ENDPOINT = `${API_BASE_URL}/api/observations`
export const MATCH_ENDPOINT = `${API_BASE_URL}/api/place-matches`
export const OBSERVATION_THROTTLE_MS = 6 * 60 * 60 * 1000

export const INSTALL_ID_STORAGE_KEY = 'echtstern:installId'
export const OBSERVATION_THROTTLE_STORAGE_KEY = 'echtstern:observationThrottle'

export type ObservationPayload = {
  placeKey: string
  placeName?: string
  businessCategory?: string
  websiteUrl?: string
  websiteChecked?: boolean
  sourceUrl: string
  rating: number
  displayedRating: number
  reviewCount: number
  latitude?: number
  longitude?: number
  starBreakdown?: Partial<StarBreakdown>
  removedRange?: Pick<RemovedReviewRange, 'min' | 'max' | 'isOpenEnded'>
  locale: string
  installId: string
  schemaVersion: 1
}

type ObservationThrottleEntry =
  | string
  | {
      hasRemovedRange?: boolean
      sentAt: string
    }
type ObservationThrottleState = Record<string, ObservationThrottleEntry>

type ObservationThrottleOptions = {
  hasRemovedRange?: boolean
}

const isExtensionContextInvalidatedError = (error: unknown): boolean =>
  error instanceof Error && error.message.includes('Extension context invalidated')

export const logTracking = (...args: unknown[]) => {
  void args
}

export const ensureInstallId = async (): Promise<string | null> => {
  if (!hasBrowserLocalStorage() || !browser) {
    return null
  }

  try {
    const stored = await browser.storage.local.get(INSTALL_ID_STORAGE_KEY)
    const existing = stored[INSTALL_ID_STORAGE_KEY]

    if (typeof existing === 'string' && existing) {
      return existing
    }

    const installId = crypto.randomUUID()
    await browser.storage.local.set({ [INSTALL_ID_STORAGE_KEY]: installId })
    return installId
  } catch (error) {
    if (!isExtensionContextInvalidatedError(error)) {
      logTracking('Install ID storage failed', error)
    }
    return null
  }
}

export const shouldSendObservation = async (
  placeKey: string,
  options: ObservationThrottleOptions = {},
  now = new Date(),
): Promise<boolean> => {
  if (!hasBrowserLocalStorage() || !browser) {
    return false
  }

  try {
    const stored = await browser.storage.local.get(OBSERVATION_THROTTLE_STORAGE_KEY)
    const state = (stored[OBSERVATION_THROTTLE_STORAGE_KEY] ?? {}) as ObservationThrottleState
    const lastEntry = state[placeKey]
    const lastSentAt = typeof lastEntry === 'string' ? lastEntry : lastEntry?.sentAt

    if (!lastSentAt) {
      return true
    }

    const elapsed = now.getTime() - new Date(lastSentAt).getTime()
    if (!Number.isFinite(elapsed) || elapsed >= OBSERVATION_THROTTLE_MS) {
      return true
    }

    const lastHadRemovedRange = typeof lastEntry === 'string' ? false : lastEntry?.hasRemovedRange === true
    return options.hasRemovedRange === true && !lastHadRemovedRange
  } catch (error) {
    if (!isExtensionContextInvalidatedError(error)) {
      logTracking('Observation throttle read failed', error)
    }
    return false
  }
}

export const markObservationSent = async (
  placeKey: string,
  options: ObservationThrottleOptions = {},
  now = new Date(),
): Promise<void> => {
  if (!hasBrowserLocalStorage() || !browser) {
    return
  }

  try {
    const stored = await browser.storage.local.get(OBSERVATION_THROTTLE_STORAGE_KEY)
    const state = (stored[OBSERVATION_THROTTLE_STORAGE_KEY] ?? {}) as ObservationThrottleState
    const cutoff = now.getTime() - OBSERVATION_THROTTLE_MS * 4

    const nextState = Object.fromEntries(
      Object.entries(state).filter(([, value]) => {
        const sentAt = typeof value === 'string' ? value : value.sentAt
        return new Date(sentAt).getTime() >= cutoff
      }),
    )
    nextState[placeKey] = {
      hasRemovedRange: options.hasRemovedRange === true,
      sentAt: now.toISOString(),
    }

    await browser.storage.local.set({ [OBSERVATION_THROTTLE_STORAGE_KEY]: nextState })
  } catch (error) {
    if (!isExtensionContextInvalidatedError(error)) {
      logTracking('Observation throttle write failed', error)
    }
  }
}

export const buildObservationPayload = ({
  result,
  placeKey,
  placeName,
  businessCategory,
  websiteUrl,
  websiteChecked,
  sourceUrl,
  latitude,
  longitude,
  locale,
  installId,
}: {
  result: EstimateResult
  placeKey: string
  placeName?: string
  businessCategory?: string
  websiteUrl?: string
  websiteChecked?: boolean
  sourceUrl: string
  latitude?: number
  longitude?: number
  locale: string
  installId: string
}): ObservationPayload => ({
  placeKey,
  placeName,
  businessCategory,
  websiteUrl,
  websiteChecked,
  sourceUrl,
  rating: result.originalRating,
  displayedRating: result.displayedRating ?? result.originalRating,
  reviewCount: result.reviewCount,
  latitude,
  longitude,
  starBreakdown: result.googleStarBreakdown,
  removedRange: result.noRemovedReviews
    ? undefined
    : {
        min: result.removedRange.min,
        max: result.removedRange.max,
        isOpenEnded: result.removedRange.isOpenEnded,
      },
  locale,
  installId,
  schemaVersion: 1,
})

const INVALID_POPUP_MATCH: PopupMatch = {
  confidence: 'none',
  reason: '',
  place: null,
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFiniteInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

const sanitizeOptionalString = (value: unknown, maxLength: number): string | null =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : null

const sanitizeStarBreakdown = (raw: unknown): PopupMatchPlace['starBreakdown'] => {
  if (!isPlainRecord(raw)) {
    return null
  }

  const breakdown = {} as StarBreakdown
  for (const star of STAR_VALUES) {
    const count = raw[String(star)]
    if (!isFiniteInRange(count, 0, MAX_REVIEW_COUNT)) {
      return null
    }
    breakdown[star] = Math.trunc(count)
  }

  return breakdown
}

const sanitizePopupMatchPlace = (
  raw: unknown,
): { place: PopupMatchPlace | null; invalidReason?: string } => {
  if (raw === null || raw === undefined) {
    return { place: null }
  }

  if (!isPlainRecord(raw)) {
    return { place: null, invalidReason: 'invalid_place' }
  }

  if (
    !isFiniteInRange(raw.rating, 0, 5) ||
    !isFiniteInRange(raw.displayedRating, 0, 5) ||
    !isFiniteInRange(raw.reviewCount, 0, MAX_REVIEW_COUNT)
  ) {
    return { place: null, invalidReason: 'invalid_place_metrics' }
  }

  let removedRange: PopupMatchPlace['removedRange'] = null
  if (raw.removedRange !== null && raw.removedRange !== undefined) {
    if (!isPlainRecord(raw.removedRange)) {
      return { place: null, invalidReason: 'invalid_removed_range' }
    }

    const rawMin = raw.removedRange.min
    const rawMax = raw.removedRange.max
    if (
      !isFiniteInRange(rawMin, 0, MAX_REMOVED_REVIEW_COUNT) ||
      !isFiniteInRange(rawMax, 0, MAX_REMOVED_REVIEW_COUNT) ||
      Math.trunc(rawMin) > Math.trunc(rawMax)
    ) {
      return { place: null, invalidReason: 'invalid_removed_range' }
    }

    removedRange = {
      min: Math.trunc(rawMin),
      max: Math.trunc(rawMax),
      isOpenEnded: raw.removedRange.isOpenEnded === true,
    }
  }

  const starBreakdown =
    raw.starBreakdown === null || raw.starBreakdown === undefined
      ? null
      : sanitizeStarBreakdown(raw.starBreakdown)

  return {
    place: {
      name: sanitizeOptionalString(raw.name, 500),
      sourceUrl: typeof raw.sourceUrl === 'string' ? raw.sourceUrl.slice(0, 2_000) : '',
      lastObservedAt: sanitizeOptionalString(raw.lastObservedAt, 64),
      rating: raw.rating,
      displayedRating: raw.displayedRating,
      reviewCount: Math.trunc(raw.reviewCount),
      removedRange,
      starBreakdown,
    },
  }
}

export const sanitizePopupMatch = (raw: unknown): PopupMatch => {
  if (!isPlainRecord(raw)) {
    return INVALID_POPUP_MATCH
  }

  const confidence = raw.confidence
  if (typeof confidence !== 'string' || !VALID_MATCH_CONFIDENCES.has(confidence as PopupMatchConfidence)) {
    return INVALID_POPUP_MATCH
  }

  const reason = typeof raw.reason === 'string' ? raw.reason.slice(0, 200) : ''
  const { place, invalidReason } = sanitizePopupMatchPlace(raw.place)

  if (invalidReason) {
    return {
      confidence: 'none',
      reason: invalidReason,
      place: null,
    }
  }

  return {
    confidence: confidence as PopupMatchConfidence,
    reason,
    place,
  }
}

export const fetchPlaceMatches = async (candidates: PopupCandidate[]): Promise<PopupMatch[] | null> => {
  if (candidates.length === 0) {
    return []
  }

  const boundedCandidates = candidates.slice(0, MAX_MATCH_CANDIDATES)

  try {
    const response = await fetch(MATCH_ENDPOINT, {
      body: JSON.stringify({
        candidates: boundedCandidates.map((candidate) => ({
          name: candidate.name,
          reviewCount: candidate.reviewCount,
          businessCategory: candidate.businessCategory,
          cid: candidate.cid,
        })),
      }),
      credentials: 'omit',
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
      referrerPolicy: 'no-referrer',
    })

    if (!response.ok) {
      logTracking('Place match request failed', { status: response.status })
      return null
    }

    const data = (await response.json()) as PopupMatchResponse
    return Array.isArray(data.matches) ? data.matches.map((entry) => sanitizePopupMatch(entry)) : null
  } catch (error) {
    logTracking('Place match request error', error)
    return null
  }
}

export type PostObservationResult = {
  ok: boolean
  // The server accepted the request but could not persist it yet and wants the
  // client to retry (e.g. a bare ?cid= URL without coordinates). When true the
  // client must NOT mark the place as sent, so the next scan can re-send.
  retryable: boolean
}

export const postObservation = async (payload: ObservationPayload): Promise<PostObservationResult> => {
  logTracking('Posting observation', {
    endpoint: TRACKING_ENDPOINT,
    placeKey: payload.placeKey,
    sourceUrl: payload.sourceUrl,
  })

  const response = await fetch(TRACKING_ENDPOINT, {
    body: JSON.stringify(payload),
    credentials: 'omit',
    headers: {
      'content-type': 'application/json',
    },
    keepalive: true,
    method: 'POST',
    referrerPolicy: 'no-referrer',
  })

  let retryable = false
  try {
    const data = (await response.json()) as { retryable?: boolean } | null
    retryable = data?.retryable === true
  } catch {
    // Response body was not JSON (e.g. an error page); treat as non-retryable.
  }

  logTracking('Observation response', {
    ok: response.ok,
    retryable,
    status: response.status,
    statusText: response.statusText,
  })

  return { ok: response.ok, retryable }
}
