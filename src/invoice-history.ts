export type InvoiceHistorySyncStatus = 'pending' | 'synced'

export type InvoiceHistorySummary = {
  id: string
  number: string
  invoiceType: 'wholesale' | 'retail'
  currency: 'usd' | 'syp'
  createdAt: string
  customerName: string
  invoiceTotal: number
  finalTotal: number
  itemCount: number
  totalPieces: number
  revision: number
  syncStatus: InvoiceHistorySyncStatus
}

export type InvoiceHistoryItem = {
  productId: string
  name: string
  quantity: number
  price: number
}

export type InvoiceHistoryDiscount = {
  mode: 'percentage' | 'amount'
  value: number
  amount: number
  printOnInvoice: boolean
}

export type InvoiceHistoryDetail = InvoiceHistorySummary & {
  customerAddress: string
  customerPhone: string
  organizerName: string
  discount: InvoiceHistoryDiscount | null
  items: InvoiceHistoryItem[]
  changeLogStartRevision: number
}

export type InvoiceHistoryCursor = { createdAt: string; id: string }
export type InvoiceHistoryChange = {
  sequence: string
  revision: number
  operationIndex: number
  description: string
  changedAt?: string
}
export type InvoiceHistoryPage = {
  summaries: InvoiceHistorySummary[]
  hasMore: boolean
  nextCursor: InvoiceHistoryCursor | null
}
export type InvoiceHistoryRevisionPage = {
  revisions: InvoiceHistoryDetail[]
  hasMore: boolean
  nextCursor: number | null
}
export type InvoiceHistoryChangePage = {
  changes: InvoiceHistoryChange[]
  hasMore: boolean
  nextCursor: string | null
}

type StoredSummary = InvoiceHistorySummary & { ownerId: string; key: string }
type StoredDetail = InvoiceHistoryDetail & { ownerId: string; key: string }
type StoredRevision = InvoiceHistoryDetail & { ownerId: string; invoiceId: string; key: string }
type StoredChange = InvoiceHistoryChange & { ownerId: string; invoiceId: string; key: string }

const databaseName = 'asaar-invoice-history'
const databaseVersion = 4
const summaryStoreName = 'summaries'
const detailStoreName = 'details'
const revisionStoreName = 'revisions'
const changeStoreName = 'changes'
const summaryIndexName = 'ownerCreatedAt'
const pendingDetailIndexName = 'ownerSyncStatus'
const revisionIndexName = 'ownerInvoiceId'
const revisionPageIndexName = 'ownerInvoiceRevision'
const changePageIndexName = 'ownerInvoiceSequence'
const recordKey = (ownerId: string, id: string) => `${ownerId}\u0000${id}`

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('هذا المتصفح لا يدعم حفظ سجل الفواتير محليًا.'))
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(summaryStoreName)) {
        const summaries = database.createObjectStore(summaryStoreName, { keyPath: 'key' })
        summaries.createIndex(summaryIndexName, ['ownerId', 'createdAt', 'id'])
      }
      if (!database.objectStoreNames.contains(detailStoreName)) {
        const details = database.createObjectStore(detailStoreName, { keyPath: 'key' })
        details.createIndex('ownerId', 'ownerId')
        details.createIndex(pendingDetailIndexName, ['ownerId', 'syncStatus'])
      }
      if (!database.objectStoreNames.contains(revisionStoreName)) {
        const revisions = database.createObjectStore(revisionStoreName, { keyPath: 'key' })
        revisions.createIndex(revisionIndexName, ['ownerId', 'invoiceId'])
        revisions.createIndex(pendingDetailIndexName, ['ownerId', 'syncStatus'])
      }
      const revisions = request.transaction?.objectStore(revisionStoreName)
      if (revisions && !revisions.indexNames.contains(revisionPageIndexName)) {
        revisions.createIndex(revisionPageIndexName, ['ownerId', 'invoiceId', 'revision'])
      }
      if (!database.objectStoreNames.contains(changeStoreName)) {
        const changes = database.createObjectStore(changeStoreName, { keyPath: 'key' })
        changes.createIndex(changePageIndexName, ['ownerId', 'invoiceId', 'sequence'])
      }
    }

    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('تعذر فتح سجل الفواتير المحلي.'))
    request.onblocked = () => reject(new Error('تعذر تحديث قاعدة سجل الفواتير. أغلق النوافذ الأخرى للتطبيق وحاول مجددًا.'))
  })
}

