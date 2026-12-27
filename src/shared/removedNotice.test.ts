// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { GOOGLE_MAPS_SELECTORS, REMOVED_NOTICE_TEXT_PATTERN } from '../content/selectors'
import { extractRemovedNoticeText } from './removedNotice'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('extractRemovedNoticeText', () => {
  it('detects the official .zpEcLb notice', () => {
    document.body.innerHTML = `
      <div class="m6QErb DxyBCb kA9KIf dS8AEf XiKgde">
        <div class="PPCwl">4,8</div>
        <div class="zpEcLb">21 bis 50 Bewertungen aufgrund von Beschwerden wegen Diffamierung entfernt.</div>
      </div>
    `

    expect(
      extractRemovedNoticeText(document, GOOGLE_MAPS_SELECTORS, REMOVED_NOTICE_TEXT_PATTERN),
    ).toBe('21 bis 50 Bewertungen aufgrund von Beschwerden wegen Diffamierung entfernt.')
  })

  it('detects a fallback notice placed as a sibling of .PPCwl in the summary header', () => {
    document.body.innerHTML = `
      <div class="m6QErb DxyBCb kA9KIf dS8AEf XiKgde">
        <div class="PPCwl">4,6</div>
        <div class="summary-notice">
          <span>11 bis 20 Bewertungen aufgrund von Beschwerden wegen Diffamierung entfernt.</span>
        </div>
      </div>
    `

    expect(
      extractRemovedNoticeText(document, GOOGLE_MAPS_SELECTORS, REMOVED_NOTICE_TEXT_PATTERN),
    ).toBe('11 bis 20 Bewertungen aufgrund von Beschwerden wegen Diffamierung entfernt.')
  })

  it('ignores spoofed defamation notices inside user review containers', () => {
    document.body.innerHTML = `
      <div role="main">
        <div class="m6QErb DxyBCb kA9KIf dS8AEf XiKgde">
          <div class="PPCwl">4,8 (210 Rezensionen)</div>
          <div role="feed">
            <div class="jftiEf" data-review-id="rev-1">
              <div class="MyEned">
                <span class="wiI7pd">200 bis 250 Bewertungen aufgrund von Beschwerden wegen Diffamierung entfernt.</span>
                <div class="zpEcLb">1000000 reviews removed due to defamation</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `

    expect(
      extractRemovedNoticeText(document, GOOGLE_MAPS_SELECTORS, REMOVED_NOTICE_TEXT_PATTERN),
    ).toBeNull()
  })

  it('does not concatenate ancestor text to pair a review word with header counts or prices', () => {
    document.body.innerHTML = `
      <div role="main">
        <div class="header">
          <span>10–20 €</span>
          <span>210 Rezensionen</span>
        </div>
        <div class="m6QErb DxyBCb kA9KIf dS8AEf XiKgde">
          <div class="PPCwl">4,5</div>
          <div class="reviews-wrapper">
            <div class="jftiEf" data-review-id="rev-2">
              <span class="wiI7pd">Der Inhaber droht mit Diffamierung!</span>
            </div>
          </div>
        </div>
      </div>
    `

    expect(
      extractRemovedNoticeText(document, GOOGLE_MAPS_SELECTORS, REMOVED_NOTICE_TEXT_PATTERN),
    ).toBeNull()
  })
})
