import { browser } from '../shared/browserApi'
import type { PopupCandidate } from '../shared/popup'
import { loadSettings } from '../shared/settings'
import { fetchPlaceMatches, logTracking, postObservation, type ObservationPayload } from '../shared/tracking'

type ECHTSTERNMessage =
  | { type?: 'OPEN_ECHTSTERN_POPUP' }
  | { type?: 'SEND_ECHTSTERN_OBSERVATION'; payload?: ObservationPayload }
  | { type?: 'FETCH_ECHTSTERN_MATCHES'; candidates?: PopupCandidate[] }

export const handleRuntimeMessage = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
): boolean => {
  if (!message || typeof message !== 'object') {
    return false
  }

  const runtimeId = browser?.runtime?.id
  if (sender?.id && runtimeId && sender.id !== runtimeId) {
    return false
  }

  const typed = message as ECHTSTERNMessage

  if (typed.type === 'OPEN_ECHTSTERN_POPUP') {
    void browser?.action.openPopup?.()
    return false
  }

  if (typed.type === 'FETCH_ECHTSTERN_MATCHES') {
    if (!Array.isArray(typed.candidates)) {
      sendResponse({ ok: false, matches: [] })
      return false
    }

    const candidates = typed.candidates
    void loadSettings()
      .then((settings) => {
        if (!settings.shareAnonymousStats) {
          sendResponse({ ok: false, matches: [] })
          return
        }

        return fetchPlaceMatches(candidates).then((matches) => {
          sendResponse({ ok: matches !== null, matches: matches ?? [] })
        })
      })
      .catch((error: unknown) => {
        logTracking('Place match fetch failed in background', error)
        sendResponse({ ok: false, matches: [] })
      })

    return true
  }

  if (typed.type === 'SEND_ECHTSTERN_OBSERVATION') {
    if (!typed.payload) {
      sendResponse({ ok: false, retryable: false, error: 'Missing observation payload.' })
      return false
    }

    const payload = typed.payload
    void loadSettings()
      .then((settings) => {
        if (!settings.shareAnonymousStats) {
          sendResponse({
            ok: false,
            retryable: false,
            error: 'Anonymous observation sharing is disabled.',
          })
          return
        }

        return postObservation(payload).then((result) => {
          sendResponse(result)
        })
      })
      .catch((error: unknown) => {
        logTracking('Observation post failed in background', error)
        sendResponse({
          ok: false,
          retryable: false,
          error: error instanceof Error ? error.message : 'Unknown tracking error.',
        })
      })

    return true
  }

  return false
}

browser?.runtime?.onMessage.addListener(handleRuntimeMessage)
