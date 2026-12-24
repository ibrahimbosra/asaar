export const offlineReadOnlyMessage = 'أنت دون اتصال بالخادم. يمكنك عرض البيانات المحفوظة فقط؛ التعديل يحتاج إلى اتصال بالإنترنت.'

let firestoreServerAvailable = false

export function setFirestoreServerAvailable(available: boolean) {
  firestoreServerAvailable = available
}

export function isFirestoreReadOnly() {
  return !navigator.onLine || !firestoreServerAvailable
}

export function requireFirestoreWriteAccess() {
  if (isFirestoreReadOnly()) throw new Error(offlineReadOnlyMessage)
}