const revisionKey = (ownerId: string, id: string, revision: number) => `${ownerId}\u0000${id}\u0000${revision}`
const changeKey = (ownerId: string, id: string, sequence: string) => `${ownerId}\u0000${id}\u0000${sequence}`
function normalizeDetailAddress(detail: InvoiceHistoryDetail): InvoiceHistoryDetail {
  return { ...detail, customerAddress: typeof detail.customerAddress === 'string' ? detail.customerAddress : '' }
}
function stripStoredDetail(detail: StoredDetail): InvoiceHistoryDetail {
  const { ownerId: _ownerId, key: _key, ...invoice } = detail
  return normalizeDetailAddress(invoice)
}

export async function saveInvoiceHistory(
  ownerId: string,
  summary: InvoiceHistorySummary,
  detail: InvoiceHistoryDetail,
): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([summaryStoreName, detailStoreName], 'readwrite')
      transaction.objectStore(summaryStoreName).put({ ...summary, ownerId, key: recordKey(ownerId, summary.id) } satisfies StoredSummary)
      transaction.objectStore(detailStoreName).put({ ...detail, ownerId, key: recordKey(ownerId, detail.id) } satisfies StoredDetail)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ سجل الفاتورة محليًا.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء حفظ سجل الفاتورة المحلي.'))
    })
  } finally {
    database.close()
  }
}

export async function saveInvoiceHistorySummary(ownerId: string, summary: InvoiceHistorySummary): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(summaryStoreName, 'readwrite')
      transaction.objectStore(summaryStoreName).put({ ...summary, ownerId, key: recordKey(ownerId, summary.id) } satisfies StoredSummary)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ ملخص الفاتورة محليًا.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء حفظ ملخص الفاتورة المحلي.'))
    })
  } finally {
    database.close()
  }
}

export async function updateInvoiceHistorySyncStatus(
  ownerId: string,
  id: string,
  syncStatus: InvoiceHistorySyncStatus,
): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([summaryStoreName, detailStoreName], 'readwrite')
      const summaryStore = transaction.objectStore(summaryStoreName)
      const detailStore = transaction.objectStore(detailStoreName)
      const key = recordKey(ownerId, id)
      const summaryRequest = summaryStore.get(key)
      summaryRequest.onsuccess = () => {
        if (summaryRequest.result) summaryStore.put({ ...summaryRequest.result, syncStatus })
      }
      const detailRequest = detailStore.get(key)
      detailRequest.onsuccess = () => {
        if (detailRequest.result) detailStore.put({ ...detailRequest.result, syncStatus })
      }
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر تحديث حالة مزامنة الفاتورة.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء تحديث حالة مزامنة الفاتورة.'))
    })
  } finally {
    database.close()
  }
}

export async function getInvoiceHistoryDetail(ownerId: string, id: string): Promise<InvoiceHistoryDetail | null> {
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryDetail | null>((resolve, reject) => {
      const transaction = database.transaction(detailStoreName, 'readonly')
      const request = transaction.objectStore(detailStoreName).get(recordKey(ownerId, id))
      request.onsuccess = () => resolve(request.result ? stripStoredDetail(request.result) : null)
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة تفاصيل الفاتورة المحفوظة.'))
    })
  } finally {
    database.close()
  }
}

export async function getPendingInvoiceHistory(ownerId: string): Promise<InvoiceHistoryDetail[]> {
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryDetail[]>((resolve, reject) => {
      const transaction = database.transaction(detailStoreName, 'readonly')
      const request = transaction.objectStore(detailStoreName).index(pendingDetailIndexName).getAll([ownerId, 'pending'])
      request.onsuccess = () => resolve((request.result as StoredDetail[]).map(stripStoredDetail))
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة الفواتير التي تنتظر المزامنة.'))
    })
  } finally {
    database.close()
  }
}

