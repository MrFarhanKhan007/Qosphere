import { get, set } from 'idb-keyval'
import { validate, type Scenario } from './model'

const scenarioKey = 'qosphere-v1'
const preferences = { theme: 'theme', onboarding: 'qosphere-onboarding-v1' }

function preference(key: keyof typeof preferences, value?: string) {
  try {
    if (value === undefined) return localStorage.getItem(preferences[key])
    localStorage.setItem(preferences[key], value)
    return value
  } catch (error) {
    if (!(error instanceof DOMException) || !['SecurityError', 'QuotaExceededError'].includes(error.name))
      throw error
    console.warn(`Browser storage unavailable for ${key}; using session settings.`, error)
    return null
  }
}

export const hasSeenTutorial = () => preference('onboarding') === 'done'
export const rememberTutorial = () => preference('onboarding', 'done')
export const rememberTheme = (dark: boolean) => preference('theme', dark ? 'dark' : 'light')
export function initialTheme() {
  const saved = preference('theme')
  return saved === null ? matchMedia('(prefers-color-scheme: dark)').matches : saved === 'dark'
}

export function saveScenario(scenario: Scenario) {
  return set(scenarioKey, validate(scenario))
}

export async function loadScenario() {
  const data = (await get<unknown>(scenarioKey)) ?? (await get<unknown>('packetflow-v1'))
  if (data === undefined) throw Error('No saved scenario.')
  return validate(data)
}

export async function importScenario(file: File) {
  if (file.size > 500000) throw Error('Scenario exceeds 500 KB.')
  return validate(JSON.parse(await file.text()))
}

export function exportScenario(scenario: Scenario) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(validate(scenario), null, 2)], { type: 'application/json' }),
  )
  link.download = 'Qosphere.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
