import './style.css'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Dialog } from '@capacitor/dialog'
import { initializeApp } from 'firebase/app'
import { browserLocalPersistence, createUserWithEmailAndPassword, getAuth, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { addDoc, collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, initializeFirestore, limit, onSnapshot, orderBy, persistentLocalCache, persistentSingleTabManager, query, runTransaction, serverTimestamp, setDoc, startAfter, updateDoc, where, writeBatch, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { BackupSettings, RestoreMode, RestorePlan, ValidatedBackup } from './user-backup'
import { isFirestoreReadOnly, offlineReadOnlyMessage, requireFirestoreWriteAccess, setFirestoreServerAvailable } from './offline-mode'
import { getInvoiceHistoryChangePage, getInvoiceHistoryDetail, getInvoiceHistoryPage, getInvoiceHistoryRevisionPage, getPendingInvoiceHistory, getPendingInvoiceHistoryRevisions, saveInvoiceHistory, saveInvoiceHistoryChanges, saveInvoiceHistoryEdit, saveInvoiceHistoryRevision, saveInvoiceHistorySummary, updateInvoiceHistoryRevisionSyncStatus, updateInvoiceHistorySyncStatus, type InvoiceHistoryChange, type InvoiceHistoryCursor, type InvoiceHistoryDetail, type InvoiceHistorySummary } from './invoice-history'

const firebaseConfig = { apiKey: 'AIzaSyAnaTxPXhxMI3A-U4IucbEDfQ8hOTbix_w', authDomain: 'msalma-1d983.firebaseapp.com', projectId: 'msalma-1d983', storageBucket: 'msalma-1d983.firebasestorage.app', messagingSenderId: '1029462661783', appId: '1:1029462661783:web:61a7c2fd8336326fab27d2' }
const app = initializeApp(firebaseConfig)
const auth = getAuth(app)
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentSingleTabManager(undefined) }),
})
const appRoot = document.querySelector<HTMLDivElement>('#app')!

type Product = { id: string; name: string; price: number; number: number; storedNumber: boolean; categoryId: string | null; isFavorite: boolean; imageUrl?: string }
type InvoiceType = 'wholesale' | 'retail'
type InvoicePriceOverride = { usd: number; syp: number | null }
type Category = { id: string; name: string }
type Settings = BackupSettings
type AutoBackupFrequency = 'daily' | 'weekly' | 'monthly'
type AutoBackupPreference = { enabled: boolean; frequency: AutoBackupFrequency; lastBackupAt: string | null }
type CloudinarySettings = { cloudName: string; uploadPreset: string }
const compressedProductImageBrand: unique symbol = Symbol('compressed-product-image')
type CompressedProductImage = { file: File; [compressedProductImageBrand]: true }
type StagedProductImage = { sourceFile: File; rotation: number; compressed: CompressedProductImage | null; previewUrl: string }
type ActiveImageUpload = {
  authUid: string
  dataUserId: string
  authSessionId: number
  form: HTMLFormElement
  fileInput: HTMLInputElement
  uploadButtons: HTMLButtonElement[]
  status: HTMLElement
  cancelled: boolean
  abortRequest?: () => void
  observer?: MutationObserver
}
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
const defaultSettings: Settings = { syriaEnabled: false, exchangeRate: 0, darkMode: false, favoritesEnabled: false, retailPricesEnabled: true, retailProfitPercentage: 0 }
const emptyCloudinarySettings: CloudinarySettings = { cloudName: '', uploadPreset: '' }
const maxProductImageSize = 10 * 1024 * 1024
const maxCompressedProductImageSize = 100 * 1024
const maxProductImageDimension = 1000
const allowedProductImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
let currentUser: User | null = null
let dataUserId = ''
let authSessionId = 0
const activeImageUploads = new Set<ActiveImageUpload>()
const stagedProductImages = new WeakMap<HTMLFormElement, StagedProductImage>()
let products: Product[] = []
let categories: Category[] = []
const productPageSize = 50
let productDisplayLimit = productPageSize
let selectedCategoryId = 'all'
let favoritesFilterActive = false
let settings: Settings = defaultSettings
let backupImportActive = false
let unsubscribeProducts: () => void = () => undefined
let unsubscribeCategories: () => void = () => undefined
let productsSnapshotFromCache = true
let categoriesSnapshotFromCache = true
type OfflineInvoiceRecord = { number: string; issuedAt: string }
type OfflineInvoiceState = { rangeStart: number; nextNumber: number; rangeEnd: number; pending: OfflineInvoiceRecord[] }
const offlineInvoiceRangeSize = 1000
const offlineInvoiceStateKey = (ownerId: string) => `asaar-offline-invoices-${ownerId}`
const offlineInvoiceRangeRequiredMessage = 'لا توجد أرقام فواتير دون اتصال مجهزة على هذا الجهاز. اتصل بالإنترنت وانتظر تجهيز الأرقام ثم حاول مجددًا.'
let pendingOfflineInvoiceCount = 0
let offlineInvoiceStorageNotice = ''
let offlineInvoiceRangeNotice = ''
let offlineInvoiceSyncNotice = ''
let offlineInvoiceRangeReady = false
const offlineInvoiceReservations = new Map<string, Promise<void>>()
const offlineInvoiceSyncs = new Map<string, Promise<void>>()
let deferredInstall: BeforeInstallPromptEvent | null = null
let quickNavTimer: ReturnType<typeof setTimeout> | undefined