export async function saveInvoiceHistoryRevision(ownerId: string, detail: InvoiceHistoryDetail): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(revisionStoreName, 'readwrite')
      const record: StoredRevision = {
        ...detail,
        ownerId,
        invoiceId: detail.id,
        key: revisionKey(ownerId, detail.id, detail.revision),
      }
      transaction.objectStore(revisionStoreName).put(record)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ نسخة الفاتورة السابقة محليًا.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء حفظ نسخة الفاتورة السابقة.'))
    })
  } finally {
    database.close()
  }
}

export async function saveInvoiceHistoryEdit(
  ownerId: string,
  summary: InvoiceHistorySummary,
  detail: InvoiceHistoryDetail,
  changes: InvoiceHistoryChange[],
): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction([summaryStoreName, detailStoreName, changeStoreName], 'readwrite')
      transaction.objectStore(summaryStoreName).put({ ...summary, ownerId, key: recordKey(ownerId, summary.id) } satisfies StoredSummary)
      transaction.objectStore(detailStoreName).put({ ...detail, ownerId, key: recordKey(ownerId, detail.id) } satisfies StoredDetail)
      const store = transaction.objectStore(changeStoreName)
      changes.forEach((change) => {
        store.put({ ...change, ownerId, invoiceId: detail.id, key: changeKey(ownerId, detail.id, change.sequence) } satisfies StoredChange)
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ التعديل وسجل تغييراته محليًا.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء حفظ التعديل وسجل تغييراته محليًا.'))
    })
  } finally {
    database.close()
  }
}

export async function saveInvoiceHistoryChanges(
  ownerId: string,
  id: string,
  changes: InvoiceHistoryChange[],
): Promise<void> {
  if (!changes.length) return
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(changeStoreName, 'readwrite')
      const store = transaction.objectStore(changeStoreName)
      changes.forEach((change) => {
        store.put({ ...change, ownerId, invoiceId: id, key: changeKey(ownerId, id, change.sequence) } satisfies StoredChange)
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ سجل التغييرات محليًا.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء حفظ سجل التغييرات المحلي.'))
    })
  } finally {
    database.close()
  }
}

export async function getInvoiceHistoryChangePage(
  ownerId: string,
  id: string,
  beforeSequence: string | null,
  pageSize: number,
): Promise<InvoiceHistoryChangePage> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError('حجم صفحة سجل التغييرات يجب أن يكون عددًا موجبًا.')
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryChangePage>((resolve, reject) => {
      const transaction = database.transaction(changeStoreName, 'readonly')
      const range = IDBKeyRange.bound(
        [ownerId, id, ''],
        [ownerId, id, beforeSequence ?? '\uffff'],
        false,
        beforeSequence !== null,
      )
      const request = transaction.objectStore(changeStoreName).index(changePageIndexName).openCursor(range, 'prev')
      const changes: InvoiceHistoryChange[] = []
      let hasMore = false
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) {
          resolve({ changes, hasMore, nextCursor: changes[changes.length - 1]?.sequence ?? null })
          return
        }
        if (changes.length === pageSize) {
          hasMore = true
          resolve({ changes, hasMore, nextCursor: changes[changes.length - 1]?.sequence ?? null })
          return
        }
        const { ownerId: _ownerId, invoiceId: _invoiceId, key: _key, ...change } = cursor.value as StoredChange
        changes.push(change)
        cursor.continue()
      }
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة سجل التغييرات المحلي.'))
    })
  } finally {
    database.close()
  }
}

