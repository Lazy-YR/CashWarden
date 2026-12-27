import Dexie, { type Table } from 'dexie'
import type { BiometricRow, ProfileRow, SnapshotRow } from '@/types'

export interface EncRow {
  id: string
  profileId: string
  enc: string
  sortKey?: string
}

export interface FileRow {
  id: string
  profileId: string
  iv: string
  data: ArrayBuffer
}

export interface SecretRow {
  profileId: string
  enc: string
}

export interface PackRow {
  code: string
  dict: Record<string, string>
  size: number
  installedAt: string
}

class CashWardenDB extends Dexie {
  profiles!: Table<ProfileRow, string>
  items!: Table<EncRow, string>
  docs!: Table<EncRow, string>
  files!: Table<FileRow, string>
  txs!: Table<EncRow, string>
  alerts!: Table<EncRow, string>
  savings!: Table<EncRow, string>
  secrets!: Table<SecretRow, string>
  snapshots!: Table<SnapshotRow, string>
  biometric!: Table<BiometricRow, string>
  packs!: Table<PackRow, string>

  constructor() {
    super('cashwarden')
    this.version(1).stores({
      profiles: 'id, createdAt',
      items: 'id, profileId',
      docs: 'id, profileId',
      files: 'id, profileId',
      txs: 'id, profileId',
      alerts: 'id, profileId',
      savings: 'id, profileId',
      secrets: 'profileId',
      snapshots: 'id, profileId, createdAt',
      biometric: 'profileId',
    })
    this.version(2).stores({
      packs: 'code',
    })
  }
}

export const db = new CashWardenDB()

export async function clearProfileTables(profileId: string): Promise<void> {
  await Promise.all([
    db.items.where('profileId').equals(profileId).delete(),
    db.docs.where('profileId').equals(profileId).delete(),
    db.files.where('profileId').equals(profileId).delete(),
    db.txs.where('profileId').equals(profileId).delete(),
    db.alerts.where('profileId').equals(profileId).delete(),
    db.savings.where('profileId').equals(profileId).delete(),
    db.secrets.where('profileId').equals(profileId).delete(),
    db.snapshots.where('profileId').equals(profileId).delete(),
    db.biometric.where('profileId').equals(profileId).delete(),
  ])
}

export async function getProfileRows<T>(table: Table<EncRow, string>, profileId: string): Promise<EncRow[]> {
  return table.where('profileId').equals(profileId).toArray()
}