const icon = (name: string) => ({ plus: '<path d="M12 5v14M5 12h14"/>', settings: '<path d="M12 3.5a2 2 0 0 1 2 2v.2a6.8 6.8 0 0 1 1.8 1l.2-.1a2 2 0 1 1 2 3.5l-.2.1a6.8 6.8 0 0 1 0 2.1l.2.1a2 2 0 1 1-2 3.5l-.2-.1a6.8 6.8 0 0 1-1.8 1v.2a2 2 0 1 1-4 0v-.2a6.8 6.8 0 0 1-1.8-1l-.2.1a2 2 0 1 1-2-3.5l.2-.1a6.8 6.8 0 0 1 0-2.1l-.2-.1a2 2 0 1 1 2-3.5l.2.1a6.8 6.8 0 0 1 1.8-1v-.2a2 2 0 0 1 2-2Z"/><circle cx="12" cy="12" r="2.5"/>', edit: '<path d="M4 20l4.5-1 9.4-9.4a2.1 2.1 0 0 0-3-3L5.5 16l-1.5 4Z"/><path d="m13.5 6.5 4 4"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4 4"/>', download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>', arrowUp: '<path d="M12 19V5m0 0-5 5m5-5 5 5"/>', arrowDown: '<path d="M12 5v14m0 0-5-5m5 5 5-5"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>' }[name] || '')
const svg = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${icon(name)}</svg>`
const historySvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>'
const money = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value) : '—'
const syp = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: true }).format(Math.round(value)) : '—'
type NamedEntity = { id: string; name: string }
const naturalSort = <T extends NamedEntity>(a: T, b: T) => {
  const tokenize = (value: string) => value.match(/[\d٠-٩۰-۹]+|[^\d٠-٩۰-۹]+/gu) ?? []
  const normalizeDigits = (value: string) => value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
  const left = tokenize(a.name)
  const right = tokenize(b.name)
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const leftPart = left[index]
    const rightPart = right[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    const leftIsNumber = /^[\d٠-٩۰-۹]/u.test(leftPart)
    const rightIsNumber = /^[\d٠-٩۰-۹]/u.test(rightPart)
    if (leftIsNumber && rightIsNumber) {
      const difference = Number(normalizeDigits(leftPart)) - Number(normalizeDigits(rightPart))
      if (difference) return difference
    } else {
      const difference = leftPart.localeCompare(rightPart, 'ar', { sensitivity: 'base' })
      if (difference) return difference
    }
  }
  return a.id.localeCompare(b.id)
}
const arabicSort = naturalSort
const sortedCategories = () => categories.sort(naturalSort)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
const settingsKey = (dataUserId: string) => `asaar-settings-${dataUserId}`
const autoBackupKey = (authUid: string) => `asaar-auto-backup-${authUid}`
let lastAutoBackupReminderKey = ''
let lastAutoBackupReminderErrorUid = ''

function defaultAutoBackupPreference(): AutoBackupPreference {
  return { enabled: false, frequency: 'weekly', lastBackupAt: null }
}

function loadAutoBackupPreference(authUid: string): AutoBackupPreference {
  const cached = localStorage.getItem(autoBackupKey(authUid))
  if (!cached) return defaultAutoBackupPreference()
  let value: unknown
  try {
    value = JSON.parse(cached)
  } catch {
    throw new Error('تعذر قراءة تفضيلات النسخ التلقائي المحفوظة.')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('تفضيلات النسخ التلقائي المحفوظة غير صالحة.')
  }
  const preference = value as Partial<AutoBackupPreference>
  if (typeof preference.enabled !== 'boolean'
    || !['daily', 'weekly', 'monthly'].includes(String(preference.frequency))
    || (preference.lastBackupAt !== null
      && (typeof preference.lastBackupAt !== 'string' || !Number.isFinite(Date.parse(preference.lastBackupAt))))) {
    throw new Error('تفضيلات النسخ التلقائي المحفوظة غير صالحة.')
  }
  return {
    enabled: preference.enabled,
    frequency: preference.frequency as AutoBackupFrequency,
    lastBackupAt: preference.lastBackupAt,
  }
}

function saveAutoBackupPreference(authUid: string, preference: AutoBackupPreference) {
  const key = autoBackupKey(authUid)
  const serialized = JSON.stringify(preference)
  localStorage.setItem(key, serialized)
  if (localStorage.getItem(key) !== serialized) {
    throw new Error('تعذر التحقق من حفظ تفضيلات النسخ التلقائي.')
  }
}

function nextAutoBackupAt(preference: AutoBackupPreference): Date | null {
  if (!preference.lastBackupAt) return null
  const next = new Date(preference.lastBackupAt)
  if (preference.frequency === 'daily') {
    next.setDate(next.getDate() + 1)
  } else if (preference.frequency === 'weekly') {
    next.setDate(next.getDate() + 7)
  } else {
    const day = next.getDate()
    next.setDate(1)
    next.setMonth(next.getMonth() + 1)
    const lastDayOfMonth = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    next.setDate(Math.min(day, lastDayOfMonth))
  }
  return next
}

function isAutoBackupDue(preference: AutoBackupPreference, now = Date.now()) {
  if (!preference.enabled) return false
  const next = nextAutoBackupAt(preference)
  return !next || now >= next.getTime()
}

async function getExpectedInvoiceNumber(ownerId: string): Promise<string> {
  if (!ownerId) throw new Error('Invoice owner is unavailable')
  if (isFirestoreReadOnly()) {
    const state = loadOfflineInvoiceState(ownerId)
    if (state.nextNumber > state.rangeEnd) throw new Error(offlineInvoiceRangeRequiredMessage)
    return `OFF-${String(state.nextNumber).padStart(5, '0')}`
  }
  requireFirestoreWriteAccess()
  const snapshot = await getDocFromServer(doc(db, 'users', ownerId))
  const currentNumber = snapshot.exists() ? snapshot.get('invoiceCounter') ?? 0 : 0
  if (typeof currentNumber !== 'number' || !Number.isSafeInteger(currentNumber) || currentNumber < 0) {
    throw new Error('Invoice counter is invalid')
  }
  const expectedNumber = currentNumber + 1
  if (!Number.isSafeInteger(expectedNumber)) throw new Error('Invoice counter has reached its limit')
  return String(expectedNumber).padStart(7, '0')
}

function escapeHtml(value: string) { return value.replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character] || character)) }
function normalizeProductImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname || url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}
function optimizedProductImageUrl(value: string): string {
  try {
    const url = new URL(value)
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.hostname !== 'res.cloudinary.com') return value
    const uploadPath = url.pathname.match(/^\/[^/]+\/image\/upload\//)
    if (!uploadPath) return value

    const pathAfterUpload = url.pathname.slice(uploadPath[0].length)
    const transformParameters: string[] = []
    for (const segment of pathAfterUpload.split('/')) {
      if (!segment || /^v\d+$/i.test(segment)) break
      const parameters = segment.split(',')
      if (!parameters.every((parameter) => /^[a-z][a-z0-9]{0,2}_[^,]+$/i.test(parameter))) break
      transformParameters.push(...parameters)
    }
    const existingParameters = new Set(transformParameters.map((parameter) => parameter.split(':', 1)[0].toLowerCase()))
    const additions = ['f_auto', 'q_auto'].filter((parameter) => !existingParameters.has(parameter))
    if (!additions.length) return value

    const insertionIndex = uploadPath[0].length
    url.pathname = `${url.pathname.slice(0, insertionIndex)}${additions.join(',')}/${url.pathname.slice(insertionIndex)}`
    return url.href
  } catch {
    return value
  }
}
function normalizeName(value: string) { return value.trim().replace(/\s+/g, ' ').normalize('NFC').toLocaleLowerCase('ar') }
function compareSearchRelevance(a: NamedEntity, b: NamedEntity, term: string) {
  if (!term) return naturalSort(a, b)
  const rank = (name: string) => {
    const normalizedName = name.toLocaleLowerCase('ar')
    return normalizedName === term ? 0 : normalizedName.startsWith(term) ? 1 : 2
  }
  return rank(a.name) - rank(b.name) || naturalSort(a, b)
}
const developerFooter = () => '<footer class="developer-footer"><span class="developer-mark">R</span><span>تم التطوير بواسطة إبراهيم المقداد</span><a href="tel:0937708649" dir="ltr">0937708649</a></footer>'
function highlightProductName(value: string, search: string) {
  const term = search.trim()
  if (!term) return escapeHtml(value)
  const pattern = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'giu')
  return value.split(pattern).map((part) => part.toLocaleLowerCase('ar') === term.toLocaleLowerCase('ar' ) ? `<mark class="search-highlight">${escapeHtml(part)}</mark>` : escapeHtml(part)).join('')
}
function safeSettings(value: unknown): Settings {
  const data = value as Partial<Settings> | null
  const retailProfitPercentage = typeof data?.retailProfitPercentage === 'number' && Number.isFinite(data.retailProfitPercentage)
    ? Math.min(Math.max(data.retailProfitPercentage, 0), 100)
    : 0
  return {
    syriaEnabled: data?.syriaEnabled === true,
    exchangeRate: typeof data?.exchangeRate === 'number' && Number.isFinite(data.exchangeRate) && data.exchangeRate > 0 ? data.exchangeRate : 0,
    darkMode: data?.darkMode === true,
    favoritesEnabled: data?.favoritesEnabled === true,
    retailPricesEnabled: data?.retailPricesEnabled !== false,
    retailProfitPercentage,
  }
}
function normalizeRetailProfit(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(Math.max(value, 0), 100)
}
function getRetailPrice(basePrice: number): number {
  if (!Number.isFinite(basePrice)) return 0
  return Number((basePrice * (1 + normalizeRetailProfit(settings.retailProfitPercentage) / 100)).toFixed(2))
}
function getRetailSypPrice(basePrice: number): number {
  return Number((getRetailPrice(basePrice) * settings.exchangeRate).toFixed(2))
}
function applyTheme(value: boolean) { document.body.classList.toggle('dark-mode', value) }
function applyStoredTheme() { for (const key of Object.keys(localStorage)) { if (!key.startsWith('asaar-settings-')) continue; try { const cached = JSON.parse(localStorage.getItem(key) || 'null') as Partial<Settings> | null; if (cached?.darkMode === true) { applyTheme(true); return } } catch { /* Ignore malformed cached settings. */ } } }
function loadCachedSettings(uid: string): Settings { try { return safeSettings(JSON.parse(localStorage.getItem(settingsKey(uid)) || 'null')) } catch { return defaultSettings } }
function saveCachedSettings(uid: string, value: Settings) { localStorage.setItem(settingsKey(uid), JSON.stringify(value)) }
function stableNumber(id: string) { let hash = 0; for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0; return (hash % 900000) + 100000 }
function parseProduct(id: string, data: Record<string, unknown>): Product | null { const name = typeof data.name === 'string' ? data.name.trim() : ''; const price = typeof data.price === 'number' && Number.isFinite(data.price) && data.price > 0 ? data.price : Number.NaN; if (!name) return null; const storedNumber = typeof data.number === 'number' && Number.isInteger(data.number) && data.number > 0; const categoryId = typeof data.categoryId === 'string' && data.categoryId.trim() ? data.categoryId : null; const imageUrl = normalizeProductImageUrl(data.imageUrl); return { id, name, price, number: storedNumber ? data.number as number : stableNumber(id), storedNumber, categoryId, isFavorite: data.isFavorite === true, ...(imageUrl ? { imageUrl } : {}) } }
function parseCategory(id: string, data: Record<string, unknown>): Category | null { const name = typeof data.name === 'string' ? data.name.trim() : ''; return name ? { id, name } : null }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function parseInvoiceHistorySummary(id: string, value: unknown): InvoiceHistorySummary | null {
  if (!isRecord(value)
    || typeof value.number !== 'string'
    || (value.invoiceType !== 'wholesale' && value.invoiceType !== 'retail')
    || (value.currency !== 'usd' && value.currency !== 'syp')
    || typeof value.createdAt !== 'string'
    || !Number.isFinite(Date.parse(value.createdAt))
    || typeof value.customerName !== 'string'
    || typeof value.invoiceTotal !== 'number'
    || !Number.isFinite(value.invoiceTotal)
    || typeof value.finalTotal !== 'number'
    || !Number.isFinite(value.finalTotal)
    || typeof value.itemCount !== 'number'
    || !Number.isSafeInteger(value.itemCount)
    || typeof value.totalPieces !== 'number'
    || !Number.isSafeInteger(value.totalPieces)
    || (value.revision !== undefined && (typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1))) return null
  return {
    id,
    number: value.number,
    invoiceType: value.invoiceType,
    currency: value.currency,
    createdAt: value.createdAt,
    customerName: value.customerName,
    invoiceTotal: value.invoiceTotal,
    finalTotal: value.finalTotal,
    itemCount: value.itemCount,
    totalPieces: value.totalPieces,
    revision: typeof value.revision === 'number' ? value.revision : 1,
    syncStatus: value.syncStatus === 'pending' ? 'pending' : 'synced',
  }
}
function invoiceHistorySummary(detail: InvoiceHistoryDetail): InvoiceHistorySummary {
  const { id, number, invoiceType, currency, createdAt, customerName, invoiceTotal, finalTotal, itemCount, totalPieces, revision, syncStatus } = detail
  return { id, number, invoiceType, currency, createdAt, customerName, invoiceTotal, finalTotal, itemCount, totalPieces, revision, syncStatus }
}
function parseInvoiceHistoryDetail(id: string, value: unknown): InvoiceHistoryDetail | null {
  const summary = parseInvoiceHistorySummary(id, value)
  if (!summary || !isRecord(value)
    || (value.customerAddress !== undefined && typeof value.customerAddress !== 'string')
    || typeof value.customerPhone !== 'string'
    || typeof value.organizerName !== 'string'
    || !Array.isArray(value.items)
    || (value.changeLogStartRevision !== undefined
      && (typeof value.changeLogStartRevision !== 'number'
        || !Number.isSafeInteger(value.changeLogStartRevision)
        || value.changeLogStartRevision < 0))) return null
  const items: InvoiceHistoryDetail['items'] = []
  for (const item of value.items) {
    if (!isRecord(item)
      || typeof item.productId !== 'string'
      || typeof item.name !== 'string'
      || typeof item.quantity !== 'number'
      || !Number.isSafeInteger(item.quantity)
      || item.quantity < 1
      || typeof item.price !== 'number'
      || !Number.isFinite(item.price)
      || item.price < 0) return null
    items.push({ productId: item.productId, name: item.name, quantity: item.quantity, price: item.price })
  }
  let discount: InvoiceHistoryDetail['discount'] = null
  if (value.discount !== null) {
    if (!isRecord(value.discount)
      || (value.discount.mode !== 'percentage' && value.discount.mode !== 'amount')
      || typeof value.discount.value !== 'number'
      || !Number.isFinite(value.discount.value)
      || typeof value.discount.amount !== 'number'
      || !Number.isFinite(value.discount.amount)
      || typeof value.discount.printOnInvoice !== 'boolean') return null
    discount = {
      mode: value.discount.mode,
      value: value.discount.value,
      amount: value.discount.amount,
      printOnInvoice: true,
    }
  }
  return {
    ...summary,
    customerAddress: typeof value.customerAddress === 'string' ? value.customerAddress : '',
    customerPhone: value.customerPhone,
    organizerName: value.organizerName,
    discount,
    items,
    changeLogStartRevision: typeof value.changeLogStartRevision === 'number' ? value.changeLogStartRevision : 0,
  }
}
function parseInvoiceHistoryChange(sequence: string, value: unknown): InvoiceHistoryChange | null {
  if (!isRecord(value)
    || value.sequence !== sequence
    || typeof value.revision !== 'number'
    || !Number.isSafeInteger(value.revision)
    || value.revision < 2
    || typeof value.operationIndex !== 'number'
    || !Number.isSafeInteger(value.operationIndex)
    || value.operationIndex < 0
    || typeof value.description !== 'string'
    || !value.description.trim()
    || (value.changedAt !== undefined
      && (typeof value.changedAt !== 'string' || !Number.isFinite(Date.parse(value.changedAt))))) return null
  return {
    sequence,
    revision: value.revision,
    operationIndex: value.operationIndex,
    description: value.description,
    ...(typeof value.changedAt === 'string' ? { changedAt: value.changedAt } : {}),
  }
}
const invoiceSummariesPath = (ownerId: string) => collection(db, 'users', ownerId, 'invoiceSummaries')
const invoicesPath = (ownerId: string) => collection(db, 'users', ownerId, 'invoices')
async function syncPendingInvoiceHistory(ownerId: string) {
  if (!ownerId || isFirestoreReadOnly()) return
  try {
    const pending = await getPendingInvoiceHistory(ownerId)
    const pendingRevisions = await getPendingInvoiceHistoryRevisions(ownerId)
    for (const detail of pending) {
      if (isFirestoreReadOnly()) return
      const syncedDetail = { ...detail, syncStatus: 'synced' as const }
      const revisions = pendingRevisions.filter((revision) => revision.id === detail.id)
      const batch = writeBatch(db)
      batch.set(doc(db, 'users', ownerId, 'invoiceSummaries', detail.id), invoiceHistorySummary(syncedDetail))
      batch.set(doc(db, 'users', ownerId, 'invoices', detail.id), syncedDetail)
      revisions.slice(0, 450).forEach((revision) => {
        batch.set(doc(db, 'users', ownerId, 'invoices', detail.id, 'revisions', String(revision.revision)), {
          ...revision,
          syncStatus: 'synced',
        })
      })
      await batch.commit()
      for (let index = 450; index < revisions.length; index += 450) {
        const revisionBatch = writeBatch(db)
        revisions.slice(index, index + 450).forEach((revision) => {
          revisionBatch.set(doc(db, 'users', ownerId, 'invoices', detail.id, 'revisions', String(revision.revision)), {
            ...revision,
            syncStatus: 'synced',
          })
        })
        await revisionBatch.commit()
      }
      await updateInvoiceHistorySyncStatus(ownerId, detail.id, 'synced')
      await Promise.all(revisions.map((revision) => updateInvoiceHistoryRevisionSyncStatus(ownerId, revision, 'synced')))
    }
  } catch (error) {
    console.error('Failed to sync pending invoice history:', error)
  }
}
async function saveInvoiceHistoryRecord(ownerId: string, detail: InvoiceHistoryDetail): Promise<boolean> {
  await saveInvoiceHistory(ownerId, invoiceHistorySummary(detail), detail)
  if (isFirestoreReadOnly()) return false
  try {
    requireFirestoreWriteAccess()
    const syncedDetail = { ...detail, syncStatus: 'synced' as const }
    const batch = writeBatch(db)
    batch.set(doc(db, 'users', ownerId, 'invoiceSummaries', detail.id), invoiceHistorySummary(syncedDetail))
    batch.set(doc(db, 'users', ownerId, 'invoices', detail.id), syncedDetail)
    await batch.commit()
    await updateInvoiceHistorySyncStatus(ownerId, detail.id, 'synced')
    return true
  } catch (error) {
    console.error('Failed to sync invoice history:', error)
    return false
  }
}
async function saveNewInvoiceHistoryRecord(
  ownerId: string,
  draft: Omit<InvoiceHistoryDetail, 'number' | 'syncStatus'>,
): Promise<{ detail: InvoiceHistoryDetail; synced: boolean; cached: boolean }> {
  if (!ownerId) throw new Error('Invoice owner is unavailable')
  if (isFirestoreReadOnly()) {
    const detail: InvoiceHistoryDetail = {
      ...draft,
      number: allocateOfflineInvoiceNumber(ownerId),
      syncStatus: 'pending',
    }
    await saveInvoiceHistory(ownerId, invoiceHistorySummary(detail), detail)
    return { detail, synced: false, cached: true }
  }
  requireFirestoreWriteAccess()
  const ownerRef = doc(db, 'users', ownerId)
  let detail: InvoiceHistoryDetail | null = null
  await runTransaction(db, async (transaction) => {
    requireFirestoreWriteAccess()
    const snapshot = await transaction.get(ownerRef)
    const currentNumber = snapshot.exists() ? snapshot.get('invoiceCounter') ?? 0 : 0
    if (typeof currentNumber !== 'number' || !Number.isSafeInteger(currentNumber) || currentNumber < 0) {
      throw new Error('Invoice counter is invalid')
    }
    const nextNumber = currentNumber + 1
    if (!Number.isSafeInteger(nextNumber)) throw new Error('Invoice counter has reached its limit')
    const assignedDetail: InvoiceHistoryDetail = {
      ...draft,
      number: String(nextNumber).padStart(7, '0'),
      syncStatus: 'synced',
    }
    transaction.set(ownerRef, { invoiceCounter: nextNumber }, { merge: true })
    transaction.set(doc(db, 'users', ownerId, 'invoiceSummaries', assignedDetail.id), invoiceHistorySummary(assignedDetail))
    transaction.set(doc(db, 'users', ownerId, 'invoices', assignedDetail.id), assignedDetail)
    detail = assignedDetail
  })
  if (!detail) throw new Error('تعذر تثبيت رقم الفاتورة.')
  try {
    await saveInvoiceHistory(ownerId, invoiceHistorySummary(detail), detail)
    return { detail, synced: true, cached: true }
  } catch (error) {
    console.error('Invoice was saved remotely, but its local cache could not be updated:', error)
    return { detail, synced: true, cached: false }
  }
}
async function saveInvoiceHistoryEditRecord(
  ownerId: string,
  previous: InvoiceHistoryDetail,
  updated: InvoiceHistoryDetail,
  changes: InvoiceHistoryChange[],
): Promise<boolean> {
  if (changes.length > 498) throw new Error('عدد التغييرات كبير جدًا لحفظه دفعة واحدة. قلّل التغييرات ثم حاول مجددًا.')
  requireFirestoreWriteAccess()
  const currentRef = doc(db, 'users', ownerId, 'invoices', updated.id)
  const syncedUpdated = { ...updated, syncStatus: 'synced' as const }
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(currentRef)
    const current = snapshot.exists() ? parseInvoiceHistoryDetail(snapshot.id, snapshot.data()) : null
    if (!current || current.revision !== previous.revision) {
      throw new Error('تم تعديل هذه الفاتورة على جهاز آخر. أغلقها وافتحها مجددًا قبل التعديل.')
    }
    transaction.set(doc(db, 'users', ownerId, 'invoiceSummaries', updated.id), invoiceHistorySummary(syncedUpdated))
    transaction.set(currentRef, syncedUpdated)
    changes.forEach((change) => {
      transaction.set(doc(db, 'users', ownerId, 'invoices', updated.id, 'changes', change.sequence), change)
    })
  })
  try {
    await saveInvoiceHistoryEdit(ownerId, invoiceHistorySummary(syncedUpdated), syncedUpdated, changes)
    return true
  } catch (error) {
    console.error('Invoice edit is saved remotely, but its local cache could not be updated:', error)
    return false
  }
}
function loadCachedProducts(ownerId: string): Product[] | null {
  try {
    const cached = localStorage.getItem(`asaar-products-${ownerId}`)
    if (!cached) return null
    const value: unknown = JSON.parse(cached)
    if (!Array.isArray(value)) throw new Error('Cached products are not an array.')
    return value.map((entry) => {
      if (!isRecord(entry) || typeof entry.id !== 'string') throw new Error('Cached product is invalid.')
      const product = parseProduct(entry.id, entry)
      if (!product) throw new Error('Cached product is invalid.')
      return product
    }).sort(arabicSort)
  } catch (error) {
    console.error('Failed to read cached products:', error)
    return null
  }
}
function saveCachedProducts(ownerId: string, value: Product[]) {
  try {
    localStorage.setItem(`asaar-products-${ownerId}`, JSON.stringify(value))
  } catch (error) {
    console.error('Failed to save cached products:', error)
  }
}
function loadCachedCategories(ownerId: string): Category[] | null {
  try {
    const cached = localStorage.getItem(`asaar-categories-${ownerId}`)
    if (!cached) return null
    const value: unknown = JSON.parse(cached)
    if (!Array.isArray(value)) throw new Error('Cached categories are not an array.')
    return value.map((entry) => {
      if (!isRecord(entry) || typeof entry.id !== 'string') throw new Error('Cached category is invalid.')
      const category = parseCategory(entry.id, entry)
      if (!category) throw new Error('Cached category is invalid.')
      return category
    }).sort((a, b) => a.name.localeCompare(b.name, 'ar'))
  } catch (error) {
    console.error('Failed to read cached categories:', error)
    return null
  }
}
function saveCachedCategories(ownerId: string, value: Category[]) {
  try {
    localStorage.setItem(`asaar-categories-${ownerId}`, JSON.stringify(value))
  } catch (error) {
    console.error('Failed to save cached categories:', error)
  }
}
function emptyOfflineInvoiceState(): OfflineInvoiceState {
  return { rangeStart: 0, nextNumber: 1, rangeEnd: 0, pending: [] }
}
function loadOfflineInvoiceState(ownerId: string): OfflineInvoiceState {
  try {
    const cached = localStorage.getItem(offlineInvoiceStateKey(ownerId))
    if (!cached) return emptyOfflineInvoiceState()
    const value: unknown = JSON.parse(cached)
    if (!isRecord(value)
      || value.version !== 1
      || typeof value.rangeStart !== 'number'
      || !Number.isSafeInteger(value.rangeStart)
      || typeof value.nextNumber !== 'number'
      || !Number.isSafeInteger(value.nextNumber)
      || typeof value.rangeEnd !== 'number'
      || !Number.isSafeInteger(value.rangeEnd)
      || !Array.isArray(value.pending)) {
      throw new Error('Offline invoice state is invalid.')
    }
    if (value.rangeStart === 0
      ? value.rangeEnd !== 0 || value.nextNumber !== 1
      : value.rangeStart < 1 || value.nextNumber < value.rangeStart || value.nextNumber > value.rangeEnd + 1 || value.rangeEnd < value.rangeStart) {
      throw new Error('Offline invoice range is invalid.')
    }
    const pending: OfflineInvoiceRecord[] = []
    const usedNumbers = new Set<string>()
    for (const entry of value.pending) {
      if (!isRecord(entry)
        || typeof entry.number !== 'string'
        || !/^OFF-\d{5,}$/.test(entry.number)
        || typeof entry.issuedAt !== 'string'
        || Number.isNaN(Date.parse(entry.issuedAt))
        || usedNumbers.has(entry.number)) {
        throw new Error('Pending offline invoice number is invalid.')
      }
      usedNumbers.add(entry.number)
      pending.push({ number: entry.number, issuedAt: entry.issuedAt })
    }
    return { rangeStart: value.rangeStart, nextNumber: value.nextNumber, rangeEnd: value.rangeEnd, pending }
  } catch (error) {
    console.error('Failed to read offline invoice state:', error)
    throw new Error('تعذر قراءة أرقام الفواتير المحفوظة دون اتصال.')
  }
}
function saveOfflineInvoiceState(ownerId: string, value: OfflineInvoiceState) {
  try {
    localStorage.setItem(offlineInvoiceStateKey(ownerId), JSON.stringify({ version: 1, ...value }))
  } catch (error) {
    console.error('Failed to save offline invoice state:', error)
    throw new Error('تعذر حفظ رقم الفاتورة محليًا؛ لم يتم تصديرها.')
  }
}
function allocateOfflineInvoiceNumber(ownerId: string): string {
  const state = loadOfflineInvoiceState(ownerId)
  if (state.nextNumber > state.rangeEnd) {
    if (dataUserId === ownerId) {
      offlineInvoiceRangeReady = false
      offlineInvoiceRangeNotice = offlineInvoiceRangeRequiredMessage
      updateOfflineStatus()
    }
    throw new Error(offlineInvoiceRangeRequiredMessage)
  }
  const number = `OFF-${String(state.nextNumber).padStart(5, '0')}`
  state.nextNumber += 1
  state.pending.push({ number, issuedAt: new Date().toISOString() })
  saveOfflineInvoiceState(ownerId, state)
  if (dataUserId === ownerId) {
    pendingOfflineInvoiceCount = state.pending.length
    offlineInvoiceRangeReady = state.nextNumber <= state.rangeEnd
    offlineInvoiceRangeNotice = offlineInvoiceRangeReady
      ? ''
      : 'انتهت أرقام الفواتير دون اتصال. اتصل بالإنترنت لتجهيز نطاق جديد.'
    updateOfflineStatus()
  }
  return number
}
function reserveOfflineInvoiceRange(ownerId: string): Promise<void> {
  if (!ownerId || isFirestoreReadOnly()) return Promise.resolve()
  const existing = offlineInvoiceReservations.get(ownerId)
  if (existing) return existing
  let reservation!: Promise<void>
  reservation = Promise.resolve().then(async () => {
    const state = loadOfflineInvoiceState(ownerId)
    if (state.nextNumber <= state.rangeEnd) {
      if (dataUserId === ownerId) {
        offlineInvoiceRangeReady = true
        updateOfflineStatus()
      }
      return
    }
    if (dataUserId === ownerId) {
      offlineInvoiceRangeReady = false
      offlineInvoiceRangeNotice = 'جارٍ تجهيز أرقام الفواتير دون اتصال...'
      updateOfflineStatus()
    }
    const ownerRef = doc(db, 'users', ownerId)
    const range = await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ownerRef)
      const currentEnd = snapshot.get('offlineInvoiceCounter') ?? 0
      if (typeof currentEnd !== 'number' || !Number.isSafeInteger(currentEnd) || currentEnd < 0) {
        throw new Error('Offline invoice counter is invalid.')
      }
      const rangeStart = currentEnd + 1
      const rangeEnd = currentEnd + offlineInvoiceRangeSize
      if (!Number.isSafeInteger(rangeEnd)) throw new Error('Offline invoice counter has reached its limit.')
      transaction.set(ownerRef, { offlineInvoiceCounter: rangeEnd }, { merge: true })
      return { rangeStart, rangeEnd }
    })
    const latestState = loadOfflineInvoiceState(ownerId)
    if (latestState.nextNumber > latestState.rangeEnd) {
      latestState.rangeStart = range.rangeStart
      latestState.nextNumber = range.rangeStart
      latestState.rangeEnd = range.rangeEnd
      saveOfflineInvoiceState(ownerId, latestState)
    }
    if (dataUserId === ownerId) {
      pendingOfflineInvoiceCount = latestState.pending.length
      offlineInvoiceRangeReady = latestState.nextNumber <= latestState.rangeEnd
      offlineInvoiceRangeNotice = ''
      updateOfflineStatus()
    }
  }).catch((error: unknown) => {
    console.error('Failed to reserve an offline invoice number range:', error)
    if (dataUserId === ownerId) {
      offlineInvoiceRangeReady = false
      offlineInvoiceRangeNotice = 'تعذر تجهيز أرقام الفواتير دون اتصال. ستبقى الفواتير العادية متاحة عند الاتصال.'
      updateOfflineStatus()
    }
  }).finally(() => {
    if (offlineInvoiceReservations.get(ownerId) === reservation) offlineInvoiceReservations.delete(ownerId)
  })
  offlineInvoiceReservations.set(ownerId, reservation)
  return reservation
}
function syncPendingOfflineInvoiceNumbers(ownerId: string): Promise<void> {
  if (!ownerId || isFirestoreReadOnly()) return Promise.resolve()
  const existing = offlineInvoiceSyncs.get(ownerId)
  if (existing) return existing
  let sync!: Promise<void>
  sync = Promise.resolve().then(async () => {
    while (!isFirestoreReadOnly()) {
      const state = loadOfflineInvoiceState(ownerId)
      pendingOfflineInvoiceCount = dataUserId === ownerId ? state.pending.length : pendingOfflineInvoiceCount
      if (!state.pending.length) break
      const records = state.pending.slice(0, 450)
      const batch = writeBatch(db)
      records.forEach((record) => {
        batch.set(doc(db, 'users', ownerId, 'offlineInvoiceNumbers', record.number), {
          number: record.number,
          issuedAt: record.issuedAt,
          syncedAt: serverTimestamp(),
        })
      })
      await batch.commit()
      const latestState = loadOfflineInvoiceState(ownerId)
      const syncedNumbers = new Set(records.map((record) => record.number))
      latestState.pending = latestState.pending.filter((record) => !syncedNumbers.has(record.number))
      saveOfflineInvoiceState(ownerId, latestState)
      if (dataUserId === ownerId) pendingOfflineInvoiceCount = latestState.pending.length
    }
    if (dataUserId === ownerId) {
      offlineInvoiceSyncNotice = ''
      updateOfflineStatus()
    }
  }).catch((error: unknown) => {
    console.error('Failed to sync offline invoice numbers:', error)
    if (dataUserId === ownerId) {
      offlineInvoiceSyncNotice = 'تعذرت مزامنة أرقام الفواتير دون اتصال. بقيت محفوظة على هذا الجهاز وستُعاد المحاولة.'
      updateOfflineStatus()
    }
  }).finally(() => {
    if (offlineInvoiceSyncs.get(ownerId) === sync) offlineInvoiceSyncs.delete(ownerId)
  })
  offlineInvoiceSyncs.set(ownerId, sync)
  return sync
}
function friendlyError(error: unknown) { if (error instanceof Error && error.message === offlineReadOnlyMessage) return offlineReadOnlyMessage; const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: string }).code) : ''; return code.includes('network') || code.includes('unavailable') ? 'لا يوجد اتصال حاليًا. تحقق من الإنترنت وحاول مجددًا.' : 'تعذر حفظ التغيير. حاول مجددًا.' }
function updateOfflineStatus() {
  const serverAvailable = navigator.onLine && !productsSnapshotFromCache && !categoriesSnapshotFromCache
  setFirestoreServerAvailable(serverAvailable)
  if (serverAvailable && dataUserId) {
    void reserveOfflineInvoiceRange(dataUserId)
    void syncPendingOfflineInvoiceNumbers(dataUserId)
    void syncPendingInvoiceHistory(dataUserId)
  }
  const status = document.querySelector<HTMLElement>('#offline-status')
  if (!status) return
  const readOnly = isFirestoreReadOnly()
  const invoiceMessages = [
    offlineInvoiceStorageNotice,
    offlineInvoiceRangeNotice,
    offlineInvoiceSyncNotice,
    !offlineInvoiceRangeReady && !offlineInvoiceRangeNotice
      ? isFirestoreReadOnly()
        ? offlineInvoiceRangeRequiredMessage
        : 'جارٍ تجهيز أرقام الفواتير دون اتصال...'
      : '',
    pendingOfflineInvoiceCount && !offlineInvoiceSyncNotice
      ? `هناك ${pendingOfflineInvoiceCount} من أرقام الفواتير دون اتصال بانتظار المزامنة.`
      : '',
  ].filter(Boolean)
  const invoiceMessage = invoiceMessages.join(' ')
  status.hidden = !readOnly && !invoiceMessage
  const connectionMessage = readOnly
    ? navigator.onLine
      ? 'جارٍ الاتصال بالخادم. ستتوفر التعديلات بعد اكتمال المزامنة.'
      : 'أنت دون اتصال. يمكنك عرض البيانات المحفوظة فقط؛ التعديل غير متاح.'
    : ''
  status.textContent = [connectionMessage, invoiceMessage].filter(Boolean).join(' ')
}
window.addEventListener('offline', () => {
  productsSnapshotFromCache = true
  categoriesSnapshotFromCache = true
  updateOfflineStatus()
})
window.addEventListener('online', () => {
  productsSnapshotFromCache = true
  categoriesSnapshotFromCache = true
  updateOfflineStatus()
})
function firestoreErrorMessage(error: unknown) { const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: string }).code) : ''; if (code.includes('permission-denied')) return 'لا تملك صلاحية قراءة هذه المنتجات.'; if (code.includes('unauthenticated')) return 'انتهت جلسة تسجيل الدخول. سجّل الدخول مجددًا.'; if (code.includes('unavailable') || code.includes('network') || code.includes('deadline-exceeded')) return 'تعذر الاتصال حاليًا. تحقق من الإنترنت وحاول مجددًا.'; return 'تعذر تحميل المنتجات حاليًا. حاول مجددًا.' }
function authErrorMessage(error: unknown) { const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: string }).code) : ''; console.error('Firebase Authentication error:', code || error); switch (code) { case 'auth/operation-not-allowed': return 'إنشاء الحساب بالبريد وكلمة المرور غير مفعّل في Firebase. فعّل مزود Email/Password من Authentication ثم Sign-in method.'; case 'auth/email-already-in-use': return 'هذا البريد مستخدم من قبل. جرّب تسجيل الدخول بدل إنشاء حساب جديد.'; case 'auth/invalid-email': return 'أدخل بريدًا إلكترونيًا صحيحًا.'; case 'auth/weak-password': return 'كلمة المرور ضعيفة. استخدم 6 أحرف أو أكثر.'; case 'auth/network-request-failed': return 'تعذر الاتصال بـ Firebase. تحقق من الإنترنت وحاول مجددًا.'; case 'auth/too-many-requests': return 'تمت محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.'; default: return 'تعذر إنشاء الحساب. تحقق من البريد وكلمة المرور وإعدادات Firebase.' } }

function renderBootstrap(message = 'جارٍ استعادة جلستك...') { appRoot.innerHTML = `<main class="bootstrap"><div class="brand-mark">أسعار</div><p>${message}</p></main>` }
function attachPasswordToggle(button: HTMLButtonElement) {
  const targets = button.dataset.targets ? button.dataset.targets.split(',') : button.dataset.target ? [button.dataset.target] : []
  const inputs = targets.map((name) => document.querySelector<HTMLInputElement>(`input[name="${name.trim()}"]`)).filter((input): input is HTMLInputElement => Boolean(input))
  if (!inputs.length) return
  button.addEventListener('click', () => {
    const shouldShow = inputs.some((input) => input.type === 'password')
    inputs.forEach((input) => { input.type = shouldShow ? 'text' : 'password' })
    button.textContent = shouldShow ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
    button.setAttribute('aria-pressed', String(shouldShow))
  })
}
function renderAuth(error = '', signUp = false) {
  const title = signUp ? 'قم بإنشاء حساب جديد' : 'قم بتسجيل الدخول إلى حسابك'
  appRoot.innerHTML = `<main class="auth-page"><div class="brand-header"><div class="brand-mark">أسعار</div><div class="brand-copy"><p class="eyebrow">قائمة أسعارك، ببساطة</p><p class="auth-copy">كل أسعار منتجاتك في مكان واحد، جاهزة عندما تحتاجها.</p></div></div><div class="auth-header" aria-live="polite"><h2>${title}</h2></div><form id="auth-form" class="auth-form"><label>البريد الإلكتروني<input name="email" type="email" autocomplete="email" placeholder="name@example.com" required></label>${signUp ? `
      <label class="auth-field">
        <div class="field-header-row">
          <span class="field-label">كلمة المرور</span>
          <button class="password-visibility-toggle" type="button" data-targets="password,confirmPassword" aria-pressed="false">إظهار كلمة المرور</button>
        </div>
        <input name="password" type="password" autocomplete="new-password" minlength="6" placeholder="••••••••" required>
      </label>
      <label class="auth-field">
        <span class="field-label">تأكيد كلمة المرور</span>
        <input name="confirmPassword" type="password" autocomplete="new-password" minlength="6" placeholder="••••••••" required>
      </label>` : `
      <label class="auth-field">
        <div class="field-header-row">
          <span class="field-label">كلمة المرور</span>
          <button class="password-visibility-toggle" type="button" data-target="password" aria-pressed="false">إظهار كلمة المرور</button>
        </div>
        <input name="password" type="password" autocomplete="current-password" minlength="6" placeholder="••••••••" required>
      </label>`}<p class="form-error">${escapeHtml(error)}</p><button class="primary-button" type="submit" id="auth-submit">${signUp ? 'إنشاء الحساب' : 'تسجيل الدخول'}</button><button class="text-button" type="button" id="toggle-auth">${signUp ? 'لديك حساب؟ تسجيل الدخول' : 'إنشاء حساب جديد'}</button></form></main>`
  document.querySelector('.auth-page')?.insertAdjacentHTML('beforeend', developerFooter())
  if (signUp) {
    const form = document.querySelector<HTMLFormElement>('#auth-form')!
    form.querySelector('.form-error')!.insertAdjacentHTML('beforebegin', `
      <div class="auth-policy-consent">
        <input id="signup-policy-accepted" name="policyAccepted" type="checkbox" required>
        <label for="signup-policy-accepted">أوافق على</label>
        <button class="auth-policy-link" id="auth-policy-link" type="button">سياسة الاستخدام</button>
      </div>
    `)
    const policyLink = form.querySelector<HTMLButtonElement>('#auth-policy-link')!
    policyLink.addEventListener('click', () => openUsagePolicyDialog(policyLink))
  } else {
    const form = document.querySelector<HTMLFormElement>('#auth-form')!
    form.querySelector('.form-error')!.insertAdjacentHTML('beforebegin', `
      <div class="auth-policy-login">
        <span>للاطلاع على</span>
        <button class="auth-policy-link" id="auth-policy-link" type="button">سياسة الاستخدام</button>
      </div>
    `)
    const policyLink = form.querySelector<HTMLButtonElement>('#auth-policy-link')!
    policyLink.addEventListener('click', () => openUsagePolicyDialog(policyLink))
  }
  document.querySelector('#toggle-auth')!.addEventListener('click', () => renderAuth('', !signUp))
  document.querySelectorAll<HTMLButtonElement>('.password-visibility-toggle').forEach(attachPasswordToggle)
  document.querySelector<HTMLFormElement>('#auth-form')!.addEventListener('submit', async (event) => {
    event.preventDefault()
    const authForm = event.currentTarget as HTMLFormElement
    const form = new FormData(authForm)
    if (signUp && authForm.querySelector<HTMLInputElement>('#signup-policy-accepted')?.checked !== true) {
      authForm.querySelector<HTMLElement>('.form-error')!.textContent = 'يجب الموافقة على سياسة الاستخدام لإنشاء الحساب.'
      return
    }
    const button = document.querySelector<HTMLButtonElement>('#auth-submit')!
    button.disabled = true
    button.textContent = 'جارٍ المتابعة...'
    try {
      const email = String(form.get('email'))
      if (signUp) {
        const password = String(form.get('password'))
        const confirmPassword = String(form.get('confirmPassword'))
        if (password !== confirmPassword) {
          renderAuth('كلمتا المرور غير متطابقتين', true)
          return
        }
        await createUserWithEmailAndPassword(auth, email, password)
      } else {
        const password = String(form.get('password'))
        await signInWithEmailAndPassword(auth, email, password)
      }
    } catch (submitError) {
      renderAuth(authErrorMessage(submitError), signUp)
    }
  })
  updateInstallButton()
}

function renderProductsShell() {
  applyTheme(settings.darkMode)
  appRoot.innerHTML = `<main class="products-page"><header class="topbar"><div class="search-box">${svg('search')}<input id="search" type="search" placeholder="ابحث عن منتج..." autocomplete="off"><button class="search-clear" id="search-clear" type="button" aria-label="مسح البحث" title="مسح البحث" hidden>${svg('close')}</button></div><button class="icon-button" id="add-product" aria-label="إضافة منتج">${svg('plus')}</button><button class="icon-button topbar-install hidden" id="install-app-app" type="button" aria-label="تثبيت التطبيق" title="تثبيت التطبيق">${svg('download')}</button><button class="icon-button invoice-button" id="open-invoice" type="button" aria-label="فتح حساب فاتورة" title="حساب فاتورة"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg></button><button class="icon-button" id="open-settings" aria-label="الإعدادات">${svg('settings')}</button></header><p class="offline-status" id="offline-status" role="status" aria-live="polite" hidden></p><nav class="category-bar" id="category-bar" aria-label="الفئات"></nav><section class="products-list" id="products-list"></section><button class="load-more-products hidden" id="load-more-products" type="button"></button><div class="quick-nav" id="quick-nav"><button id="scroll-top" aria-label="إلى الأعلى">${svg('arrowUp')}</button><button id="scroll-bottom" aria-label="إلى الأسفل">${svg('arrowDown')}</button></div></main>`
  updateOfflineStatus()
  document.querySelector('.products-page')?.insertAdjacentHTML('beforeend', developerFooter())
  const searchInput = document.querySelector<HTMLInputElement>('#search')!
  const searchBox = document.querySelector<HTMLElement>('.topbar .search-box')!
  const searchClearButton = document.querySelector<HTMLButtonElement>('#search-clear')!
  searchBox.addEventListener('click', () => searchInput.focus())
  searchInput.addEventListener('input', () => {
    productDisplayLimit = productPageSize
    updateProductList()
    searchClearButton.hidden = !searchInput.value
  })
  searchClearButton.addEventListener('click', () => {
    searchInput.value = ''
    searchInput.dispatchEvent(new Event('input', { bubbles: true }))
    searchInput.focus()
  })
  document.querySelector('#add-product')!.addEventListener('click', renderAddModal)
  document.querySelector('#open-invoice')!.addEventListener('click', renderInvoiceModal)
  document.querySelector('#open-settings')!.addEventListener('click', renderSettingsNew)
  document.querySelector('#install-app-app')!.addEventListener('click', installPwa)
  document.querySelector('#scroll-top')!.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }))
  document.querySelector('#scroll-bottom')!.addEventListener('click', () => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }))
  document.querySelector('#load-more-products')!.addEventListener('click', () => { productDisplayLimit += productPageSize; updateProductList() })
  window.onscroll = handleScroll
  updateInstallButton()
  updateCategoryBar()
  updateProductList()
  updateNavigation()
}
function updateProductList() {
  if (!settings.favoritesEnabled) favoritesFilterActive = false
  const list = document.querySelector<HTMLElement>('#products-list')
  const count = document.querySelector('#product-count')
  const search = document.querySelector<HTMLInputElement>('#search')?.value.trim().toLocaleLowerCase('ar') || ''
  if (!list) return
  const visible = products.filter((product) => (!favoritesFilterActive || product.isFavorite) && (selectedCategoryId === 'all' || product.categoryId === selectedCategoryId) && product.name.toLocaleLowerCase('ar').includes(search)).sort((a, b) => compareSearchRelevance(a, b, search))
  const displayed = visible.slice(0, productDisplayLimit)
  if (count) count.textContent = String(products.length)
  list.innerHTML = visible.length ? displayed.map((product, index) => {
    const isExactSearchMatch = Boolean(search) && product.name.trim().toLocaleLowerCase('ar') === search
    const retailDollarPrice = getRetailPrice(product.price)
    const retailSypPrice = getRetailSypPrice(product.price)
    const renderSypValue = (value: number) => settings.syriaEnabled ? `<span class="currency-word">ليرة</span><span class="price-number">${syp(value)}</span>` : '<span class="syria-box-hint">«فعّل الليرة من الإعدادات»</span>'
    const retailRow = settings.retailPricesEnabled ? `
      <div class="price-row retail-price-row">
        <div class="price-box usd-price retail-price">
          <span class="price-label"><span>السعر بالدولار (</span><span class="tag tag--retail">مفرق</span><span>)</span></span>
          <div class="price-value"><span class="currency-symbol">$</span><span class="price-number">${money(retailDollarPrice)}</span></div>
        </div>
        <div class="price-box syp-price ${settings.syriaEnabled ? '' : 'is-disabled'} retail-price">
          <span class="price-label"><span>السعر بالليرة (</span><span class="tag tag--retail">مفرق</span><span>)</span></span>
          <div class="price-value">${renderSypValue(retailSypPrice)}</div>
        </div>
      </div>
    ` : ''
    return `
    <article class="product-card ${isExactSearchMatch ? 'is-exact-search-match' : ''}" data-edit="${product.id}" tabindex="0" role="button" aria-label="تعديل ${escapeHtml(product.name)}">
      <div class="product-top">
        ${product.imageUrl ? `<button class="product-image-trigger" type="button" data-image-url="${escapeHtml(product.imageUrl)}" data-product-name="${escapeHtml(product.name)}" aria-label="تكبير صورة ${escapeHtml(product.name)}"><img src="${escapeHtml(optimizedProductImageUrl(product.imageUrl))}" alt="" loading="lazy"></button>` : ''}
        <div class="product-info">
          <h2 class="product-name">${highlightProductName(product.name, search)}</h2>
          <span class="product-category">${escapeHtml(categories.find((category) => category.id === product.categoryId)?.name || 'بدون فئة')}</span>
        </div>
        ${settings.favoritesEnabled ? `<button class="favorite-button ${product.isFavorite ? 'is-favorite' : ''}" data-favorite="${product.id}" type="button" aria-label="${product.isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}" aria-pressed="${product.isFavorite}">${product.isFavorite ? '★' : '☆'}</button>` : ''}
      </div>
      <span class="product-number">${index + 1}</span>
      <div class="price-row wholesale-price-row">
        <div class="price-box usd-price">
          <span class="price-label"><span>السعر بالدولار (</span><span class="tag tag--wholesale">جملة</span><span>)</span></span>
          <div class="price-value"><span class="currency-symbol">$</span><span class="price-number">${money(product.price)}</span></div>
        </div>
        <div class="price-box syp-price ${settings.syriaEnabled ? '' : 'is-disabled'}">
          <span class="price-label"><span>السعر بالليرة (</span><span class="tag tag--wholesale">جملة</span><span>)</span></span>
          <div class="price-value">${renderSypValue(product.price * settings.exchangeRate)}</div>
        </div>
      </div>
      ${retailRow}
    </article>
  `
  }).join('') : `<div class="empty-state"><div class="empty-icon">⌕</div><h2>${products.length ? 'لا توجد نتائج' : 'ابدأ بإضافة أول منتج'}</h2><p>${products.length ? 'جرّب كلمة بحث أو فئة مختلفة.' : 'احتفظ بأسعارك اليومية في قائمة واحدة واضحة.'}</p></div>`
  list.querySelectorAll<HTMLElement>('.product-card[data-edit]').forEach((card) => {
    const openEdit = () => renderEditModal(card.dataset.edit!)
    card.addEventListener('click', openEdit)
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openEdit() } })
  })
  list.querySelectorAll<HTMLButtonElement>('.product-image-trigger').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      showProductImage(button.dataset.imageUrl!, button.dataset.productName!, button)
    })
    button.addEventListener('keydown', (event) => { event.stopPropagation() })
    button.querySelector('img')!.addEventListener('error', () => button.remove(), { once: true })
  })
  list.querySelectorAll<HTMLButtonElement>('[data-favorite]').forEach((button) => button.addEventListener('click', (event) => { event.stopPropagation(); void toggleFavorite(button.dataset.favorite!) }))
  const loadMore = document.querySelector<HTMLButtonElement>('#load-more-products')
  if (loadMore) { const remaining = visible.length - displayed.length; loadMore.classList.toggle('hidden', remaining <= 0); loadMore.textContent = remaining > 0 ? `عرض المزيد (${remaining})` : '' }
}
function showProductImage(imageUrl: string, productName: string, returnFocus?: HTMLElement) {
  const backdrop = document.createElement('div')
  backdrop.className = 'image-viewer-backdrop'
  backdrop.innerHTML = `<section class="image-viewer" role="dialog" aria-modal="true" aria-label="صورة ${escapeHtml(productName)}"><button class="image-viewer-close" type="button" aria-label="إغلاق">${svg('close')}</button><img src="${escapeHtml(optimizedProductImageUrl(imageUrl))}" alt="${escapeHtml(productName)}"><p class="image-viewer-error" hidden>تعذر تحميل الصورة.</p></section>`
  const close = () => {
    backdrop.remove()
    document.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('asaar:session-invalidated', close)
    if (returnFocus?.isConnected) returnFocus.focus()
  }
  const handleKeydown = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
  backdrop.addEventListener('click', close)
  backdrop.querySelector('.image-viewer-close')!.addEventListener('click', (event) => { event.stopPropagation(); close() })
  const image = backdrop.querySelector<HTMLImageElement>('.image-viewer img')!
  image.addEventListener('click', (event) => event.stopPropagation())
  image.addEventListener('error', () => {
    image.hidden = true
    backdrop.querySelector<HTMLElement>('.image-viewer-error')!.hidden = false
  }, { once: true })
  window.addEventListener('asaar:session-invalidated', close, { once: true })
  document.addEventListener('keydown', handleKeydown)
  document.body.append(backdrop)
  backdrop.querySelector<HTMLButtonElement>('.image-viewer-close')!.focus()
}
async function toggleFavorite(id: string) {
  if (!currentUser || !settings.favoritesEnabled) return
  if (isFirestoreReadOnly()) {
    showToast(offlineReadOnlyMessage)
    return
  }
  const product = products.find((item) => item.id === id)
  if (!product) return
  const isFavorite = !product.isFavorite
  product.isFavorite = isFavorite
  updateCategoryBar()
  updateProductList()
  try {
    requireFirestoreWriteAccess()
    await updateDoc(doc(db, 'users', dataUserId, 'products', id), { isFavorite })
  } catch (favoriteError) {
    product.isFavorite = !isFavorite
    updateCategoryBar()
    updateProductList()
    console.error('Failed to update favorite:', favoriteError)
  }
}
function updateCategoryBar() { const bar = document.querySelector<HTMLElement>('#category-bar'); if (!bar) return; const favoritesChip = settings.favoritesEnabled ? `<button class="category-chip ${favoritesFilterActive ? 'active' : ''}" data-favorites-filter="true"><span>المفضلة</span><span class="category-count">${products.filter((product) => product.isFavorite).length}</span></button>` : ''; bar.innerHTML = `${favoritesChip}<button class="category-chip ${selectedCategoryId === 'all' && !favoritesFilterActive ? 'active' : ''}" data-category="all"><span>الكل</span><span class="category-count" id="product-count">${products.length}</span></button>${sortedCategories().map((category) => { const count = categoryProductCount(category.id); return `<button class="category-chip ${selectedCategoryId === category.id && !favoritesFilterActive ? 'active' : ''}" data-category="${category.id}"><span>${escapeHtml(category.name)}</span><span class="category-count">${count}</span></button>` }).join('')}`; bar.querySelectorAll<HTMLButtonElement>('[data-category]').forEach((button) => button.addEventListener('click', () => { selectedCategoryId = button.dataset.category!; favoritesFilterActive = false; productDisplayLimit = productPageSize; updateCategoryBar(); updateProductList() })); bar.querySelector<HTMLButtonElement>('[data-favorites-filter]')?.addEventListener('click', () => { favoritesFilterActive = !favoritesFilterActive; productDisplayLimit = productPageSize; updateCategoryBar(); updateProductList() }) }
function renderProductsError(error: unknown) { const list = document.querySelector<HTMLElement>('#products-list'); if (!list) return; list.innerHTML = `<div class="empty-state"><div class="empty-icon">!</div><h2>تعذر تحميل المنتجات</h2><p>${firestoreErrorMessage(error)}</p></div>` }
function renderInstallButton() {
  if (document.querySelector('#install-app')) return
  const button = document.createElement('button')
  button.id = 'install-app-login'
  button.className = 'install-button floating-install hidden'
  button.type = 'button'
  button.setAttribute('aria-label', 'تثبيت التطبيق')
  button.innerHTML = `${svg('download')}<span>تثبيت التطبيق</span>`
  button.addEventListener('click', installPwa)
  document.body.append(button)
}
function updateInstallButton() {
  const available = Boolean(deferredInstall) && !isStandalone()
  const loginButton = document.querySelector<HTMLButtonElement>('#install-app-login')
  const appButton = document.querySelector<HTMLButtonElement>('#install-app-app')
  loginButton?.classList.toggle('hidden', !available || Boolean(currentUser))
  appButton?.classList.toggle('hidden', !available || !currentUser)
  document.querySelector<HTMLElement>('.topbar')?.classList.toggle('with-install', available && Boolean(currentUser))
}
function updateNavigation() { const nav = document.querySelector<HTMLElement>('#quick-nav'); const top = document.querySelector<HTMLButtonElement>('#scroll-top'); const bottom = document.querySelector<HTMLButtonElement>('#scroll-bottom'); if (!nav || !top || !bottom) return; const atTop = window.scrollY < 80; const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80; top.classList.toggle('hidden', atTop); bottom.classList.toggle('hidden', atBottom); nav.classList.toggle('has-actions', !atTop || !atBottom) }
function handleScroll() { updateNavigation(); const nav = document.querySelector<HTMLElement>('#quick-nav'); if (!nav) return; nav.classList.add('visible'); if (quickNavTimer) clearTimeout(quickNavTimer); quickNavTimer = setTimeout(() => nav.classList.remove('visible'), 3000) }

function isUploadSessionCurrent(upload: ActiveImageUpload) {
  return !upload.cancelled
    && currentUser?.uid === upload.authUid
    && dataUserId === upload.dataUserId
    && authSessionId === upload.authSessionId
    && upload.form.isConnected
}
function cancelImageUpload(upload: ActiveImageUpload) {
  if (upload.cancelled) return
  const canUpdateUi = isUploadSessionCurrent(upload)
  upload.cancelled = true
  upload.observer?.disconnect()
  upload.abortRequest?.()
  activeImageUploads.delete(upload)
  upload.fileInput.value = ''
  if (canUpdateUi) {
    upload.uploadButtons.forEach((button) => { button.disabled = false })
    upload.status.textContent = ''
  }
}
function cancelSessionImageUploads() {
  for (const upload of activeImageUploads) cancelImageUpload(upload)
}
function closeSessionInterfaces() {
  cancelSessionImageUploads()
  window.dispatchEvent(new Event('asaar:session-invalidated'))
  document.querySelectorAll<HTMLElement>('.modal-backdrop, .invoice-price-editor-backdrop, .invoice-customer-export-backdrop, .invoice-export-preview-backdrop, .invoice-history-detail-backdrop, .invoice-history-editor-backdrop, .invoice-history-change-log-backdrop, .image-viewer-backdrop, .privacy-policy-dialog, #app-toast').forEach((element) => element.remove())
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = undefined
}

const modal = (content: string) => {
  const isCategoryFlow = content.includes('id="rename-category"') || content.includes('id="confirm-category-delete"')
  if (!isCategoryFlow) document.querySelectorAll<HTMLDivElement>('.modal-backdrop').forEach((existing) => existing.remove())
  const element = document.createElement('div')
  element.className = 'modal-backdrop'
  element.innerHTML = `<section class="modal">${content}</section>`
  element.addEventListener('click', (event) => { if (event.target === element) element.remove() })
  document.body.append(element)
  element.querySelector<HTMLElement>('.rate-field small')?.replaceChildren(document.createTextNode('كل 1 دولار أمريكي كم ليرة سورية يساوي؟'))
  const applyCategoryPlaceholder = () => {
    const input = element.querySelector<HTMLInputElement>('#category-form input[name="name"]')
    if (!input) return false
    input.setAttribute('placeholder', 'اسم الفئة مثال: دواليب')
    return true
  }
  if (!applyCategoryPlaceholder()) {
    const observer = new MutationObserver(() => {
      if (applyCategoryPlaceholder()) observer.disconnect()
    })
    observer.observe(element, { childList: true, subtree: true })
  }
  return element
}
let toastTimer: ReturnType<typeof setTimeout> | undefined
function showToast(message: string) {
  let toast = document.querySelector<HTMLElement>('#app-toast')
  if (!toast) {
    toast = document.createElement('div')
    toast.id = 'app-toast'
    toast.className = 'app-toast'
    toast.setAttribute('role', 'alert')
    document.body.append(toast)
  }
  toast.textContent = message
  toast.classList.add('is-visible')
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toast?.classList.remove('is-visible'), 3000)
}
function enableBackExitConfirmation() {
  const closeTopmostOverlay = () => {
    const policyDialog = document.querySelector<HTMLDialogElement>('.privacy-policy-dialog[open]')
    if (policyDialog) {
      policyDialog.close()
      return true
    }
    const overlays = document.querySelectorAll<HTMLElement>('.modal-backdrop, .invoice-price-editor-backdrop, .invoice-customer-export-backdrop, .invoice-export-preview-backdrop, .image-viewer-backdrop, .invoice-history-browser-backdrop, .invoice-history-detail-backdrop, .invoice-history-editor-backdrop, .invoice-history-change-log-backdrop, .invoice-history-product-picker-backdrop')
    const overlay = overlays[overlays.length - 1]
    if (!overlay) return false
    const closeButton = overlay.querySelector<HTMLButtonElement>('.modal-close, .invoice-price-editor-close, .invoice-price-editor-cancel, .invoice-customer-export-close, .invoice-customer-export-cancel, .invoice-export-preview-close, .image-viewer-close, .invoice-history-browser-close, .invoice-history-detail-close, .invoice-history-editor-close, .invoice-history-change-log-close, .invoice-history-product-picker-close, #cancel-delete, #cancel-category-delete, #cancel-app-exit')
    if (closeButton) closeButton.click()
    else overlay.click()
    return true
  }
  const showExitConfirmation = (onConfirm: () => void) => {
    const element = modal('<p class="eyebrow">تأكيد الخروج</p><h2>هل تريد الخروج من التطبيق؟</h2><p class="modal-copy">يمكنك العودة إلى التطبيق في أي وقت.</p><div class="modal-actions"><button class="secondary-button" id="cancel-app-exit" type="button">إلغاء</button><button class="danger-button" id="confirm-app-exit" type="button">خروج</button></div>')
    element.querySelector<HTMLElement>('.modal')!.classList.add('exit-confirmation-modal')
    element.querySelector<HTMLButtonElement>('#cancel-app-exit')!.textContent = 'البقاء'
    element.querySelector<HTMLButtonElement>('#confirm-app-exit')!.textContent = 'تأكيد الخروج'
    element.querySelector<HTMLButtonElement>('#cancel-app-exit')!.addEventListener('click', () => element.remove())
    element.querySelector<HTMLButtonElement>('#confirm-app-exit')!.addEventListener('click', () => {
      element.remove()
      onConfirm()
    })
  }
  if (Capacitor.getPlatform() === 'android') {
    let exitConfirmationOpen = false
    void App.addListener('backButton', () => {
      if (closeTopmostOverlay()) return
      if (exitConfirmationOpen) return
      exitConfirmationOpen = true
      void Dialog.confirm({
        title: 'تأكيد الخروج',
        message: 'هل تريد الخروج من التطبيق؟',
        okButtonTitle: 'خروج',
        cancelButtonTitle: 'البقاء',
      }).then(({ value }) => {
        if (value) return App.exitApp()
      }).catch((error: unknown) => {
        console.error('Failed to confirm Android app exit:', error)
      }).finally(() => {
        exitConfirmationOpen = false
      })
    }).catch((error: unknown) => console.error('Failed to register Android back-button handling:', error))
    return
  }
  if (isStandalone()) {
    const state: unknown = history.state
    if (typeof state === 'object' && state !== null && 'asaarBackGuard' in state && state.asaarBackGuard === true) {
      history.back()
    }
    window.addEventListener('beforeunload', (event) => {
      event.preventDefault()
      event.returnValue = ''
    })
    return
  }
  const ensureBackGuard = () => {
    const state: unknown = history.state
    if (typeof state === 'object' && state !== null && 'asaarBackGuard' in state && state.asaarBackGuard === true) return
    history.pushState({ asaarBackGuard: true }, '', window.location.href)
  }
  ensureBackGuard()
  let allowBackNavigation = false
  window.addEventListener('popstate', () => {
    if (allowBackNavigation) {
      allowBackNavigation = false
      return
    }
    if (closeTopmostOverlay()) {
      ensureBackGuard()
      return
    }
    ensureBackGuard()
    showExitConfirmation(() => {
      allowBackNavigation = true
      history.back()
    })
  })
  let wasHidden = document.hidden
  const restoreBackGuard = () => {
    allowBackNavigation = false
    ensureBackGuard()
  }
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) restoreBackGuard()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      wasHidden = true
      return
    }
    if (!wasHidden) return
    wasHidden = false
    restoreBackGuard()
  })
}
function notifyAutoBackupDue(authUid: string) {
  if (document.hidden) return
  try {
    const preference = loadAutoBackupPreference(authUid)
    lastAutoBackupReminderErrorUid = ''
    if (!isAutoBackupDue(preference)) {
      if (lastAutoBackupReminderKey.startsWith(`${authUid}:`)) lastAutoBackupReminderKey = ''
      return
    }
    const next = nextAutoBackupAt(preference)
    const reminderKey = `${authUid}:${next?.toISOString() ?? 'first-backup'}`
    if (lastAutoBackupReminderKey === reminderKey) return
    lastAutoBackupReminderKey = reminderKey
    showToast('حان موعد النسخة الاحتياطية الرئيسية. افتح الإعدادات لتنزيلها.')
  } catch (error) {
    if (lastAutoBackupReminderErrorUid !== authUid) {
      lastAutoBackupReminderErrorUid = authUid
      console.error('Failed to check the scheduled backup reminder:', error)
    }
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentUser) notifyAutoBackupDue(currentUser.uid)
})
window.setInterval(() => {
  if (currentUser && !document.hidden) notifyAutoBackupDue(currentUser.uid)
}, 60_000)
document.addEventListener('invalid', (event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || input.form?.id !== 'category-form') return
  event.preventDefault()
  showToast('يجب إدخال اسم الفئة.')
}, true)
document.addEventListener('input', (event) => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || input.form?.id !== 'category-form') return
  const error = input.form.querySelector<HTMLElement>('#category-error')
  if (error) error.textContent = ''
})
function renderCategoryField(selected: string | null = null, fieldClass = '') {
  const selectedCategory = selected ? categories.find((category) => category.id === selected) ?? null : null;
  const selectedCategoryId = selectedCategory?.id ?? '';
  const selectedCategoryName = selectedCategory ? escapeHtml(selectedCategory.name) : 'بدون فئة';

  return `
    <div class="custom-select-field ${fieldClass}" data-category-select>
      <button type="button" class="custom-select-trigger" data-role="trigger" aria-label="اختيار الفئة" aria-haspopup="listbox" aria-expanded="false">
        <span class="custom-select-label">${selectedCategoryName}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="custom-select-menu hidden" role="listbox" aria-label="الفئات">
        <button type="button" class="custom-select-option ${!selectedCategoryId ? 'is-selected' : ''}" data-category-id="" role="option" aria-selected="${!selectedCategoryId}">بدون فئة</button>
        ${sortedCategories().map((category) => `<button type="button" class="custom-select-option ${selectedCategoryId === category.id ? 'is-selected' : ''}" data-category-id="${category.id}" role="option" aria-selected="${selectedCategoryId === category.id}">${escapeHtml(category.name)}</button>`).join('')}
      </div>
      <input type="hidden" name="categoryId" value="${selectedCategoryId}">
    </div>
  `;
}
function bindCategoryField(field: HTMLElement) {
  const trigger = field.querySelector<HTMLButtonElement>('[data-role="trigger"]')!;
  const menu = field.querySelector<HTMLElement>('.custom-select-menu')!;
  const hiddenInput = field.querySelector<HTMLInputElement>('input[name="categoryId"]')!;

  const setSelected = (categoryId: string, label: string) => {
    hiddenInput.value = categoryId;
    const labelNode = trigger.querySelector<HTMLElement>('.custom-select-label')!;
    labelNode.textContent = label;
    field.querySelectorAll<HTMLButtonElement>('.custom-select-option').forEach((button) => {
      const active = button.dataset.categoryId === categoryId;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-selected', String(active));
    });
    field.classList.remove('open');
    menu.classList.add('hidden');
    trigger.setAttribute('aria-expanded', 'false');
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    const isOpen = field.classList.toggle('open');
    menu.classList.toggle('hidden', !isOpen);
    if (isOpen && field.classList.contains('bulk-category-select')) {
      const triggerRect = trigger.getBoundingClientRect();
      const menuHeight = menu.getBoundingClientRect().height;
      const top = triggerRect.bottom + menuHeight + 8 <= window.innerHeight - 8
        ? triggerRect.bottom + 8
        : Math.max(8, triggerRect.top - menuHeight - 8);
      const left = Math.min(Math.max(8, triggerRect.left), window.innerWidth - triggerRect.width - 8);
      Object.assign(menu.style, { position: 'fixed', top: `${top}px`, left: `${left}px`, right: 'auto', width: `${triggerRect.width}px` });
    }
    trigger.setAttribute('aria-expanded', String(isOpen));
  });

  field.querySelectorAll<HTMLButtonElement>('.custom-select-option').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const categoryId = button.dataset.categoryId ?? '';
      const label = button.textContent?.trim() || 'بدون فئة';
      setSelected(categoryId, label);
    });
  });

  document.addEventListener('click', (event) => {
    if (!field.contains(event.target as Node)) {
      field.classList.remove('open');
      menu.classList.add('hidden');
      trigger.setAttribute('aria-expanded', 'false');
    }
  });
  if (field.classList.contains('bulk-category-select')) {
    field.closest('.bulk-table-scroll')?.addEventListener('scroll', () => {
      if (!field.classList.contains('open')) return;
      field.classList.remove('open');
      menu.classList.add('hidden');
      trigger.setAttribute('aria-expanded', 'false');
    }, { passive: true });
  }
}
function productDocumentData(name: string, priceInput: string, number: number, categoryId: string | null, imageUrl: string | null = null) {
  const price = priceInput ? Number(priceInput) : Number.NaN
  return { name, price: Number.isFinite(price) ? price : null, number, categoryId, ...(imageUrl ? { imageUrl } : {}) }
}
function productImageField(imageUrl = '') {
  return `<div class="product-image-field">
    <label class="product-image-url-label" for="product-image-url">رابط صورة المنتج</label>
    <input id="product-image-url" name="imageUrl" type="url" maxlength="2048" value="${escapeHtml(imageUrl)}" placeholder="https://..." autocomplete="url">
    <div class="product-image-upload">
      <input class="product-image-camera-input" type="file" accept="image/*" capture="environment" hidden>
      <input class="product-image-gallery-input" type="file" accept="image/jpeg,image/png,image/webp" hidden>
      <div class="product-image-source-options">
        <button class="product-image-source-option" type="button" data-image-source="camera">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H9l1.5 2h7A2.5 2.5 0 0 1 20 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.2"/></svg>
          <span>الكاميرا</span>
        </button>
        <button class="product-image-source-option" type="button" data-image-source="gallery">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.5"/><path d="m5 17 4.5-4.5 3 3 2.5-2.5 4 4"/></svg>
          <span>المعرض</span>
        </button>
      </div>
      <p class="product-image-upload-status" role="status" aria-live="polite"></p>
    </div>
  </div>
  <div class="product-image-preview" hidden>
    <div class="product-image-preview-toolbar">
      <div class="product-image-preview-frame">
        <button class="product-image-delete-button" type="button" aria-label="حذف الصورة" title="حذف الصورة">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 11v6M15 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>
        </button>
        <img alt="معاينة صورة المنتج">
      </div>
      <button class="product-image-rotate-button" type="button" aria-label="تدوير الصورة 90 درجة" title="تدوير الصورة 90 درجة">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.34 5.66"/><path d="M20 4v7h-7"/></svg>
      </button>
    </div>
    <p aria-live="polite"></p>
  </div>
  <p class="modal-error image-url-error" hidden></p>`
}
function userCloudinarySettingsRef(user: User, ownerId: string) {
  return doc(db, 'users', ownerId, 'cloudinarySettings', user.uid)
}
async function readUserCloudinarySettings(user: User, ownerId: string): Promise<CloudinarySettings> {
  const snapshot = await getDocFromServer(userCloudinarySettingsRef(user, ownerId))
  if (!snapshot.exists()) return { ...emptyCloudinarySettings }
  const data = snapshot.data()
  return {
    cloudName: typeof data.cloudName === 'string' ? data.cloudName.trim() : '',
    uploadPreset: typeof data.uploadPreset === 'string' ? data.uploadPreset.trim() : '',
  }
}
function validCloudinarySettings(value: CloudinarySettings) {
  return /^[a-z0-9][a-z0-9-]*$/i.test(value.cloudName) && /^[a-z0-9_-]+$/i.test(value.uploadPreset)
}
async function readJpegOrientation(file: File): Promise<number> {
  if (file.type !== 'image/jpeg') return 1
  const bytes = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer())
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1
  let offset = 2
  while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2) break
    if (marker === 0xe1) {
      const exifStart = offset + 4
      if (
        exifStart + 6 <= bytes.length
        && bytes[exifStart] === 0x45
        && bytes[exifStart + 1] === 0x78
        && bytes[exifStart + 2] === 0x69
        && bytes[exifStart + 3] === 0x66
        && bytes[exifStart + 4] === 0
        && bytes[exifStart + 5] === 0
      ) {
        const tiffStart = exifStart + 6
        if (tiffStart + 8 > bytes.length) return 1
        const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49
        if (!littleEndian && !(bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d)) return 1
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        const u16 = (position: number) => view.getUint16(position, littleEndian)
        const u32 = (position: number) => view.getUint32(position, littleEndian)
        const firstIfdOffset = u32(tiffStart + 4)
        const ifdStart = tiffStart + firstIfdOffset
        if (ifdStart + 2 > bytes.length) return 1
        const entries = u16(ifdStart)
        for (let index = 0; index < entries; index += 1) {
          const entry = ifdStart + 2 + index * 12
          if (entry + 12 > bytes.length) break
          if (u16(entry) === 0x0112) return u16(entry + 8)
        }
      }
    }
    offset += 2 + length
  }
  return 1
}

async function decodeProductImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void; drawOriented: (context: CanvasRenderingContext2D) => void }> {
  if (typeof createImageBitmap === 'function') {
    const orientation = await readJpegOrientation(file)
    const bitmap = await createImageBitmap(file, { imageOrientation: 'none' })
    const swap = orientation >= 5
    const width = swap ? bitmap.height : bitmap.width
    const height = swap ? bitmap.width : bitmap.height
    return {
      source: bitmap,
      width,
      height,
      close: () => bitmap.close(),
      drawOriented: (context) => {
        context.save()
        context.setTransform(1, 0, 0, 1, 0, 0)
        const targetWidth = context.canvas.width
        const targetHeight = context.canvas.height
        switch (orientation) {
          case 2:
            context.translate(targetWidth, 0)
            context.scale(-1, 1)
            break
          case 3:
            context.translate(targetWidth, targetHeight)
            context.rotate(Math.PI)
            break
          case 4:
            context.translate(0, targetHeight)
            context.scale(1, -1)
            break
          case 5:
            context.transform(0, targetHeight / bitmap.width, targetWidth / bitmap.height, 0, 0, 0)
            break
          case 6:
            context.transform(0, targetHeight / bitmap.width, -targetWidth / bitmap.height, 0, targetWidth, 0)
            break
          case 7:
            context.transform(0, -targetHeight / bitmap.width, -targetWidth / bitmap.height, 0, targetWidth, targetHeight)
            break
          case 8:
            context.transform(0, -targetHeight / bitmap.width, targetWidth / bitmap.height, 0, 0, targetHeight)
            break
        }
        if (orientation === 1 || orientation === 2 || orientation === 3 || orientation === 4) {
          context.drawImage(bitmap, 0, 0, targetWidth, targetHeight)
        } else {
          context.drawImage(bitmap, 0, 0)
        }
        context.restore()
      },
    }
  }
  const objectUrl = URL.createObjectURL(file)
  const image = new Image()
  image.src = objectUrl
  try {
    await image.decode()
  } catch (error) {
    image.removeAttribute('src')
    URL.revokeObjectURL(objectUrl)
    throw error
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    drawOriented: (context) => context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height),
    close: () => {
      image.removeAttribute('src')
      URL.revokeObjectURL(objectUrl)
    },
  }
}
function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('تعذر إنشاء نسخة JPEG من الصورة.'))
    }, 'image/jpeg', quality)
  })
}
async function compressProductImage(file: File, isCancelled: () => boolean, rotation = 0): Promise<CompressedProductImage> {
  let decoded: Awaited<ReturnType<typeof decodeProductImage>>
  try {
    decoded = await decodeProductImage(file)
  } catch (error) {
    throw new Error('تعذر فتح الصورة لضغطها. جرّب صورة أخرى بصيغة JPEG أو PNG أو WebP.', { cause: error })
  }
  if (!Number.isFinite(decoded.width) || !Number.isFinite(decoded.height) || decoded.width < 1 || decoded.height < 1) {
    decoded.close()
    throw new Error('تعذر تحديد أبعاد الصورة لضغطها.')
  }
  const normalizedRotation = ((rotation % 4) + 4) % 4
  const scale = Math.min(1, maxProductImageDimension / decoded.width, maxProductImageDimension / decoded.height)
  const baseWidth = Math.max(1, Math.round(decoded.width * scale))
  const baseHeight = Math.max(1, Math.round(decoded.height * scale))
  let width = normalizedRotation % 2 === 0 ? baseWidth : baseHeight
  let height = normalizedRotation % 2 === 0 ? baseHeight : baseWidth
  const normalizedCanvas = document.createElement('canvas')
  normalizedCanvas.width = decoded.width
  normalizedCanvas.height = decoded.height
  const normalizedContext = normalizedCanvas.getContext('2d', { alpha: false })
  if (!normalizedContext) {
    decoded.close()
    throw new Error('تعذر تجهيز الصورة لضغطها على هذا الجهاز.')
  }
  normalizedContext.fillStyle = '#fff'
  normalizedContext.fillRect(0, 0, normalizedCanvas.width, normalizedCanvas.height)
  decoded.drawOriented(normalizedContext)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) {
    decoded.close()
    normalizedCanvas.width = 0
    normalizedCanvas.height = 0
    throw new Error('تعذر تجهيز الصورة لضغطها على هذا الجهاز.')
  }
  let quality = 0.86
  try {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (isCancelled()) throw new Error('تم إلغاء ضغط الصورة.')
      canvas.width = width
      canvas.height = height
      context.fillStyle = '#fff'
      context.fillRect(0, 0, width, height)
      context.save()
      if (normalizedRotation === 1) {
        context.translate(width, 0)
        context.rotate(Math.PI / 2)
        context.drawImage(normalizedCanvas, 0, 0, height, width)
      } else if (normalizedRotation === 2) {
        context.translate(width, height)
        context.rotate(Math.PI)
        context.drawImage(normalizedCanvas, 0, 0, width, height)
      } else if (normalizedRotation === 3) {
        context.translate(0, height)
        context.rotate(-Math.PI / 2)
        context.drawImage(normalizedCanvas, 0, 0, height, width)
      } else {
        context.drawImage(normalizedCanvas, 0, 0, width, height)
      }
      context.restore()
      const blob = await canvasToJpegBlob(canvas, quality)
      if (blob.size <= maxCompressedProductImageSize) {
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'product-image'
        const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
        if (compressedFile.size <= maxCompressedProductImageSize) return { file: compressedFile, [compressedProductImageBrand]: true }
        throw new Error('تعذر ضغط الصورة إلى 100 KB أو أقل. اختر صورة أصغر أو أقل دقة.')
      }
      const sizeRatio = Math.sqrt(maxCompressedProductImageSize / blob.size)
      const nextQuality = quality * Math.min(0.9, sizeRatio * 0.9)
      if (nextQuality >= 0.12) {
        quality = nextQuality
      } else {
        const resizeFactor = Math.max(0.5, Math.min(0.85, sizeRatio * 0.9))
        const nextScale = Math.min(baseWidth / decoded.width, baseHeight / decoded.height) * resizeFactor
        const nextBaseWidth = Math.max(1, Math.round(decoded.width * nextScale))
        const nextBaseHeight = Math.max(1, Math.round(decoded.height * nextScale))
        const nextWidth = normalizedRotation % 2 === 0 ? nextBaseWidth : nextBaseHeight
        const nextHeight = normalizedRotation % 2 === 0 ? nextBaseHeight : nextBaseWidth
        if (nextWidth === width && nextHeight === height) {
          throw new Error('تعذر ضغط الصورة إلى 100 KB أو أقل. اختر صورة أصغر أو أقل دقة.')
        }
        width = nextWidth
        height = nextHeight
        quality = 0.86
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    throw new Error('تعذر ضغط الصورة إلى 100 KB أو أقل. اختر صورة أصغر أو أقل دقة.')
  } catch (error) {
    if (error instanceof Error && /^[\u0600-\u06FF]/.test(error.message)) throw error
    throw new Error('حدث خطأ أثناء ضغط الصورة. جرّب صورة أخرى.', { cause: error })
  } finally {
    canvas.width = 0
    canvas.height = 0
    normalizedCanvas.width = 0
    normalizedCanvas.height = 0
    decoded.close()
  }
}
function uploadProductImage(image: CompressedProductImage, config: CloudinarySettings, onProgress: (percent: number) => void): { promise: Promise<string>; abort: () => void } {
  if (image[compressedProductImageBrand] !== true || image.file.type !== 'image/jpeg' || image.file.size > maxCompressedProductImageSize) {
    throw new Error('تم إيقاف الرفع لأن الصورة المضغوطة يجب ألا تتجاوز 100 KB.')
  }
  const formData = new FormData()
  formData.append('file', image.file)
  formData.append('upload_preset', config.uploadPreset)
  const request = new XMLHttpRequest()
  request.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`)
  request.timeout = 120000
  let settled = false
  let rejectPromise: (error: Error) => void = () => undefined
  const cleanup = () => {
    request.upload.removeEventListener('progress', handleProgress)
    request.removeEventListener('load', handleLoad)
    request.removeEventListener('error', handleError)
    request.removeEventListener('abort', handleAbort)
    request.removeEventListener('timeout', handleTimeout)
  }
  const fail = (error: Error) => {
    if (settled) return
    settled = true
    cleanup()
    rejectPromise(error)
  }
  const handleProgress = (event: ProgressEvent) => {
    if (!settled && event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
  }
  const handleLoad = () => {
    if (settled) return
    let response: { secure_url?: unknown; error?: { message?: unknown } }
    try {
      response = JSON.parse(request.responseText) as typeof response
    } catch (error) {
      fail(new Error('استجابة Cloudinary غير صالحة.', { cause: error }))
      return
    }
    if (request.status < 200 || request.status >= 300) {
      fail(new Error(typeof response.error?.message === 'string' ? response.error.message : 'رفض Cloudinary عملية رفع الصورة.'))
      return
    }
    if (typeof response.secure_url !== 'string') {
      fail(new Error('لم يُرجع Cloudinary رابطًا آمنًا للصورة.'))
      return
    }
    try {
      const secureUrl = new URL(response.secure_url)
      if (secureUrl.protocol !== 'https:') throw new Error('Cloudinary returned a non-HTTPS URL')
      settled = true
      cleanup()
      resolvePromise(secureUrl.href)
    } catch (error) {
      fail(new Error('رابط الصورة الناتج من Cloudinary غير صالح.', { cause: error }))
    }
  }
  const handleError = () => fail(new Error('تعذر الاتصال بخدمة Cloudinary.'))
  const handleAbort = () => fail(new Error('تم إلغاء رفع الصورة.'))
  const handleTimeout = () => fail(new Error('انتهت مهلة رفع الصورة. تحقق من الاتصال وحاول مجددًا.'))
  let resolvePromise: (url: string) => void = () => undefined
  const promise = new Promise<string>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  request.upload.addEventListener('progress', handleProgress)
  request.addEventListener('load', handleLoad)
  request.addEventListener('error', handleError)
  request.addEventListener('abort', handleAbort)
  request.addEventListener('timeout', handleTimeout)
  try {
    request.send(formData)
  } catch (error) {
    fail(new Error('تعذر بدء رفع الصورة.', { cause: error }))
  }
  return {
    promise,
    abort: () => {
      if (settled) return
      try {
        request.abort()
      } finally {
        fail(new Error('تم إلغاء رفع الصورة.'))
      }
    },
  }
}
async function uploadStagedProductImage(form: HTMLFormElement, status: HTMLElement): Promise<string | null> {
  const staged = stagedProductImages.get(form)
  if (!staged?.compressed || !currentUser) return null
  status.textContent = 'جارٍ تحميل إعدادات Cloudinary...'
  const config = await readUserCloudinarySettings(currentUser, dataUserId)
  if (!validCloudinarySettings(config)) throw new Error('أدخل Cloud name وUpload Preset واحفظهما في إعدادات رفع الصور أولًا.')
  status.textContent = 'جارٍ رفع الصورة النهائية...'
  const request = uploadProductImage(staged.compressed, config, (percent) => {
    status.textContent = `جارٍ رفع الصورة النهائية... ${percent}%`
  })
  const secureUrl = await request.promise
  if (staged.previewUrl) URL.revokeObjectURL(staged.previewUrl)
  stagedProductImages.delete(form)
  const input = form.querySelector<HTMLInputElement>('input[name="imageUrl"]')
  if (input) input.value = secureUrl
  status.textContent = 'تم رفع الصورة بالاتجاه المحدد.'
  return secureUrl
}
function uploadErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : ''
  if (message) console.error('Product image upload failed:', error)
  if (/^[\u0600-\u06FF]/.test(message)) return message
  if (message.includes('permission-denied') || message.includes('unauthenticated')) return 'تعذر قراءة إعدادات الرفع لهذا المستخدم.'
  return 'تعذر رفع الصورة إلى Cloudinary. تحقق من الإعدادات وقيود Upload Preset والاتصال، ثم حاول مجددًا.'
}
function bindProductImageField(container: ParentNode) {
  const input = container.querySelector<HTMLInputElement>('input[name="imageUrl"]')!
  const cameraInput = container.querySelector<HTMLInputElement>('.product-image-camera-input')!
  const galleryInput = container.querySelector<HTMLInputElement>('.product-image-gallery-input')!
  const uploadStatus = container.querySelector<HTMLElement>('.product-image-upload-status')!
  const sourceOptions = container.querySelector<HTMLElement>('.product-image-source-options')!
  const sourceButtons = [...sourceOptions.querySelectorAll<HTMLButtonElement>('[data-image-source]')]
  const preview = container.querySelector<HTMLElement>('.product-image-preview')!
  const image = preview.querySelector<HTMLImageElement>('img')!
  const deleteButton = preview.querySelector<HTMLButtonElement>('.product-image-delete-button')!
  const rotateButton = preview.querySelector<HTMLButtonElement>('.product-image-rotate-button')!
  const status = preview.querySelector<HTMLElement>('p')!
  const error = container.querySelector<HTMLElement>('.image-url-error')!
  const updatePreview = () => {
    const value = input.value.trim()
    const imageUrl = normalizeProductImageUrl(value)
    error.hidden = true
    error.textContent = ''
    if (!value) {
      preview.hidden = true
      image.removeAttribute('src')
      return
    }
    if (!imageUrl) {
      preview.hidden = true
      image.removeAttribute('src')
      error.textContent = 'أدخل رابط صورة صحيحًا يبدأ بـ http:// أو https://.'
      error.hidden = false
      return
    }
    preview.hidden = false
    image.hidden = false
    status.textContent = 'جارٍ تحميل المعاينة...'
    image.onload = () => { status.textContent = '' }
    image.onerror = () => { image.hidden = true; status.textContent = 'تعذر تحميل الصورة من هذا الرابط.' }
    image.src = optimizedProductImageUrl(imageUrl)
  }
  input.addEventListener('input', updatePreview)
  sourceOptions.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-image-source]') : null
    if (!target) return
    const selectedInput = target.dataset.imageSource === 'camera' ? cameraInput : target.dataset.imageSource === 'gallery' ? galleryInput : null
    if (!selectedInput) return
    selectedInput.click()
  })
  const handleImageSelection = async (event: Event) => {
    const fileInput = event.currentTarget as HTMLInputElement
    const file = fileInput.files?.[0]
    if (!file) {
      fileInput.value = ''
      return
    }
    if (!allowedProductImageTypes.has(file.type)) {
      uploadStatus.textContent = 'الصيغ المسموحة هي JPEG وPNG وWebP فقط.'
      fileInput.value = ''
      return
    }
    if (file.size > maxProductImageSize) {
      uploadStatus.textContent = 'يجب ألا يتجاوز حجم الصورة 10 MiB.'
      fileInput.value = ''
      return
    }
    if (!currentUser) {
      uploadStatus.textContent = 'يجب تسجيل الدخول قبل رفع الصورة.'
      fileInput.value = ''
      return
    }
    const form = input.form!
    sourceButtons.forEach((button) => { button.disabled = true })
    uploadStatus.textContent = 'جارٍ ضغط الصورة محليًا إلى 100 KB أو أقل...'
    try {
      const existing = stagedProductImages.get(form)
      if (existing?.previewUrl) URL.revokeObjectURL(existing.previewUrl)
      const staged: StagedProductImage = { sourceFile: file, rotation: 0, compressed: null, previewUrl: '' }
      staged.compressed = await compressProductImage(file, () => !form.isConnected)
      staged.previewUrl = URL.createObjectURL(staged.compressed.file)
      stagedProductImages.set(form, staged)
      preview.hidden = false
      image.hidden = false
      status.textContent = ''
      image.src = staged.previewUrl
      uploadStatus.textContent = 'تم تجهيز الصورة. يمكنك تدويرها ثم الضغط على حفظ المنتج للرفع.'
    } catch (error) {
      uploadStatus.textContent = error instanceof Error ? error.message : 'تعذر تجهيز الصورة.'
    } finally {
      fileInput.value = ''
      sourceButtons.forEach((button) => { button.disabled = false })
    }
  }
  rotateButton.addEventListener('click', async () => {
    const form = input.form
    if (!form) return
    rotateButton.disabled = true
    sourceButtons.forEach((button) => { button.disabled = true })
    uploadStatus.textContent = 'جارٍ تدوير الصورة...'
    try {
      let staged = stagedProductImages.get(form)
      if (!staged) {
        const imageUrl = normalizeProductImageUrl(input.value)
        if (!imageUrl) throw new Error('اختر صورة أو أدخل رابطًا صالحًا أولًا.')
        const response = await fetch(optimizedProductImageUrl(imageUrl), { mode: 'cors', credentials: 'omit' })
        if (!response.ok) throw new Error('تعذر تحميل الصورة المحفوظة للتدوير.')
        const blob = await response.blob()
        if (!allowedProductImageTypes.has(blob.type) && !/^image\/(jpeg|png|webp)$/i.test(blob.type)) {
          throw new Error('صيغة الصورة المحفوظة غير مدعومة للتدوير.')
        }
        const type = blob.type || 'image/jpeg'
        const fileName = `saved-product-image.${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}`
        staged = {
          sourceFile: new File([blob], fileName, { type }),
          rotation: 0,
          compressed: null,
          previewUrl: '',
        }
        stagedProductImages.set(form, staged)
      }
      staged.rotation = (staged.rotation + 1) % 4
      staged.compressed = await compressProductImage(staged.sourceFile, () => !form.isConnected, staged.rotation)
      if (staged.previewUrl) URL.revokeObjectURL(staged.previewUrl)
      staged.previewUrl = URL.createObjectURL(staged.compressed.file)
      preview.hidden = false
      image.hidden = false
      status.textContent = ''
      image.src = staged.previewUrl
      uploadStatus.textContent = 'تم تدوير الصورة. اضغط حفظ المنتج لرفع النسخة النهائية.'
    } catch (error) {
      uploadStatus.textContent = error instanceof Error ? error.message : 'تعذر تدوير الصورة.'
    } finally {
      rotateButton.disabled = false
      sourceButtons.forEach((button) => { button.disabled = false })
    }
  })
  deleteButton.addEventListener('click', () => {
    const form = input.form
    if (!form) return
    const staged = stagedProductImages.get(form)
    if (staged?.previewUrl) URL.revokeObjectURL(staged.previewUrl)
    stagedProductImages.delete(form)
    input.value = ''
    image.removeAttribute('src')
    preview.hidden = true
    status.textContent = ''
    uploadStatus.textContent = 'تم حذف الصورة. سيصبح المنتج بدون صورة عند الحفظ.'
  })
  for (const fileInput of [cameraInput, galleryInput]) {
    fileInput.addEventListener('change', handleImageSelection)
    fileInput.addEventListener('cancel', () => { fileInput.value = '' })
  }
  updatePreview()
}
function isProductNameTaken(name: string) {
  const normalizedName = normalizeName(name)
  return products.some((product) => normalizeName(product.name) === normalizedName)
}
function isValidProductPrice(priceInput: string) {
  if (!priceInput) return true
  const price = Number(priceInput)
  return Number.isFinite(price) && price > 0
}
function renderAddModal() {
  const element = modal(`
    <button class="modal-close" aria-label="إغلاق">${svg('close')}</button>
    <p class="eyebrow">منتج جديد</p>
    <div class="add-mode-tabs" role="group" aria-label="وضع إضافة المنتجات">
      <button class="active" type="button" data-add-mode="single" aria-pressed="true">إضافة منتج</button>
      <button type="button" data-add-mode="bulk" aria-pressed="false">إضافة منتجات</button>
    </div>
    <div id="add-product-content"></div>
  `)
  element.querySelector('.modal-close')!.addEventListener('click', () => element.remove())
  const content = element.querySelector<HTMLElement>('#add-product-content')!
  const renderMode = (mode: 'single' | 'bulk') => {
    element.querySelectorAll<HTMLButtonElement>('[data-add-mode]').forEach((button) => {
      const active = button.dataset.addMode === mode
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    })
    if (mode === 'single') renderSingleProductForm(content, element)
    else renderBulkProductForm(content, element)
  }
  element.querySelectorAll<HTMLButtonElement>('[data-add-mode]').forEach((button) => {
    button.addEventListener('click', () => renderMode(button.dataset.addMode === 'bulk' ? 'bulk' : 'single'))
  })
  renderMode('single')
}
function renderSingleProductForm(content: HTMLElement, element: HTMLElement) {
  content.innerHTML = `<h2>إضافة منتج واحد</h2><form id="product-form"><label>اسم المنتج<input name="name" required autofocus maxlength="100" placeholder="مثال: دولاب داخلي صيني"></label><label>السعر بالدولار<input name="price" type="number" min="0.01" step="0.01" placeholder="0.00"></label>${productImageField()}<label>الفئة${renderCategoryField()}</label><p class="modal-error" id="modal-error"></p><button class="primary-button" type="submit">حفظ المنتج</button></form>`
  bindProductImageField(content)
  const field = content.querySelector<HTMLElement>('[data-category-select]')
  if (field) bindCategoryField(field)
  content.querySelector('form')!.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget as HTMLFormElement)
    const name = String(form.get('name')).trim()
    const priceInput = String(form.get('price') || '').trim()
    const imageUrlInput = String(form.get('imageUrl') || '').trim()
    const imageUrl = normalizeProductImageUrl(imageUrlInput)
    const categoryId = String(form.get('categoryId') || '') || null
    const error = content.querySelector('#modal-error')!
    if (imageUrlInput && !imageUrl) {
      error.textContent = 'أدخل رابط صورة صحيحًا يبدأ بـ http:// أو https://.'
      return
    }
    if (!name || !isValidProductPrice(priceInput) || !currentUser) {
      error.textContent = priceInput ? 'أدخل سعرًا صالحًا.' : 'أدخل اسمًا صالحًا.'
      return
    }
    if (isProductNameTaken(name)) {
      showToast('هذا المنتج موجود بالفعل.')
      return
    }
    const button = content.querySelector<HTMLButtonElement>('button[type="submit"]')!
    button.disabled = true
    try {
      requireFirestoreWriteAccess()
      const htmlForm = event.currentTarget as HTMLFormElement
      const uploadStatus = htmlForm.querySelector<HTMLElement>('.product-image-upload-status')!
      const stagedUrl = await uploadStagedProductImage(htmlForm, uploadStatus)
      const finalImageUrl = normalizeProductImageUrl(stagedUrl || imageUrlInput)
      requireFirestoreWriteAccess()
      await addDoc(collection(db, 'users', dataUserId, 'products'), productDocumentData(name, priceInput, nextProductNumber(), categoryId, finalImageUrl))
      updateProductList()
      element.remove()
    } catch (addError) {
      button.disabled = false
      error.textContent = stagedProductImages.has(event.currentTarget as HTMLFormElement) ? uploadErrorMessage(addError) : friendlyError(addError)
    }
  })
}
function renderBulkProductForm(content: HTMLElement, element: HTMLElement) {
  const rows = Array.from({ length: 25 }, (_, index) => `
    <tr class="bulk-product-row" data-bulk-row="${index}">
      <th class="bulk-row-number" scope="row">${index + 1}</th>
      <td><input class="bulk-product-name" type="text" maxlength="100" autocomplete="off" placeholder="اسم المنتج" aria-label="اسم المنتج، الصف ${index + 1}"></td>
      <td><input class="bulk-product-price" type="number" min="0.01" step="0.01" placeholder="السعر" aria-label="السعر بالدولار، الصف ${index + 1}"><span class="bulk-price-error"></span></td>
      <td>${renderCategoryField(null, 'bulk-category-select')}</td>
    </tr>
  `).join('')
  content.innerHTML = `
    <form id="bulk-product-form" class="bulk-product-form" novalidate>
      <h2>أضف منتجات متعددة حتى 25 منتج دفعة واحدة</h2>
      <div class="bulk-table-scroll" role="region" aria-label="جدول إضافة المنتجات" tabindex="0">
        <table class="bulk-product-table">
          <colgroup><col class="bulk-number-column"><col class="bulk-name-column"><col class="bulk-price-column"><col class="bulk-category-column"></colgroup>
          <thead><tr><th scope="col">الرقم</th><th scope="col">اسم المنتج</th><th scope="col">السعر بالدولار</th><th scope="col">الفئة</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="bulk-form-error" id="bulk-form-error" role="status"></p>
      <div class="bulk-form-footer"><button class="primary-button" type="submit">حفظ المنتجات</button></div>
    </form>
  `
  const form = content.querySelector<HTMLFormElement>('#bulk-product-form')!
  const formError = content.querySelector<HTMLElement>('#bulk-form-error')!
  content.querySelectorAll<HTMLElement>('.bulk-category-select').forEach((field) => bindCategoryField(field))
  const nameInputs = [...content.querySelectorAll<HTMLInputElement>('.bulk-product-name')]
  const revalidateNames = () => {
    const normalizedNames = nameInputs.map((input) => normalizeName(input.value))
    const invalidInputs: HTMLInputElement[] = []
    nameInputs.forEach((input, index) => {
      const name = input.value.trim()
      const normalizedName = normalizedNames[index]
      const existsInProducts = Boolean(name) && isProductNameTaken(name)
      const existsInTable = Boolean(name) && normalizedNames.some((otherName, otherIndex) => otherIndex !== index && otherName === normalizedName)
      const duplicate = existsInProducts || existsInTable
      const message = existsInProducts
        ? 'هذا المنتج موجود بالفعل ولا يمكن إضافته مرة أخرى.'
        : 'تم إدخال اسم هذا المنتج داخل هذا الجدول بالفعل ولا يمكن إدخاله مرة أخرى.'
      const row = input.closest<HTMLTableRowElement>('.bulk-product-row')!
      let errorRow = content.querySelector<HTMLTableRowElement>(`[data-bulk-error-row="${index}"]`)
      if (duplicate && !errorRow) {
        errorRow = document.createElement('tr')
        errorRow.className = 'bulk-name-error-row'
        errorRow.dataset.bulkErrorRow = String(index)
        errorRow.innerHTML = '<td colspan="4"><span class="bulk-name-error" role="status"></span></td>'
        row.after(errorRow)
      }
      const error = errorRow?.querySelector<HTMLElement>('.bulk-name-error')
      if (error) {
        error.textContent = message
        error.classList.toggle('is-saved-duplicate', existsInProducts)
        error.classList.toggle('is-table-duplicate', !existsInProducts && existsInTable)
      }
      if (!duplicate) errorRow?.remove()
      input.setAttribute('aria-invalid', String(duplicate))
      row.classList.toggle('is-invalid', duplicate)
      row.classList.toggle('is-saved-duplicate', existsInProducts)
      row.classList.toggle('is-table-duplicate', !existsInProducts && existsInTable)
      if (duplicate) invalidInputs.push(input)
    })
    return invalidInputs[0] ?? null
  }
  nameInputs.forEach((input) => input.addEventListener('input', () => {
    formError.textContent = ''
    revalidateNames()
  }))
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!currentUser) {
      formError.textContent = 'يجب تسجيل الدخول أولًا.'
      return
    }
    const duplicateInput = revalidateNames()
    if (duplicateInput) {
      formError.textContent = 'صحح أسماء المنتجات المكررة قبل الحفظ.'
      showToast('لا يمكن حفظ المنتجات بسبب وجود اسم مكرر.')
      duplicateInput.focus()
      return
    }
    const populatedRows = [...form.querySelectorAll<HTMLTableRowElement>('tbody tr.bulk-product-row')].filter((row) => row.querySelector<HTMLInputElement>('.bulk-product-name')!.value.trim())
    if (!populatedRows.length) {
      formError.textContent = 'أدخل اسم منتج واحدًا على الأقل.'
      return
    }
    const invalidPriceRow = populatedRows.find((row) => !isValidProductPrice(row.querySelector<HTMLInputElement>('.bulk-product-price')!.value.trim()))
    if (invalidPriceRow) {
      const rowNumber = invalidPriceRow.querySelector('.bulk-row-number')!.textContent
      invalidPriceRow.querySelector<HTMLElement>('.bulk-price-error')!.textContent = 'أدخل سعرًا صالحًا.'
      formError.textContent = `السعر في الصف ${rowNumber} غير صالح.`
      invalidPriceRow.querySelector<HTMLInputElement>('.bulk-product-price')!.focus()
      return
    }
    populatedRows.forEach((row) => { row.querySelector<HTMLElement>('.bulk-price-error')!.textContent = '' })
    const saveButton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
    saveButton.disabled = true
    formError.textContent = ''
    try {
      requireFirestoreWriteAccess()
      const batch = writeBatch(db)
      let productNumber = nextProductNumber()
      populatedRows.forEach((row) => {
        const name = row.querySelector<HTMLInputElement>('.bulk-product-name')!.value.trim()
        const priceInput = row.querySelector<HTMLInputElement>('.bulk-product-price')!.value.trim()
        const categoryId = row.querySelector<HTMLInputElement>('input[name="categoryId"]')!.value || null
        batch.set(doc(collection(db, 'users', dataUserId, 'products')), productDocumentData(name, priceInput, productNumber, categoryId))
        productNumber += 1
      })
      requireFirestoreWriteAccess()
      await batch.commit()
      updateProductList()
      element.remove()
    } catch (saveError) {
      saveButton.disabled = false
      formError.textContent = friendlyError(saveError)
      showToast('تعذر حفظ المنتجات. حاول مجددًا.')
    }
  })
}
function renderEditModal(id: string) {
  const product = products.find((item) => item.id === id)
  if (!product || !currentUser) return
  const element = modal(`<button class="modal-close" aria-label="إغلاق">${svg('close')}</button><p class="eyebrow">تعديل المنتج</p><h2>${escapeHtml(product.name)}</h2><form id="edit-form"><label>اسم المنتج<input name="name" required maxlength="100" value="${escapeHtml(product.name)}"></label><label>السعر بالدولار<input name="price" type="number" min="0.01" step="0.01" value="${Number.isFinite(product.price) ? product.price : ''}"></label>${productImageField(product.imageUrl || '')}<label>الفئة${renderCategoryField(product.categoryId)}</label><p class="modal-error" id="modal-error"></p><div class="modal-actions"><button class="danger-button" id="delete-product" type="button">حذف المنتج</button><button class="primary-button" type="submit">حفظ التعديل</button></div></form>`)
  bindProductImageField(element)
  const field = element.querySelector<HTMLElement>('[data-category-select]')
  if (field) bindCategoryField(field)
  element.querySelector('.modal-close')!.addEventListener('click', () => element.remove())
  element.querySelector('#delete-product')!.addEventListener('click', () => { element.remove(); renderDeleteModal(id) })
  element.querySelector<HTMLFormElement>('form')!.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget as HTMLFormElement)
    const name = String(form.get('name')).trim()
    const priceInput = String(form.get('price') || '').trim()
    const price = priceInput ? Number(priceInput) : Number.NaN
    const imageUrlInput = String(form.get('imageUrl') || '').trim()
    const imageUrl = normalizeProductImageUrl(imageUrlInput)
    const categoryId = String(form.get('categoryId') || '') || null
    const error = element.querySelector('#modal-error')!
    if (imageUrlInput && !imageUrl) {
      error.textContent = 'أدخل رابط صورة صحيحًا يبدأ بـ http:// أو https://.'
      return
    }
    if (!name || (priceInput && (!Number.isFinite(price) || price <= 0))) {
      error.textContent = priceInput ? 'أدخل سعرًا صالحًا.' : 'أدخل اسمًا صالحًا.'
      return
    }
    const button = element.querySelector<HTMLButtonElement>('button[type="submit"]')!
    button.disabled = true
    try {
      requireFirestoreWriteAccess()
      const htmlForm = event.currentTarget as HTMLFormElement
      const uploadStatus = htmlForm.querySelector<HTMLElement>('.product-image-upload-status')!
      const stagedUrl = await uploadStagedProductImage(htmlForm, uploadStatus)
      const finalImageUrl = normalizeProductImageUrl(stagedUrl || imageUrlInput)
      requireFirestoreWriteAccess()
      await updateDoc(doc(db, 'users', dataUserId, 'products', id), {
        name,
        price: Number.isFinite(price) ? price : null,
        categoryId,
        imageUrl: finalImageUrl || deleteField(),
      })
      element.remove()
    } catch (updateError) {
      button.disabled = false
      error.textContent = stagedProductImages.has(event.currentTarget as HTMLFormElement) ? uploadErrorMessage(updateError) : friendlyError(updateError)
    }
  })
}
function nextProductNumber() { const numbers = products.filter((product) => product.storedNumber).map((product) => product.number); return (numbers.length ? Math.max(...numbers) : 0) + 1 }
function renderDeleteModal(id: string) { const product = products.find((item) => item.id === id); if (!product || !currentUser) return; const element = modal(`<p class="eyebrow">تأكيد الحذف</p><h2>حذف ${escapeHtml(product.name)}؟</h2><p class="modal-copy">سيتم إزالة هذا المنتج من قائمتك.</p><p class="modal-error" id="modal-error"></p><div class="modal-actions"><button class="secondary-button" id="cancel-delete">إلغاء</button><button class="danger-button" id="confirm-delete">حذف المنتج</button></div>`); element.querySelector('#cancel-delete')!.addEventListener('click', () => element.remove()); element.querySelector('#confirm-delete')!.addEventListener('click', async () => { const button = element.querySelector<HTMLButtonElement>('#confirm-delete')!; button.disabled = true; try { requireFirestoreWriteAccess(); await deleteDoc(doc(db, 'users', dataUserId, 'products', id)); products = products.filter((item) => item.id !== id); updateProductList(); element.remove() } catch (deleteError) { button.disabled = false; element.querySelector('#modal-error')!.textContent = friendlyError(deleteError) } }) }
function openUsagePolicyDialog(returnFocus: HTMLElement | null = null) {
    const policyDialog = document.createElement('dialog')
    policyDialog.className = 'privacy-policy-dialog'
    policyDialog.setAttribute('aria-labelledby', 'privacy-policy-title')
    policyDialog.dir = 'rtl'
    policyDialog.innerHTML = `
      <button class="modal-close privacy-policy-close" type="button" aria-label="إغلاق">${svg('close')}</button>
      <h2 id="privacy-policy-title">سياسة الاستخدام</h2>
      <div class="privacy-policy-tabs" role="tablist" aria-label="سياسة الاستخدام">
        <button id="policy-terms-tab" type="button" role="tab" aria-selected="true" aria-controls="policy-terms-panel">سياسة الخصوصية وشروط الاستخدام</button>
        <button id="policy-disclaimer-tab" type="button" role="tab" aria-selected="false" aria-controls="policy-disclaimer-panel" tabindex="-1">إخلاء مسؤولية المطوّر والأمانة التقنية</button>
      </div>
      <div id="policy-terms-panel" class="privacy-policy-content" role="tabpanel" aria-labelledby="policy-terms-tab">
        <h3>🔐 سياسة الخصوصية وشروط الاستخدام</h3>
        <p><strong>مرحباً بكم</strong></p>
        <p>حرصاً منا على توفير بيئة استخدام آمنة ومنظمة، نرجو من جميع مستخدمي التطبيق قراءة سياسة الخصوصية وشروط الاستخدام بعناية.</p>
        <p>إن إنشاء حساب أو تسجيل الدخول أو استخدام أي من خدمات التطبيق يُعد إقراراً من المستخدم باطلاعه على هذه الشروط وموافقته عليها، بالقدر الذي يسمح به القانون المعمول به.</p>
        <section>
          <h3>أولاً: الاستخدام المشروع للتطبيق</h3>
          <ol>
            <li>يُمنع استخدام التطبيق لأي أغراض غير قانونية أو غير مشروعة أو مخالفة للأنظمة واللوائح المعمول بها.</li>
            <li>يلتزم المستخدم باستخدام التطبيق في الأغراض المخصصة له فقط، وعدم استغلال خدماته في الإضرار بالآخرين أو انتهاك حقوقهم.</li>
            <li>يُمنع استخدام التطبيق لنشر أو تداول أي محتوى احتيالي أو مضلل أو مسيء أو مخالف للقوانين.</li>
            <li>يتحمل المستخدم مسؤولية صحة المعلومات والبيانات التي يقوم بإدخالها أو نشرها من خلال التطبيق.</li>
          </ol>
        </section>
        <section>
          <h3>ثانياً: حماية النظام ومنع الاستغلال</h3>
          <ol>
            <li>يُمنع منعاً باتاً محاولة استغلال أي ثغرة أمنية أو خطأ برمجي أو خلل تقني في التطبيق للوصول إلى بيانات أو معلومات أو وظائف غير مصرح للمستخدم بالوصول إليها.</li>
            <li>يُمنع محاولة تجاوز أنظمة الحماية أو قيود الصلاحيات أو آليات تسجيل الدخول والتحقق من الهوية.</li>
            <li>يُمنع محاولة الوصول إلى حسابات المستخدمين الآخرين أو الاطلاع على بياناتهم أو تعديلها أو حذفها دون إذن.</li>
            <li>يُمنع اعتراض الاتصالات أو التلاعب بالطلبات المرسلة إلى الخوادم أو محاولة استخراج البيانات بطرق غير مصرح بها.</li>
            <li>يُمنع استخدام أدوات آلية أو برامج خارجية لإجراء عمليات تؤثر على استقرار التطبيق أو أدائه أو أمنه.</li>
            <li>يُمنع إجراء اختبارات أمنية أو محاولات اختراق أو فحص للبنية التقنية للتطبيق دون الحصول على موافقة مسبقة وصريحة من المطوّر.</li>
          </ol>
        </section>
        <section>
          <h3>ثالثاً: خصوصية المستخدمين والبيانات</h3>
          <ol>
            <li>يلتزم جميع المستخدمين باحترام خصوصية الآخرين وعدم محاولة الوصول إلى معلوماتهم أو بياناتهم الشخصية أو التجارية.</li>
            <li>يُمنع جمع بيانات المستخدمين أو نسخها أو مشاركتها أو استخدامها خارج الأغراض المصرح بها.</li>
            <li>يتحمل كل مستخدم مسؤولية المحافظة على بيانات تسجيل الدخول الخاصة به وعدم مشاركتها مع الآخرين.</li>
            <li>لا يجوز استخدام المعلومات أو الأسعار أو بيانات المنتجات الخاصة بالمستخدمين الآخرين دون إذن أصحابها.</li>
            <li>تُعالج البيانات الشخصية وفق سياسة الخصوصية وآلية معالجة البيانات المعتمدة للتطبيق والقوانين المعمول بها.</li>
          </ol>
        </section>
        <section>
          <h3>رابعاً: الإبلاغ عن الأخطاء والثغرات</h3>
          <p>إذا اكتشف المستخدم أي خطأ برمجي أو ثغرة أمنية أو خلل قد يؤثر على خصوصية البيانات أو سلامة التطبيق، فإنه يُطلب منه:</p>
          <ul>
            <li>التوقف عن محاولة استغلال الخلل فور اكتشافه.</li>
            <li>عدم محاولة الوصول إلى بيانات الآخرين أو نسخها أو الاحتفاظ بها.</li>
            <li>عدم نشر تفاصيل الثغرة أو مشاركتها مع أطراف أخرى بما قد يؤدي إلى استغلالها.</li>
            <li>إبلاغ إدارة التطبيق أو المطوّر بالتفاصيل اللازمة لمعالجة المشكلة.</li>
          </ul>
          <p>نقدّر كل مستخدم يساهم في تحسين أمن التطبيق من خلال الإبلاغ المسؤول عن المشكلات التقنية.</p>
        </section>
        <section>
          <h3>خامساً: إساءة الاستخدام والمسؤولية</h3>
          <p>يحتفظ القائمون على التطبيق بالحق في اتخاذ الإجراءات المناسبة عند رصد أي استخدام مخالف لهذه الشروط، بما في ذلك تقييد بعض الوظائف أو تعليق الحساب أو إيقافه، وفقاً لطبيعة المخالفة والقوانين المعمول بها.</p>
          <p>كما يحتفظ التطبيق بالحق في اتخاذ الإجراءات القانونية المناسبة عند وجود ما يستدعي ذلك.</p>
          <p>ويتحمل المستخدم المسؤولية عن الأضرار التي يتسبب بها نتيجة إساءة استخدام التطبيق أو مخالفة هذه الشروط، وفقاً للقانون.</p>
        </section>
        <section>
          <h3>سادساً: التعديلات على السياسة</h3>
          <p>قد يتم تحديث سياسة الخصوصية وشروط الاستخدام من وقت إلى آخر بهدف تحسين مستوى الأمان وتطوير الخدمات ومواكبة المتطلبات القانونية والتقنية.</p>
          <p>وسيتم نشر النسخة المحدّثة داخل التطبيق، مع توضيح تاريخ آخر تحديث.</p>
        </section>
        <section>
          <h3>سابعاً: الالتزام بالشروط</h3>
          <p>إن استمرار استخدام التطبيق بعد نشر التعديلات، وفقاً لما يسمح به القانون، يُعد قبولاً بالشروط المحدّثة.</p>
          <p>أما إذا لم يوافق المستخدم على هذه الشروط، فعليه التوقف عن استخدام التطبيق.</p>
        </section>
        <section>
          <h3>ثامناً: حقوق الملكية الفكرية ومنع إعادة البيع أو التأجير</h3>
          <ol>
            <li>تعود حقوق الملكية الفكرية للتطبيق، بما يشمل التصميم والواجهات والبرمجة والأكواد المصدرية والبنية التقنية والأنظمة والوظائف البرمجية، إلى مالكها أو أصحاب الحقوق المعنيين بها.</li>
            <li>يُمنع منعاً باتاً إعادة بيع التطبيق أو تأجيره أو تأجيره من الباطن أو إعادة توزيعه أو منحه للغير بمقابل أو دون مقابل، كلياً أو جزئياً، دون الحصول على إذن مسبق وصريح من المطوّر أو صاحب الحق.</li>
            <li>يُمنع نسخ التطبيق أو إعادة إنتاجه أو إنشاء نسخة مشتقة منه أو استنساخ تصميمه أو برمجته أو استغلال مكوناته التقنية لأغراض تجارية دون موافقة خطية مسبقة من صاحب الحقوق.</li>
            <li>لا يمنح استخدام التطبيق أو الاشتراك فيه أو امتلاك حساب داخله المستخدم أي حقوق ملكية أو حق تصرف في التطبيق أو أكواده أو تصميمه أو بنيته البرمجية.</li>
            <li>لا يجوز فك التطبيق أو إجراء الهندسة العكسية عليه أو محاولة استخراج أكواده المصدرية أو إعادة استخدامها، إلا في الحدود التي يسمح بها القانون أو بموافقة صريحة من صاحب الحقوق.</li>
            <li>يحتفظ المطوّر أو صاحب الحقوق بحقه في اتخاذ الإجراءات القانونية المناسبة تجاه أي استخدام أو نسخ أو إعادة بيع أو تأجير أو استغلال غير مصرح به للتطبيق.</li>
          </ol>
        </section>
        <section>
          <h3>رسالتنا لكم</h3>
          <p>نؤمن بأن التقنية وُجدت لتسهيل حياة الناس وخدمة أعمالهم، لا لانتهاك خصوصياتهم أو الإضرار بمصالحهم.</p>
          <p>نحترم خصوصية الجميع، ونرفض التجسس والغش واستغلال الثغرات وخيانة الأمانة، ونسعى إلى أن يكون هذا التطبيق مساحة قائمة على الثقة والاحترام والمسؤولية.</p>
          <p>شكراً لثقتكم واستخدامكم التطبيق.</p>
          <p><strong>إدارة التطبيق والمطوّر</strong></p>
        </section>
        <p class="privacy-policy-updated">آخر تحديث: 19 نوفمبر 2026</p>
      </div>
      <div id="policy-disclaimer-panel" class="privacy-policy-content" role="tabpanel" aria-labelledby="policy-disclaimer-tab" hidden>
        <h3>🔐 تنويه هام بشأن الخصوصية والأمانة وحماية البيانات</h3>
        <p>نحرص على أن تكون الأمانة والشفافية أساس التعامل مع جميع مستخدمي هذا التطبيق، ولذلك نود توضيح بعض الأمور المتعلقة بخصوصية البيانات وصلاحيات مطوّر التطبيق.</p>
        <section>
          <h3>أولاً: خصوصية البيانات الشخصية</h3>
          <ul>
            <li>لا يملك مطوّر التطبيق صلاحية الاطلاع على كلمات مرور المستخدمين، ولا يتمكن من معرفة كلمات المرور الفعلية أو استخدامها.</li>
            <li>لا يملك التطبيق صلاحية الوصول إلى الصور أو الملفات أو جهات الاتصال أو الرسائل أو بيانات الهاتف الشخصية، إلا إذا كانت هناك صلاحية محددة ومعلنة يوافق المستخدم على منحها لغرض واضح.</li>
            <li>لا يتم الوصول إلى بيانات الهاتف أو استخدام موارده لأغراض غير معلنة أو غير مرتبطة بوظائف التطبيق.</li>
          </ul>
        </section>
        <section>
          <h3>ثانياً: صلاحيات مطوّر التطبيق</h3>
          <p>من الطبيعي أن يمتلك مطوّر التطبيق بعض الصلاحيات التقنية المرتبطة بإدارة النظام وتطويره وصيانته، وقد تتيح له هذه الصلاحيات الوصول إلى بعض البيانات التي يخزنها التطبيق.</p>
          <p>ولكن هذه الصلاحيات لا تُعد تصريحاً بالاطلاع على خصوصيات المستخدمين أو أسرار أنشطتهم التجارية.</p>
          <p>وتقتصر الاستفادة منها على الأغراض التقنية المشروعة، مثل:</p>
          <ul>
            <li>صيانة التطبيق وإصلاح الأخطاء البرمجية.</li>
            <li>معالجة المشكلات التقنية عند الحاجة.</li>
            <li>إجراء التحديثات والتطويرات اللازمة.</li>
            <li>تقديم الدعم الفني والتحقق من الأعطال، بالقدر الضروري وبما يتوافق مع إذن صاحب البيانات.</li>
          </ul>
          <p>ولا يجوز استخدام هذه الصلاحيات للتجسس على المبيعات أو الاطلاع على أسعار المنتجات أو متابعة النشاط التجاري أو استغلال معلومات المستخدمين لمصالح شخصية.</p>
        </section>
        <section>
          <h3>ثالثاً: الأمانة مسؤولية قبل أن تكون صلاحية</h3>
          <p>قال الله سبحانه وتعالى:</p>
          <p class="privacy-policy-quote">﴿وَلَا تَجَسَّسُوا﴾ [الحجرات: 12].</p>
          <p>وقال رسول الله ﷺ:</p>
          <p class="privacy-policy-quote">«ولا تجسسوا، ولا تحسسوا» متفق عليه.</p>
          <p>ونؤمن بأن امتلاك القدرة التقنية على الوصول إلى بعض المعلومات لا يمنح صاحبها الحق في الاطلاع عليها دون إذن.</p>
          <p><strong>فالأمانة الحقيقية ليست في عدم القدرة على الوصول إلى خصوصيات الآخرين، بل في احترام خصوصياتهم حتى عندما تكون القدرة متاحة.</strong></p>
          <p>نحترم ثقتكم، ونعتبر بياناتكم وأسرار أعمالكم أمانة يجب المحافظة عليها، ونسعى دائماً إلى تقديم تجربة آمنة قائمة على الاحترام والصدق وحفظ الحقوق.</p>
          <p>نسأل الله أن يرزقنا وإياكم الأمانة والإخلاص، وأن يعيننا على حفظ الأمانات وأداء الحقوق.</p>
        </section>
      </div>
    `
    const policyTabs = Array.from(policyDialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    const policyPanels = Array.from(policyDialog.querySelectorAll<HTMLElement>('[role="tabpanel"]'))
    const activatePolicyTab = (tab: HTMLButtonElement, focus = false) => {
      policyTabs.forEach((item) => {
        const selected = item === tab
        item.setAttribute('aria-selected', String(selected))
        item.tabIndex = selected ? 0 : -1
      })
      policyPanels.forEach((panel) => {
        panel.hidden = panel.id !== tab.getAttribute('aria-controls')
      })
      if (focus) tab.focus()
    }
    policyTabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activatePolicyTab(tab))
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
        event.preventDefault()
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? policyTabs.length - 1 : (index + (event.key === 'ArrowLeft' ? 1 : -1) + policyTabs.length) % policyTabs.length
        activatePolicyTab(policyTabs[nextIndex], true)
      })
    })
    const closePolicy = () => policyDialog.close()
    policyDialog.querySelector('.privacy-policy-close')!.addEventListener('click', closePolicy)
    policyDialog.addEventListener('click', (event) => {
      if (event.target !== policyDialog) return
      const bounds = policyDialog.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
        closePolicy()
      }
    })
    policyDialog.addEventListener('close', () => {
      policyDialog.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
    }, { once: true })
    document.body.append(policyDialog)
    policyDialog.showModal()
    policyDialog.querySelector<HTMLButtonElement>('.privacy-policy-close')!.focus()
}