export async function getInvoiceHistoryRevisionPage(
  ownerId: string,
  id: string,
  beforeRevision: number,
  pageSize: number,
): Promise<InvoiceHistoryRevisionPage> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError('حجم صفحة سجل التغييرات يجب أن يكون عددًا موجبًا.')
  if (beforeRevision <= 1) return { revisions: [], hasMore: false, nextCursor: null }
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryRevisionPage>((resolve, reject) => {
      const transaction = database.transaction(revisionStoreName, 'readonly')
      const range = IDBKeyRange.bound(
        [ownerId, id, 1],
        [ownerId, id, beforeRevision],
        false,
        true,
      )
      const request = transaction.objectStore(revisionStoreName).index(revisionPageIndexName).openCursor(range, 'prev')
      const revisions: InvoiceHistoryDetail[] = []
      let hasMore = false
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) {
          resolve({ revisions, hasMore, nextCursor: revisions[revisions.length - 1]?.revision ?? null })
          return
        }
        if (revisions.length === pageSize) {
          hasMore = true
          resolve({ revisions, hasMore, nextCursor: revisions[revisions.length - 1]?.revision ?? null })
          return
        }
        const { ownerId: _ownerId, invoiceId: _invoiceId, key: _key, ...detail } = cursor.value as StoredRevision
        revisions.push(normalizeDetailAddress(detail))
        cursor.continue()
      }
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة نسخ الفاتورة السابقة.'))
    })
  } finally {
    database.close()
  }
}

export async function getPendingInvoiceHistoryRevisions(ownerId: string): Promise<InvoiceHistoryDetail[]> {
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryDetail[]>((resolve, reject) => {
      const transaction = database.transaction(revisionStoreName, 'readonly')
      const request = transaction.objectStore(revisionStoreName).index(pendingDetailIndexName).getAll([ownerId, 'pending'])
      request.onsuccess = () => {
        const revisions = (request.result as StoredRevision[]).map(({ ownerId: _ownerId, invoiceId: _invoiceId, key: _key, ...detail }) => normalizeDetailAddress(detail))
        resolve(revisions)
      }
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة نسخ الفواتير التي تنتظر المزامنة.'))
    })
  } finally {
    database.close()
  }
}

export async function updateInvoiceHistoryRevisionSyncStatus(
  ownerId: string,
  detail: InvoiceHistoryDetail,
  syncStatus: InvoiceHistorySyncStatus,
): Promise<void> {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(revisionStoreName, 'readwrite')
      const store = transaction.objectStore(revisionStoreName)
      const key = revisionKey(ownerId, detail.id, detail.revision)
      const request = store.get(key)
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, syncStatus })
      }
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر تحديث حالة مزامنة نسخة الفاتورة.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('تم إلغاء تحديث حالة مزامنة نسخة الفاتورة.'))
    })
  } finally {
    database.close()
  }
}

export async function getInvoiceHistoryPage(
  ownerId: string,
  cursor: InvoiceHistoryCursor | null,
  pageSize: number,
): Promise<InvoiceHistoryPage> {
  const database = await openDatabase()
  try {
    return await new Promise<InvoiceHistoryPage>((resolve, reject) => {
      const transaction = database.transaction(summaryStoreName, 'readonly')
      const index = transaction.objectStore(summaryStoreName).index(summaryIndexName)
      const lowerBound: IDBValidKey = [ownerId, '', '']
      const upperBound: IDBValidKey = cursor
        ? [ownerId, cursor.createdAt, cursor.id]
        : [ownerId, '\uffff', '\uffff']
      const range = IDBKeyRange.bound(lowerBound, upperBound, false, Boolean(cursor))
      const request = index.openCursor(range, 'prev')
      const summaries: InvoiceHistorySummary[] = []
      let hasMore = false
      request.onsuccess = () => {
        const result = request.result
        if (!result) {
          const last = summaries[summaries.length - 1]
          resolve({
            summaries,
            hasMore,
            nextCursor: last ? { createdAt: last.createdAt, id: last.id } : null,
          })
          return
        }
        const stored = result.value as StoredSummary
        if (stored.ownerId === ownerId) {
          if (summaries.length === pageSize) {
            hasMore = true
            const last = summaries[summaries.length - 1]
            resolve({
              summaries,
              hasMore,
              nextCursor: last ? { createdAt: last.createdAt, id: last.id } : null,
            })
            return
          }
          const { ownerId: _ownerId, key: _key, ...summary } = stored
          summaries.push(summary)
        }
        result.continue()
      }
      request.onerror = () => reject(request.error ?? new Error('تعذر قراءة ملخصات الفواتير المحلية.'))
      transaction.onerror = () => reject(transaction.error ?? new Error('تعذر قراءة ملخصات الفواتير المحلية.'))
    })
  } finally {
    database.close()
  }
}
