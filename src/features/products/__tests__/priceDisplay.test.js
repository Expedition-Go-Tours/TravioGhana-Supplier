import { describe, it, expect } from 'vitest'
import { productPriceInfo } from '../utils/priceDisplay'

function tourWith(blob) {
  return { schedulesAndPricing: blob }
}

function ageBased({ categories, schedules = [], currency = 'USD' }) {
  const prices = categories
    .filter((cat) => cat.price != null)
    .map((cat) => ({ ageGroup: cat.name, retailPrice: cat.price }))
  return tourWith({
    travelerDetails: {
      pricingModel: 'perPerson',
      pricingApproach: 'dependsOnAge',
      pricingCategories: categories,
    },
    pricingSchedules: {
      currency,
      schedules: schedules.length > 0 ? schedules : [{ prices }],
    },
  })
}

describe('productPriceInfo', () => {
  it('labels the adult rate as adult, not person', () => {
    const info = productPriceInfo(ageBased({
      categories: [
        { name: 'Adult', price: 60 },
        { name: 'Child', price: 35 },
      ],
    }))
    expect(info).toEqual({ amount: 60, currency: 'USD', unit: 'adult' })
  })

  it('quotes the adult rate even when a child ticket is cheaper', () => {
    const info = productPriceInfo(ageBased({
      categories: [
        { name: 'Adult', price: 90 },
        { name: 'Child', price: 40 },
        { name: 'Infant', price: 0 },
      ],
    }))
    expect(info.amount).toBe(90)
    expect(info.unit).toBe('adult')
  })

  it('falls back to the cheapest category name when there is no adult rate', () => {
    const info = productPriceInfo(ageBased({
      categories: [{ name: 'Students', price: 25 }],
    }))
    expect(info).toEqual({ amount: 25, currency: 'USD', unit: 'student' })
  })

  it('strips age ranges from the unit label', () => {
    const info = productPriceInfo(ageBased({
      categories: [{ name: 'Adult (18-59)', price: 60 }],
    }))
    expect(info.unit).toBe('adult')
  })

  it('labels a per-group product as group and reads groupSizes', () => {
    const info = productPriceInfo(tourWith({
      travelerDetails: {
        pricingModel: 'perGroup',
        groupSizes: [{ size: 1, price: 220 }, { size: 4, price: 160 }],
      },
      pricingSchedules: { currency: 'GHS', schedules: [{ prices: [] }] },
    }))
    expect(info).toEqual({ amount: 160, currency: 'GHS', unit: 'group' })
  })

  it('labels a same-for-everyone product as person', () => {
    const info = productPriceInfo(tourWith({
      travelerDetails: {
        pricingModel: 'perPerson',
        pricingApproach: 'sameForEveryone',
        uniformPrice: 75,
      },
      pricingSchedules: { currency: 'USD', schedules: [{ prices: [] }] },
    }))
    expect(info).toEqual({ amount: 75, currency: 'USD', unit: 'person' })
  })

  it('reads legacy blobs that only carry schedule prices', () => {
    const info = productPriceInfo(tourWith({
      pricingSchedules: {
        currency: 'USD',
        schedules: [{ prices: [{ ageGroup: 'Adult', retailPrice: 50 }, { ageGroup: 'Child', retailPrice: 20 }] }],
      },
    }))
    expect(info).toEqual({ amount: 50, currency: 'USD', unit: 'adult' })
  })

  it('takes the cheapest adult rate across every option schedule', () => {
    const info = productPriceInfo(tourWith({
      travelerDetails: {
        pricingApproach: 'dependsOnAge',
        pricingCategories: [{ name: 'Adult', price: 120 }],
      },
      pricingSchedules: {
        currency: 'USD',
        schedules: [
          { prices: [{ ageGroup: 'Adult', retailPrice: 120 }] },
          { prices: [{ ageGroup: 'Adult', retailPrice: 85 }] },
        ],
      },
    }))
    expect(info).toEqual({ amount: 85, currency: 'USD', unit: 'adult' })
  })

  it('parses a JSON-string schedules blob', () => {
    const info = productPriceInfo({
      schedulesAndPricing: JSON.stringify({
        travelerDetails: {
          pricingApproach: 'dependsOnAge',
          pricingCategories: [{ name: 'Adult', price: 42 }],
        },
        pricingSchedules: { currency: 'GHS', schedules: [{ prices: [] }] },
      }),
    })
    expect(info).toEqual({ amount: 42, currency: 'GHS', unit: 'adult' })
  })

  it('returns null when the product has no price', () => {
    expect(productPriceInfo(tourWith({}))).toBeNull()
    expect(productPriceInfo(null)).toBeNull()
  })
})