function renderSettingsNew() {
  if (!currentUser) return
  const element = modal(`
    <button class="modal-close" aria-label="إغلاق">${svg('close')}</button>
    <button class="settings-policy-trigger" id="settings-policy-trigger" type="button">سياسة الاستخدام</button>
    <p class="eyebrow">تفضيلاتك</p>
    <div class="settings-tabs">
      <button class="active" data-settings-tab="currency">العملة</button>
      <button data-settings-tab="categories">الفئات</button>
      <button data-settings-tab="system">النظام</button>
      <button data-settings-tab="backup">نسخ احتياطي</button>
    </div>
    <div id="settings-content"></div>
  `)
  let disposeCurrentTab: () => void = () => undefined
  const closeSettings = () => {
    disposeCurrentTab()
    window.removeEventListener('asaar:session-invalidated', disposeOnSessionChange)
    element.remove()
  }
  const disposeOnSessionChange = () => disposeCurrentTab()
  window.addEventListener('asaar:session-invalidated', disposeOnSessionChange, { once: true })
  element.querySelector('.modal-close')!.addEventListener('click', closeSettings)
  const policyTrigger = element.querySelector<HTMLButtonElement>('#settings-policy-trigger')!
  policyTrigger.addEventListener('click', () => openUsagePolicyDialog(policyTrigger))
  const content = element.querySelector<HTMLElement>('#settings-content')!
  const renderTab = (tab: string) => {
    disposeCurrentTab()
    disposeCurrentTab = () => undefined
    element.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.settingsTab === tab))
    if (tab === 'currency') {
      content.innerHTML = `
        <h2>العملة</h2>
        <label class="switch-row"><span>تفعيل الليرة السورية</span><input id="syria-toggle" type="checkbox" ${settings.syriaEnabled ? 'checked' : ''}><i></i></label>
        <div id="rate-field" class="rate-field ${settings.syriaEnabled ? '' : 'hidden'}"><label>سعر الصرف<input id="exchange-rate" type="number" min="1" step="1" value="${settings.exchangeRate || ''}" placeholder="15000"><small>1 USD = ليرة سورية</small></label></div>
        <label class="switch-row"><span>تفعيل أسعار المفرق</span><input id="retail-toggle" type="checkbox" ${settings.retailPricesEnabled ? 'checked' : ''}><i></i></label>
        <div id="retail-profit-field" class="rate-field ${settings.retailPricesEnabled ? '' : 'hidden'}"><label><span class="percentage-label-row"><span>نسبة الربح المئوية للمفرق <span class="percentage-label-unit">%</span></span><small class="percentage-example"><span class="percentage-example-unit">%</span><span class="percentage-example-range" dir="ltr">0-100</span></small></span><span class="percentage-input-wrap"><input id="retail-profit-percentage" type="number" min="0" max="100" step="0.01" value="${settings.retailProfitPercentage || ''}" placeholder="10"><span class="percentage-input-unit" aria-hidden="true">%</span></span></label></div>
        <p class="modal-error" id="modal-error"></p>
        <button class="primary-button" id="save-settings">حفظ الإعدادات</button>
      `
      const toggle = content.querySelector<HTMLInputElement>('#syria-toggle')!
      const retailToggle = content.querySelector<HTMLInputElement>('#retail-toggle')!
      toggle.addEventListener('change', () => content.querySelector('#rate-field')!.classList.toggle('hidden', !toggle.checked))
      retailToggle.addEventListener('change', () => content.querySelector('#retail-profit-field')!.classList.toggle('hidden', !retailToggle.checked))
      content.querySelector('#save-settings')!.addEventListener('click', async () => {
        if (!currentUser) {
          content.querySelector('#modal-error')!.textContent = 'يجب تسجيل الدخول أولًا.'
          return
        }
        const exchangeRate = Number(content.querySelector<HTMLInputElement>('#exchange-rate')!.value)
        const retailProfitPercentage = Number(content.querySelector<HTMLInputElement>('#retail-profit-percentage')!.value)
        const error = content.querySelector('#modal-error')!
        if (toggle.checked && (!Number.isFinite(exchangeRate) || exchangeRate <= 0)) {
          error.textContent = 'أدخل سعر صرف صالحًا.'
          return
        }
        if (retailToggle.checked && (!Number.isFinite(retailProfitPercentage) || retailProfitPercentage < 0 || retailProfitPercentage > 100)) {
          error.textContent = 'نسبة الربح المئوية للمفرق يجب أن تكون بين 0 و 100.'
          return
        }
        const next = {
          ...settings,
          syriaEnabled: toggle.checked,
          exchangeRate: toggle.checked ? exchangeRate : settings.exchangeRate,
          retailPricesEnabled: retailToggle.checked,
          retailProfitPercentage: retailToggle.checked ? normalizeRetailProfit(retailProfitPercentage) : settings.retailProfitPercentage,
        }
        settings = next
        saveCachedSettings(dataUserId, settings)
        try { if (!isFirestoreReadOnly()) await setDoc(doc(db, 'users', dataUserId), next, { merge: true }) } catch { /* Keep local settings. */ }
        updateProductList()
        element.remove()
      })
      return
    }
    if (tab === 'categories') {
      renderCategoriesTab(content)
      return
    }
    if (tab === 'backup') {
      renderBackupSettings(content)
      return
    }
    content.innerHTML = `
      <h2>النظام</h2>
      <label class="switch-row"><span>الوضع الليلي</span><input id="dark-mode-toggle" type="checkbox" ${settings.darkMode ? 'checked' : ''}><i></i></label>
      <label class="switch-row"><span>تفعيل المفضلة</span><input id="favorites-toggle" type="checkbox" ${settings.favoritesEnabled ? 'checked' : ''}><i></i></label>
      <section class="cloudinary-settings">
        <h3>إعدادات رفع الصور</h3>
        <label>Cloud name<input id="cloudinary-cloud-name" type="text" dir="ltr" autocomplete="off" spellcheck="false"></label>
        <label>Upload Preset<input id="cloudinary-upload-preset" type="text" dir="ltr" autocomplete="off" spellcheck="false"></label>
        <p id="cloudinary-settings-status" role="status" aria-live="polite">جارٍ تحميل الإعدادات...</p>
        <button class="primary-button" id="save-cloudinary-settings" type="button" disabled>حفظ إعدادات الرفع</button>
      </section>
      <div class="account">
        <span>${escapeHtml(currentUser?.email || '')}</span>
        <div class="account-actions">
          <button class="text-button" id="logout" type="button">تسجيل الخروج</button>
        </div>
      </div>
    `
    const darkModeToggle = content.querySelector<HTMLInputElement>('#dark-mode-toggle')!
    const favoritesToggle = content.querySelector<HTMLInputElement>('#favorites-toggle')!
    bindCloudinarySettingsPanel(content)
    darkModeToggle.addEventListener('change', async () => {
      settings = { ...settings, darkMode: darkModeToggle.checked }
      applyTheme(settings.darkMode)
      saveCachedSettings(dataUserId, settings)
      try { if (!isFirestoreReadOnly()) await setDoc(doc(db, 'users', dataUserId), settings, { merge: true }) } catch { /* Keep local state. */ }
    })
    favoritesToggle.addEventListener('change', async () => {
      settings = { ...settings, favoritesEnabled: favoritesToggle.checked }
      if (!settings.favoritesEnabled) favoritesFilterActive = false
      saveCachedSettings(dataUserId, settings)
      try { if (!isFirestoreReadOnly()) await setDoc(doc(db, 'users', dataUserId), settings, { merge: true }) } catch { /* Keep local state. */ }
      updateCategoryBar()
      updateProductList()
    })
    content.querySelector<HTMLElement>('#logout')?.addEventListener('click', async () => {
      try {
        await signOut(auth)
        element.remove()
      } catch (error) {
        console.error('Failed to sign out:', error)
      }
    })
  }
  element.querySelectorAll<HTMLButtonElement>('[data-settings-tab]').forEach((button) => {
    button.addEventListener('click', () => renderTab(button.dataset.settingsTab || 'currency'))
  })
  renderTab('currency')
}

