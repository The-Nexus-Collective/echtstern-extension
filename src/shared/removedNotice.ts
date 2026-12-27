/**
 * Pure, side-effect-free DOM extractor for Google Maps' removed-review notice.
 *
 * Isolating this from the content script allows unit testing against static
 * HTML fixtures without touching browser globals. Crucially, the fallback path
 * never walks document-wide or `[role="main"]` containers, preventing user
 * reviews that happen to mention "defamation" / "Diffamierung" from being
 * concatenated with header counts/ranges.
 */

import { parseRemovedReviewRange, parseRemovedReviewRangeFromTrustedText } from './parsing'

const REVIEW_CONTAINER_SELECTOR = '[data-review-id], .jftiEf, .wiI7pd, .MyEned, [role="feed"]'
const OWN_ELEMENT_SELECTOR = '[id^="echtstern-"], .echtstern-popup-badge'
const REMOVAL_VERB_PATTERN = /(entfernt|removed)/i
const MAX_FALLBACK_NOTICE_LENGTH = 350

export type RemovedNoticeSelectors = {
  removedNoticeCandidates: readonly string[]
  reviewsPanelRoot: string
  starRatingSection: string
}

const isInsideExcludedContainer = (element: Element): boolean =>
  Boolean(element.closest(REVIEW_CONTAINER_SELECTOR) || element.closest(OWN_ELEMENT_SELECTOR))

const containsReviewContainer = (element: Element): boolean =>
  Boolean(element.matches(REVIEW_CONTAINER_SELECTOR) || element.querySelector(REVIEW_CONTAINER_SELECTOR))

const collectFallbackCandidateTexts = (sibling: Element): string[] => {
  const texts: string[] = []

  if (!containsReviewContainer(sibling)) {
    const directText = sibling.textContent?.trim()
    if (directText) {
      texts.push(directText)
    }
  }

  for (const node of Array.from(sibling.querySelectorAll('div, span, p'))) {
    if (isInsideExcludedContainer(node) || containsReviewContainer(node)) {
      continue
    }

    const text = node.textContent?.trim()
    if (text) {
      texts.push(text)
    }
  }

  return texts
}

export const extractRemovedNoticeText = (
  root: ParentNode,
  selectors: RemovedNoticeSelectors,
  reasonPattern: RegExp,
): string | null => {
  for (const selector of selectors.removedNoticeCandidates) {
    const elements = Array.from(root.querySelectorAll<HTMLElement>(selector))
    for (const element of elements) {
      if (isInsideExcludedContainer(element)) {
        continue
      }

      const text = element.textContent?.trim()
      if (parseRemovedReviewRange(text) !== null) {
        return text ?? null
      }

      if (parseRemovedReviewRangeFromTrustedText(text) !== null) {
        const parentDiv = element.closest('div')?.parentElement
        const safeParent =
          parentDiv && !isInsideExcludedContainer(parentDiv) && !containsReviewContainer(parentDiv)
            ? parentDiv
            : null
        const surroundingText = safeParent?.textContent?.trim() ?? text
        return surroundingText || text || null
      }
    }
  }

  const panelRoot = root.querySelector<HTMLElement>(selectors.reviewsPanelRoot)
  const starRatingSection =
    panelRoot?.querySelector<HTMLElement>(selectors.starRatingSection) ??
    root.querySelector<HTMLElement>(selectors.starRatingSection)

  const summaryParent = starRatingSection?.parentElement
  if (!starRatingSection || !summaryParent || isInsideExcludedContainer(summaryParent)) {
    return null
  }

  for (const sibling of Array.from(summaryParent.children)) {
    if (
      sibling === starRatingSection ||
      sibling.matches(selectors.starRatingSection) ||
      isInsideExcludedContainer(sibling) ||
      containsReviewContainer(sibling)
    ) {
      continue
    }

    for (const text of collectFallbackCandidateTexts(sibling)) {
      if (
        text.length > 0 &&
        text.length <= MAX_FALLBACK_NOTICE_LENGTH &&
        reasonPattern.test(text) &&
        REMOVAL_VERB_PATTERN.test(text) &&
        parseRemovedReviewRange(text) !== null
      ) {
        return text
      }
    }
  }

  return null
}