function openInvoiceHistoryDialog(returnFocus: HTMLButtonElement) {
  const user = currentUser
  if (!user) {
    showToast('يجب تسجيل الدخول أولًا.')
    return
  }
  const backdrop = document.createElement('div')
  backdrop.className = 'invoice-history-browser-backdrop'
  backdrop.innerHTML = `
    <section class="invoice-history-browser-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-history-browser-title">
      <header class="invoice-history-detail-header invoice-history-browser-header">
        <div>
          <h3 id="invoice-history-browser-title">سجل الفواتير</h3>
        </div>
        <button type="button" class="invoice-history-browser-close" aria-label="إغلاق">${svg('close')}</button>
      </header>
      <div class="invoice-history-browser-content"></div>
    </section>
  `
  const content = backdrop.querySelector<HTMLElement>('.invoice-history-browser-content')!
  let disposeInvoiceHistory: () => void = () => undefined
  const close = () => {
    disposeInvoiceHistory()
    document.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('asaar:session-invalidated', close)
    backdrop.remove()
    if (returnFocus.isConnected) returnFocus.focus()
  }
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape'
      || document.querySelector('.invoice-history-detail-backdrop, .invoice-history-editor-backdrop, .invoice-history-change-log-backdrop, .invoice-export-preview-backdrop')) return
    close()
  }
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-browser-close')!.addEventListener('click', close)
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close()
  })
  document.addEventListener('keydown', handleKeydown)
  window.addEventListener('asaar:session-invalidated', close, { once: true })
  document.body.append(backdrop)
  disposeInvoiceHistory = renderInvoiceHistoryList(content)
}

function renderInvoiceHistoryList(content: HTMLElement): () => void {
  const user = currentUser
  if (!user) return () => undefined
  const ownerId = dataUserId
  const sessionId = authSessionId
  const pageSize = 10
  let activeInvoiceType: InvoiceType = 'wholesale'
  const visibleLimit: Record<InvoiceType, number> = { wholesale: pageSize, retail: pageSize }
  let loading = false
  let remoteHasMore = true
  let remoteCursor: QueryDocumentSnapshot | null = null
  let localCursor: InvoiceHistoryCursor | null = null
  let localHasMore = false
  let loadingFromLocal = false
  let loadedLocalPending = false
  const summaries = new Map<string, InvoiceHistorySummary>()
  content.innerHTML = `
    <section class="invoice-history-panel">
      <div class="invoice-history-type-tabs" role="tablist" aria-label="نوع الفواتير">
        <button type="button" role="tab" aria-selected="true" class="active" data-invoice-history-type="wholesale">فواتير الجملة</button>
        <button type="button" role="tab" aria-selected="false" data-invoice-history-type="retail">فواتير المفرق</button>
      </div>
      <div class="invoice-history-list" aria-live="polite"></div>
      <button type="button" class="secondary-button invoice-history-more" hidden>عرض المزيد</button>
    </section>
  `
  const isCurrentPanel = () => content.isConnected
    && list.isConnected
    && currentUser?.uid === user.uid
    && dataUserId === ownerId
    && authSessionId === sessionId
  const list = content.querySelector<HTMLElement>('.invoice-history-list')!
  const moreButton = content.querySelector<HTMLButtonElement>('.invoice-history-more')!
  const typeTabs = [...content.querySelectorAll<HTMLButtonElement>('[data-invoice-history-type]')]
  const formatAmount = (value: number, currency: 'usd' | 'syp') => currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
  const renderSummaries = () => {
    const items = [...summaries.values()]
      .filter((summary) => summary.invoiceType === activeInvoiceType)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
    const visibleItems = items.slice(0, visibleLimit[activeInvoiceType])
    list.innerHTML = visibleItems.length ? visibleItems.map((summary) => `
      <article class="invoice-history-card ${summary.syncStatus === 'synced' ? 'is-online' : 'is-offline'}" data-invoice-history-id="${escapeHtml(summary.id)}">
        <span class="invoice-history-card-heading">
          <strong>فاتورة <bdi dir="ltr">${escapeHtml(summary.number)}</bdi></strong>
          <time datetime="${escapeHtml(summary.createdAt)}">${escapeHtml(new Date(summary.createdAt).toLocaleString('ar', { dateStyle: 'short', timeStyle: 'short' }))}</time>
        </span>
        <span class="invoice-history-card-customer">${escapeHtml(summary.customerName || 'بدون اسم زبون')}</span>
        <span class="invoice-history-card-meta">
          <span>${summary.invoiceType === 'retail' ? 'مفرق' : 'جملة'} · ${summary.itemCount} أصناف · ${summary.totalPieces} قطعة</span>
          <strong>${formatAmount(summary.finalTotal, summary.currency)}</strong>
        </span>
        <span class="invoice-history-sync ${summary.syncStatus === 'synced' ? 'is-synced' : 'is-pending'}">${summary.syncStatus === 'synced' ? 'متزامنة' : 'محفوظة دون اتصال'}</span>
        <span class="invoice-history-card-actions">
          <button type="button" class="secondary-button invoice-history-card-preview">معاينة</button>
          <button type="button" class="primary-button invoice-history-card-export">تصدير</button>
        </span>
      </article>
    `).join('') : `<p class="empty-copy">${loading ? 'جارٍ تحميل الفواتير...' : `لا توجد فواتير ${activeInvoiceType === 'retail' ? 'مفرق' : 'جملة'} محفوظة.`}</p>`
    list.querySelectorAll<HTMLElement>('[data-invoice-history-id]').forEach((card) => {
      card.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('button')) return
        const summary = summaries.get(card.dataset.invoiceHistoryId || '')
        if (summary) void openInvoiceHistoryDetail(ownerId, summary, (updatedSummary) => {
          summaries.set(updatedSummary.id, updatedSummary)
          renderSummaries()
        })
      })
      card.querySelector<HTMLButtonElement>('.invoice-history-card-preview')!.addEventListener('click', (event) => {
        const summary = summaries.get(card.dataset.invoiceHistoryId || '')
        if (!summary) return
        const button = event.currentTarget as HTMLButtonElement
        void (async () => {
          button.disabled = true
          try {
            const detail = await getInvoiceHistoryDetail(ownerId, summary.id)
            if (!detail) {
              showToast('تعذر تحميل بيانات الفاتورة للمعاينة.')
              return
            }
            const quantities = new Map(invoiceHistoryExportRows(detail).map((row) => [row.product.id, row.quantity]))
            await previewAndExportInvoice(
              button, detail.invoiceType, quantities, new Map(), detail.customerName, detail.customerAddress, detail.customerPhone,
              detail.organizerName, detail.discount, detail.currency, async () => detail.number,
              content, undefined, detail, true,
            )
          } finally {
            button.disabled = false
          }
        })()
      })
      card.querySelector<HTMLButtonElement>('.invoice-history-card-export')!.addEventListener('click', (event) => {
        const summary = summaries.get(card.dataset.invoiceHistoryId || '')
        if (!summary) return
        const button = event.currentTarget as HTMLButtonElement
        void (async () => {
          button.disabled = true
          try {
            const detail = await getInvoiceHistoryDetail(ownerId, summary.id)
            if (!detail) {
              showToast('تعذر تحميل بيانات الفاتورة للتصدير.')
              return
            }
            const quantities = new Map(invoiceHistoryExportRows(detail).map((row) => [row.product.id, row.quantity]))
            await previewAndExportInvoice(
              button, detail.invoiceType, quantities, new Map(), detail.customerName, detail.customerAddress, detail.customerPhone,
              detail.organizerName, detail.discount, detail.currency, async () => detail.number,
              undefined, undefined, detail, false,
            )
          } finally {
            button.disabled = false
          }
        })()
      })
    })
    moreButton.hidden = !(items.length > visibleLimit[activeInvoiceType] || remoteHasMore || localHasMore)
  }
  const loadPage = async (reset = false) => {
    if (loading || !isCurrentPanel()) return
    if (reset) {
      summaries.clear()
      remoteCursor = null
      localCursor = null
      remoteHasMore = true
      localHasMore = !navigator.onLine
      loadingFromLocal = false
      loadedLocalPending = false
      if (!navigator.onLine) {
        loadingFromLocal = true
        remoteHasMore = false
      }
    }
    loading = true
    moreButton.disabled = true
    renderSummaries()
    let loadError: unknown = null
    try {
      while (isCurrentPanel()) {
        const visibleCount = [...summaries.values()].filter((summary) => summary.invoiceType === activeInvoiceType).length
        if (visibleCount >= visibleLimit[activeInvoiceType]) break
        if (navigator.onLine && !loadingFromLocal && remoteHasMore) {
          let snapshot
          try {
            const pageQuery = remoteCursor
              ? query(invoiceSummariesPath(ownerId), orderBy('createdAt', 'desc'), startAfter(remoteCursor), limit(pageSize))
              : query(invoiceSummariesPath(ownerId), orderBy('createdAt', 'desc'), limit(pageSize))
            snapshot = await getDocsFromServer(pageQuery)
          } catch (error) {
            console.error('Failed to load invoice history from the server:', error)
            loadingFromLocal = true
            remoteHasMore = false
            localHasMore = true
            continue
          }
          if (!isCurrentPanel()) return
          remoteHasMore = snapshot.size === pageSize
          localHasMore = false
          if (snapshot.docs.length) remoteCursor = snapshot.docs[snapshot.docs.length - 1]
          for (const documentSnapshot of snapshot.docs) {
            const summary = parseInvoiceHistorySummary(documentSnapshot.id, documentSnapshot.data())
            if (!summary) {
              console.error(`Invalid invoice summary document: ${documentSnapshot.id}`)
              continue
            }
            summaries.set(summary.id, summary)
            try {
              await saveInvoiceHistorySummary(ownerId, summary)
            } catch (error) {
              console.error('Failed to cache invoice history summary:', error)
            }
          }
          if (reset && !loadedLocalPending) {
            loadedLocalPending = true
            try {
              const localPending = await getInvoiceHistoryPage(ownerId, null, pageSize)
              localPending.summaries
                .filter((summary) => summary.syncStatus === 'pending')
                .forEach((summary) => summaries.set(summary.id, summary))
            } catch (error) {
              console.error('Failed to read cached invoice summaries:', error)
            }
          }
          if (!snapshot.size) break
        } else if (localHasMore || loadingFromLocal) {
          loadingFromLocal = true
          remoteHasMore = false
          const page = await getInvoiceHistoryPage(ownerId, localCursor, pageSize)
          if (!isCurrentPanel()) return
          localCursor = page.nextCursor
          localHasMore = page.hasMore
          page.summaries.forEach((summary) => summaries.set(summary.id, summary))
          if (!page.summaries.length) break
        } else {
          break
        }
      }
    } catch (error) {
      console.error('Failed to load invoice history:', error)
      loadError = error
    } finally {
      loading = false
      if (isCurrentPanel()) {
        renderSummaries()
        moreButton.disabled = false
        if (loadError) {
          const message = loadError instanceof Error ? loadError.message : 'تعذر تحميل سجل الفواتير.'
          if (![...summaries.values()].some((summary) => summary.invoiceType === activeInvoiceType)) {
            list.innerHTML = `<p class="empty-copy">${escapeHtml(message)}</p>`
          } else {
            list.insertAdjacentHTML('beforeend', `<p class="invoice-history-load-error">${escapeHtml(message)}</p>`)
          }
        }
      }
    }
  }
  typeTabs.forEach((button) => {
    button.addEventListener('click', () => {
      const type = button.dataset.invoiceHistoryType
      if (type !== 'wholesale' && type !== 'retail') return
      activeInvoiceType = type
      typeTabs.forEach((tab) => {
        const selected = tab === button
        tab.classList.toggle('active', selected)
        tab.setAttribute('aria-selected', String(selected))
      })
      renderSummaries()
      if ([...summaries.values()].filter((summary) => summary.invoiceType === type).length < visibleLimit[type]
        && (remoteHasMore || localHasMore || loadingFromLocal)) void loadPage()
    })
  })
  moreButton.addEventListener('click', () => {
    visibleLimit[activeInvoiceType] += pageSize
    void loadPage()
  })
  void syncPendingInvoiceHistory(ownerId).then(() => loadPage(true))
  const refreshOnReconnect = () => {
    if (!isCurrentPanel()) return
    loadingFromLocal = false
    void syncPendingInvoiceHistory(ownerId).then(() => loadPage(true))
  }
  window.addEventListener('online', refreshOnReconnect)
  return () => window.removeEventListener('online', refreshOnReconnect)
}

function invoiceHistoryExportRows(detail: InvoiceHistoryDetail): InvoiceExportRow[] {
  return detail.items.map((item) => ({
    product: {
      id: item.productId,
      name: item.name,
      price: item.price,
      number: 0,
      storedNumber: false,
      categoryId: null,
      isFavorite: false,
    },
    quantity: item.quantity,
    price: item.price,
    total: item.price * item.quantity,
  }))
}

async function openInvoiceHistoryDetail(
  ownerId: string,
  summary: InvoiceHistorySummary,
  onUpdated?: (summary: InvoiceHistorySummary) => void,
) {
  const sessionId = authSessionId
  const isCurrentSession = () => currentUser !== null && dataUserId === ownerId && authSessionId === sessionId
  try {
    let detail = await getInvoiceHistoryDetail(ownerId, summary.id)
    if (navigator.onLine && (!detail || detail.revision < summary.revision)) {
      try {
        const snapshot = await getDocFromServer(doc(db, 'users', ownerId, 'invoices', summary.id))
        if (snapshot.exists()) {
          const remoteDetail = parseInvoiceHistoryDetail(snapshot.id, snapshot.data())
          if (remoteDetail) detail = remoteDetail
          else console.error(`Invalid invoice detail document: ${summary.id}`)
        }
        if (detail) {
          try {
            await saveInvoiceHistory(ownerId, invoiceHistorySummary(detail), detail)
          } catch (error) {
            console.error('Failed to cache invoice history details:', error)
          }
        }
      } catch (error) {
        console.error('Failed to refresh invoice history details:', error)
        if (!detail) throw error
        showToast('تعذر الاتصال؛ عُرضت النسخة المحفوظة على هذا الجهاز.')
      }
    }
    if (!isCurrentSession()) return
    if (!detail) {
      showToast(isFirestoreReadOnly()
        ? 'تفاصيل هذه الفاتورة غير محفوظة على هذا الجهاز. اتصل بالإنترنت لفتحها.'
        : 'تعذر العثور على تفاصيل هذه الفاتورة.')
      return
    }
    renderInvoiceHistoryDetail(ownerId, detail, onUpdated)
  } catch (error) {
    console.error('Failed to load invoice history details:', error)
    if (isCurrentSession()) showToast(error instanceof Error ? error.message : 'تعذر تحميل تفاصيل الفاتورة.')
  }
}

function renderInvoiceHistoryDetail(
  ownerId: string,
  detail: InvoiceHistoryDetail,
  onUpdated?: (summary: InvoiceHistorySummary) => void,
) {
  const backdrop = document.createElement('div')
  backdrop.className = 'invoice-history-detail-backdrop'
  const formatAmount = (value: number) => detail.currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
  const discountSummary = detail.discount
    ? `<div class="invoice-export-discount-card"><span>${detail.discount.mode === 'percentage' ? `قيمة الخصم (${detail.discount.value}%)` : 'قيمة الخصم'}</span><strong>${formatAmount(detail.discount.amount)}</strong></div>
       <div class="invoice-export-final-card"><span>الإجمالي بعد الخصم</span><strong>${formatAmount(detail.finalTotal)}</strong></div>`
    : ''
  backdrop.innerHTML = `
    <section class="invoice-history-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-history-detail-title">
      <header class="invoice-history-detail-header">
        <div>
          <h3 id="invoice-history-detail-title">فاتورة <bdi dir="ltr">${escapeHtml(detail.number)}</bdi></h3>
          <p>${escapeHtml(new Date(detail.createdAt).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' }))} · ${detail.invoiceType === 'retail' ? 'مفرق' : 'جملة'}</p>
        </div>
        ${detail.revision > 1 ? `<button type="button" class="invoice-history-detail-changes" aria-label="سجل التغييرات" title="سجل التغييرات">${historySvg}</button>` : ''}
        <button type="button" class="invoice-history-detail-close" aria-label="إغلاق">${svg('close')}</button>
      </header>
      <div class="invoice-history-detail-body">
        <dl class="invoice-history-detail-customer">
          <div><dt>الزبون</dt><dd>${escapeHtml(detail.customerName || 'غير محدد')}</dd></div>
          ${detail.customerAddress ? `<div><dt>العنوان</dt><dd>${escapeHtml(detail.customerAddress)}</dd></div>` : ''}
          ${detail.customerPhone ? `<div><dt>الهاتف</dt><dd dir="ltr">${escapeHtml(detail.customerPhone)}</dd></div>` : ''}
          ${detail.organizerName ? `<div><dt>منظّم الفاتورة</dt><dd>${escapeHtml(detail.organizerName)}</dd></div>` : ''}
        </dl>
        <div class="invoice-history-detail-items">
          <div class="invoice-history-detail-item invoice-history-detail-item-header"><span>الصنف</span><span>الكمية</span><span>السعر</span><span>الإجمالي</span></div>
          ${detail.items.map((item) => `<div class="invoice-history-detail-item"><span>${escapeHtml(item.name)}</span><span>${item.quantity}</span><span>${formatAmount(item.price)}</span><strong>${formatAmount(item.price * item.quantity)}</strong></div>`).join('')}
        </div>
        <div class="invoice-export-summary ${detail.discount ? 'has-discount' : ''}">
          <div class="invoice-export-count-card"><span>عدد الأصناف</span><strong>${detail.itemCount}</strong></div>
          <div class="invoice-export-count-card"><span>عدد القطع</span><strong>${detail.totalPieces}</strong></div>
          <div class="invoice-export-total-card">
            <span>${detail.discount ? 'الإجمالي قبل الخصم' : 'إجمالي الفاتورة'}</span>
            <strong>${formatAmount(detail.discount ? detail.invoiceTotal : detail.finalTotal)}</strong>
          </div>
          ${discountSummary}
        </div>
      </div>
      <footer class="invoice-history-detail-actions">
        <button type="button" class="secondary-button invoice-history-detail-edit">تعديل</button>
        <button type="button" class="primary-button invoice-history-detail-export">تصدير</button>
      </footer>
    </section>
  `
  const close = () => {
    document.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('asaar:session-invalidated', close)
    backdrop.remove()
  }
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape'
      && !document.querySelector('.invoice-export-preview-backdrop')
      && !document.querySelector('.invoice-history-editor-backdrop')
      && !document.querySelector('.invoice-history-change-log-backdrop')) close()
  }
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-detail-close')!.addEventListener('click', close)
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-detail-edit')?.addEventListener('click', () => {
    openInvoiceHistoryEditor(ownerId, detail, close, onUpdated)
  })
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-detail-changes')?.addEventListener('click', () => {
    void openInvoiceHistoryChangeLog(ownerId, detail)
  })
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close()
  })
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-detail-export')!.addEventListener('click', (event) => {
    const button = event.currentTarget as HTMLButtonElement
    const quantities = new Map(invoiceHistoryExportRows(detail).map((row) => [row.product.id, row.quantity]))
    void previewAndExportInvoice(
      button,
      detail.invoiceType,
      quantities,
      new Map(),
      detail.customerName,
      detail.customerAddress,
      detail.customerPhone,
      detail.organizerName,
      detail.discount,
      detail.currency,
      async () => detail.number,
      undefined,
      undefined,
      detail,
      false,
    )
  })
  document.addEventListener('keydown', handleKeydown)
  window.addEventListener('asaar:session-invalidated', close, { once: true })
  document.body.append(backdrop)
}

function openInvoiceHistoryEditor(
  ownerId: string,
  original: InvoiceHistoryDetail,
  closeSource: () => void,
  onUpdated?: (summary: InvoiceHistorySummary) => void,
) {
  if (original.syncStatus !== 'synced') {
    showToast('انتظر مزامنة الفاتورة قبل تعديلها.')
    return
  }
  if (!navigator.onLine || isFirestoreReadOnly()) {
    showToast('يلزم الاتصال بالخادم لتعديل فاتورة محفوظة؛ يمكنك عرضها أو إعادة تصديرها دون اتصال.')
    return
  }
  const sessionId = authSessionId
  const isCurrentEditor = () => currentUser !== null && dataUserId === ownerId && authSessionId === sessionId
  const backdrop = document.createElement('div')
  backdrop.className = 'invoice-history-editor-backdrop'
  const priceStep = original.currency === 'syp' ? '1' : '0.01'
  let saving = false
  backdrop.innerHTML = `
    <section class="invoice-history-editor-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-history-editor-title">
      <header class="invoice-history-detail-header">
        <div>
          <h3 id="invoice-history-editor-title">تعديل الفاتورة <bdi dir="ltr">${escapeHtml(original.number)}</bdi></h3>
        </div>
        <button type="button" class="invoice-history-editor-close" aria-label="إغلاق">${svg('close')}</button>
      </header>
      <section class="invoice-history-editor-contact">
        <button type="button" class="invoice-history-editor-contact-toggle" aria-expanded="false" aria-controls="invoice-history-editor-contact-fields">
          <span>بيانات الزبون والمنظّم</span>
          ${svg('arrowDown')}
        </button>
        <div class="invoice-history-editor-contact-fields" id="invoice-history-editor-contact-fields" hidden>
          <label>اسم الزبون<input class="invoice-history-edit-customer" type="text" maxlength="80" value="${escapeHtml(original.customerName)}"></label>
          <label>العنوان<input class="invoice-history-edit-address" type="text" maxlength="100" value="${escapeHtml(original.customerAddress)}"></label>
          <label>رقم الهاتف<input class="invoice-history-edit-phone" type="tel" maxlength="24" value="${escapeHtml(original.customerPhone)}"></label>
          <label>منظّم الفاتورة<input class="invoice-history-edit-organizer" type="text" maxlength="80" value="${escapeHtml(original.organizerName)}"></label>
        </div>
      </section>
      <div class="invoice-history-editor-body">
        <div class="invoice-history-edit-items">
          ${original.items.map((item, index) => `
            <div class="invoice-history-edit-item" data-history-edit-item="${index}" data-history-item-id="${escapeHtml(item.productId)}">
              <label>الصنف<input data-history-edit-name type="text" maxlength="120" value="${escapeHtml(item.name)}"></label>
              <label>الكمية<input data-history-edit-quantity type="number" min="1" step="1" inputmode="numeric" value="${item.quantity}"></label>
              <label>سعر الوحدة<input data-history-edit-price type="number" min="${priceStep}" step="${priceStep}" inputmode="decimal" value="${item.price}"></label>
              <button type="button" class="invoice-history-edit-remove" data-history-edit-remove aria-label="إزالة ${escapeHtml(item.name)}">إزالة</button>
            </div>
          `).join('')}
        </div>
      </div>
      <footer class="invoice-history-editor-footer">
        <p class="invoice-history-edit-error" role="alert"></p>
        <button type="button" class="invoice-history-edit-discount-toggle" aria-expanded="false" aria-controls="invoice-history-edit-discount-panel">
          <span>الخصم</span>
          <span class="invoice-history-edit-discount-status"></span>
          ${svg('arrowUp')}
        </button>
        <div class="invoice-history-edit-discount-panel" id="invoice-history-edit-discount-panel" hidden>
          <fieldset class="invoice-discount-options">
            <legend>تفعيل الخصم</legend>
            <div class="invoice-discount-option">
              <button type="button" data-history-edit-discount-mode="percentage" aria-pressed="false">خصم مئوي</button>
              <label class="invoice-discount-value"><input data-history-edit-discount-percentage type="number" min="0.01" max="100" step="0.01" inputmode="decimal" aria-label="نسبة الخصم بالمئة" value="${original.discount?.mode === 'percentage' ? original.discount.value : ''}" disabled><span>%</span></label>
            </div>
            <div class="invoice-discount-option">
              <button type="button" data-history-edit-discount-mode="amount" aria-pressed="false">خصم بمبلغ ثابت</button>
              <label class="invoice-discount-value${original.currency === 'syp' ? ' invoice-discount-value-syp' : ''}"><input data-history-edit-discount-amount type="number" min="${priceStep}" step="${priceStep}" inputmode="decimal" aria-label="قيمة الخصم بالعملة المحددة" value="${original.discount?.mode === 'amount' ? original.discount.value : ''}" disabled><span>${original.currency === 'syp' ? 'ل.س' : '$'}</span></label>
            </div>
          </fieldset>
        </div>
        <div class="invoice-history-editor-actions">
          <button type="button" class="secondary-button invoice-history-editor-cancel">إلغاء</button>
          <button type="button" class="secondary-button invoice-history-edit-add">إضافة صنف</button>
          <button type="button" class="primary-button invoice-history-editor-confirm">حفظ التعديل</button>
        </div>
      </footer>
    </section>
  `
  const contactPanel = backdrop.querySelector<HTMLElement>('.invoice-history-editor-contact')!
  const contactToggle = backdrop.querySelector<HTMLButtonElement>('.invoice-history-editor-contact-toggle')!
  const contactFields = backdrop.querySelector<HTMLElement>('.invoice-history-editor-contact-fields')!
  const editItems = backdrop.querySelector<HTMLElement>('.invoice-history-edit-items')!
  const discountToggle = backdrop.querySelector<HTMLButtonElement>('.invoice-history-edit-discount-toggle')!
  const discountPanel = backdrop.querySelector<HTMLElement>('.invoice-history-edit-discount-panel')!
  const discountStatus = backdrop.querySelector<HTMLElement>('.invoice-history-edit-discount-status')!
  const discountPercentageInput = backdrop.querySelector<HTMLInputElement>('[data-history-edit-discount-percentage]')!
  const discountAmountInput = backdrop.querySelector<HTMLInputElement>('[data-history-edit-discount-amount]')!
  const discountModeButtons = [...backdrop.querySelectorAll<HTMLButtonElement>('[data-history-edit-discount-mode]')]
  let activeDiscountMode: NonNullable<InvoiceHistoryDetail['discount']>['mode'] | null = original.discount?.mode ?? null
  const formatEditDiscountAmount = (value: number) => original.currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
  const currentEditInvoiceTotal = () => [...backdrop.querySelectorAll<HTMLElement>('[data-history-edit-item]:not(.is-removed)')]
    .reduce((total, row) => {
      const quantity = Number(row.querySelector<HTMLInputElement>('[data-history-edit-quantity]')!.value)
      const price = Number(row.querySelector<HTMLInputElement>('[data-history-edit-price]')!.value)
      if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(price) || price <= 0) return total
      return total + quantity * price
    }, 0)
  const updateEditDiscount = () => {
    const invoiceTotal = currentEditInvoiceTotal()
    discountModeButtons.forEach((modeButton) => {
      const selected = modeButton.dataset.historyEditDiscountMode === activeDiscountMode
      modeButton.setAttribute('aria-pressed', String(selected))
      modeButton.classList.toggle('is-active', selected)
    })
    discountPercentageInput.disabled = activeDiscountMode !== 'percentage'
    discountAmountInput.disabled = activeDiscountMode !== 'amount'
    discountAmountInput.max = String(Math.max(invoiceTotal, Number(discountAmountInput.min)))
    if (!activeDiscountMode) {
      discountStatus.textContent = 'لا يوجد خصم'
      return
    }
    const input = activeDiscountMode === 'percentage' ? discountPercentageInput : discountAmountInput
    const rawValue = Number(input.value)
    if (!input.value.trim() || !Number.isFinite(rawValue) || rawValue <= 0 || invoiceTotal <= 0) {
      discountStatus.textContent = 'أدخل قيمة الخصم'
      return
    }
    const value = activeDiscountMode === 'percentage'
      ? Math.min(rawValue, 100)
      : Math.min(rawValue, invoiceTotal)
    const rawAmount = activeDiscountMode === 'percentage' ? invoiceTotal * value / 100 : value
    const amount = Math.min(invoiceTotal, original.currency === 'syp' ? Math.round(rawAmount) : Number(rawAmount.toFixed(2)))
    const finalTotal = Number((invoiceTotal - amount).toFixed(original.currency === 'syp' ? 0 : 2))
    discountStatus.textContent = `الخصم ${formatEditDiscountAmount(amount)} · النهائي ${formatEditDiscountAmount(finalTotal)}`
  }
  const setDiscountPanelExpanded = (expanded: boolean) => {
    discountToggle.setAttribute('aria-expanded', String(expanded))
    discountPanel.hidden = !expanded
  }
  discountToggle.addEventListener('click', () => {
    setDiscountPanelExpanded(discountToggle.getAttribute('aria-expanded') !== 'true')
  })
  discountModeButtons.forEach((modeButton) => {
    modeButton.addEventListener('click', () => {
      const mode = modeButton.dataset.historyEditDiscountMode
      if (mode !== 'percentage' && mode !== 'amount') return
      if (activeDiscountMode === mode) {
        activeDiscountMode = null
        if (mode === 'percentage') discountPercentageInput.value = ''
        else discountAmountInput.value = ''
      } else {
        if (activeDiscountMode === 'percentage') discountPercentageInput.value = ''
        if (activeDiscountMode === 'amount') discountAmountInput.value = ''
        activeDiscountMode = mode
      }
      updateEditDiscount()
    })
  })
  discountPercentageInput.addEventListener('input', () => {
    const value = Number(discountPercentageInput.value)
    if (Number.isFinite(value) && value > 100) discountPercentageInput.value = '100'
    updateEditDiscount()
  })
  discountAmountInput.addEventListener('input', () => {
    const value = Number(discountAmountInput.value)
    const invoiceTotal = currentEditInvoiceTotal()
    if (Number.isFinite(value) && value > invoiceTotal) discountAmountInput.value = String(invoiceTotal)
    updateEditDiscount()
  })
  editItems.addEventListener('input', updateEditDiscount)
  editItems.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-history-edit-remove]')) updateEditDiscount()
  })
  updateEditDiscount()
  const collapseContact = () => {
    contactToggle.setAttribute('aria-expanded', 'false')
    contactFields.hidden = true
  }
  const handleEditorOutsideClick = (event: MouseEvent) => {
    if (!(event.target instanceof Node)) return
    if (!contactPanel.contains(event.target)) collapseContact()
    if (!discountToggle.contains(event.target) && !discountPanel.contains(event.target)) {
      setDiscountPanelExpanded(false)
    }
  }
  const close = () => {
    if (saving && isCurrentEditor()) return
    document.removeEventListener('keydown', handleKeydown)
    document.removeEventListener('click', handleEditorOutsideClick)
    window.removeEventListener('asaar:session-invalidated', close)
    backdrop.remove()
  }
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !document.querySelector('.invoice-export-preview-backdrop')) close()
  }
  contactToggle.addEventListener('click', () => {
    const isExpanded = contactToggle.getAttribute('aria-expanded') === 'true'
    contactToggle.setAttribute('aria-expanded', String(!isExpanded))
    contactFields.hidden = isExpanded
  })
  document.addEventListener('click', handleEditorOutsideClick)
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-editor-close')!.addEventListener('click', close)
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-editor-cancel')!.addEventListener('click', close)
  backdrop.querySelectorAll<HTMLButtonElement>('[data-history-edit-remove]').forEach((removeButton) => {
    removeButton.addEventListener('click', () => {
      const row = removeButton.closest<HTMLElement>('[data-history-edit-item]')
      if (!row) return
      const removed = row.classList.toggle('is-removed')
      removeButton.setAttribute('aria-pressed', String(removed))
      removeButton.textContent = removed ? 'استعادة' : 'إزالة'
    })
  })
  let newItemIndex = original.items.length
  const createEditItemRow = (productId: string, name: string, quantity: number, price: number, index: number) => {
    const row = document.createElement('div')
    row.className = 'invoice-history-edit-item'
    row.dataset.historyEditItem = String(index)
    row.dataset.historyItemId = productId
    row.innerHTML = `
      <label>الصنف<input data-history-edit-name type="text" maxlength="120" value="${escapeHtml(name)}"></label>
      <label>الكمية<input data-history-edit-quantity type="number" min="1" step="1" inputmode="numeric" value="${quantity}"></label>
      <label>سعر الوحدة<input data-history-edit-price type="number" min="${priceStep}" step="${priceStep}" inputmode="decimal" value="${price}"></label>
      <button type="button" class="invoice-history-edit-remove" data-history-edit-remove>إزالة</button>
    `
    row.querySelector<HTMLButtonElement>('[data-history-edit-remove]')!.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement
      const removed = row.classList.toggle('is-removed')
      button.setAttribute('aria-pressed', String(removed))
      button.textContent = removed ? 'استعادة' : 'إزالة'
    })
    return row
  }
  const openProductPicker = () => {
    type EditableInvoiceItem = { productId: string; name: string; quantity: number; price: number | null }
    const itemsByProductId = new Map<string, EditableInvoiceItem>()
    const selectedQuantities = new Map<string, number>()
    backdrop.querySelectorAll<HTMLElement>('[data-history-edit-item]').forEach((row) => {
      const productId = row.dataset.historyItemId
      if (!productId) return
      const name = row.querySelector<HTMLInputElement>('[data-history-edit-name]')!.value.trim()
      const quantity = Math.max(1, Math.floor(Number(row.querySelector<HTMLInputElement>('[data-history-edit-quantity]')!.value) || 1))
      const rawPrice = Number(row.querySelector<HTMLInputElement>('[data-history-edit-price]')!.value)
      const price = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null
      const previous = itemsByProductId.get(productId)
      itemsByProductId.set(productId, {
        productId,
        name: previous?.name || name,
        quantity: (previous?.quantity || 0) + quantity,
        price: previous?.price ?? price,
      })
      if (!row.classList.contains('is-removed')) {
        selectedQuantities.set(productId, (selectedQuantities.get(productId) || 0) + quantity)
      }
    })
    const registeredProductIds = new Set(products.map((product) => product.id))
    const pickerProducts = [
      ...products,
      ...[...itemsByProductId.values()]
        .filter((item) => !registeredProductIds.has(item.productId))
        .map((item): Product => ({
          id: item.productId,
          name: item.name,
          price: item.price || 0,
          number: 0,
          storedNumber: false,
          categoryId: null,
          isFavorite: false,
        })),
    ]
    const picker = document.createElement('div')
    picker.className = 'invoice-history-product-picker-backdrop'
    picker.innerHTML = `
      <section class="invoice-history-product-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-history-product-picker-title">
        <header class="invoice-history-product-picker-header">
          <div>
            <h3 id="invoice-history-product-picker-title">اختيار أصناف الفاتورة</h3>
            <p>الأسعار المعروضة: ${original.invoiceType === 'retail' ? 'مفرق' : 'جملة'} · الأصناف الحالية محددة بكمياتها</p>
          </div>
          <button type="button" class="invoice-history-product-picker-close" aria-label="إغلاق">${svg('close')}</button>
        </header>
        <div class="invoice-search-row">
          <div class="invoice-search search-box">${svg('search')}<input type="search" data-history-product-search placeholder="ابحث عن قطعة..." autocomplete="off"></div>
          <button type="button" class="invoice-sort-selected" data-history-product-sort aria-pressed="false">${svg('arrowUp')}<span>ترتيب المحددة</span></button>
        </div>
        <p class="invoice-history-product-picker-status" role="status">${original.currency === 'syp' && settings.exchangeRate <= 0 ? 'لا يمكن إضافة أصناف إلى فاتورة بالليرة قبل ضبط سعر الصرف من الإعدادات.' : ''}</p>
        <div class="invoice-product-list invoice-history-product-picker-list" data-history-product-list></div>
        <div class="invoice-summary invoice-history-product-picker-summary" data-history-product-summary></div>
        <footer class="invoice-history-product-picker-actions">
          <button type="button" class="secondary-button" data-history-product-cancel>إلغاء</button>
          <button type="button" class="primary-button" data-history-product-confirm disabled>تطبيق الأصناف المحددة</button>
        </footer>
      </section>
    `
    const searchInput = picker.querySelector<HTMLInputElement>('[data-history-product-search]')!
    const list = picker.querySelector<HTMLElement>('[data-history-product-list]')!
    const summary = picker.querySelector<HTMLElement>('[data-history-product-summary]')!
    const sortButton = picker.querySelector<HTMLButtonElement>('[data-history-product-sort]')!
    const status = picker.querySelector<HTMLElement>('.invoice-history-product-picker-status')!
    const confirmButton = picker.querySelector<HTMLButtonElement>('[data-history-product-confirm]')!
    let sortSelectedFirst = false
    const closePicker = () => {
      document.removeEventListener('keydown', handlePickerKeydown, true)
      window.removeEventListener('asaar:session-invalidated', closePicker)
      picker.remove()
      backdrop.querySelector<HTMLButtonElement>('.invoice-history-edit-add')?.focus()
    }
    const handlePickerKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      closePicker()
    }
    const unitPrice = (product: Product) => {
      const currentItem = itemsByProductId.get(product.id)
      if (currentItem) return currentItem.price
      if (!Number.isFinite(product.price) || product.price <= 0) return null
      const usdPrice = original.invoiceType === 'retail' ? getRetailPrice(product.price) : product.price
      if (!Number.isFinite(usdPrice) || usdPrice <= 0) return null
      if (original.currency === 'syp') return settings.exchangeRate > 0 ? Math.round(usdPrice * settings.exchangeRate) : null
      return usdPrice
    }
    const formatPrice = (value: number) => original.currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)}$`
    const update = () => {
      const term = searchInput.value.trim().toLocaleLowerCase('ar')
      const visible = pickerProducts
        .filter((product) => product.name.toLocaleLowerCase('ar').includes(term))
        .sort((left, right) => {
          if (sortSelectedFirst) {
            const leftSelected = selectedQuantities.has(left.id)
            const rightSelected = selectedQuantities.has(right.id)
            if (leftSelected !== rightSelected) return leftSelected ? -1 : 1
          }
          return compareSearchRelevance(left, right, term)
        })
      const selectedOrder = sortSelectedFirst
          ? pickerProducts.filter((product) => selectedQuantities.has(product.id)).sort(naturalSort).map((product) => product.id)
        : [...selectedQuantities.keys()]
      const selectedNumbers = new Map(selectedOrder.map((id, index) => [id, index + 1]))
      sortButton.setAttribute('aria-pressed', String(sortSelectedFirst))
      sortButton.querySelector('span')!.textContent = sortSelectedFirst ? 'إلغاء الترتيب' : 'ترتيب المحددة'
      list.innerHTML = visible.length ? visible.map((product) => {
        const quantity = selectedQuantities.get(product.id) || 0
        const selectedNumber = selectedNumbers.get(product.id)
        const price = unitPrice(product)
        const unpriced = price === null
        const isExactSearchMatch = Boolean(term) && product.name.trim().toLocaleLowerCase('ar') === term
        const displayName = itemsByProductId.get(product.id)?.name || product.name
        const secondaryPrice = price !== null && original.currency === 'usd' && settings.syriaEnabled && settings.exchangeRate > 0
          ? `<span class="invoice-product-secondary-price"><bdi class="invoice-product-secondary-amount" dir="ltr">${syp(Math.round(price * settings.exchangeRate))}</bdi><span class="invoice-product-secondary-currency">ل.س</span></span>`
          : ''
        return `
          <div class="invoice-product-row ${quantity ? 'is-selected' : ''} ${unpriced ? 'is-unpriced' : ''} ${isExactSearchMatch ? 'is-exact-search-match' : ''}" data-history-product-row="${escapeHtml(product.id)}">
            <div class="invoice-product-main">
              ${product.imageUrl ? `<button type="button" class="invoice-product-image-trigger" data-history-product-image="${escapeHtml(product.imageUrl)}" data-product-name="${escapeHtml(displayName)}" aria-label="عرض صورة ${escapeHtml(displayName)}"><img class="invoice-product-image" src="${escapeHtml(optimizedProductImageUrl(product.imageUrl))}" alt="" loading="lazy"></button>` : ''}
              <button type="button" class="invoice-product-select" aria-label="${quantity ? 'إلغاء تحديد' : 'تحديد'} ${escapeHtml(displayName)}" aria-pressed="${quantity > 0}" ${unpriced && !quantity ? 'disabled' : ''}>
                <span class="invoice-product-name" title="${escapeHtml(displayName)}">${highlightProductName(displayName, term)}</span>
              </button>
            </div>
            <div class="invoice-product-prices"><div class="invoice-product-price-values">${unpriced ? '<span class="invoice-product-price">غير مسعر</span>' : `<span class="invoice-product-price">${formatPrice(price)}</span>${secondaryPrice}`}</div></div>
            <div class="invoice-quantity-controls" dir="ltr">
              <div class="invoice-quantity-step-stack">
                <button type="button" class="invoice-quantity-step" data-history-product-step="up" aria-label="زيادة كمية ${escapeHtml(displayName)}" ${quantity ? '' : 'disabled'}>${svg('arrowUp')}</button>
                <button type="button" class="invoice-quantity-step" data-history-product-step="down" aria-label="إنقاص كمية ${escapeHtml(displayName)}" ${quantity > 1 ? '' : 'disabled'}>${svg('arrowDown')}</button>
              </div>
              <input class="invoice-quantity" type="number" min="1" step="1" inputmode="numeric" data-history-product-quantity value="${quantity || 1}" ${quantity ? '' : 'disabled'} aria-label="كمية ${escapeHtml(displayName)}">
            </div>
            ${selectedNumber ? `<span class="invoice-product-number">${selectedNumber}</span>` : ''}
          </div>
        `
      }).join('') : '<p class="empty-copy">لا توجد منتجات مطابقة للبحث.</p>'
      updateSummary()
      list.querySelectorAll<HTMLElement>('[data-history-product-row]').forEach((row) => {
        row.addEventListener('click', (event) => {
          if (event.target instanceof Element && event.target.closest('.invoice-quantity-controls, .invoice-product-image-trigger')) return
          const id = row.dataset.historyProductRow!
          const product = pickerProducts.find((item) => item.id === id)
          if (!product || (!selectedQuantities.has(id) && unitPrice(product) === null)) return
          if (selectedQuantities.has(id)) selectedQuantities.delete(id)
          else selectedQuantities.set(id, 1)
          update()
        })
      })
      list.querySelectorAll<HTMLButtonElement>('.invoice-product-image-trigger').forEach((trigger) => {
        trigger.addEventListener('click', (event) => {
          event.stopPropagation()
          showProductImage(trigger.dataset.historyProductImage!, trigger.dataset.productName!, trigger)
        })
        trigger.querySelector('img')?.addEventListener('error', () => trigger.remove(), { once: true })
      })
      list.querySelectorAll<HTMLInputElement>('[data-history-product-quantity]').forEach((quantityInput) => {
        const updateQuantity = () => {
          const row = quantityInput.closest<HTMLElement>('[data-history-product-row]')
          const id = row?.dataset.historyProductRow
          if (!id) return
          const quantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1))
          selectedQuantities.set(id, quantity)
          const decreaseButton = row.querySelector<HTMLButtonElement>('[data-history-product-step="down"]')
          if (decreaseButton) decreaseButton.disabled = quantity <= 1
          updateSummary()
        }
        quantityInput.addEventListener('input', updateQuantity)
        quantityInput.addEventListener('blur', () => {
          const quantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1))
          quantityInput.value = String(quantity)
          const id = quantityInput.closest<HTMLElement>('[data-history-product-row]')?.dataset.historyProductRow
          if (id) selectedQuantities.set(id, quantity)
          updateSummary()
        })
      })
      list.querySelectorAll<HTMLButtonElement>('[data-history-product-step]').forEach((stepButton) => {
        stepButton.addEventListener('click', (event) => {
          event.stopPropagation()
          const row = stepButton.closest<HTMLElement>('[data-history-product-row]')
          const id = row?.dataset.historyProductRow
          if (!row || !id) return
          const current = selectedQuantities.get(id) || 1
          const quantity = Math.max(1, current + (stepButton.dataset.historyProductStep === 'up' ? 1 : -1))
          selectedQuantities.set(id, quantity)
          row.querySelector<HTMLInputElement>('[data-history-product-quantity]')!.value = String(quantity)
          const decreaseButton = row.querySelector<HTMLButtonElement>('[data-history-product-step="down"]')
          if (decreaseButton) decreaseButton.disabled = quantity <= 1
          updateSummary()
        })
      })
    }
    const updateSummary = () => {
      let pieces = 0
      let total = 0
      const hasUnpricedSelection = [...selectedQuantities.keys()].some((id) => {
        const product = pickerProducts.find((item) => item.id === id)
        return !product || unitPrice(product) === null
      })
      selectedQuantities.forEach((quantity, id) => {
        const product = pickerProducts.find((item) => item.id === id)
        const price = product ? unitPrice(product) : null
        if (price === null) return
        pieces += quantity
        total += price * quantity
      })
      summary.innerHTML = `
        <div><span>عدد الأصناف</span><strong>${selectedQuantities.size}</strong></div>
        <div><span>عدد القطع</span><strong>${pieces}</strong></div>
        <div class="invoice-summary-total"><span>الإجمالي</span><strong>${formatPrice(total)}</strong></div>
      `
      const statusMessages = [
        original.currency === 'syp' && settings.exchangeRate <= 0
          ? 'لا يمكن إضافة أصناف جديدة إلى فاتورة بالليرة قبل ضبط سعر الصرف؛ أسعار الأصناف الحالية محفوظة.'
          : '',
        hasUnpricedSelection ? 'أدخل سعرًا صالحًا لكل صنف محدد قبل تطبيق التغييرات.' : '',
        pickerProducts.length ? '' : 'لا توجد أصناف مسجلة لإضافتها.',
      ].filter(Boolean)
      status.textContent = statusMessages.join(' ')
      confirmButton.disabled = selectedQuantities.size === 0 || hasUnpricedSelection
      confirmButton.textContent = selectedQuantities.size ? `تطبيق الأصناف المحددة (${selectedQuantities.size})` : 'تطبيق الأصناف المحددة'
    }
    sortButton.addEventListener('click', () => {
      sortSelectedFirst = !sortSelectedFirst
      update()
      if (sortSelectedFirst) list.scrollTop = 0
    })
    searchInput.addEventListener('input', update)
    picker.querySelector<HTMLButtonElement>('.invoice-history-product-picker-close')!.addEventListener('click', closePicker)
    picker.querySelector<HTMLButtonElement>('[data-history-product-cancel]')!.addEventListener('click', closePicker)
    confirmButton.addEventListener('click', () => {
      const invalidSelection = [...selectedQuantities.keys()].some((productId) => {
        const product = pickerProducts.find((item) => item.id === productId)
        return !product || unitPrice(product) === null
      })
      if (invalidSelection) {
        status.textContent = 'أدخل سعرًا صالحًا لكل صنف محدد قبل تطبيق التغييرات.'
        return
      }
      editItems.replaceChildren()
      selectedQuantities.forEach((quantity, productId) => {
        const product = pickerProducts.find((item) => item.id === productId)
        const currentItem = itemsByProductId.get(productId)
        const price = currentItem?.price ?? (product ? unitPrice(product) : null)
        if (!product || price === null) return
        editItems.append(createEditItemRow(product.id, currentItem?.name || product.name, quantity, price, newItemIndex))
        newItemIndex += 1
      })
      updateEditDiscount()
      closePicker()
    })
    picker.addEventListener('click', (event) => {
      if (event.target === picker) closePicker()
    })
    document.addEventListener('keydown', handlePickerKeydown, true)
    window.addEventListener('asaar:session-invalidated', closePicker, { once: true })
    document.body.append(picker)
    update()
    searchInput.focus()
  }
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-edit-add')!.addEventListener('click', openProductPicker)
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-editor-confirm')!.addEventListener('click', async (event) => {
    const confirmButton = event.currentTarget as HTMLButtonElement
    const error = backdrop.querySelector<HTMLElement>('.invoice-history-edit-error')!
    const items: InvoiceHistoryDetail['items'] = []
    for (const row of backdrop.querySelectorAll<HTMLElement>('[data-history-edit-item]:not(.is-removed)')) {
      const index = Number(row.dataset.historyEditItem)
      const originalItem = original.items[index]
      const name = row.querySelector<HTMLInputElement>('[data-history-edit-name]')!.value.trim()
      const quantityInput = row.querySelector<HTMLInputElement>('[data-history-edit-quantity]')!
      const priceInput = row.querySelector<HTMLInputElement>('[data-history-edit-price]')!
      const quantity = Number(quantityInput.value)
      const rawPrice = Number(priceInput.value)
      const price = Number(rawPrice.toFixed(original.currency === 'syp' ? 0 : 2))
      if (!name || !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(price) || price <= 0) {
        error.textContent = 'تحقق من أسماء وكميات وأسعار الأصناف؛ يجب أن تكون القيم مطابقة وصحيحة.'
        return
      }
      items.push({
        productId: row.dataset.historyItemId || originalItem?.productId || `custom-${index}`,
        name,
        quantity,
        price,
      })
    }
    if (!items.length) {
      error.textContent = 'يجب إبقاء صنف واحد على الأقل في الفاتورة.'
      return
    }
    const invoiceTotal = Number(items.reduce((total, item) => total + item.price * item.quantity, 0).toFixed(original.currency === 'syp' ? 0 : 2))
    let discount: InvoiceHistoryDetail['discount'] = null
    if (activeDiscountMode) {
      const input = activeDiscountMode === 'percentage' ? discountPercentageInput : discountAmountInput
      const rawValue = Number(input.value)
      if (!input.value.trim() || !Number.isFinite(rawValue) || rawValue <= 0) {
        error.textContent = 'أدخل قيمة صالحة للخصم، أو اضغط على نوع الخصم المحدد لإلغائه.'
        setDiscountPanelExpanded(true)
        input.focus()
        return
      }
      const value = activeDiscountMode === 'percentage'
        ? Math.min(rawValue, 100)
        : Math.min(rawValue, invoiceTotal)
      const rawAmount = activeDiscountMode === 'percentage' ? invoiceTotal * value / 100 : value
      const amount = Math.min(invoiceTotal, original.currency === 'syp' ? Math.round(rawAmount) : Number(rawAmount.toFixed(2)))
      if (!amount) {
        error.textContent = 'قيمة الخصم أقل من الحد الممكن لهذه العملة.'
        setDiscountPanelExpanded(true)
        input.focus()
        return
      }
      discount = { mode: activeDiscountMode, value, amount, printOnInvoice: true }
    }
    const updated: InvoiceHistoryDetail = {
      ...original,
      customerName: backdrop.querySelector<HTMLInputElement>('.invoice-history-edit-customer')!.value.trim(),
      customerAddress: backdrop.querySelector<HTMLInputElement>('.invoice-history-edit-address')!.value.trim(),
      customerPhone: backdrop.querySelector<HTMLInputElement>('.invoice-history-edit-phone')!.value.trim(),
      organizerName: backdrop.querySelector<HTMLInputElement>('.invoice-history-edit-organizer')!.value.trim(),
      invoiceTotal,
      finalTotal: Number((invoiceTotal - (discount?.amount || 0)).toFixed(original.currency === 'syp' ? 0 : 2)),
      itemCount: items.length,
      totalPieces: items.reduce((total, item) => total + item.quantity, 0),
      revision: original.revision + 1,
      syncStatus: 'synced',
      changeLogStartRevision: original.changeLogStartRevision || Math.max(2, original.revision),
      discount,
      items,
    }
    const formatAmount = (value: number) => original.currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
    const updatedDescriptions = invoiceHistoryChangeEvents(original, updated, formatAmount)
    if (!updatedDescriptions.length) {
      error.textContent = 'لم تُجرِ أي تغييرات على الفاتورة.'
      return
    }
    let changes = invoiceHistoryChangeRecords(updated.revision, updatedDescriptions)
    confirmButton.disabled = true
    confirmButton.textContent = 'جارٍ حفظ التعديل...'
    error.textContent = ''
    saving = true
    try {
      if (!isCurrentEditor()) throw new Error('انتهت جلسة تسجيل الدخول؛ سجّل الدخول مجددًا قبل حفظ التعديل.')
      if (!original.changeLogStartRevision && original.revision > 1) {
        const previousRevision = original.revision - 1
        let legacyPrevious: InvoiceHistoryDetail | null = null
        try {
          const snapshot = await getDocFromServer(doc(db, 'users', ownerId, 'invoices', original.id, 'revisions', String(previousRevision)))
          if (snapshot.exists()) legacyPrevious = parseInvoiceHistoryDetail(snapshot.id, snapshot.data())
        } catch (readError) {
          console.error('Failed to load the latest legacy invoice snapshot:', readError)
        }
        if (!legacyPrevious || legacyPrevious.revision !== previousRevision) {
          try {
            const page = await getInvoiceHistoryRevisionPage(ownerId, original.id, original.revision, 1)
            legacyPrevious = page.revisions.find((revision) => revision.revision === previousRevision) ?? null
          } catch (readError) {
            console.error('Failed to load the latest local invoice snapshot:', readError)
          }
        }
        if (!legacyPrevious || legacyPrevious.revision !== previousRevision) {
          throw new Error('تعذر قراءة سجل التعديلات السابق لهذه الفاتورة، لذلك لم يُحفظ التعديل. تحقق من الاتصال ثم حاول مجددًا.')
        }
        const previousDescriptions = invoiceHistoryChangeEvents(legacyPrevious, original, formatAmount)
        changes = [
          ...invoiceHistoryChangeRecords(original.revision, previousDescriptions),
          ...changes,
        ]
      }
      const changedAt = new Date().toISOString()
      changes = changes.map((change) => change.revision === updated.revision
        ? { ...change, changedAt }
        : change)
      const savedLocally = await saveInvoiceHistoryEditRecord(ownerId, original, updated, changes)
      saving = false
      if (!isCurrentEditor()) {
        close()
        return
      }
      close()
      closeSource()
      document.querySelector<HTMLElement>('.modal-backdrop:has(.invoice-modal)')?.remove()
      onUpdated?.(invoiceHistorySummary(updated))
      showToast(savedLocally
        ? 'تم حفظ التعديلات بنجاح.'
        : 'تم حفظ التعديلات في الحساب بنجاح، لكن تعذر تحديث النسخة المحلية على هذا الجهاز.')
    } catch (saveError) {
      console.error('Failed to save invoice history edit:', saveError)
      saving = false
      confirmButton.disabled = false
      confirmButton.textContent = 'حفظ التعديل'
      error.textContent = saveError instanceof Error ? saveError.message : 'تعذر حفظ تعديل الفاتورة.'
    }
  })
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close()
  })
  document.addEventListener('keydown', handleKeydown)
  window.addEventListener('asaar:session-invalidated', close, { once: true })
  document.body.append(backdrop)
}

function invoiceHistoryChangeEvents(
  before: InvoiceHistoryDetail,
  after: InvoiceHistoryDetail,
  formatAmount: (value: number) => string,
): string[] {
  const changes: string[] = []
  const afterItems = new Map(after.items.map((item) => [item.productId, item]))
  const beforeIds = new Set(before.items.map((item) => item.productId))
  for (const previous of before.items) {
    const current = afterItems.get(previous.productId)
    if (!current) {
      changes.push(`حذف الصنف «${previous.name}» — الكمية ${previous.quantity}، سعر الوحدة ${formatAmount(previous.price)}.`)
      continue
    }
    if (previous.name !== current.name) changes.push(`تغيير اسم الصنف من «${previous.name}» إلى «${current.name}».`)
    if (previous.quantity !== current.quantity) changes.push(`تغيير كمية «${current.name}» من ${previous.quantity} إلى ${current.quantity}.`)
    if (previous.price !== current.price) changes.push(`تغيير سعر «${current.name}» من ${formatAmount(previous.price)} إلى ${formatAmount(current.price)}.`)
  }
  for (const item of after.items) {
    if (!beforeIds.has(item.productId)) {
      changes.push(`إضافة الصنف «${item.name}» — الكمية ${item.quantity}، سعر الوحدة ${formatAmount(item.price)}.`)
    }
  }
  const compareField = (label: string, oldValue: string, newValue: string) => {
    if (oldValue !== newValue) changes.push(`تغيير ${label} من «${oldValue || 'غير محدد'}» إلى «${newValue || 'غير محدد'}».`)
  }
  compareField('اسم الزبون', before.customerName, after.customerName)
  compareField('العنوان', before.customerAddress, after.customerAddress)
  compareField('هاتف الزبون', before.customerPhone, after.customerPhone)
  compareField('منظّم الفاتورة', before.organizerName, after.organizerName)
  if (JSON.stringify(before.discount) !== JSON.stringify(after.discount)) {
    const describeDiscount = (discount: InvoiceHistoryDetail['discount']) => {
      if (!discount) return 'بدون خصم'
      const value = discount.mode === 'percentage' ? `${discount.value}%` : formatAmount(discount.value)
      return `${value} (قيمة الخصم ${formatAmount(discount.amount)}${discount.printOnInvoice ? '، ظاهر على الفاتورة' : '، غير ظاهر على الفاتورة'})`
    }
    changes.push(`تغيير الخصم من «${describeDiscount(before.discount)}» إلى «${describeDiscount(after.discount)}».`)
  }
  if (before.invoiceTotal !== after.invoiceTotal) {
    changes.push(`تغيير مجموع الأصناف من ${formatAmount(before.invoiceTotal)} إلى ${formatAmount(after.invoiceTotal)}.`)
  }
  if (before.finalTotal !== after.finalTotal) {
    changes.push(`تغيير الإجمالي النهائي من ${formatAmount(before.finalTotal)} إلى ${formatAmount(after.finalTotal)}.`)
  }
  return changes
}

function invoiceHistoryChangeRecords(revision: number, descriptions: string[], changedAt?: string): InvoiceHistoryChange[] {
  return descriptions.map((description, operationIndex) => ({
    sequence: `${String(revision).padStart(16, '0')}-${String(99_999_999 - operationIndex).padStart(8, '0')}`,
    revision,
    operationIndex,
    description,
    ...(changedAt ? { changedAt } : {}),
  }))
}

async function openInvoiceHistoryChangeLog(ownerId: string, detail: InvoiceHistoryDetail) {
  const sessionId = authSessionId
  const pageSize = 10
  const backdrop = document.createElement('div')
  backdrop.className = 'invoice-history-change-log-backdrop'
  backdrop.innerHTML = `
    <section class="invoice-history-change-log-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-history-change-log-title">
      <header class="invoice-history-detail-header">
        <div><h3 id="invoice-history-change-log-title">سجل تغييرات الفاتورة</h3><p>فاتورة <bdi dir="ltr">${escapeHtml(detail.number)}</bdi></p></div>
        <button type="button" class="invoice-history-change-log-close" aria-label="إغلاق">${svg('close')}</button>
      </header>
      <div class="invoice-history-change-log-notice" role="status" aria-live="polite"></div>
      <div class="invoice-history-change-log-list" aria-live="polite"><p class="empty-copy">جارٍ تحميل التغييرات...</p></div>
      <button type="button" class="secondary-button invoice-history-change-log-more" hidden>عرض المزيد</button>
    </section>
  `
  const close = () => {
    document.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('asaar:session-invalidated', close)
    backdrop.remove()
  }
  const handleKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close()
  }
  backdrop.querySelector<HTMLButtonElement>('.invoice-history-change-log-close')!.addEventListener('click', close)
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close()
  })
  document.addEventListener('keydown', handleKeydown)
  window.addEventListener('asaar:session-invalidated', close, { once: true })
  document.body.append(backdrop)
  const changesContainer = backdrop.querySelector<HTMLElement>('.invoice-history-change-log-list')!
  const notice = backdrop.querySelector<HTMLElement>('.invoice-history-change-log-notice')!
  const moreButton = backdrop.querySelector<HTMLButtonElement>('.invoice-history-change-log-more')!
  const changes: InvoiceHistoryChange[] = []
  const seenSequences = new Set<string>()
  const seenLegacyRevisions = new Set<number>()
  const changeLogStartRevision = detail.changeLogStartRevision || 0
  let visibleLimit = pageSize
  let changeCursor: QueryDocumentSnapshot | null = null
  let remoteChangeHasMore = changeLogStartRevision > 0
  let localChangeCursor: string | null = null
  let localChangeHasMore = changeLogStartRevision > 0
  let useLocalChanges = !navigator.onLine
  let legacyStarted = changeLogStartRevision === 0
  let legacyBeforeRevision = changeLogStartRevision || detail.revision
  const legacyStartRevision = legacyBeforeRevision
  let legacyNewerDetail: InvoiceHistoryDetail | null = legacyStarted ? detail : null
  let legacyCursor: QueryDocumentSnapshot | null = null
  let remoteLegacyHasMore = legacyBeforeRevision > 1
  let localLegacyHasMore = legacyBeforeRevision > 1
  let useLocalLegacy = !navigator.onLine
  let localLegacyBeforeRevision = legacyBeforeRevision
  let loading = false
  const isCurrentDialog = () => backdrop.isConnected
    && currentUser !== null
    && dataUserId === ownerId
    && authSessionId === sessionId
  const formatAmount = (value: number) => detail.currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
  const hasMore = () => changes.length > visibleLimit
    || (!legacyStarted && (useLocalChanges ? localChangeHasMore : remoteChangeHasMore))
    || (legacyStarted && (useLocalLegacy ? localLegacyHasMore : remoteLegacyHasMore))
  const appendChange = (change: InvoiceHistoryChange) => {
    if (seenSequences.has(change.sequence)) return
    seenSequences.add(change.sequence)
    changes.push(change)
  }
  const appendLegacyRevision = (revision: InvoiceHistoryDetail) => {
    if (seenLegacyRevisions.has(revision.revision)) return
    seenLegacyRevisions.add(revision.revision)
    if (!legacyNewerDetail) {
      legacyNewerDetail = revision
    } else {
      const descriptions = invoiceHistoryChangeEvents(revision, legacyNewerDetail, formatAmount)
      invoiceHistoryChangeRecords(legacyNewerDetail.revision, descriptions).forEach(appendChange)
      legacyNewerDetail = revision
    }
    legacyBeforeRevision = revision.revision
    localLegacyBeforeRevision = revision.revision
  }
  const renderChanges = () => {
    changesContainer.innerHTML = changes.length
      ? changes.slice(0, visibleLimit).map((change) => `
        <article class="invoice-history-change-operation">
          <h4>${escapeHtml(change.changedAt
            ? new Date(change.changedAt).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'medium' })
            : 'وقت التعديل غير مسجل')}</h4>
          <p>${escapeHtml(change.description)}</p>
        </article>
      `).join('')
      : `<p class="empty-copy">${loading ? 'جارٍ تحميل التغييرات...' : 'لا توجد تغييرات محفوظة لهذه الفاتورة.'}</p>`
    moreButton.hidden = loading || !hasMore()
  }
  const loadMore = async () => {
    if (loading || !isCurrentDialog()) return
    loading = true
    moreButton.disabled = true
    renderChanges()
    try {
      while (changes.length < visibleLimit && isCurrentDialog()) {
        if (!legacyStarted) {
          if (!useLocalChanges && navigator.onLine && remoteChangeHasMore) {
            try {
              const changesPath = collection(db, 'users', ownerId, 'invoices', detail.id, 'changes')
              const pageQuery = changeCursor
                ? query(changesPath, orderBy('sequence', 'desc'), startAfter(changeCursor), limit(pageSize))
                : query(changesPath, orderBy('sequence', 'desc'), limit(pageSize))
              const snapshot = await getDocsFromServer(pageQuery)
              if (!isCurrentDialog()) return
              remoteChangeHasMore = snapshot.size === pageSize
              if (snapshot.docs.length) changeCursor = snapshot.docs[snapshot.docs.length - 1]
              const pageChanges: InvoiceHistoryChange[] = []
              for (const item of snapshot.docs) {
                const change = parseInvoiceHistoryChange(item.id, item.data())
                if (change) {
                  pageChanges.push(change)
                  appendChange(change)
                } else {
                  console.error(`Invalid invoice history change document: ${item.id}`)
                }
              }
              await saveInvoiceHistoryChanges(ownerId, detail.id, pageChanges).catch((error: unknown) => {
                console.error('Failed to cache invoice history changes:', error)
              })
            } catch (error) {
              console.error('Failed to load invoice history changes from the server:', error)
              useLocalChanges = true
              remoteChangeHasMore = false
              localChangeHasMore = true
              notice.textContent = 'تعذر الاتصال بالخادم؛ يجري عرض سجل التغييرات المحفوظ على هذا الجهاز.'
            }
          }
          if (useLocalChanges && localChangeHasMore) {
            const page = await getInvoiceHistoryChangePage(ownerId, detail.id, localChangeCursor, pageSize)
            if (!isCurrentDialog()) return
            localChangeCursor = page.nextCursor
            localChangeHasMore = page.hasMore
            page.changes.forEach(appendChange)
          }
          if (changes.length >= visibleLimit) break
          if (useLocalChanges ? !localChangeHasMore : !remoteChangeHasMore) {
            legacyStarted = true
            continue
          }
          continue
        }
        if (!useLocalLegacy && navigator.onLine && remoteLegacyHasMore) {
          try {
            const revisionsPath = collection(db, 'users', ownerId, 'invoices', detail.id, 'revisions')
            const pageQuery = legacyCursor
              ? query(revisionsPath, where('revision', '<', legacyStartRevision), orderBy('revision', 'desc'), startAfter(legacyCursor), limit(1))
              : query(revisionsPath, where('revision', '<', legacyStartRevision), orderBy('revision', 'desc'), limit(1))
            const snapshot = await getDocsFromServer(pageQuery)
            if (!isCurrentDialog()) return
            remoteLegacyHasMore = snapshot.size === 1
            if (snapshot.docs.length) {
              legacyCursor = snapshot.docs[0]
              const revision = parseInvoiceHistoryDetail(legacyCursor.id, legacyCursor.data())
              if (revision) {
                appendLegacyRevision(revision)
                try {
                  await saveInvoiceHistoryRevision(ownerId, revision)
                } catch (error) {
                  console.error('Failed to cache a legacy invoice snapshot:', error)
                }
              } else {
                console.error(`Invalid invoice revision document: ${legacyCursor.id}`)
              }
            }
          } catch (error) {
            console.error('Failed to load legacy invoice changes from the server:', error)
            useLocalLegacy = true
            remoteLegacyHasMore = false
            localLegacyHasMore = true
            notice.textContent = 'تعذر الاتصال بالخادم؛ يجري عرض سجل التغييرات المحفوظ على هذا الجهاز.'
          }
        }
        if (useLocalLegacy && localLegacyHasMore) {
          const page = await getInvoiceHistoryRevisionPage(ownerId, detail.id, localLegacyBeforeRevision, 1)
          if (!isCurrentDialog()) return
          if (!page.revisions.length) {
            localLegacyHasMore = false
            break
          }
          if (page.nextCursor !== null) localLegacyBeforeRevision = page.nextCursor
          appendLegacyRevision(page.revisions[0])
          localLegacyHasMore = page.hasMore
        }
        if (useLocalLegacy ? !localLegacyHasMore : !remoteLegacyHasMore) break
      }
      if (!isCurrentDialog()) return
    } catch (error) {
      console.error('Failed to load invoice history changes:', error)
      notice.textContent = error instanceof Error ? error.message : 'تعذر تحميل سجل التغييرات.'
      remoteChangeHasMore = false
      localChangeHasMore = false
      remoteLegacyHasMore = false
      localLegacyHasMore = false
      legacyStarted = true
    } finally {
      loading = false
      if (isCurrentDialog()) {
        renderChanges()
        moreButton.disabled = false
      }
    }
  }
  moreButton.addEventListener('click', () => {
    visibleLimit += pageSize
    void loadMore()
  })
  renderChanges()
  void loadMore()
}

function renderBackupSettings(content: HTMLElement) {
  const user = currentUser
  if (!user) return
  const ownerId = dataUserId
  const sessionId = authSessionId
  let backup: ValidatedBackup | null = null
  let plan: RestorePlan | null = null
  let restoreComplete = false
  let autoPreference = defaultAutoBackupPreference()
  let autoPreferenceError = ''
  try {
    autoPreference = loadAutoBackupPreference(user.uid)
  } catch (error) {
    autoPreferenceError = error instanceof Error ? error.message : 'تعذر قراءة تفضيلات النسخ التلقائي.'
  }
  content.innerHTML = `
    <section class="backup-panel">
      <h2>النسخ الاحتياطي واستعادة البيانات</h2>
      <div class="backup-summary backup-main-card">
        <h3>النسخة الاحتياطية الرئيسية</h3>
        <p>انسخ جميع بيانات حسابك واحفظها كملف على جهازك، لاستعادتها إذا فقدت الوصول إلى حسابك أو حدث أي خلل، أو لتصديرها إلى حساب آخر. لا تُرفع النسخة إلى أي خدمة.</p>
        <div class="backup-actions">
          <button class="primary-button" id="create-user-backup" type="button">إنشاء نسخة احتياطية</button>
          <button class="secondary-button" id="choose-user-backup" type="button">استيراد نسخة احتياطية</button>
          <input id="user-backup-file" type="file" accept=".zip,application/zip" hidden>
        </div>
        <p>تشمل المنتجات والفئات والأسعار والروابط الأصلية للصور والإعدادات. لا تتضمن الصور نفسها أو كلمات المرور أو بيانات الدخول.</p>
        <div class="backup-auto-settings">
          <label class="backup-auto-toggle">
            <input id="auto-backup-enabled" type="checkbox" ${autoPreference.enabled ? 'checked' : ''}>
            <span>تفعيل تذكير النسخ التلقائي</span>
          </label>
          <label class="backup-auto-frequency">تكرار التذكير
            <select id="auto-backup-frequency" ${autoPreference.enabled ? '' : 'disabled'}>
              <option value="daily" ${autoPreference.frequency === 'daily' ? 'selected' : ''}>كل يوم</option>
              <option value="weekly" ${autoPreference.frequency === 'weekly' ? 'selected' : ''}>كل أسبوع (مستحسن)</option>
              <option value="monthly" ${autoPreference.frequency === 'monthly' ? 'selected' : ''}>كل شهر</option>
            </select>
          </label>
          <p class="backup-auto-status" id="auto-backup-status" role="status" aria-live="polite"></p>
          <div class="backup-auto-reminder" id="auto-backup-reminder" hidden>
            <p>حان موعد النسخة الاحتياطية الرئيسية. ابدأ التنزيل عند الضغط على الزر.</p>
            <button class="secondary-button" id="auto-backup-download" type="button">إنشاء النسخة الآن</button>
          </div>
          <p class="backup-auto-note">التذكير محلي لهذا الجهاز ويعمل عند فتح التطبيق أو العودة إليه. لن يبدأ التنزيل إلا بعد ضغطك على الزر.</p>
        </div>
        <p class="backup-status" id="user-backup-status" role="status" aria-live="polite"></p>
        <div id="user-backup-preview"></div>
      </div>
    </section>
  `
  const createButton = content.querySelector<HTMLButtonElement>('#create-user-backup')!
  const chooseButton = content.querySelector<HTMLButtonElement>('#choose-user-backup')!
  const fileInput = content.querySelector<HTMLInputElement>('#user-backup-file')!
  const status = content.querySelector<HTMLElement>('#user-backup-status')!
  const preview = content.querySelector<HTMLElement>('#user-backup-preview')!
  const autoBackupToggle = content.querySelector<HTMLInputElement>('#auto-backup-enabled')!
  const autoBackupFrequency = content.querySelector<HTMLSelectElement>('#auto-backup-frequency')!
  const autoBackupStatus = content.querySelector<HTMLElement>('#auto-backup-status')!
  const autoBackupReminder = content.querySelector<HTMLElement>('#auto-backup-reminder')!
  const autoBackupDownloadButton = content.querySelector<HTMLButtonElement>('#auto-backup-download')!
  let creatingBackup = false
  const isCurrentSession = () => currentUser?.uid === user.uid && dataUserId === ownerId && authSessionId === sessionId
  const setStatus = (message: string, isError = false) => {
    status.textContent = message
    status.classList.toggle('is-error', isError)
  }
  const friendlyBackupError = (error: unknown) => {
    const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: string }).code) : ''
    if (code.includes('permission-denied')) return 'لا تملك صلاحية الوصول إلى بيانات مساحة الحساب الحالية.'
    if (code.includes('unauthenticated')) return 'انتهت جلسة تسجيل الدخول. سجّل الدخول مجددًا.'
    if (code.includes('unavailable') || code.includes('network') || code.includes('deadline-exceeded')) {
      return 'تعذر الاتصال بـ Firestore. تحقق من الإنترنت وحاول مجددًا.'
    }
    if (error instanceof Error && /[\u0600-\u06FF]/u.test(error.message)) return error.message
    return 'تعذر قراءة النسخة أو تنفيذ العملية. تحقق من الملف والاتصال ثم حاول مجددًا.'
  }
  const setAutoBackupStatus = (message: string, isError = false) => {
    autoBackupStatus.textContent = message
    autoBackupStatus.classList.toggle('is-error', isError)
  }
  const refreshAutoBackupControls = () => {
    autoBackupToggle.checked = autoPreference.enabled
    autoBackupFrequency.value = autoPreference.frequency
    autoBackupFrequency.disabled = !autoPreference.enabled
    if (autoPreferenceError) {
      autoBackupReminder.hidden = true
      setAutoBackupStatus(autoPreferenceError, true)
      return
    }
    if (!autoPreference.enabled) {
      autoBackupReminder.hidden = true
      setAutoBackupStatus('تذكير النسخ التلقائي غير مفعّل.')
      return
    }
    const next = nextAutoBackupAt(autoPreference)
    if (!next || isAutoBackupDue(autoPreference)) {
      autoBackupReminder.hidden = false
      setAutoBackupStatus('حان موعد النسخة الاحتياطية الرئيسية.')
      return
    }
    autoBackupReminder.hidden = true
    const nextDate = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(next)
    setAutoBackupStatus(`موعد التذكير القادم: ${nextDate}.`)
  }
  refreshAutoBackupControls()
  autoBackupToggle.addEventListener('change', () => {
    const next = { ...autoPreference, enabled: autoBackupToggle.checked }
    try {
      saveAutoBackupPreference(user.uid, next)
      autoPreference = next
      autoPreferenceError = ''
      refreshAutoBackupControls()
      notifyAutoBackupDue(user.uid)
    } catch (error) {
      refreshAutoBackupControls()
      setAutoBackupStatus(friendlyBackupError(error), true)
    }
  })
  autoBackupFrequency.addEventListener('change', () => {
    const next = { ...autoPreference, frequency: autoBackupFrequency.value as AutoBackupFrequency }
    try {
      saveAutoBackupPreference(user.uid, next)
      autoPreference = next
      autoPreferenceError = ''
      refreshAutoBackupControls()
    } catch (error) {
      refreshAutoBackupControls()
      setAutoBackupStatus(friendlyBackupError(error), true)
    }
  })
  const autoBackupStatusTimer = window.setInterval(() => {
    if (!autoBackupStatus.isConnected) {
      window.clearInterval(autoBackupStatusTimer)
      return
    }
    refreshAutoBackupControls()
  }, 60_000)
  const formatCreatedAt = (value: string) => new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  const renderPreview = () => {
    if (!backup) {
      preview.innerHTML = ''
      return
    }
    const { manifest, payload } = backup
    preview.innerHTML = `
      <div class="backup-summary">
        <h3>معلومات النسخة المحددة</h3>
        <dl>
          <div><dt>تاريخ الإنشاء</dt><dd>${escapeHtml(formatCreatedAt(manifest.createdAt))}</dd></div>
          <div><dt>إصدار التنسيق</dt><dd>${manifest.formatVersion}</dd></div>
          <div><dt>المنتجات</dt><dd>${payload.products.length}</dd></div>
          <div><dt>الفئات</dt><dd>${payload.categories.length}</dd></div>
          <div><dt>الإعدادات</dt><dd>${manifest.counts.settings}</dd></div>
          <div><dt>إصدار التطبيق</dt><dd>${escapeHtml(manifest.appVersion)}</dd></div>
        </dl>
        <p>سيُستخدم الحساب ومساحة البيانات الحاليان، ولن يُستورد معرّف المساحة القديمة.</p>
      </div>
      <div class="backup-mode-actions">
        <button class="primary-button" id="prepare-full-restore" type="button">استعادة كاملة</button>
        <button class="secondary-button" id="prepare-merge-restore" type="button">دمج البيانات</button>
      </div>
      <div id="restore-plan"></div>
    `
    preview.querySelector<HTMLButtonElement>('#prepare-full-restore')!.addEventListener('click', () => void preparePlan('replace'))
    preview.querySelector<HTMLButtonElement>('#prepare-merge-restore')!.addEventListener('click', () => void preparePlan('merge'))
  }
  const preparePlan = async (mode: RestoreMode) => {
    if (!backup || backupImportActive) return
    backupImportActive = true
    const modeButtons = preview.querySelectorAll<HTMLButtonElement>('.backup-mode-actions button')
    modeButtons.forEach((button) => { button.disabled = true })
    setStatus('جارٍ فحص بيانات الحساب الحالي وتجهيز ملخص العملية...')
    try {
      const { prepareRestorePlan } = await import('./user-backup')
      const nextPlan = await prepareRestorePlan(db, backup, ownerId, user.uid, mode)
      if (!isCurrentSession()) throw new Error('تغيّر الحساب قبل تجهيز الاستعادة.')
      plan = nextPlan
      restoreComplete = false
      setStatus('تم التحقق من الحساب والنسخة. راجع الملخص قبل المتابعة.')
      renderPlan()
    } catch (error) {
      modeButtons.forEach((button) => { button.disabled = false })
      setStatus(friendlyBackupError(error), true)
    } finally {
      backupImportActive = false
    }
  }
  const renderPlan = () => {
    const planElement = preview.querySelector<HTMLElement>('#restore-plan')
    if (!planElement || !plan) return
    const isReplace = plan.mode === 'replace'
    const hasExistingData = plan.targetProductCount > 0
      || plan.targetCategoryCount > 0
      || plan.targetSettingsCount > 0
      || plan.targetHasCloudinarySettings
    if (restoreComplete) {
      planElement.innerHTML = `<p class="backup-success">تمت الاستعادة والتحقق من ${plan.expectedProducts.size} منتجًا و${plan.expectedCategories.size} فئة.</p>`
      return
    }
    planElement.innerHTML = `
      <div class="backup-plan ${isReplace ? 'is-destructive' : ''}">
        <h3>${isReplace ? 'ملخص الاستعادة الكاملة' : 'ملخص دمج البيانات'}</h3>
        <p>${isReplace
          ? `ستُستبدل بيانات المنتجات والفئات في المساحة الحالية. ستُحذف ${plan.productsToDelete.length} منتجات و${plan.categoriesToDelete.length} فئات غير موجودة في النسخة.`
          : `سيُضاف ${plan.productsToWrite.length} منتجات و${plan.categoriesToWrite.length} فئات، مع إبقاء بيانات الحساب الحالية.`}</p>
        <p>البيانات الحالية: ${plan.targetProductCount} منتجات، ${plan.targetCategoryCount} فئات، ${plan.targetSettingsCount} إعدادات محفوظة${plan.targetHasCloudinarySettings ? '، وإعدادات رفع صور' : ''}.</p>
        <p>ستتم معالجة ${backup?.manifest.counts.settings ?? 0} من إعدادات النسخة، بما فيها تفضيلات الجهاز.</p>
        <p>الحساب المستهدف: <bdi dir="ltr">${escapeHtml(user.email || user.uid)}</bdi></p>
        ${plan.remappedIds ? `<p>تعارضت بعض المعرّفات؛ سيُعاد تعيين ${plan.remappedIds} معرّفًا مع تحديث روابط الفئات.</p>` : ''}
        ${!isReplace && (plan.skippedProducts || plan.skippedCategories) ? `<p>سيتم تجاوز ${plan.skippedProducts} منتجات و${plan.skippedCategories} فئات مطابقة بالمعرّف والمحتوى.</p>` : ''}
        ${isReplace && hasExistingData ? '<p class="backup-warning">تحذير: سيجري استبدال بيانات التطبيق الحالية غير الموجودة في النسخة.</p>' : ''}
        ${isReplace ? '<p class="backup-warning">ستُستبدل تفضيلات الحساب والجهاز بالإعدادات الموجودة في النسخة.</p>' : ''}
        <label class="backup-confirm"><input id="confirm-restore" type="checkbox"><span>أوافق على تنفيذ ${isReplace ? 'الاستعادة الكاملة' : 'دمج البيانات'} في مساحة الحساب الحالي.</span></label>
        <button class="primary-button" id="run-restore" type="button" disabled>${isReplace ? 'تأكيد الاستعادة الكاملة' : 'تأكيد الدمج'}</button>
      </div>
      <div class="backup-progress" id="restore-progress" hidden>
        <progress max="100" value="0" aria-label="تقدم استعادة البيانات"></progress>
        <span id="restore-progress-label">0%</span>
      </div>
    `
    const confirmInput = planElement.querySelector<HTMLInputElement>('#confirm-restore')!
    const runButton = planElement.querySelector<HTMLButtonElement>('#run-restore')!
    confirmInput.addEventListener('change', () => { runButton.disabled = !confirmInput.checked })
    runButton.addEventListener('click', () => void runRestore(runButton, confirmInput))
  }
  const runRestore = async (runButton: HTMLButtonElement, confirmInput: HTMLInputElement) => {
    if (!plan || !confirmInput.checked || backupImportActive) return
    backupImportActive = true
    runButton.disabled = true
    confirmInput.disabled = true
    const modeButtons = preview.querySelectorAll<HTMLButtonElement>('.backup-mode-actions button')
    modeButtons.forEach((button) => { button.disabled = true })
    const progressContainer = preview.querySelector<HTMLElement>('#restore-progress')!
    const progress = progressContainer.querySelector<HTMLProgressElement>('progress')!
    const progressLabel = preview.querySelector<HTMLElement>('#restore-progress-label')!
    progressContainer.hidden = false
    setStatus('جارٍ استعادة البيانات والتحقق منها...')
    try {
      const { executeRestorePlan } = await import('./user-backup')
      const result = await executeRestorePlan(
        db,
        plan,
        isCurrentSession,
        (percent) => {
          progress.value = percent
          progressLabel.textContent = `${percent}%`
        },
      )
      settings = plan.settingsToRestore
      applyTheme(settings.darkMode)
      updateCategoryBar()
      updateProductList()
      restoreComplete = true
      renderPlan()
      setStatus(`اكتملت الاستعادة والتحقق: ${result.products} منتجًا و${result.categories} فئة.`)
    } catch (error) {
      setStatus(`${friendlyBackupError(error)} لم يُعلن اكتمال الاستعادة؛ إذا انقطع الاتصال أثناء الكتابة فقد تكون بعض الدفعات قد نُفذت.`, true)
      confirmInput.disabled = false
      confirmInput.checked = false
      runButton.disabled = true
      modeButtons.forEach((button) => { button.disabled = false })
    } finally {
      backupImportActive = false
    }
  }

  const createMainBackup = async () => {
    if (!isCurrentSession() || creatingBackup) return
    creatingBackup = true
    createButton.disabled = true
    chooseButton.disabled = true
    autoBackupDownloadButton.disabled = true
    setStatus('جارٍ جمع البيانات والتحقق من العلاقات وإنشاء ملف ZIP...')
    try {
      const { createBackupArchive } = await import('./user-backup')
      const archive = await createBackupArchive(db, ownerId, user.uid, loadCachedSettings(ownerId))
      if (!isCurrentSession()) throw new Error('تغيّر الحساب أثناء إنشاء النسخة.')
      const url = URL.createObjectURL(archive)
      const link = document.createElement('a')
      link.href = url
      link.download = `asaar-backup-${new Date().toISOString().slice(0, 10)}.zip`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      try {
        const nextPreference = {
          ...loadAutoBackupPreference(user.uid),
          lastBackupAt: new Date().toISOString(),
        }
        saveAutoBackupPreference(user.uid, nextPreference)
        autoPreference = nextPreference
        autoPreferenceError = ''
        lastAutoBackupReminderKey = ''
        refreshAutoBackupControls()
      } catch (preferenceError) {
        console.error('Failed to update the automatic backup reminder:', preferenceError)
        setAutoBackupStatus('تم تنزيل النسخة، لكن تعذر تحديث موعد تذكير النسخ التالي.', true)
      }
      setStatus('تم إنشاء ملف النسخة الاحتياطية وتنزيله على جهازك.')
    } catch (error) {
      setStatus(friendlyBackupError(error), true)
    } finally {
      creatingBackup = false
      createButton.disabled = false
      chooseButton.disabled = false
      autoBackupDownloadButton.disabled = false
    }
  }
  createButton.addEventListener('click', () => void createMainBackup())
  autoBackupDownloadButton.addEventListener('click', () => void createMainBackup())
  chooseButton.addEventListener('click', () => {
    if (!backupImportActive) fileInput.click()
  })
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file || backupImportActive) return
    backupImportActive = true
    backup = null
    plan = null
    restoreComplete = false
    renderPreview()
    chooseButton.disabled = true
    createButton.disabled = true
    setStatus('جارٍ قراءة ملف ZIP والتحقق من الإصدار والبيانات والعلاقات...')
    try {
      const { readBackupArchive } = await import('./user-backup')
      backup = await readBackupArchive(file)
      if (!isCurrentSession()) throw new Error('تغيّر الحساب أثناء قراءة النسخة.')
      renderPreview()
      setStatus('النسخة صالحة. اختر نوع الاستيراد لمراجعة الملخص قبل التنفيذ.')
    } catch (error) {
      setStatus(friendlyBackupError(error), true)
    } finally {
      backupImportActive = false
      chooseButton.disabled = false
      createButton.disabled = false
    }
  })
}
function bindCloudinarySettingsPanel(content: HTMLElement) {
  const user = currentUser
  const ownerId = dataUserId
  const sessionId = authSessionId
  const cloudNameInput = content.querySelector<HTMLInputElement>('#cloudinary-cloud-name')!
  const uploadPresetInput = content.querySelector<HTMLInputElement>('#cloudinary-upload-preset')!
  const status = content.querySelector<HTMLElement>('#cloudinary-settings-status')!
  const saveButton = content.querySelector<HTMLButtonElement>('#save-cloudinary-settings')!
  const isCurrentPanel = () => content.isConnected && cloudNameInput.isConnected && currentUser?.uid === user?.uid && dataUserId === ownerId && authSessionId === sessionId
  const load = async () => {
    if (!user) {
      status.textContent = 'يجب تسجيل الدخول أولًا.'
      return
    }
    try {
      const config = await readUserCloudinarySettings(user, ownerId)
      if (!isCurrentPanel()) return
      cloudNameInput.value = config.cloudName
      uploadPresetInput.value = config.uploadPreset
      status.textContent = validCloudinarySettings(config) ? 'الإعدادات المحفوظة جاهزة للاستخدام.' : 'أدخل Cloud name وUpload Preset ثم احفظهما لتفعيل الرفع.'
      saveButton.disabled = false
    } catch (error) {
      console.error('Failed to load Cloudinary settings:', error)
      if (!isCurrentPanel()) return
      status.textContent = 'تعذر تحميل الإعدادات من قاعدة البيانات. تحقق من الاتصال والصلاحيات.'
    }
  }
  saveButton.addEventListener('click', async () => {
    if (!user || !isCurrentPanel()) {
      status.textContent = 'يجب تسجيل الدخول قبل حفظ الإعدادات.'
      return
    }
    const config = {
      cloudName: cloudNameInput.value.trim(),
      uploadPreset: uploadPresetInput.value.trim(),
    }
    if (!validCloudinarySettings(config)) {
      status.textContent = 'أدخل Cloud name وUpload Preset صالحين.'
      return
    }
    saveButton.disabled = true
    status.textContent = 'جارٍ حفظ إعدادات الرفع...'
    try {
      requireFirestoreWriteAccess()
      await setDoc(userCloudinarySettingsRef(user, ownerId), config, { merge: true })
      if (!isCurrentPanel()) return
      status.textContent = 'تم حفظ إعدادات الرفع لهذا المستخدم.'
    } catch (error) {
      console.error('Failed to save Cloudinary settings:', error)
      if (isCurrentPanel()) status.textContent = 'تعذر حفظ الإعدادات. تحقق من الاتصال وصلاحيات قاعدة البيانات.'
    } finally {
      if (isCurrentPanel()) saveButton.disabled = false
    }
  })
  void load()
}
function renderInvoiceModal() {
  if (!currentUser) {
    showToast('يجب تسجيل الدخول أولًا.')
    return
  }
  const quantities = new Map<string, number>()
  const priceOverrides = new Map<string, Partial<Record<InvoiceType, InvoicePriceOverride>>>()
  let activeType: InvoiceType = 'wholesale'
  let sortSelectedFirst = false
  let exportDialogOpening = false
  const element = modal(`
    <div class="invoice-modal">
      <div class="invoice-modal-header">
        <button class="modal-close invoice-close" aria-label="إغلاق">${svg('close')}</button>
        <h2>حساب فاتورة</h2>
        <button class="invoice-history-open" type="button" aria-label="سجل الفواتير" title="سجل الفواتير">${historySvg}<span>سجل الفواتير</span></button>
      </div>
      <div class="invoice-tabs" role="tablist" aria-label="نوع السعر">
        <button type="button" data-invoice-type="wholesale" class="active" role="tab" aria-selected="true">جملة</button>
        <button type="button" data-invoice-type="retail" role="tab" aria-selected="false">مفرق</button>
      </div>
      <div class="invoice-search-row">
        <div class="invoice-search search-box">${svg('search')}<input id="invoice-search" type="search" placeholder="ابحث عن قطعة..." autocomplete="off"></div>
        <button type="button" class="invoice-sort-selected" aria-pressed="false">${svg('arrowUp')}<span>ترتيب المحددة</span></button>
      </div>
      <div class="invoice-product-list" id="invoice-product-list"></div>
      <div class="invoice-summary" id="invoice-summary"></div>
      <div class="invoice-export-actions">
        <div class="invoice-export-buttons">
          <button class="primary-button invoice-export" id="export-invoice-usd" type="button">متابعة بالدولار</button>
          <button class="primary-button invoice-export invoice-export-syp" id="export-invoice-syp" type="button" ${settings.syriaEnabled && settings.exchangeRate > 0 ? '' : 'disabled'}>متابعة بالليرة</button>
        </div>
      </div>
    </div>
  `)
  const searchInput = element.querySelector<HTMLInputElement>('#invoice-search')!
  const list = element.querySelector<HTMLElement>('#invoice-product-list')!
  const sortButton = element.querySelector<HTMLButtonElement>('.invoice-sort-selected')!
  const summary = element.querySelector<HTMLElement>('#invoice-summary')!
  const exportUsdButton = element.querySelector<HTMLButtonElement>('#export-invoice-usd')!
  const exportSypButton = element.querySelector<HTMLButtonElement>('#export-invoice-syp')!
  const closeButton = element.querySelector<HTMLButtonElement>('.invoice-close')!
  const historyButton = element.querySelector<HTMLButtonElement>('.invoice-history-open')!

  closeButton.addEventListener('click', () => element.remove())
  historyButton.addEventListener('click', () => openInvoiceHistoryDialog(historyButton))
  const unitPrice = (product: Product) => {
    const override = priceOverrides.get(product.id)?.[activeType]
    if (override && Number.isFinite(override.usd) && override.usd > 0) return override.usd
    if (!Number.isFinite(product.price) || product.price <= 0) return null
    const price = activeType === 'retail' ? getRetailPrice(product.price) : product.price
    return Number.isFinite(price) && price >= 0 ? price : null
  }
  const update = () => {
    for (const [id] of quantities) {
      const product = products.find((item) => item.id === id)
      if (!product || unitPrice(product) === null) quantities.delete(id)
    }
    const term = searchInput.value.trim().toLocaleLowerCase('ar')
    const visible = products
      .filter((product) => product.name.toLocaleLowerCase('ar').includes(term))
      .sort((left, right) => {
        if (sortSelectedFirst) {
          const leftSelected = quantities.has(left.id)
          const rightSelected = quantities.has(right.id)
          if (leftSelected !== rightSelected) return leftSelected ? -1 : 1
        }
        return compareSearchRelevance(left, right, term)
      })
    const selectedNumberOrder = sortSelectedFirst
      ? products.filter((product) => quantities.has(product.id)).sort(naturalSort).map((product) => product.id)
      : [...quantities.keys()]
    const selectedNumbers = new Map<string, number>(
      selectedNumberOrder.map((id, index): [string, number] => [id, index + 1]),
    )
    sortButton.setAttribute('aria-pressed', String(sortSelectedFirst))
    sortButton.querySelector('span')!.textContent = sortSelectedFirst ? 'إلغاء الترتيب' : 'ترتيب المحددة'
    list.innerHTML = visible.length ? visible.map((product) => {
      const quantity = quantities.get(product.id) || 0
      const selectedNumber = selectedNumbers.get(product.id)
      const price = unitPrice(product)
      const unpriced = price === null
      const isExactSearchMatch = Boolean(term) && product.name.trim().toLocaleLowerCase('ar') === term
      const hasPriceOverride = Boolean(priceOverrides.get(product.id)?.wholesale || priceOverrides.get(product.id)?.retail)
      const secondaryAmount = unitSypPrice(product)
      const secondaryPrice = secondaryAmount !== null && settings.syriaEnabled && settings.exchangeRate > 0
        ? `<span class="invoice-product-secondary-price"><bdi class="invoice-product-secondary-amount" dir="ltr">${syp(secondaryAmount)}</bdi><span class="invoice-product-secondary-currency">ل.س</span></span>`
        : ''
      return `
        <div class="invoice-product-row ${quantity ? 'is-selected' : ''} ${unpriced ? 'is-unpriced' : ''} ${isExactSearchMatch ? 'is-exact-search-match' : ''}" data-invoice-product-row="${product.id}">
          <div class="invoice-product-main">
            ${product.imageUrl ? `<button type="button" class="invoice-product-image-trigger" data-invoice-image-url="${escapeHtml(product.imageUrl)}" data-product-name="${escapeHtml(product.name)}" aria-label="عرض صورة ${escapeHtml(product.name)}"><img class="invoice-product-image" src="${escapeHtml(optimizedProductImageUrl(product.imageUrl))}" alt="" loading="lazy"></button>` : ''}
            <button type="button" class="invoice-product-select" aria-label="${quantity ? 'إلغاء تحديد' : 'تحديد'} ${escapeHtml(product.name)}" aria-pressed="${quantity > 0}" ${unpriced ? 'disabled' : ''}>
              <span class="invoice-product-name" title="${escapeHtml(product.name)}">${highlightProductName(product.name, term)}</span>
            </button>
          </div>
          <div class="invoice-product-prices">
            <div class="invoice-product-price-values">${unpriced ? '<span class="invoice-product-price">غير مسعر</span>' : `<span class="invoice-product-price">${money(price)}$</span>${secondaryPrice}`}</div>
          </div>
          <div class="invoice-quantity-controls" dir="ltr">
            <div class="invoice-quantity-step-stack">
              <button type="button" class="invoice-quantity-step" data-invoice-quantity-step="up" aria-label="زيادة كمية ${escapeHtml(product.name)}" ${quantity ? '' : 'disabled'}>${svg('arrowUp')}</button>
              <button type="button" class="invoice-quantity-step" data-invoice-quantity-step="down" aria-label="إنقاص كمية ${escapeHtml(product.name)}" ${quantity > 1 ? '' : 'disabled'}>${svg('arrowDown')}</button>
            </div>
            <input class="invoice-quantity" type="number" min="1" step="1" inputmode="numeric" data-invoice-quantity="${product.id}" value="${quantity || 1}" ${quantity ? '' : 'disabled'} aria-label="كمية ${escapeHtml(product.name)}">
          </div>
          ${quantity ? `<button type="button" class="invoice-price-edit invoice-price-edit-corner ${hasPriceOverride ? 'has-price-override' : ''}" data-invoice-price-edit="${product.id}" aria-label="تعديل سعر ${escapeHtml(product.name)}" title="${hasPriceOverride ? 'تم تعديل سعر المنتج في هذه الفاتورة' : 'تعديل سعر الفاتورة'}">${svg('edit')}</button>` : ''}
          ${selectedNumber ? `<span class="invoice-product-number">${selectedNumber}</span>` : ''}
        </div>
      `
    }).join('') : '<p class="empty-copy">لا توجد منتجات مطابقة للبحث.</p>'
    const toggleProductSelection = (id: string) => {
      const product = products.find((item) => item.id === id)
      if (!product || unitPrice(product) === null) return
      const listScrollTop = list.scrollTop
      const pageScrollTop = window.scrollY
      if (quantities.has(id)) {
        quantities.delete(id)
      } else {
        quantities.set(id, 1)
      }
      update()
      requestAnimationFrame(() => {
        if (!element.isConnected) return
        list.scrollTop = listScrollTop
        window.scrollTo({ top: pageScrollTop, behavior: 'auto' })
      })
    }
    list.querySelectorAll<HTMLDivElement>('[data-invoice-product-row]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target instanceof Element && event.target.closest('.invoice-quantity-controls, [data-invoice-price-edit], .invoice-product-image-trigger')) return
        toggleProductSelection(row.dataset.invoiceProductRow!)
      })
    })
    list.querySelectorAll<HTMLButtonElement>('.invoice-product-image-trigger').forEach((trigger) => {
      trigger.addEventListener('click', (event) => {
        event.stopPropagation()
        showProductImage(trigger.dataset.invoiceImageUrl!, trigger.dataset.productName!, trigger)
      })
      trigger.querySelector('img')?.addEventListener('error', () => trigger.remove(), { once: true })
    })
    list.querySelectorAll<HTMLInputElement>('input[data-invoice-quantity]').forEach((quantityInput) => {
      const updateDecreaseButton = (quantity: number) => {
        const decreaseButton = quantityInput.closest('.invoice-quantity-controls')?.querySelector<HTMLButtonElement>('[data-invoice-quantity-step="down"]')
        if (decreaseButton) decreaseButton.disabled = quantity <= 1
      }
      quantityInput.addEventListener('input', () => {
        const id = quantityInput.dataset.invoiceQuantity!
        const quantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1))
        quantities.set(id, quantity)
        updateDecreaseButton(quantity)
        updateSummary()
      })
      quantityInput.addEventListener('blur', () => {
        const id = quantityInput.dataset.invoiceQuantity!
        const quantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1))
        quantityInput.value = String(quantity)
        quantities.set(id, quantity)
        updateDecreaseButton(quantity)
        updateSummary()
      })
    })
    list.querySelectorAll<HTMLButtonElement>('[data-invoice-quantity-step]').forEach((stepButton) => {
      stepButton.addEventListener('click', () => {
        const controls = stepButton.closest('.invoice-quantity-controls')
        const quantityInput = controls?.querySelector<HTMLInputElement>('input[data-invoice-quantity]')
        const id = quantityInput?.dataset.invoiceQuantity
        if (!quantityInput || quantityInput.disabled || !id) return
        const currentQuantity = Math.max(1, Math.floor(Number(quantityInput.value) || 1))
        const adjustment = stepButton.dataset.invoiceQuantityStep === 'up' ? 1 : -1
        const quantity = Math.max(1, currentQuantity + adjustment)
        quantityInput.value = String(quantity)
        quantities.set(id, quantity)
        const decreaseButton = controls?.querySelector<HTMLButtonElement>('[data-invoice-quantity-step="down"]')
        if (decreaseButton) decreaseButton.disabled = quantity <= 1
        updateSummary()
      })
    })
    list.querySelectorAll<HTMLButtonElement>('[data-invoice-price-edit]').forEach((editButton) => {
      editButton.addEventListener('click', () => {
        const product = products.find((item) => item.id === editButton.dataset.invoicePriceEdit)
        if (product) openPriceEditor(product)
      })
    })
    updateSummary()
  }
  const unitSypPrice = (product: Product) => {
    const override = priceOverrides.get(product.id)?.[activeType]
    if (override && Number.isFinite(override.syp) && override.syp !== null && override.syp >= 0) return override.syp
    const price = unitPrice(product)
    return price !== null && settings.exchangeRate > 0 ? Math.round(price * settings.exchangeRate) : null
  }
  const updateSummary = () => {
    let pieces = 0
    let totalUsd = 0
    let totalSyp = 0
    quantities.forEach((quantity, id) => {
      const product = products.find((item) => item.id === id)
      if (!product) return
      const price = unitPrice(product)
      if (price === null) return
      pieces += quantity
      totalUsd += price * quantity
      totalSyp += (unitSypPrice(product) ?? 0) * quantity
    })
    summary.innerHTML = `
      <div><span>عدد الاصناف</span><strong>${quantities.size}</strong></div>
      <div><span>عدد القطع</span><strong>${pieces}</strong></div>
      <div class="invoice-summary-total"><span>الإجمالي</span><strong>${money(totalUsd)}$</strong>${settings.syriaEnabled && settings.exchangeRate > 0
        ? `<strong class="invoice-summary-secondary"><bdi dir="ltr">${syp(totalSyp)}</bdi><span>ل.س</span></strong>`
        : '<strong class="invoice-summary-secondary">فعّل الليرة من الإعدادات</strong>'}</div>
    `
  }
  const openPriceEditor = (product: Product) => {
    document.querySelector<HTMLElement>('.invoice-price-editor-backdrop')?.remove()
    const currentUsd = unitPrice(product)
    const hasExchangeRate = settings.syriaEnabled && Number.isFinite(settings.exchangeRate) && settings.exchangeRate > 0
    const currentSyp = hasExchangeRate ? unitSypPrice(product) : null
    let editorMode: 'adjust' | 'correct' = 'correct'
    let lastEditedCurrency: 'usd' | 'syp' | null = null
    const editor = document.createElement('div')
    editor.className = 'invoice-price-editor-backdrop'
    editor.innerHTML = `
        <section class="invoice-price-editor" role="dialog" aria-modal="true" aria-labelledby="invoice-price-editor-title">
          <button type="button" class="invoice-price-editor-close" aria-label="إغلاق">${svg('close')}</button>
          <h3 id="invoice-price-editor-title">سعر المنتج في الفاتورة</h3>
          <p class="invoice-price-editor-product">${escapeHtml(product.name)}</p>
          <div class="invoice-price-editor-tabs" role="tablist" aria-label="طريقة تعديل السعر">
            <button type="button" id="invoice-price-mode-correct" class="active" role="tab" aria-selected="true" aria-controls="invoice-price-editor-panel">تصحيح سعر منتج</button>
            <button type="button" id="invoice-price-mode-adjust" role="tab" aria-selected="false" aria-controls="invoice-price-editor-panel">تعديل سعر المنتج</button>
          </div>
          <div class="invoice-price-editor-panel" id="invoice-price-editor-panel" role="tabpanel" aria-labelledby="invoice-price-mode-correct">
            <p class="invoice-price-editor-note" id="invoice-price-editor-note"></p>
            <label>السعر بالدولار<input class="invoice-edit-usd" type="number" min="0.01" step="0.01" inputmode="decimal" value="${currentUsd === null ? '' : currentUsd}"></label>
            <label>السعر بالليرة السورية<input class="invoice-edit-syp" type="number" min="1" step="1" inputmode="numeric" value="${currentSyp === null ? '' : currentSyp}" ${hasExchangeRate ? '' : 'disabled'}></label>
          </div>
          <p class="invoice-price-editor-error" role="status" aria-live="polite"></p>
          <div class="invoice-price-editor-actions">
            <button type="button" class="secondary-button invoice-price-editor-cancel">إلغاء</button>
            <button type="button" class="primary-button invoice-price-editor-save">حفظ التعديل</button>
          </div>
        </section>
    `
    const usdInput = editor.querySelector<HTMLInputElement>('.invoice-edit-usd')!
    const sypInput = editor.querySelector<HTMLInputElement>('.invoice-edit-syp')!
    const error = editor.querySelector<HTMLElement>('.invoice-price-editor-error')!
    const modeNote = editor.querySelector<HTMLElement>('#invoice-price-editor-note')!
    const priceEditorPanel = editor.querySelector<HTMLElement>('#invoice-price-editor-panel')!
    const modeTabs = [...editor.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const describeMode = (mode: 'adjust' | 'correct') => {
      if (mode === 'adjust') {
        return hasExchangeRate
          ? 'عند تعديل أحد السعرين، يُحدّث السعر الآخر تلقائيًا حسب سعر الصرف. التغيير خاص بهذه الفاتورة ولا يغيّر السعر الأصلي للمنتج.'
          : 'عدّل السعر بالدولار لهذه الفاتورة فقط. لتعديل سعر الليرة، فعّلها وأدخل سعر الصرف من الإعدادات.'
      }
      return hasExchangeRate
        ? 'استخدم هذا الخيار لتصحيح السعر وتفادي الكسور الناتجة عن سعر الصرف. يمكنك تعديل الدولار والليرة كلًّا على حدة دون أن يغيّر أحدهما الآخر، ويُفضّل استخدامه إذا كنت ستصدر الفاتورة بالليرة السورية. مثلًا يمكنك تصحيح 35,215 إلى 35,000. التعديل خاص بهذه الفاتورة فقط.'
        : 'استخدم هذا الخيار لتصحيح السعر وتفادي الكسور الناتجة عن سعر الصرف، وصحّح سعر الدولار يدويًا لهذه الفاتورة فقط. يُفضّل استخدامه إذا كنت ستصدر الفاتورة بالليرة السورية. لتصحيح سعر الليرة، فعّلها وأدخل سعر الصرف من الإعدادات.'
    }
    const syncOtherCurrency = (source: 'usd' | 'syp') => {
      if (!hasExchangeRate) return
      if (source === 'usd') {
        const usd = Number(usdInput.value)
        if (Number.isFinite(usd) && usd > 0) sypInput.value = String(Math.round(usd * settings.exchangeRate))
        return
      }
      const sypPrice = Number(sypInput.value)
      if (Number.isFinite(sypPrice) && sypPrice > 0) {
        usdInput.value = Number((sypPrice / settings.exchangeRate).toFixed(2)).toString()
      }
    }
    const setEditorMode = (mode: 'adjust' | 'correct') => {
      editorMode = mode
      modeTabs.forEach((tab) => {
        const selected = tab.id === `invoice-price-mode-${mode}`
        tab.classList.toggle('active', selected)
        tab.setAttribute('aria-selected', String(selected))
      })
      priceEditorPanel.setAttribute('aria-labelledby', `invoice-price-mode-${mode}`)
      modeNote.textContent = describeMode(mode)
      error.textContent = ''
      if (mode === 'adjust' && lastEditedCurrency) syncOtherCurrency(lastEditedCurrency)
    }
    setEditorMode(editorMode)
    modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.id === 'invoice-price-mode-adjust' || tab.id === 'invoice-price-mode-correct') {
          setEditorMode(tab.id === 'invoice-price-mode-adjust' ? 'adjust' : 'correct')
        }
      })
    })
    const closeEditor = () => {
        document.removeEventListener('keydown', handleEditorKeydown)
        editor.remove()
    }
    const handleEditorKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') closeEditor()
    }
    usdInput.addEventListener('input', () => {
        lastEditedCurrency = 'usd'
        if (editorMode === 'adjust') syncOtherCurrency('usd')
        error.textContent = ''
    })
    sypInput.addEventListener('input', () => {
        lastEditedCurrency = 'syp'
        if (editorMode === 'adjust') syncOtherCurrency('syp')
        error.textContent = ''
    })
    editor.querySelector<HTMLButtonElement>('.invoice-price-editor-close')!.addEventListener('click', closeEditor)
    editor.querySelector<HTMLButtonElement>('.invoice-price-editor-cancel')!.addEventListener('click', closeEditor)
    editor.addEventListener('click', (event) => {
        if (event.target === editor) closeEditor()
    })
    editor.querySelector<HTMLButtonElement>('.invoice-price-editor-save')!.addEventListener('click', () => {
        const usd = Number(usdInput.value)
        const sypPrice = Number(sypInput.value)
        if (!Number.isFinite(usd) || usd <= 0) {
          error.textContent = 'أدخل سعرًا صالحًا بالدولار.'
          usdInput.focus()
          return
        }
        if (hasExchangeRate && (!Number.isFinite(sypPrice) || sypPrice <= 0)) {
          error.textContent = 'أدخل سعرًا صالحًا بالليرة السورية.'
          sypInput.focus()
          return
        }
        const productOverrides = priceOverrides.get(product.id) || {}
        productOverrides[activeType] = { usd, syp: hasExchangeRate ? Math.round(sypPrice) : null }
        priceOverrides.set(product.id, productOverrides)
        const listScrollTop = list.scrollTop
        const pageScrollTop = window.scrollY
        closeEditor()
        update()
        requestAnimationFrame(() => {
          if (!element.isConnected) return
          list.scrollTop = listScrollTop
          window.scrollTo({ top: pageScrollTop, behavior: 'auto' })
        })
    })
    document.addEventListener('keydown', handleEditorKeydown)
    document.body.append(editor)
    editor.querySelector<HTMLButtonElement>('.invoice-price-editor-close')!.focus()
  }
  const openCustomerExportDialog = async (button: HTMLButtonElement, currency: 'usd' | 'syp') => {
    if (exportDialogOpening) return
    if (!quantities.size) {
      showToast('اختر صنفًا واحدًا على الأقل.')
      return
    }
    const invoiceType = activeType
    const exportQuantities = new Map(quantities)
    const exportPriceOverrides = new Map<string, Partial<Record<InvoiceType, InvoicePriceOverride>>>()
    priceOverrides.forEach((overrides, id) => exportPriceOverrides.set(id, { ...overrides }))
    const rows = getInvoiceExportRows(invoiceType, exportQuantities, exportPriceOverrides, currency)
    if (!rows.length) {
      showToast('لا توجد أصناف صالحة للتصدير.')
      return
    }
    exportDialogOpening = true
    button.disabled = true
    let expectedInvoiceNumber: string
    try {
      expectedInvoiceNumber = await getExpectedInvoiceNumber(dataUserId)
    } catch (error) {
      console.error('Failed to prepare invoice export:', error)
      const errorMessage = error instanceof Error ? error.message : ''
      showToast(errorMessage.startsWith('تعذر ') || errorMessage === offlineInvoiceRangeRequiredMessage
        ? errorMessage
        : 'تعذر تجهيز رقم الفاتورة. حاول مجددًا.')
      return
    } finally {
      exportDialogOpening = false
      button.disabled = false
    }
    if (!element.isConnected) return
    const totalPieces = rows.reduce((total, row) => total + row.quantity, 0)
    const invoiceTotal = rows.reduce((total, row) => total + row.total, 0)
    const formatAmount = (value: number) => currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
    const backdrop = document.createElement('div')
    backdrop.className = 'invoice-customer-export-backdrop'
    backdrop.innerHTML = `
      <section class="invoice-customer-export-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-customer-export-title">
        <button type="button" class="invoice-customer-export-close" aria-label="إغلاق">${svg('close')}</button>
        <h3 id="invoice-customer-export-title">حفظ الفاتورة</h3>
        <p class="invoice-export-number">الرقم المتوقع <bdi dir="ltr">${expectedInvoiceNumber}</bdi></p>
        <div class="invoice-customer-export-fields">
          <label class="invoice-customer-export-field" for="invoice-customer-export-name">اسم الزبون
            <input id="invoice-customer-export-name" type="text" maxlength="80" placeholder="اسم الزبون إن رغبت" autocomplete="name">
          </label>
          <label class="invoice-customer-export-field" for="invoice-customer-export-address">العنوان
            <input id="invoice-customer-export-address" type="text" maxlength="100" placeholder="العنوان إن رغبت" autocomplete="street-address">
          </label>
          <label class="invoice-customer-export-field" for="invoice-customer-export-phone">رقم الهاتف
            <input id="invoice-customer-export-phone" type="tel" maxlength="24" inputmode="tel" placeholder="رقم الهاتف إن رغبت" autocomplete="tel">
          </label>
          <label class="invoice-customer-export-field" for="invoice-organizer-export-name">منظّم الفاتورة
            <input id="invoice-organizer-export-name" type="text" maxlength="80" placeholder="اسم المنظّم إن رغبت" autocomplete="name">
          </label>
        </div>
        <div class="invoice-export-summary">
          <div class="invoice-export-count-card"><span>عدد الأصناف</span><strong>${rows.length}</strong></div>
          <div class="invoice-export-count-card"><span>عدد القطع</span><strong>${totalPieces}</strong></div>
          <div class="invoice-export-total-card"><span data-invoice-total-label>إجمالي الفاتورة</span><strong data-invoice-total-before><bdi dir="${currency === 'syp' ? 'rtl' : 'ltr'}">${formatAmount(invoiceTotal)}</bdi></strong></div>
          <div class="invoice-export-discount-card" hidden><span data-invoice-discount-label>قيمة الخصم</span><strong data-invoice-discount-total><bdi dir="${currency === 'syp' ? 'rtl' : 'ltr'}">${formatAmount(0)}</bdi></strong></div>
          <div class="invoice-export-final-card" hidden><span>الإجمالي بعد الخصم</span><strong data-invoice-total-after><bdi dir="${currency === 'syp' ? 'rtl' : 'ltr'}">${formatAmount(invoiceTotal)}</bdi></strong></div>
        </div>
        <div class="invoice-export-controls">
          <fieldset class="invoice-discount-options">
            <legend>تفعيل الخصم</legend>
            <div class="invoice-discount-option">
              <button type="button" data-invoice-discount-mode="percentage" aria-pressed="false">خصم مئوي</button>
              <label class="invoice-discount-value"><input id="invoice-discount-percentage" type="number" min="0.01" max="100" step="0.01" inputmode="decimal" aria-label="نسبة الخصم بالمئة" disabled><span>%</span></label>
            </div>
            <div class="invoice-discount-option">
              <button type="button" data-invoice-discount-mode="amount" aria-pressed="false">خصم بمبلغ ثابت</button>
              <label class="invoice-discount-value${currency === 'syp' ? ' invoice-discount-value-syp' : ''}"><input id="invoice-discount-amount" type="number" min="${currency === 'syp' ? '1' : '0.01'}" max="${invoiceTotal}" step="${currency === 'syp' ? '1' : '0.01'}" inputmode="decimal" aria-label="قيمة الخصم بالعملة المحددة" disabled><span>${currency === 'syp' ? 'ل.س' : '$'}</span></label>
            </div>
          </fieldset>
        </div>
        <div class="invoice-export-footer-row">
          <p>سيتم حفظ الفاتورة ${currency === 'syp' ? 'بالليرة السورية' : 'بالدولار'} في سجل الفواتير.</p>
        </div>
        <div class="invoice-customer-export-actions">
          <button type="button" class="secondary-button invoice-customer-export-cancel">إلغاء</button>
          <button type="button" class="primary-button invoice-customer-export-confirm">حفظ الفاتورة</button>
        </div>
      </section>
    `
    const nameInput = backdrop.querySelector<HTMLInputElement>('#invoice-customer-export-name')!
    const addressInput = backdrop.querySelector<HTMLInputElement>('#invoice-customer-export-address')!
    const phoneInput = backdrop.querySelector<HTMLInputElement>('#invoice-customer-export-phone')!
    const organizerInput = backdrop.querySelector<HTMLInputElement>('#invoice-organizer-export-name')!
    const percentageInput = backdrop.querySelector<HTMLInputElement>('#invoice-discount-percentage')!
    const amountInput = backdrop.querySelector<HTMLInputElement>('#invoice-discount-amount')!
    const modeButtons = [...backdrop.querySelectorAll<HTMLButtonElement>('[data-invoice-discount-mode]')]
    let activeDiscountMode: InvoiceDiscount['mode'] | null = null
    const getActiveDiscount = (): Omit<InvoiceDiscount, 'printOnInvoice'> | null => {
      if (!activeDiscountMode) return null
      const input = activeDiscountMode === 'percentage' ? percentageInput : amountInput
      if (!input.value.trim()) return null
      const value = Number(input.value)
      if (!Number.isFinite(value) || value <= 0) return null
      const discountValue = activeDiscountMode === 'percentage' ? Math.min(value, 100) : Math.min(value, invoiceTotal)
      const rawAmount = activeDiscountMode === 'percentage' ? invoiceTotal * discountValue / 100 : discountValue
      const roundedAmount = currency === 'syp' ? Math.round(rawAmount) : Number(rawAmount.toFixed(2))
      const amount = Math.min(invoiceTotal, roundedAmount)
      return amount > 0 ? { mode: activeDiscountMode, value: discountValue, amount } : null
    }
    const renderDiscountSummary = () => {
      const discount = getActiveDiscount()
      modeButtons.forEach((modeButton) => {
        const selected = modeButton.dataset.invoiceDiscountMode === activeDiscountMode
        modeButton.setAttribute('aria-pressed', String(selected))
        modeButton.classList.toggle('is-active', selected)
      })
      percentageInput.disabled = activeDiscountMode !== 'percentage'
      amountInput.disabled = activeDiscountMode !== 'amount'
      backdrop.querySelector<HTMLElement>('[data-invoice-total-label]')!.textContent = discount
        ? 'الإجمالي قبل الخصم'
        : 'إجمالي الفاتورة'
      backdrop.querySelector<HTMLElement>('.invoice-export-summary')!.classList.toggle('has-discount', Boolean(discount))
      backdrop.querySelector<HTMLElement>('.invoice-export-discount-card')!.hidden = !discount
      backdrop.querySelector<HTMLElement>('.invoice-export-final-card')!.hidden = !discount
      backdrop.querySelector<HTMLElement>('[data-invoice-total-before] bdi')!.textContent = formatAmount(invoiceTotal)
      backdrop.querySelector<HTMLElement>('[data-invoice-discount-total] bdi')!.textContent = formatAmount(discount?.amount || 0)
      backdrop.querySelector<HTMLElement>('[data-invoice-total-after] bdi')!.textContent = formatAmount(invoiceTotal - (discount?.amount || 0))
      backdrop.querySelector<HTMLElement>('[data-invoice-discount-label]')!.textContent = discount?.mode === 'percentage'
        ? `قيمة الخصم (${discount.value}%)`
        : 'قيمة الخصم'
    }
    modeButtons.forEach((modeButton) => {
      modeButton.addEventListener('click', () => {
        const mode = modeButton.dataset.invoiceDiscountMode
        if (mode !== 'percentage' && mode !== 'amount') return
        const previousMode = activeDiscountMode
        activeDiscountMode = previousMode === mode ? null : mode
        if (previousMode && previousMode !== activeDiscountMode) {
          const previousInput = previousMode === 'percentage' ? percentageInput : amountInput
          previousInput.value = ''
        }
        renderDiscountSummary()
      })
    })
    percentageInput.addEventListener('input', () => {
      const value = Number(percentageInput.value)
      if (Number.isFinite(value) && value > 100) percentageInput.value = '100'
      renderDiscountSummary()
    })
    amountInput.addEventListener('input', () => {
      const value = Number(amountInput.value)
      if (Number.isFinite(value) && value > invoiceTotal) amountInput.value = String(invoiceTotal)
      renderDiscountSummary()
    })
    renderDiscountSummary()
    const closeDialog = () => {
      document.removeEventListener('keydown', handleDialogKeydown)
      window.removeEventListener('asaar:session-invalidated', closeDialog)
      backdrop.remove()
    }
    const handleDialogKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.invoice-export-preview-backdrop')) closeDialog()
    }
    backdrop.querySelector<HTMLButtonElement>('.invoice-customer-export-close')!.addEventListener('click', closeDialog)
    backdrop.querySelector<HTMLButtonElement>('.invoice-customer-export-cancel')!.addEventListener('click', closeDialog)
    const confirmButton = backdrop.querySelector<HTMLButtonElement>('.invoice-customer-export-confirm')!
    confirmButton.addEventListener('click', () => {
      const customerName = nameInput.value.trim()
      const customerAddress = addressInput.value.trim()
      const customerPhone = phoneInput.value.trim()
      const organizerName = organizerInput.value.trim()
      const activeDiscount = getActiveDiscount()
      const discount = activeDiscount ? { ...activeDiscount, printOnInvoice: true } : null
      confirmButton.disabled = true
      confirmButton.textContent = 'جارٍ حفظ الفاتورة...'
      void (async () => {
        const ownerId = dataUserId
        const sessionId = authSessionId
        const isCurrentSession = () => currentUser !== null && currentUser.uid === ownerId
          && dataUserId === ownerId && authSessionId === sessionId
        try {
          if (!isCurrentSession()) throw new Error('انتهت جلسة تسجيل الدخول؛ سجّل الدخول مجددًا لحفظ الفاتورة.')
          const invoiceTotal = rows.reduce((total, row) => total + row.total, 0)
          const discountAmount = discount?.amount || 0
          const draft: Omit<InvoiceHistoryDetail, 'number' | 'syncStatus'> = {
            id: doc(invoicesPath(ownerId)).id,
            invoiceType,
            currency,
            createdAt: new Date().toISOString(),
            customerName,
            customerAddress,
            customerPhone,
            organizerName,
            invoiceTotal,
            finalTotal: invoiceTotal - discountAmount,
            itemCount: rows.length,
            totalPieces: rows.reduce((total, row) => total + row.quantity, 0),
            revision: 1,
            changeLogStartRevision: 0,
            discount,
            items: rows.map((row) => ({
              productId: row.product.id,
              name: row.product.name,
              quantity: row.quantity,
              price: row.price,
            })),
          }
          const savedInvoice = await saveNewInvoiceHistoryRecord(ownerId, draft)
          if (!isCurrentSession()) return
          closeDialog()
          element.remove()
          quantities.clear()
          priceOverrides.clear()
          openInvoiceHistoryDialog(document.querySelector<HTMLButtonElement>('#open-invoice') ?? historyButton)
          showToast(savedInvoice.synced
            ? savedInvoice.cached
              ? `تم حفظ الفاتورة رقم ${savedInvoice.detail.number} في سجل الفواتير.`
              : `تم حفظ الفاتورة رقم ${savedInvoice.detail.number} في الحساب، لكن تعذر تحديث النسخة المحلية.`
            : `تم حفظ الفاتورة ${savedInvoice.detail.number} في سجل الفواتير على هذا الجهاز، وستتم مزامنتها عند توفر الاتصال.`)
        } catch (error) {
          console.error('Failed to save invoice from invoice dialog:', error)
          confirmButton.disabled = false
          confirmButton.textContent = 'حفظ الفاتورة'
          showToast(error instanceof Error ? error.message : 'تعذر حفظ الفاتورة. حاول مجددًا.')
        }
      })()
    })
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closeDialog()
    })
    document.addEventListener('keydown', handleDialogKeydown)
    window.addEventListener('asaar:session-invalidated', closeDialog, { once: true })
    document.body.append(backdrop)
    backdrop.querySelector<HTMLButtonElement>('.invoice-customer-export-cancel')!.focus()
  }
  element.querySelectorAll<HTMLButtonElement>('[data-invoice-type]').forEach((button) => {
    button.addEventListener('click', () => {
      activeType = button.dataset.invoiceType === 'retail' ? 'retail' : 'wholesale'
      element.querySelectorAll<HTMLButtonElement>('[data-invoice-type]').forEach((tab) => {
        const active = tab === button
        tab.classList.toggle('active', active)
        tab.setAttribute('aria-selected', String(active))
      })
      update()
    })
  })
  sortButton.addEventListener('click', () => {
    sortSelectedFirst = !sortSelectedFirst
    update()
    if (sortSelectedFirst) list.scrollTop = 0
  })
  searchInput.addEventListener('input', update)
  exportUsdButton.addEventListener('click', () => {
    void openCustomerExportDialog(exportUsdButton, 'usd')
  })
  exportSypButton.addEventListener('click', () => {
    if (!settings.syriaEnabled || settings.exchangeRate <= 0) {
      showToast('فعّل الليرة وأدخل سعر الصرف من الإعدادات أولًا.')
      return
    }
    void openCustomerExportDialog(exportSypButton, 'syp')
  })
  update()
}

type InvoiceDiscount = { mode: 'percentage' | 'amount'; value: number; amount: number; printOnInvoice: boolean }
type InvoiceExportRow = { product: Product; quantity: number; price: number; total: number }

function getInvoiceExportRows(
  invoiceType: InvoiceType,
  quantities: Map<string, number>,
  priceOverrides: Map<string, Partial<Record<InvoiceType, InvoicePriceOverride>>>,
  currency: 'usd' | 'syp',
): InvoiceExportRow[] {
  const rows: InvoiceExportRow[] = []
  quantities.forEach((quantity, id) => {
    const product = products.find((item) => item.id === id)
    if (!product) return
    const override = priceOverrides.get(product.id)?.[invoiceType]
    const savedPrice = Number.isFinite(product.price) && product.price > 0
      ? invoiceType === 'retail' ? getRetailPrice(product.price) : product.price
      : null
    const usdPrice = override && Number.isFinite(override.usd) && override.usd > 0 ? override.usd : savedPrice
    if (usdPrice === null) return
    const price = currency === 'syp'
      ? override && Number.isFinite(override.syp) && override.syp !== null && override.syp > 0
        ? override.syp
        : Math.round(usdPrice * settings.exchangeRate)
      : usdPrice
    rows.push({ product, quantity, price, total: price * quantity })
  })
  return rows
}

function openInvoiceExportPreview(
  pageImages: Blob[],
  sourceDialog: HTMLElement,
): Promise<boolean> {
  const backdrop = document.createElement('div')
  backdrop.className = 'invoice-export-preview-backdrop'
  backdrop.innerHTML = `
    <section class="invoice-export-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-export-preview-title" aria-describedby="invoice-export-preview-description">
      <header class="invoice-export-preview-header">
        <div>
          <h3 id="invoice-export-preview-title">معاينة الفاتورة</h3>
          <p id="invoice-export-preview-description">راجع جميع صفحات الفاتورة قبل تنزيلها.</p>
        </div>
        <button type="button" class="invoice-export-preview-close" aria-label="إغلاق المعاينة">${svg('close')}</button>
      </header>
      <div class="invoice-export-preview-pages" aria-label="صفحات الفاتورة"></div>
      <footer class="invoice-export-preview-actions">
        <button type="button" class="primary-button invoice-export-preview-confirm">تأكيد التصدير</button>
      </footer>
    </section>
  `
  const sourceContent = sourceDialog.querySelector<HTMLElement>('.invoice-customer-export-dialog')
  const pagesContainer = backdrop.querySelector<HTMLElement>('.invoice-export-preview-pages')!
  const previewUrls: string[] = []
  try {
    pageImages.forEach((pageImage, index) => {
      const image = document.createElement('img')
      image.className = 'invoice-export-preview-page'
      image.alt = pageImages.length > 1 ? `معاينة الصفحة ${index + 1} من ${pageImages.length}` : 'معاينة الفاتورة'
      const url = URL.createObjectURL(pageImage)
      image.src = url
      pagesContainer.append(image)
      previewUrls.push(url)
    })
  } catch (error) {
    previewUrls.forEach((url) => URL.revokeObjectURL(url))
    throw error
  }
  sourceContent?.setAttribute('aria-hidden', 'true')
  sourceContent?.setAttribute('inert', '')
  document.body.append(backdrop)

  return new Promise((resolve) => {
    let settled = false
    const finish = (confirmed: boolean) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('asaar:session-invalidated', handleSessionInvalidated)
      backdrop.remove()
      sourceContent?.removeAttribute('aria-hidden')
      sourceContent?.removeAttribute('inert')
      previewUrls.forEach((url) => URL.revokeObjectURL(url))
      if (!confirmed && sourceDialog.isConnected) {
        sourceDialog.querySelector<HTMLButtonElement>('.invoice-customer-export-confirm, .invoice-history-detail-export, .invoice-history-card-preview')?.focus()
      }
      resolve(confirmed)
    }
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish(false)
    }
    const handleSessionInvalidated = () => finish(false)
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) finish(false)
    })
    backdrop.querySelector<HTMLButtonElement>('.invoice-export-preview-close')!.addEventListener('click', () => finish(false))
    backdrop.querySelector<HTMLButtonElement>('.invoice-export-preview-confirm')!.addEventListener('click', () => finish(true))
    document.addEventListener('keydown', handleKeydown)
    window.addEventListener('asaar:session-invalidated', handleSessionInvalidated, { once: true })
    backdrop.querySelector<HTMLButtonElement>('.invoice-export-preview-confirm')!.focus()
  })
}

async function previewAndExportInvoice(
  button: HTMLButtonElement,
  invoiceType: InvoiceType,
  quantities: Map<string, number>,
  priceOverrides: Map<string, Partial<Record<InvoiceType, InvoicePriceOverride>>>,
  customerName: string,
  customerAddress: string,
  customerPhone: string,
  organizerName: string,
  discount: InvoiceDiscount | null,
  currency: 'usd' | 'syp',
  getInvoiceNumber: () => Promise<string>,
  exportDialog?: HTMLElement,
  closeExportDialog?: () => void,
  archivedInvoice?: InvoiceHistoryDetail,
  previewBeforeExport = true,
) {
  if (!quantities.size) {
    showToast('اختر صنفًا واحدًا على الأقل.')
    return
  }
  if (!archivedInvoice && currency === 'syp' && (!settings.syriaEnabled || settings.exchangeRate <= 0)) {
    showToast('فعّل الليرة وأدخل سعر الصرف من الإعدادات أولًا.')
    return
  }
  button.disabled = true
  const ownerId = dataUserId
  const sessionId = authSessionId
  const isCurrentOwner = () => Boolean(currentUser) && dataUserId === ownerId && authSessionId === sessionId
  try {
    const imageScale = 2
    const rows = archivedInvoice
      ? invoiceHistoryExportRows(archivedInvoice)
      : getInvoiceExportRows(invoiceType, quantities, priceOverrides, currency)
    if (!rows.length) {
      showToast('لا توجد أصناف صالحة للتصدير.')
      return
    }
    const invoiceTotal = rows.reduce((total, row) => total + row.total, 0)
    const discountAmount = discount?.amount || 0
    const finalTotal = invoiceTotal - discountAmount
    const printDiscount = Boolean(discount?.amount && discount.printOnInvoice)
    const invoiceNumber = archivedInvoice?.number ?? await getInvoiceNumber()
    if (!isCurrentOwner()) return
    const productsPerImage = 20
    const pageCount = Math.ceil(rows.length / productsPerImage)
    const width = 1200
    const margin = 36
    const rightEdge = width - margin
    const columnEdges = [margin, 280, 520, 660, 1104, rightEdge]
    const tableTop = 218
    const headerHeight = 62
    const invoiceHeaderOffset = 20
    const createdAt = archivedInvoice?.createdAt ?? new Date().toISOString()
    const nowUtcPlusThree = new Date(Date.parse(createdAt) + (3 * 60 * 60 * 1000))
    const isoUtcPlusThree = nowUtcPlusThree.toISOString()
    const dateValue = isoUtcPlusThree.slice(0, 10).replaceAll('-', '/')
    const timeValue = isoUtcPlusThree.slice(11, 16)
    const fileTimestampValue = `${isoUtcPlusThree.slice(8, 10)}${isoUtcPlusThree.slice(5, 7)}${isoUtcPlusThree.slice(0, 4)}${isoUtcPlusThree.slice(11, 19).replaceAll(':', '')}`
    const fileCustomerName = customerName
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim()
      .slice(0, 80) || 'بدون اسم'
    const headers = [
      { left: columnEdges[0], right: columnEdges[1], text: `الإجمالي (${currency === 'syp' ? 'ل.س' : '$'})`, align: 'right' as CanvasTextAlign },
      { left: columnEdges[1], right: columnEdges[2], text: `السعر (${currency === 'syp' ? 'ل.س' : '$'})`, align: 'right' as CanvasTextAlign },
      { left: columnEdges[2], right: columnEdges[3], text: 'الكمية', align: 'center' as CanvasTextAlign },
      { left: columnEdges[3], right: columnEdges[4], text: 'الصنف', align: 'right' as CanvasTextAlign },
      { left: columnEdges[4], right: columnEdges[5], text: 'م', align: 'center' as CanvasTextAlign },
    ]
    const formatAmount = (value: number) => currency === 'syp' ? `${syp(value)} ل.س` : `${money(value)} $`
    const totalPieces = rows.reduce((total, row) => total + row.quantity, 0)
    const [regularCairoFaces, boldCairoFaces] = await Promise.all([
      document.fonts.load('400 22px Cairo', 'فاتورة 123'),
      document.fonts.load('700 22px Cairo', 'فاتورة'),
    ])
    if (!regularCairoFaces.length || !boldCairoFaces.length) throw new Error('Bundled Cairo font could not be loaded')
    if (!isCurrentOwner()) return
    const invoiceCanvasFont = 'Cairo, Arial, sans-serif'
    const measureCanvas = document.createElement('canvas')
    const measureContext = measureCanvas.getContext('2d')
    if (!measureContext) throw new Error('Canvas 2D context is unavailable')
    measureContext.font = `22px ${invoiceCanvasFont}`
    measureContext.direction = 'rtl'
    const allNameLines = rows.map(({ product }) => {
      const words = product.name.trim().split(/\s+/)
      const lines: string[] = []
      let line = ''
      words.forEach((word) => {
        const candidate = line ? `${line} ${word}` : word
        if (line && measureContext.measureText(candidate).width > 410) {
          lines.push(line)
          line = word
        } else {
          line = candidate
        }
      })
      if (line) lines.push(line)
      return lines.length ? lines : ['']
    })
    const companyTitle = 'المسالمة للدراجات النارية وقطع الغيار'
    const companyTitleFont = `bold 38px ${invoiceCanvasFont}`
    const companyTitleCanvas = document.createElement('canvas')
    const companyTitleMeasureContext = companyTitleCanvas.getContext('2d')
    if (!companyTitleMeasureContext) throw new Error('Canvas 2D context is unavailable')
    companyTitleMeasureContext.font = companyTitleFont
    const companyTitlePadding = 8
    const companyTitleWidth = Math.ceil(Math.min(900, companyTitleMeasureContext.measureText(companyTitle).width)) + companyTitlePadding * 2
    companyTitleCanvas.width = companyTitleWidth
    companyTitleCanvas.height = 64
    const companyTitleContext = companyTitleCanvas.getContext('2d')
    if (!companyTitleContext) throw new Error('Canvas 2D context is unavailable')
    companyTitleContext.direction = 'rtl'
    companyTitleContext.textAlign = 'center'
    companyTitleContext.font = companyTitleFont
    companyTitleContext.fillStyle = '#007d79'
    companyTitleContext.shadowColor = 'rgba(0, 125, 121, .18)'
    companyTitleContext.shadowBlur = 2
    companyTitleContext.shadowOffsetY = 1
    companyTitleContext.fillText(companyTitle, companyTitleWidth / 2, 48, 900)
    const fixedRowHeight = Math.max(66, ...allNameLines.map((lines) => lines.length * 28 + 20))
    const rowsHeight = productsPerImage * fixedRowHeight
    const invoicePages: Blob[] = []
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const pageRows = rows.slice(pageIndex * productsPerImage, (pageIndex + 1) * productsPerImage)
      const pageNameLines = allNameLines.slice(pageIndex * productsPerImage, (pageIndex + 1) * productsPerImage)
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D context is unavailable')
      const subtotalHeight = 66
      const subtotalTop = tableTop + headerHeight + rowsHeight
      const summaryTop = subtotalTop + subtotalHeight + 24
      const isLastPage = pageIndex === pageCount - 1
      const height = summaryTop + (printDiscount ? 202 : 106)
      canvas.width = width * imageScale
      canvas.height = height * imageScale
      context.scale(imageScale, imageScale)
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      context.strokeStyle = '#c6a253'
      context.lineWidth = 2
      context.strokeRect(20, 20, width - 40, height - 40)
      context.direction = 'rtl'
      const companyTitleLeft = (width - companyTitleWidth) / 2
      const companyTitleTop = 18 + invoiceHeaderOffset
      const companyTitleCurve = 10
      const companyTitleStripWidth = 2
      for (let stripX = 0; stripX < companyTitleWidth; stripX += companyTitleStripWidth) {
        const stripWidth = Math.min(companyTitleStripWidth, companyTitleWidth - stripX)
        const normalizedX = (stripX + stripWidth / 2 - companyTitleWidth / 2) / (companyTitleWidth / 2)
        const curveOffset = companyTitleCurve * normalizedX * normalizedX
        context.drawImage(
          companyTitleCanvas,
          stripX,
          0,
          stripWidth,
          companyTitleCanvas.height,
          companyTitleLeft + stripX,
          companyTitleTop + curveOffset,
          stripWidth,
          companyTitleCanvas.height,
        )
      }
      context.strokeStyle = '#c6a253'
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(width / 2 - 150, companyTitleTop + 72)
      context.quadraticCurveTo(width / 2, companyTitleTop + 60, width / 2 + 150, companyTitleTop + 72)
      context.stroke()
      context.fillStyle = '#c6a253'
      context.beginPath()
      context.moveTo(width / 2, companyTitleTop + 62)
      context.lineTo(width / 2 + 4, companyTitleTop + 66)
      context.lineTo(width / 2, companyTitleTop + 70)
      context.lineTo(width / 2 - 4, companyTitleTop + 66)
      context.closePath()
      context.fill()
      context.textAlign = 'right'
      context.fillStyle = '#203044'
      context.font = `bold 15px ${invoiceCanvasFont}`
      context.fillText(`الصفحة ${pageIndex + 1} من ${pageCount}`, rightEdge - 14, 66 + invoiceHeaderOffset, 190)
      context.textAlign = 'left'
      context.fillStyle = '#c62828'
      context.font = `18px ${invoiceCanvasFont}`
      context.fillText(`رقم الفاتورة: ${invoiceNumber}`, margin, 66 + invoiceHeaderOffset, 250)
      context.strokeStyle = '#d7e1e4'
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(margin, 102 + invoiceHeaderOffset)
      context.lineTo(rightEdge, 102 + invoiceHeaderOffset)
      context.stroke()
      const invoiceInfoParts: { text: string; color: string; bold: boolean; reserveName?: boolean }[] = [
        { text: 'الزبون:', color: '#203044', bold: false },
        { text: customerName, color: '#c62828', bold: true, reserveName: true },
        { text: 'المحترم', color: '#203044', bold: false },
        ...(customerAddress ? [
          { text: ' | ', color: '#203044', bold: false },
          { text: 'العنوان:', color: '#203044', bold: false },
          { text: customerAddress, color: '#203044', bold: true },
        ] : []),
        ...(customerPhone ? [
          { text: ' | ', color: '#203044', bold: false },
          { text: 'الهاتف:', color: '#203044', bold: false },
          { text: customerPhone, color: '#203044', bold: true },
        ] : []),
        { text: ' | ', color: '#203044', bold: false },
        { text: 'منظم الفاتورة:', color: '#203044', bold: false },
        { text: organizerName, color: '#c62828', bold: true, reserveName: true },
        { text: ' | ', color: '#203044', bold: false },
        { text: `التاريخ: ${dateValue}  |  الوقت: ${timeValue}`, color: '#203044', bold: false },
      ]
      const blankName = 'محمود المحمودي'
      const getInfoPartWidth = (part: (typeof invoiceInfoParts)[number]) => part.text
        ? context.measureText(part.text).width
        : part.reserveName ? context.measureText(blankName).width : 0
      const measureInfoWidth = (fontSize: number) => invoiceInfoParts.reduce((total, part) => {
        context.font = `${part.bold ? 'bold ' : ''}${fontSize}px ${invoiceCanvasFont}`
        return total + getInfoPartWidth(part) + 4
      }, -4)
      const availableInfoWidth = rightEdge - margin
      const infoFontSize = Math.max(9, 20 * Math.min(1, availableInfoWidth / measureInfoWidth(20)))
      context.textAlign = 'right'
      let infoTextRight = width / 2 + measureInfoWidth(infoFontSize) / 2
      invoiceInfoParts.forEach((part, index) => {
        context.font = `${part.bold ? 'bold ' : ''}${infoFontSize}px ${invoiceCanvasFont}`
        context.fillStyle = part.color
        const partWidth = getInfoPartWidth(part)
        if (part.text) context.fillText(part.text, infoTextRight, 135 + invoiceHeaderOffset)
        infoTextRight -= partWidth + (index < invoiceInfoParts.length - 1 ? 4 : 0)
      })
      context.strokeStyle = '#d7e1e4'
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(margin, 169 + invoiceHeaderOffset)
      context.lineTo(rightEdge, 169 + invoiceHeaderOffset)
      context.stroke()
      context.fillStyle = '#007d79'
      context.fillRect(margin, tableTop, rightEdge - margin, headerHeight)
      context.font = `bold 20px ${invoiceCanvasFont}`
      context.fillStyle = '#ffffff'
      headers.forEach((header) => {
        context.textAlign = header.align
        const x = header.align === 'center' ? (header.left + header.right) / 2 : header.right - 14
        context.fillText(header.text, x, tableTop + headerHeight / 2, header.right - header.left - 20)
      })
      let rowTop = tableTop + headerHeight
      for (let index = 0; index < productsPerImage; index += 1) {
        const row = pageRows[index]
        const rowHeight = fixedRowHeight
        context.fillStyle = index % 2 === 0 ? '#f5f8f9' : '#ffffff'
        context.fillRect(margin, rowTop, rightEdge - margin, rowHeight)
        context.strokeStyle = '#d7e1e4'
        context.lineWidth = 1
        context.beginPath()
        context.moveTo(margin, rowTop + rowHeight)
        context.lineTo(rightEdge, rowTop + rowHeight)
        context.stroke()
        if (row) {
          context.fillStyle = '#203044'
          context.font = `20px ${invoiceCanvasFont}`
          context.textAlign = 'right'
          context.direction = currency === 'syp' ? 'rtl' : 'ltr'
          context.fillText(formatAmount(row.total), columnEdges[1] - 14, rowTop + rowHeight / 2, columnEdges[1] - columnEdges[0] - 20)
          context.fillText(formatAmount(row.price), columnEdges[2] - 14, rowTop + rowHeight / 2, columnEdges[2] - columnEdges[1] - 20)
          context.textAlign = 'center'
          context.fillText(String(row.quantity), (columnEdges[2] + columnEdges[3]) / 2, rowTop + rowHeight / 2)
          context.direction = 'rtl'
          context.textAlign = 'right'
          const lines = pageNameLines[index]
          const lineHeight = 28
          const textTop = rowTop + (rowHeight - (lines.length * lineHeight)) / 2 + lineHeight / 2
          context.save()
          context.beginPath()
          context.rect(columnEdges[3] + 10, rowTop, columnEdges[4] - columnEdges[3] - 20, rowHeight)
          context.clip()
          lines.forEach((line, lineIndex) => {
            context.fillText(line, columnEdges[4] - 14, textTop + lineIndex * lineHeight)
          })
          context.restore()
        }
        context.textAlign = 'center'
        context.direction = 'ltr'
        context.fillText(String(pageIndex * productsPerImage + index + 1), (columnEdges[4] + columnEdges[5]) / 2, rowTop + rowHeight / 2)
        rowTop += rowHeight
      }
      const pageTotal = pageRows.reduce((total, row) => total + row.total, 0)
      context.fillStyle = '#e4f3f0'
      context.fillRect(margin, subtotalTop, rightEdge - margin, subtotalHeight)
      context.strokeStyle = '#007d79'
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(margin, subtotalTop)
      context.lineTo(rightEdge, subtotalTop)
      context.stroke()
      context.fillStyle = '#007d79'
      context.font = `bold 22px ${invoiceCanvasFont}`
      context.direction = 'rtl'
      context.textAlign = 'right'
      context.fillText('إجمالي هذه الصفحة', columnEdges[4] - 14, subtotalTop + subtotalHeight / 2)
      context.direction = currency === 'syp' ? 'rtl' : 'ltr'
      context.textAlign = 'right'
      context.fillText(formatAmount(pageTotal), columnEdges[1] - 14, subtotalTop + subtotalHeight / 2, columnEdges[1] - columnEdges[0] - 20)
      if (isLastPage) {
        const cardGap = 14
        const hasPrintedDiscount = printDiscount && discount !== null
        const drawSummaryCard = (
          card: { label: string; value: string; fill: string; color: string; outlineAmount?: boolean },
          x: number,
          y: number,
          cardWidth: number,
        ) => {
          context.fillStyle = card.fill
          context.fillRect(x, y, cardWidth, 82)
          context.direction = 'rtl'
          context.textAlign = 'center'
          context.fillStyle = card.color
          context.font = `18px ${invoiceCanvasFont}`
          context.fillText(card.label, x + cardWidth / 2, y + 26, cardWidth - 20)
          context.font = `bold 24px ${invoiceCanvasFont}`
          const valueX = x + cardWidth / 2
          const valueY = y + 59
          const valueMaxWidth = cardWidth - 24
          context.direction = currency === 'syp' ? 'rtl' : 'ltr'
          context.fillText(card.value, valueX, valueY, valueMaxWidth)
          if (card.outlineAmount) {
            const outlineWidth = Math.min(context.measureText(card.value).width, valueMaxWidth) + 16
            context.strokeStyle = '#c62828'
            context.lineWidth = 2.5
            context.strokeRect(valueX - outlineWidth / 2, valueY - 23, outlineWidth, 32)
          }
        }
        const topCards = hasPrintedDiscount
          ? [
            { label: 'إجمالي الأصناف', value: String(rows.length), fill: '#007d79', color: '#ffffff' },
            { label: 'إجمالي القطع', value: String(totalPieces), fill: '#007d79', color: '#ffffff' },
          ]
          : [
            { label: 'إجمالي الأصناف', value: String(rows.length), fill: '#007d79', color: '#ffffff' },
            { label: 'إجمالي القطع', value: String(totalPieces), fill: '#007d79', color: '#ffffff' },
            { label: 'الإجمالي النهائي', value: formatAmount(finalTotal), fill: '#e4f3f0', color: '#007d79', outlineAmount: true },
          ]
        const topCardWidth = (rightEdge - margin - cardGap * (topCards.length - 1)) / topCards.length
        topCards.forEach((card, index) => {
          const x = rightEdge - topCardWidth - index * (topCardWidth + cardGap)
          drawSummaryCard(card, x, summaryTop, topCardWidth)
        })
        if (printDiscount && discount) {
          const discountTop = summaryTop + 94
          const discountCardWidth = (rightEdge - margin - cardGap * 2) / 3
          const discountCards = [
            {
              label: 'الإجمالي قبل الخصم',
              value: formatAmount(invoiceTotal),
              x: rightEdge - discountCardWidth,
              fill: '#e4f3f0',
              color: '#007d79',
            },
            {
              label: discount.mode === 'percentage' ? `قيمة الخصم (${discount.value}%)` : 'قيمة الخصم',
              value: formatAmount(discountAmount),
              x: rightEdge - discountCardWidth * 2 - cardGap,
              fill: '#fff0ed',
              color: '#c62828',
            },
            {
              label: 'الإجمالي بعد الخصم',
              value: formatAmount(finalTotal),
              x: margin,
              fill: '#e4f3f0',
              color: '#007d79',
              outlineAmount: true,
            },
          ]
          discountCards.forEach((card) => drawSummaryCard(card, card.x, discountTop, discountCardWidth))
        }
      }
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result)
          else reject(new Error(`Failed to create invoice image page ${pageIndex + 1}`))
        }, 'image/png')
      })
      invoicePages.push(blob)
    }
    if (!isCurrentOwner()) return
    if (previewBeforeExport) {
      if (!exportDialog) return
      const confirmed = await openInvoiceExportPreview(invoicePages, exportDialog)
      if (!confirmed || !isCurrentOwner()) return
    }
    let historyPending = false
    if (!archivedInvoice) {
      if (!ownerId || dataUserId !== ownerId || !currentUser) return
      const detail: InvoiceHistoryDetail = {
        id: doc(invoicesPath(ownerId)).id,
        number: invoiceNumber,
        invoiceType,
        currency,
        createdAt,
        customerName,
        customerAddress,
        customerPhone,
        organizerName,
        invoiceTotal,
        finalTotal,
        itemCount: rows.length,
        totalPieces,
        revision: 1,
        syncStatus: 'pending',
        changeLogStartRevision: 0,
        discount,
        items: rows.map((row) => ({
          productId: row.product.id,
          name: row.product.name,
          quantity: row.quantity,
          price: row.price,
        })),
      }
      historyPending = !(await saveInvoiceHistoryRecord(ownerId, detail))
    }
    if (!isCurrentOwner()) return
    closeExportDialog?.()
    for (let pageIndex = 0; pageIndex < invoicePages.length; pageIndex += 1) {
      if (!isCurrentOwner()) return
      const url = URL.createObjectURL(invoicePages[pageIndex])
      const link = document.createElement('a')
      link.href = url
      link.download = `فاتورة ${invoiceType === 'retail' ? 'مفرق' : 'جملة'} رقم ${invoiceNumber} - ${fileCustomerName} - ${fileTimestampValue} - صفحة ${pageIndex + 1} من ${pageCount}.png`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      if (pageIndex < pageCount - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 250))
      }
    }
    showToast(historyPending
      ? `تم تصدير ${invoicePages.length} صورة وحفظ سجل الفاتورة على هذا الجهاز بانتظار المزامنة.`
      : `تم تصدير ${invoicePages.length} صورة للفاتورة بنجاح.`)
  } catch (error) {
    console.error('Failed to prepare invoice export:', error)
    const errorMessage = error instanceof Error ? error.message : ''
    showToast(errorMessage.startsWith('تعذر') || errorMessage.startsWith('تم تعديل هذه الفاتورة')
      ? errorMessage
      : errorMessage === offlineReadOnlyMessage
        ? 'يلزم الاتصال بالخادم لتعديل الفاتورة؛ أعد المحاولة عند عودة الاتصال.'
        : 'تعذر تجهيز الفاتورة للتصدير. حاول مجددًا.')
  } finally {
    button.disabled = false
  }
}

function renderCategoriesTab(content: HTMLElement) {
  content.innerHTML = `<h2>الفئات</h2><form id="category-form" class="inline-form"><input name="name" maxlength="50" required placeholder="اسم الفئة"><button class="primary-button" type="submit">إنشاء فئة</button></form><p class="modal-error" id="category-error"></p><div class="category-list">${categories.length ? categories.map((category) => `<div class="category-row" data-manage="${category.id}"><button class="category-name" data-manage="${category.id}">${escapeHtml(category.name)} <span>${categoryProductCount(category.id)} ${categoryProductCount(category.id) === 1 ? 'منتج' : 'منتج'}</span></button><button class="secondary-button" data-bulk="${category.id}">إضافة منتجات</button></div>`).join('') : '<p class="empty-copy">لا توجد فئات بعد.</p>'}</div>`;
  content.querySelector<HTMLFormElement>('#category-form')!.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentUser) return;
    const name = String(new FormData(event.currentTarget as HTMLFormElement).get('name')).trim();
    const error = content.querySelector('#category-error')!;
    if (!name) {
      error.textContent = 'أدخل اسم الفئة.';
      return;
    }
    const normalizedName = normalizeName(name);
    if (categories.some((category) => normalizeName(category.name) === normalizedName)) {
      error.textContent = 'هذه الفئة موجودة بالفعل.';
      showToast('هذه الفئة موجودة بالفعل.');
      return;
    }
    const button = content.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    button.disabled = true;
    try {
      requireFirestoreWriteAccess()
      const duplicate = await getDocs(query(collection(db, 'users', dataUserId, 'categories'), where('name', '==', name)));
      if (!duplicate.empty) {
        error.textContent = 'هذه الفئة موجودة بالفعل.';
        showToast('هذه الفئة موجودة بالفعل.');
        button.disabled = false;
        return;
      }
      requireFirestoreWriteAccess()
      await addDoc(collection(db, 'users', dataUserId, 'categories'), { name });
      renderCategoriesTab(content);
    } catch (categoryError) {
      button.disabled = false;
      error.textContent = friendlyError(categoryError);
    }
  });
  content.querySelectorAll<HTMLButtonElement>('[data-manage]').forEach((button) => button.addEventListener('click', (event) => {
    event.stopPropagation();
    renderCategoryManagement(button.dataset.manage!);
  }));
  content.querySelectorAll<HTMLButtonElement>('[data-bulk]').forEach((button) => button.addEventListener('click', (event) => {
    event.stopPropagation();
    renderBulkModal(button.dataset.bulk!);
  }));
}
function categoryProductCount(categoryId: string) { return products.filter((product) => product.categoryId === categoryId).length }
function renderCategoryManagement(id: string) {
  const category = categories.find((item) => item.id === id)
  if (!category || !currentUser) return
  const element = modal(`<button class="modal-close" aria-label="إغلاق">${svg('close')}</button><p class="eyebrow">إدارة الفئة</p><h2>${escapeHtml(category.name)}</h2><form id="rename-category"><label>اسم الفئة<input name="name" maxlength="50" required value="${escapeHtml(category.name)}"></label><p class="modal-error" id="modal-error"></p><button class="primary-button" type="submit">حفظ الاسم</button></form><button class="danger-button category-delete" id="delete-category">حذف الفئة</button>`)
  element.querySelector('.modal-close')!.addEventListener('click', () => element.remove())
  element.querySelector<HTMLFormElement>('#rename-category')!.addEventListener('submit', async (event) => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget as HTMLFormElement).get('name')).trim()
    const error = element.querySelector('#modal-error')!
    if (!name) { error.textContent = 'أدخل اسم الفئة.'; return }
    const normalizedName = name.toLocaleLowerCase('ar')
    if (categories.some((item) => item.id !== id && item.name.toLocaleLowerCase('ar') === normalizedName)) {
      error.textContent = 'هذه الفئة موجودة بالفعل.'
      return
    }
    const button = element.querySelector<HTMLButtonElement>('button[type="submit"]')!
    button.disabled = true
    try {
      requireFirestoreWriteAccess()
      const duplicate = await getDocs(query(collection(db, 'users', dataUserId, 'categories'), where('name', '==', name)))
      if (duplicate.docs.some((item) => item.id !== id)) {
        error.textContent = 'هذه الفئة موجودة بالفعل.'
        button.disabled = false
        return
      }
      requireFirestoreWriteAccess()
      await updateDoc(doc(db, 'users', dataUserId, 'categories', id), { name })
      const localCategory = categories.find((item) => item.id === id)
      if (localCategory) localCategory.name = name
      categories.sort((a, b) => a.name.localeCompare(b.name, 'ar'))
      document.querySelectorAll<HTMLButtonElement>(`.category-name[data-manage="${id}"]`).forEach((nameButton) => {
        nameButton.innerHTML = `${escapeHtml(name)} <span>${categoryProductCount(id)} منتج</span>`
      })
      updateCategoryBar()
      updateProductList()
      element.remove()
    } catch (renameError) {
      button.disabled = false
      error.textContent = friendlyError(renameError)
    }
  })
  element.querySelector('#delete-category')!.addEventListener('click', () => renderCategoryDeleteConfirmation(id, element))
}
function renderCategoryDeleteConfirmation(id: string, parent: HTMLElement) {
  const category = categories.find((item) => item.id === id)
  if (!category || !currentUser) return
  const element = modal(`<p class="eyebrow">تأكيد الحذف</p><h2>حذف فئة ${escapeHtml(category.name)}؟</h2><p class="modal-copy">ستصبح المنتجات التابعة لها بدون فئة، ولن يتم حذف المنتجات.</p><p class="modal-error" id="modal-error"></p><div class="modal-actions"><button class="secondary-button" id="cancel-category-delete">إلغاء</button><button class="danger-button" id="confirm-category-delete">حذف الفئة</button></div>`)
  element.querySelector('#cancel-category-delete')!.addEventListener('click', () => element.remove())
  element.querySelector('#confirm-category-delete')!.addEventListener('click', async () => {
    const button = element.querySelector<HTMLButtonElement>('#confirm-category-delete')!
    button.disabled = true
    try {
      requireFirestoreWriteAccess()
      const affected = products.filter((product) => product.categoryId === id)
      if (!affected.length) {
        requireFirestoreWriteAccess()
        await deleteDoc(doc(db, 'users', dataUserId, 'categories', id))
      }
      for (let index = 0; index < affected.length; index += 499) {
        const batch = writeBatch(db)
        affected.slice(index, index + 499).forEach((product) => batch.update(doc(db, 'users', dataUserId, 'products', product.id), { categoryId: null }))
        if (index + 499 >= affected.length) batch.delete(doc(db, 'users', dataUserId, 'categories', id))
        requireFirestoreWriteAccess()
        await batch.commit()
      }
      categories = categories.filter((item) => item.id !== id)
      if (selectedCategoryId === id) selectedCategoryId = 'all'
      document.querySelector<HTMLElement>(`.category-row[data-manage="${id}"]`)?.remove()
      element.remove()
      parent.remove()
      updateCategoryBar()
      updateProductList()
    } catch (deleteError) {
      button.disabled = false
      element.querySelector('#modal-error')!.textContent = friendlyError(deleteError)
    }
  })
}
function renderBulkModal(categoryId: string) {
  if (!currentUser) return
  const available = () => products.filter((product) => !product.categoryId)
  const element = modal(`<button class="modal-close" aria-label="إغلاق">${svg('close')}</button><p class="eyebrow">إضافة منتجات</p><h2>${escapeHtml(categories.find((category) => category.id === categoryId)?.name || '')}</h2><input id="bulk-search" type="search" placeholder="ابحث عن منتج..."><div id="bulk-list" class="bulk-list"></div><p class="modal-error" id="modal-error"></p><button class="primary-button" id="save-bulk">إضافة المحدد</button>`)
  const list = element.querySelector<HTMLElement>('#bulk-list')!
  const renderList = () => {
    const term = element.querySelector<HTMLInputElement>('#bulk-search')!.value.trim().toLocaleLowerCase('ar')
    list.innerHTML = available().filter((product) => product.name.toLocaleLowerCase('ar').includes(term)).map((product) => `<label class="bulk-item"><input type="checkbox" value="${product.id}"><span>${escapeHtml(product.name)}</span></label>`).join('') || '<p class="empty-copy">لا توجد منتجات غير مصنفة.</p>'
  }
  element.querySelector('.modal-close')!.addEventListener('click', () => element.remove())
  element.querySelector('#bulk-search')!.addEventListener('input', renderList)
  element.querySelector('#save-bulk')!.addEventListener('click', async () => {
    const ids = [...element.querySelectorAll<HTMLInputElement>('#bulk-list input:checked')].map((input) => input.value)
    if (!ids.length) { element.querySelector('#modal-error')!.textContent = 'اختر منتجًا واحدًا على الأقل.'; return }
    const button = element.querySelector<HTMLButtonElement>('#save-bulk')!
    button.disabled = true
    try {
      requireFirestoreWriteAccess()
      const batch = writeBatch(db)
      ids.filter((id) => available().some((product) => product.id === id)).forEach((id) => batch.update(doc(db, 'users', dataUserId, 'products', id), { categoryId }))
      requireFirestoreWriteAccess()
      await batch.commit()
      element.remove()
    } catch (bulkError) {
      button.disabled = false
      element.querySelector('#modal-error')!.textContent = friendlyError(bulkError)
    }
  })
  renderList()
}

function isAuthSessionCurrent(user: User, ownerId: string, sessionId: number) {
  return currentUser?.uid === user.uid && dataUserId === ownerId && authSessionId === sessionId
}
async function loadSettings(user: User, ownerId: string, sessionId: number) {
  if (isAuthSessionCurrent(user, ownerId, sessionId)) settings = loadCachedSettings(ownerId)
  try {
    const snapshot = await getDoc(doc(db, 'users', ownerId))
    const loadedSettings = snapshot.exists() ? safeSettings(snapshot.data()) : defaultSettings
    saveCachedSettings(ownerId, loadedSettings)
    if (isAuthSessionCurrent(user, ownerId, sessionId)) settings = loadedSettings
  } catch {
    /* Keep the per-user cache without blocking the products view. */
  }
}
async function startAuth() {
  applyStoredTheme()
  renderInstallButton()
  renderBootstrap()
  try {
    await setPersistence(auth, browserLocalPersistence)
  } catch {
    /* Firebase will still report the current auth state. */
  }
  onAuthStateChanged(auth, async (user) => {
    const nextDataUserId = user?.uid ?? ''
    if (currentUser?.uid !== user?.uid || dataUserId !== nextDataUserId) {
      authSessionId += 1
      closeSessionInterfaces()
    }
    productsSnapshotFromCache = true
    categoriesSnapshotFromCache = true
    currentUser = user
    dataUserId = nextDataUserId
    pendingOfflineInvoiceCount = 0
    offlineInvoiceStorageNotice = ''
    offlineInvoiceRangeNotice = ''
    offlineInvoiceSyncNotice = ''
    offlineInvoiceRangeReady = false
    if (user) {
      try {
        const invoiceState = loadOfflineInvoiceState(nextDataUserId)
        pendingOfflineInvoiceCount = invoiceState.pending.length
        offlineInvoiceRangeReady = invoiceState.nextNumber <= invoiceState.rangeEnd
      } catch {
        offlineInvoiceStorageNotice = 'تعذر قراءة أرقام الفواتير المحفوظة دون اتصال.'
      }
    }
    updateOfflineStatus()
    const sessionId = authSessionId
    unsubscribeProducts()
    unsubscribeCategories()
    unsubscribeProducts = () => undefined
    unsubscribeCategories = () => undefined
    products = user ? loadCachedProducts(nextDataUserId) ?? [] : []
    categories = user ? loadCachedCategories(nextDataUserId) ?? [] : []
    selectedCategoryId = 'all'
    favoritesFilterActive = false
    if (!user) {
      settings = defaultSettings
      applyTheme(false)
      renderAuth()
      return
    }

    await loadSettings(user, nextDataUserId, sessionId)
    if (!isAuthSessionCurrent(user, nextDataUserId, sessionId)) return

    renderProductsShell()
    notifyAutoBackupDue(user.uid)
    const productsQuery = query(collection(db, 'users', nextDataUserId, 'products'))
    unsubscribeProducts = onSnapshot(productsQuery, { includeMetadataChanges: true }, (snapshot) => {
      productsSnapshotFromCache = snapshot.metadata.fromCache
      updateOfflineStatus()
      const loadedProducts = snapshot.docs.map((item) => parseProduct(item.id, item.data())).filter((item): item is Product => item !== null).sort(arabicSort)
      if (snapshot.metadata.fromCache && loadedProducts.length === 0) {
        products = loadCachedProducts(nextDataUserId) ?? loadedProducts
      } else {
        products = loadedProducts
        saveCachedProducts(nextDataUserId, products)
      }
      updateProductList()
    }, (error) => {
      productsSnapshotFromCache = true
      updateOfflineStatus()
      const cachedProducts = loadCachedProducts(nextDataUserId)
      if (cachedProducts) {
        products = cachedProducts
        updateProductList()
      } else {
        renderProductsError(error)
      }
    })
    const categoriesQuery = query(collection(db, 'users', nextDataUserId, 'categories'))
    unsubscribeCategories = onSnapshot(categoriesQuery, { includeMetadataChanges: true }, (snapshot) => {
      categoriesSnapshotFromCache = snapshot.metadata.fromCache
      updateOfflineStatus()
      const loadedCategories = snapshot.docs.map((item) => parseCategory(item.id, item.data())).filter((item): item is Category => item !== null).sort((a, b) => a.name.localeCompare(b.name, 'ar'))
      if (snapshot.metadata.fromCache && loadedCategories.length === 0) {
        categories = loadCachedCategories(nextDataUserId) ?? loadedCategories
      } else {
        categories = loadedCategories
        saveCachedCategories(nextDataUserId, categories)
      }
      updateCategoryBar()
      updateProductList()
    }, (error) => {
      categoriesSnapshotFromCache = true
      updateOfflineStatus()
      const cachedCategories = loadCachedCategories(nextDataUserId)
      if (cachedCategories) {
        categories = cachedCategories
        updateCategoryBar()
        updateProductList()
        return
      }
      console.error('Failed to load categories:', error)
    })
  })
}
async function installPwa() { if (!deferredInstall || isStandalone()) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; updateInstallButton() }
window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredInstall = event as BeforeInstallPromptEvent; updateInstallButton() })
window.addEventListener('appinstalled', () => { deferredInstall = null; updateInstallButton() })
if ('serviceWorker' in navigator) window.addEventListener('load', () => {
  if (Capacitor.isNativePlatform()) return
  if (import.meta.env.DEV) {
    void navigator.serviceWorker.getRegistration(new URL(import.meta.env.BASE_URL, window.location.href).href)
      .then((registration) => registration?.unregister())
      .catch((error) => console.error('Failed to disable the service worker during development:', error))
    return
  }
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .catch((error) => console.error('Failed to register the service worker:', error))
})
enableBackExitConfirmation()
startAuth()
